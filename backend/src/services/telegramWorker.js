const fs = require('fs');
const os = require('os');
const path = require('path');
const { TelegramClient } = require('@mtcute/node');
const { Document, Video } = require('@mtcute/core');
const { randomLong } = require('@mtcute/core/utils.js');
const sharp = require('sharp');
const pool = require('../db/pool');
const { encryptJson, decryptJson } = require('./crypto');
const { emitToUsers } = require('./userEventBus');
const { getUserIdsWithCreatorAccess } = require('./creatorAccess');
const { saveCreatorAvatarFromBuffer } = require('./creatorAvatar');
const { dataPath } = require('./dataDir');
const { downloadVaultObjectToFile } = require('./b2Storage');
const {
  isServableCacheFile,
  startProgressiveDownload,
  pipeProgressiveMedia,
} = require('./telegramProgressiveMedia');
const { describeSelfDestruct } = require('./telegramSelfDestruct');
const { prepareTelegramVideo, TelegramVideoError } = require('./telegramVideo');
const { countryFromPhone } = require('./telegramPhoneCountry');
const {
  isStickerMedia,
  stickerSourceType,
  sniffStickerFile,
  stickerMimeForSniff,
  stickerCacheMatchesMime,
} = require('./telegramStickers');
const { startHeartbeat, noteTickFailure } = require('./opsEvents');

const DATA_DIR = dataPath('telegram');
const FAN_AVATARS_DIR = dataPath('telegram-fans');
const FAN_AVATARS_PUBLIC = '/uploads/telegram-fans';
const VAULT_CACHE_DIR = dataPath('telegram-vault');
const LOGIN_TIMEOUT_MS = 90_000;
const VAULT_ALBUM_MAX = 10;
const TELEGRAM_PHOTO_MAX_SUM = 10_000;
const TELEGRAM_PHOTO_MAX_RATIO = 20;
const TELEGRAM_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const TELEGRAM_PHOTO_QUALITIES = [90, 80, 70, 60, 50, 40, 30];
const FAN_AVATAR_PREFETCH_CONCURRENCY = 3;
const MEDIA_DOWNLOAD_CONCURRENCY = 3;
const FANOUT_CONCURRENCY = 3;

/** @type {Map<string, Promise<string | null>>} */
const fanAvatarInFlight = new Map();

/** @type {Map<string, Promise<{ filePath: string, mimeType: string, kind: string }>>} */
const mediaInFlight = new Map();

/** @type {Map<string, { gate: Promise<object>, job: Promise<void> }>} */
const videoDownloads = new Map();

const STICKER_CACHE_TTL_MS = 5 * 60 * 1000;
const STICKER_SET_SHORT_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

/** @type {Map<string, { expiresAt: number, sets: object[] }>} */
const installedStickerSetsCache = new Map();

/** @type {Map<string, { expiresAt: number, raw: object }>} */
const fullStickerSetCache = new Map();

/** @type {Map<string, string>} creatorId:uniqueId -> shortName */
const stickerSetByUniqueId = new Map();

const GIF_CACHE_TTL_MS = 5 * 60 * 1000;
const GIF_SEARCH_BOT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_GIF_SEARCH_BOT = 'gif';

/** @type {Map<string, { expiresAt: number, gifs: object[] }>} */
const savedGifsCache = new Map();

/** @type {Map<string, { expiresAt: number, username: string }>} */
const gifSearchBotCache = new Map();

/** @type {Map<string, { expiresAt: number, fileId: string, raw: object | null, queryId?: string, resultId?: string }>} */
const gifByUniqueId = new Map();

let mediaDownloadActive = 0;
/** @type {Array<() => void>} */
const mediaDownloadWaiters = [];

/** @type {Map<string, { client: import('@mtcute/node').TelegramClient, self: object | null }>} */
const hotClients = new Map();

/** @type {Map<string, object>} */
const pendingLogins = new Map();

const READ_COOLDOWN_MS = 60_000;
/** @type {Map<string, number>} */
const lastReadAt = new Map();

class TelegramWorkerError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TelegramWorkerError';
    this.status = status;
  }
}

function getApiCreds() {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = String(process.env.TELEGRAM_API_HASH || '').trim();
  if (!Number.isFinite(apiId) || apiId <= 0 || !apiHash) {
    throw new TelegramWorkerError(
      'TELEGRAM_API_ID and TELEGRAM_API_HASH must be set in backend .env',
      500
    );
  }
  return { apiId, apiHash };
}

function storageDirFor(key) {
  return path.join(DATA_DIR, String(key));
}

function storagePathFor(key) {
  const dir = storageDirFor(key);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'session');
}

function removeStorage(key) {
  const dir = storageDirFor(key);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

function moveStorage(fromKey, toKey) {
  const fromDir = storageDirFor(fromKey);
  const toDir = storageDirFor(toKey);
  if (fromKey === toKey) return;
  fs.mkdirSync(path.dirname(toDir), { recursive: true });
  if (fs.existsSync(toDir)) {
    fs.rmSync(toDir, { recursive: true, force: true });
  }
  if (fs.existsSync(fromDir)) {
    fs.renameSync(fromDir, toDir);
  }
}

function describeError(err) {
  const raw = String(err?.text || err?.message || err || '');
  if (/PHONE_NUMBER_INVALID/i.test(raw)) return 'Invalid phone number';
  if (/PHONE_CODE_INVALID|PHONE_CODE_EXPIRED/i.test(raw)) {
    return 'Invalid or expired Telegram code';
  }
  if (/SESSION_PASSWORD_NEEDED|PASSWORD_HASH_INVALID/i.test(raw)) {
    return 'Invalid two-factor password';
  }
  if (/FLOOD_WAIT[_ ]?(\d+)/i.test(raw)) {
    const seconds = Number(RegExp.$1) || 0;
    return seconds
      ? `Telegram rate limit. Try again in ${seconds}s`
      : 'Telegram rate limit. Try again later';
  }
  if (/AUTH_KEY_UNREGISTERED|SESSION_REVOKED|SESSION_EXPIRED/i.test(raw)) {
    return 'Telegram session expired. Please reconnect.';
  }
  if (/USER_PRIVACY_RESTRICTED/i.test(raw)) {
    return 'This user does not allow messages from this account';
  }
  if (/REACTION_INVALID|REACTION_EMPTY/i.test(raw)) {
    return 'That reaction is not allowed in this chat';
  }
  if (/REACTIONS_TOO_MANY/i.test(raw)) {
    return 'This message already has too many different reactions';
  }
  if (/USERNAME_NOT_OCCUPIED|USERNAME_INVALID/i.test(raw)) {
    return 'Telegram username not found';
  }
  return raw.replace(/^Error:\s*/i, '').slice(0, 240) || 'Telegram request failed';
}

function createClient(storageKey) {
  const { apiId, apiHash } = getApiCreds();
  return new TelegramClient({
    apiId,
    apiHash,
    storage: storagePathFor(storageKey),
  });
}

const ZERO_CHANNEL_ID = -1000000000000;

function markedPeerIdFromRaw(peer) {
  if (!peer || typeof peer !== 'object') return '';
  if (peer.userId != null) return String(peer.userId);
  if (peer.chatId != null) return String(-Number(peer.chatId));
  if (peer.channelId != null) return String(ZERO_CHANNEL_ID - Number(peer.channelId));
  return '';
}

function subscribeUpdates(creatorId, client) {
  const handler = (msg) => {
    invalidateDialogList(creatorId);
    const peerId = String(msg.chat?.id || '');
    const messageId = msg.id;
    void relayUpdate(creatorId, 'new_message', {
      peerId,
      messageId,
    });
    try {
      const { handleTelegramInbound } = require('./aiWarmupRunner');
      handleTelegramInbound(creatorId, msg);
    } catch (err) {
      console.warn('[ai-warmup] telegram inbound hook failed:', err.message || err);
    }
    const mediaInfo = mediaPlaceholder(msg.media);
    const destruct = describeSelfDestruct(msg);
    if (
      peerId &&
      messageId != null &&
      !destruct?.selfDestruct &&
      (isVisualMediaKind(mediaInfo?.kind) || isStickerKind(mediaInfo?.kind))
    ) {
      void prewarmChatThumb(creatorId, peerId, messageId);
    }
  };
  const editHandler = (msg) => {
    invalidateDialogList(creatorId);
    void relayUpdate(creatorId, 'edit_message', {
      peerId: String(msg.chat?.id || ''),
      messageId: msg.id,
    });
  };
  const reactionHandler = (payload) => {
    const update = payload?.update || payload;
    if (!update || update._ !== 'updateMessageReactions') return;
    const peerId = markedPeerIdFromRaw(update.peer);
    const messageId = update.msgId;
    if (!peerId || messageId == null) return;
    invalidateDialogList(creatorId);
    void relayUpdate(creatorId, 'message_reaction', {
      peerId,
      messageId,
    });
  };
  if (client.onNewMessage && typeof client.onNewMessage.add === 'function') {
    client.onNewMessage.add(handler);
    client.onEditMessage?.add?.(editHandler);
  }
  if (client.onRawUpdate && typeof client.onRawUpdate.add === 'function') {
    client.onRawUpdate.add(reactionHandler);
  }
  return () => {
    try {
      client.onNewMessage?.remove?.(handler);
      client.onEditMessage?.remove?.(editHandler);
      client.onRawUpdate?.remove?.(reactionHandler);
    } catch {
      // ignore
    }
  };
}

async function relayUpdate(creatorId, event, payload) {
  try {
    const userIds = await getUserIdsWithCreatorAccess(creatorId);
    emitToUsers(userIds, {
      type: 'telegram:event',
      event,
      creatorId,
      payload: payload || null,
    });
  } catch (err) {
    console.warn('[telegram] Relay failed', err.message || err);
  }
}

function isInboxPeer(peer) {
  if (!peer) return false;
  if (peer.type === 'user') {
    return !peer.isSelf && !peer.isBot;
  }
  if (peer.type === 'chat') {
    if (peer.chatType === 'community') return false;
    if (peer.chatType === 'channel') return true;
    return Boolean(peer.isGroup);
  }
  return false;
}

const TELEGRAM_SERVICE_IDS = new Set(['777000', '42777']);

function isTelegramServicePeer(peer) {
  if (!peer) return false;
  if (peer.type === 'chat' || peerKind(peer) === 'group') return false;
  const id = String(peer.id || '');
  if (TELEGRAM_SERVICE_IDS.has(id)) return true;
  const phone = String(peer.phone || peer.phoneNumber || peer.username || '').replace(
    /\D/g,
    ''
  );
  if (TELEGRAM_SERVICE_IDS.has(phone)) return true;
  const name = String(peer.displayName || peer.firstName || '')
    .trim()
    .toLowerCase();
  return name === 'telegram';
}

function isTelegramServiceDialog(dialog) {
  if (!dialog || dialog.kind === 'group' || dialog.kind === 'channel') return false;
  return isTelegramServicePeer({
    type: 'user',
    id: dialog.peerId,
    displayName: dialog.displayName,
    username: dialog.username,
    phone: dialog.phone,
    phoneNumber: dialog.phoneNumber,
  });
}

function peerKind(peer) {
  if (peer && peer.type === 'chat' && peer.chatType === 'channel') return 'channel';
  if (peer && peer.type === 'chat' && peer.isGroup) return 'group';
  return 'dm';
}

function channelAdminCanPost(rights) {
  if (!rights || typeof rights !== 'object') return false;
  return rights.postMessages === true || rights.post_messages === true;
}

function peerCanPost(peer) {
  if (!peer || peerKind(peer) !== 'channel') return true;
  if (peer.isCreator) return true;
  return channelAdminCanPost(peer.adminRights);
}

function peerCanBeMessaged(peer) {
  if (!peer) return true;
  const kind = peerKind(peer);
  if (isTelegramServicePeer(peer) || kind === 'group' || kind === 'channel') return false;
  if (peer.isBot || peer.bot || peer.type === 'bot') return false;
  if (peer.deleted || peer.isDeleted) return false;
  return true;
}

function peerTitle(peer) {
  if (!peer) return 'Fan';
  if (peer.type === 'chat') {
    if (peer.chatType === 'channel') return peer.title || peer.displayName || 'Channel';
    return peer.title || peer.displayName || 'Group';
  }
  return peer.displayName || peer.firstName || 'Fan';
}

const VIDEO_FILE_RE = /\.(mp4|mov|webm|m4v)$/i;
const AUDIO_FILE_RE = /\.(ogg|opus|mp3|m4a|wav|aac)$/i;

function mediaMime(media) {
  if (!media || typeof media !== 'object') return '';
  return String(media.mimeType || media.mime || media.fileMime || '').toLowerCase();
}

function mediaFileName(media) {
  if (!media || typeof media !== 'object') return '';
  return String(media.fileName || '');
}

function isPlayableAudioKind(kind) {
  return kind === 'voice' || kind === 'audio';
}

function isVisualMediaKind(kind) {
  return kind === 'photo' || kind === 'video' || kind === 'gif';
}

function isChatGifMedia(media) {
  if (!media || typeof media !== 'object') return false;
  const type = String(media.type || '').toLowerCase();
  if (type === 'animation') return true;
  if (media.isAnimation === true || media.isLegacyGif === true) return true;
  return mediaMime(media) === 'image/gif';
}

function isStickerKind(kind) {
  return kind === 'sticker';
}

function dmCountryFields(peer, kind) {
  if (kind !== 'dm') return {};
  const country = countryFromPhone(peer && (peer.phoneNumber || peer.phone));
  return country || {};
}

function stickerEmoji(media) {
  if (!media || typeof media !== 'object') return null;
  const emoji = media.emoji || media.alt;
  return typeof emoji === 'string' && emoji.trim() ? emoji.trim() : null;
}

function isChatVideoMedia(media) {
  if (!media || typeof media !== 'object') return false;
  const type = String(media.type || '').toLowerCase();
  if (type === 'video' || type === 'video_note' || type === 'round') return true;
  const mime = mediaMime(media);
  const name = mediaFileName(media);
  const looksVideo = mime.startsWith('video/') || VIDEO_FILE_RE.test(name);
  if (type === 'animation') return !mime.startsWith('image/');
  if (type === 'document') return looksVideo;
  return false;
}

function isChatAudioMedia(media) {
  if (!media || typeof media !== 'object') return false;
  const type = String(media.type || '').toLowerCase();
  if (type === 'voice' || type === 'audio') return true;
  const mime = mediaMime(media);
  const name = mediaFileName(media);
  if (type === 'document') {
    return mime.startsWith('audio/') || AUDIO_FILE_RE.test(name);
  }
  return false;
}

function mediaPlaceholder(media) {
  const type = media && typeof media === 'object' ? media.type : null;
  if (type === 'photo') return { kind: 'photo', text: 'Photo' };
  if (isChatGifMedia(media)) return { kind: 'gif', text: 'GIF' };
  if (isStickerMedia(media)) return { kind: 'sticker', text: 'Sticker' };
  if (isChatVideoMedia(media)) return { kind: 'video', text: 'Video' };
  if (type === 'voice') return { kind: 'voice', text: 'Voice note' };
  if (type === 'audio' || isChatAudioMedia(media)) return { kind: 'audio', text: 'Audio' };
  if (type === 'document') return { kind: 'document', text: 'File' };
  if (type) return { kind: 'media', text: 'Media' };
  return null;
}

function resolvedMediaKind(media) {
  if (isChatGifMedia(media)) return 'gif';
  if (isStickerMedia(media)) return 'sticker';
  if (isChatVideoMedia(media)) return 'video';
  return mediaPlaceholder(media)?.kind || vaultKindFromMedia(media) || null;
}

function mediaDuration(media) {
  const duration = Number(media && typeof media === 'object' ? media.duration : NaN);
  return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null;
}

function serializeReactions(msg) {
  const list = msg?.reactions?.reactions;
  if (!Array.isArray(list) || !list.length) return [];
  const out = [];
  for (const item of list) {
    if (!item || item.isPaid) continue;
    const emoji = item.emoji;
    if (typeof emoji !== 'string' || !emoji) continue;
    const count = Number(item.count) || 0;
    if (count <= 0) continue;
    out.push({
      emoji,
      count,
      chosen: item.order != null,
    });
  }
  return out;
}

function senderDisplayName(sender) {
  if (!sender || typeof sender !== 'object') return null;
  return sender.displayName || sender.title || sender.firstName || null;
}

function parseReplyToId(value) {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) return null;
  return Math.trunc(id);
}

function sendReplyParams(replyToMessageId) {
  const id = parseReplyToId(replyToMessageId);
  if (id == null) return undefined;
  return { replyTo: id };
}

function serializeReplyTo(msg) {
  const info = msg?.replyToMessage;
  if (!info) return null;
  const originRaw = info.origin;
  const origin =
    originRaw === 'other_chat' || originRaw === 'private' ? originRaw : 'same_chat';
  const messageIdRaw = parseReplyToId(info.id);
  const messageId = messageIdRaw != null ? String(messageIdRaw) : null;
  const quoteText = typeof info.quoteText === 'string' ? info.quoteText : '';
  if (!messageId && !quoteText && origin !== 'private') return null;
  const sender = info.sender;
  const mediaInfo = mediaPlaceholder(info.media);
  return {
    messageId,
    origin,
    isQuote: Boolean(info.isQuote),
    quoteText,
    senderId: sender?.id != null ? String(sender.id) : null,
    senderName: senderDisplayName(sender),
    kind: mediaInfo?.kind || null,
    placeholder: mediaInfo?.text || null,
  };
}

function messageIsDeleted(msg) {
  if (!msg || typeof msg !== 'object') return true;
  if (msg.isDeleted || msg.deleted) return true;
  if (msg.isService) return true;
  if (msg.action && typeof msg.action === 'object') return true;
  const rawType = String(msg._ || msg.raw?._ || msg.type || '').toLowerCase();
  return (
    rawType === 'messageempty' ||
    rawType === 'messageservice' ||
    rawType === 'empty' ||
    rawType === 'service' ||
    rawType === 'deleted'
  );
}

function serializeMessage(msg) {
  if (!msg) return null;
  const text = typeof msg.text === 'string' ? msg.text : '';
  const destruct = describeSelfDestruct(msg);
  const mediaInfo = mediaPlaceholder(msg.media);
  const sender = msg.sender;
  const fileName = mediaFileName(msg.media);
  const signature =
    typeof msg.signature === 'string' && msg.signature.trim() ? msg.signature.trim() : null;
  return {
    id: String(msg.id),
    peerId: String(msg.chat?.id || ''),
    isOutgoing: Boolean(msg.isOutgoing),
    deleted: messageIsDeleted(msg),
    date: msg.date instanceof Date ? msg.date.toISOString() : null,
    text,
    kind: mediaInfo?.kind || destruct?.kind || (text ? 'text' : 'empty'),
    placeholder: text ? null : destruct?.placeholder || mediaInfo?.text || null,
    hasMedia: Boolean(mediaInfo) && !destruct?.expired,
    ...(destruct
      ? {
          selfDestruct: true,
          ...(destruct.expired ? { selfDestructExpired: true } : {}),
          ttlSeconds: destruct.ttlSeconds,
        }
      : {}),
    duration: mediaDuration(msg.media),
    fileName: fileName || null,
    stickerSource: mediaInfo?.kind === 'sticker' ? stickerSourceType(msg.media) : null,
    stickerEmoji: mediaInfo?.kind === 'sticker' ? stickerEmoji(msg.media) : null,
    senderId: sender?.id != null ? String(sender.id) : null,
    senderName: senderDisplayName(sender),
    senderUsername: sender?.username || null,
    senderAvatarUrl: null,
    ...(signature ? { signature } : {}),
    reactions: serializeReactions(msg),
    replyTo: serializeReplyTo(msg),
  };
}

function vaultKindFromMedia(media) {
  const type = media && typeof media === 'object' ? media.type : null;
  if (type === 'photo') return 'photo';
  if (type === 'video') return 'video';
  if (type === 'voice' || type === 'audio' || isChatAudioMedia(media)) return 'voice';
  return null;
}

function extractVaultFields(msg) {
  if (!msg) return null;
  const media = msg.media;
  const kind = vaultKindFromMedia(media);
  if (!kind) return null;
  const duration = Number(media.duration);
  const width = Number(media.width);
  const height = Number(media.height);
  return {
    savedMessageId: String(msg.id),
    fileUniqueId: media.uniqueFileId ? String(media.uniqueFileId) : null,
    kind,
    fileName: typeof media.fileName === 'string' ? media.fileName : null,
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : null,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
  };
}

function asMessageList(fetched) {
  if (Array.isArray(fetched)) return fetched.filter(Boolean);
  return fetched ? [fetched] : [];
}

function inputMediaFromMessage(msg, caption) {
  const media = msg?.media;
  if (!media) return null;
  const kind = vaultKindFromMedia(media);
  if (kind !== 'photo' && kind !== 'video') return null;
  const file = media.inputMedia || media;
  if (caption) {
    return { type: kind, file, caption };
  }
  return media.inputMedia || { type: kind, file };
}

function vaultCacheRel(creatorId, ...parts) {
  const safeCreator = String(creatorId || '').replace(/[^a-zA-Z0-9-]/g, '');
  const safeParts = parts.map((part) =>
    String(part || '').replace(/[^a-zA-Z0-9._-]/g, '_')
  );
  return path.join(safeCreator, ...safeParts);
}

function vaultCacheAbs(rel) {
  return path.join(VAULT_CACHE_DIR, rel);
}

function vaultThumbAbs(creatorId, savedMessageId) {
  return vaultCacheAbs(
    vaultCacheRel(creatorId, 'me', `${savedMessageId}_thumb.jpg`)
  );
}

function chatThumbAbs(creatorId, peerId, messageId) {
  return vaultCacheAbs(
    vaultCacheRel(creatorId, String(peerId), `${messageId}_thumb.jpg`)
  );
}

const FULL_CACHE_EXTS = [
  { ext: 'jpg', mimeType: 'image/jpeg', kind: 'photo' },
  { ext: 'mp4', mimeType: 'video/mp4', kind: 'video' },
  { ext: 'webm', mimeType: 'video/webm', kind: 'video' },
  { ext: 'mov', mimeType: 'video/quicktime', kind: 'video' },
  { ext: 'ogg', mimeType: 'audio/ogg', kind: 'voice' },
  { ext: 'opus', mimeType: 'audio/ogg', kind: 'voice' },
  { ext: 'mp3', mimeType: 'audio/mpeg', kind: 'audio' },
  { ext: 'm4a', mimeType: 'audio/mp4', kind: 'audio' },
  { ext: 'wav', mimeType: 'audio/wav', kind: 'audio' },
  { ext: 'weba', mimeType: 'audio/webm', kind: 'audio' },
  { ext: 'webp', mimeType: 'image/webp', kind: 'sticker' },
  { ext: 'png', mimeType: 'image/png', kind: 'sticker' },
  { ext: 'tgs', mimeType: 'application/x-tgsticker', kind: 'sticker' },
  { ext: 'gif', mimeType: 'image/gif', kind: 'gif' },
];

function cachedFileReady(filePath) {
  return isServableCacheFile(filePath);
}

function dropMismatchedStickerCache(filePath, mimeType) {
  if (stickerCacheMatchesMime(filePath, mimeType)) return false;
  try {
    fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
  return true;
}

function findCachedFullMedia(creatorId, peerId, messageId) {
  for (const { ext, mimeType, kind } of FULL_CACHE_EXTS) {
    const dest = vaultCacheAbs(
      vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${ext}`)
    );
    if (!cachedFileReady(dest)) continue;
    if (dropMismatchedStickerCache(dest, mimeType)) continue;
    return { filePath: dest, mimeType, kind };
  }
  return null;
}

function cachedJpegReady(filePath) {
  try {
    return Boolean(
      filePath &&
        fs.existsSync(filePath) &&
        fs.statSync(filePath).size &&
        fileLooksLikeJpeg(filePath)
    );
  } catch {
    return false;
  }
}

function copyThumbFileToChat(creatorId, thumbPath, peerId, sentMessageId) {
  const toPath = chatThumbAbs(creatorId, peerId, sentMessageId);
  if (!cachedJpegReady(thumbPath) || !sentMessageId) return false;
  try {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(thumbPath, toPath);
    return true;
  } catch (err) {
    console.warn('[telegram] Vault thumb copy failed:', err.message || err);
    return false;
  }
}

function vaultSendType(item) {
  if (item.kind === 'voice') return 'voice';
  if (item.kind === 'video') return 'video';
  return 'photo';
}

function vaultSendMime(item) {
  if (item.kind === 'voice') return guessUploadAudioMime(item.mimeType, item.fileName);
  return item.mimeType || undefined;
}

function acquireMediaDownloadSlot() {
  if (mediaDownloadActive < MEDIA_DOWNLOAD_CONCURRENCY) {
    mediaDownloadActive += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    mediaDownloadWaiters.push(resolve);
  });
}

function releaseMediaDownloadSlot() {
  const next = mediaDownloadWaiters.shift();
  if (next) {
    next();
    return;
  }
  mediaDownloadActive = Math.max(0, mediaDownloadActive - 1);
}

function fileLooksLikeJpeg(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(3);
    fs.readSync(fd, buf, 0, 3, 0);
    fs.closeSync(fd);
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  } catch {
    return false;
  }
}

function pickMediaThumb(media) {
  if (!media || typeof media !== 'object') return null;
  if (typeof media.getThumbnail === 'function') {
    const thumb =
      media.getThumbnail('m') ||
      media.getThumbnail('x') ||
      media.getThumbnail('s') ||
      (Array.isArray(media.thumbnails) ? media.thumbnails[0] : null);
    if (thumb) return thumb;
  }
  if (media.videoCover) return media.videoCover;
  if (Array.isArray(media.thumbnails) && media.thumbnails[0]) {
    return media.thumbnails[0];
  }
  return media.type === 'photo' ? media : null;
}

function pickMediaFull(media) {
  if (!media || typeof media !== 'object') return null;
  return media;
}

function guessMediaMime(kind, variant, media) {
  if (variant === 'thumb' || kind === 'photo') return 'image/jpeg';
  if (kind === 'video' || kind === 'gif') {
    const mime = mediaMime(media);
    if (kind === 'gif' && mime === 'image/gif') return mime;
    if (mime.startsWith('video/')) return mime;
    const name = mediaFileName(media).toLowerCase();
    if (name.endsWith('.gif')) return 'image/gif';
    if (name.endsWith('.webm')) return 'video/webm';
    if (name.endsWith('.mov')) return 'video/quicktime';
    return 'video/mp4';
  }
  if (isPlayableAudioKind(kind)) {
    const mime = mediaMime(media);
    if (mime.startsWith('audio/')) return mime;
    const name = mediaFileName(media).toLowerCase();
    if (name.endsWith('.mp3')) return 'audio/mpeg';
    if (name.endsWith('.m4a') || name.endsWith('.aac')) return 'audio/mp4';
    if (name.endsWith('.wav')) return 'audio/wav';
    if (name.endsWith('.webm')) return 'audio/webm';
    if (name.endsWith('.opus') || name.endsWith('.ogg')) return 'audio/ogg';
    return kind === 'audio' ? 'audio/mpeg' : 'audio/ogg';
  }
  if (kind === 'sticker') {
    const mime = mediaMime(media);
    if (mime === 'application/x-tgsticker') return mime;
    if (mime.startsWith('video/') || mime === 'image/webp') return mime;
    const source = stickerSourceType(media);
    if (source === 'video') return 'video/webm';
    if (source === 'animated') return 'application/x-tgsticker';
    return 'image/webp';
  }
  return 'application/octet-stream';
}

function fullMediaExt(kind, mimeType) {
  if (kind === 'photo') return 'jpg';
  if (kind === 'video' || kind === 'gif') {
    if (mimeType === 'image/gif') return 'gif';
    if (mimeType === 'video/webm') return 'webm';
    if (mimeType === 'video/quicktime') return 'mov';
    return 'mp4';
  }
  if (isPlayableAudioKind(kind)) {
    if (mimeType === 'audio/mpeg') return 'mp3';
    if (mimeType === 'audio/mp4' || mimeType === 'audio/aac' || mimeType === 'audio/x-m4a') {
      return 'm4a';
    }
    if (mimeType === 'audio/wav' || mimeType === 'audio/x-wav') return 'wav';
    if (mimeType === 'audio/webm') return 'weba';
    if (mimeType === 'audio/opus') return 'opus';
    return 'ogg';
  }
  if (kind === 'sticker') {
    if (mimeType === 'video/webm' || (mimeType && mimeType.startsWith('video/'))) {
      return 'webm';
    }
    if (mimeType === 'application/x-tgsticker') return 'tgs';
    if (mimeType === 'image/jpeg') return 'jpg';
    if (mimeType === 'image/png') return 'png';
    return 'webp';
  }
  return 'bin';
}

function serializeUserPreview(user) {
  if (!user) return null;
  return {
    telegramUserId: String(user.id),
    displayName: user.displayName || user.firstName || 'Fan',
    username: user.username || null,
  };
}

async function upsertFanProfile(creatorId, peer) {
  if (!creatorId || !peer) return;
  const telegramUserId = String(peer.id);
  const displayName = peerTitle(peer);
  const username = peer.username || null;
  const kind = peerKind(peer);
  await pool.query(
    `INSERT INTO telegram_fan_profiles (
       "creatorId", "telegramUserId", username, "displayName", kind
     )
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ("creatorId", "telegramUserId")
     DO UPDATE SET
       username = EXCLUDED.username,
       "displayName" = EXCLUDED."displayName",
       kind = EXCLUDED.kind,
       "updatedAt" = NOW()`,
    [creatorId, telegramUserId, username, displayName, kind]
  );
}

const FAN_PROFILE_SELECT = `
  SELECT p."telegramUserId", p.username, p."displayName", p.nickname, p.kind, p."avatarUrl",
         COALESCE(n.notes, '') AS notes
  FROM telegram_fan_profiles p
  LEFT JOIN telegram_fan_notes n ON n."telegramUserId" = p."telegramUserId"
`;

async function loadProfiles(creatorId, userIds) {
  if (!userIds.length) return new Map();
  const result = await pool.query(
    `${FAN_PROFILE_SELECT}
     WHERE p."creatorId" = $1 AND p."telegramUserId" = ANY($2::text[])`,
    [creatorId, userIds]
  );
  return new Map(result.rows.map((row) => [row.telegramUserId, row]));
}

async function loadFanProfile(creatorId, telegramUserId) {
  const result = await pool.query(
    `${FAN_PROFILE_SELECT}
     WHERE p."creatorId" = $1 AND p."telegramUserId" = $2`,
    [creatorId, telegramUserId]
  );
  return result.rows[0] || null;
}

async function upsertFanNotes(telegramUserId, notes) {
  await pool.query(
    `INSERT INTO telegram_fan_notes ("telegramUserId", notes, "updatedAt")
     VALUES ($1, $2, NOW())
     ON CONFLICT ("telegramUserId")
     DO UPDATE SET notes = EXCLUDED.notes, "updatedAt" = NOW()`,
    [telegramUserId, String(notes)]
  );
}

function safePeerFileId(peerId) {
  return String(peerId || '').replace(/[^0-9A-Za-z_-]/g, '_') || 'unknown';
}

function fanAvatarRelPath(creatorId, peerId) {
  return `${creatorId}/${safePeerFileId(peerId)}.jpg`;
}

function fanAvatarAbsPath(creatorId, peerId) {
  return path.join(FAN_AVATARS_DIR, fanAvatarRelPath(creatorId, peerId));
}

function fanAvatarPublicUrl(creatorId, peerId) {
  return `${FAN_AVATARS_PUBLIC}/${fanAvatarRelPath(creatorId, peerId)}`;
}

function fanAvatarFileExists(avatarUrl) {
  if (!avatarUrl || typeof avatarUrl !== 'string') return false;
  if (!avatarUrl.startsWith(`${FAN_AVATARS_PUBLIC}/`)) return false;
  const rel = avatarUrl.slice(FAN_AVATARS_PUBLIC.length + 1);
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) return false;
  return fs.existsSync(path.join(FAN_AVATARS_DIR, rel));
}

async function downloadPhotoToFile(client, photo, destPath) {
  if (!client || !photo || !destPath) return false;
  const locations = [photo.big, photo.small, photo].filter(Boolean);
  const tmp = path.join(
    os.tmpdir(),
    `tg-fan-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`
  );
  try {
    let downloaded = false;
    for (const location of locations) {
      try {
        await client.downloadToFile(tmp, location);
        downloaded = true;
        break;
      } catch {
        // ChatPhoto.big/small or the photo itself may be the valid location
      }
    }
    if (!downloaded) return false;
    const buffer = fs.readFileSync(tmp);
    if (!buffer.length) return false;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buffer);
    return true;
  } catch (err) {
    console.warn('[telegram] Fan photo download failed:', err.message || err);
    return false;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function cachePeerAvatar(creatorId, client, peer) {
  if (!creatorId || !client || !peer) return null;
  const telegramUserId = String(peer.id);
  const key = `${creatorId}:${telegramUserId}`;
  const pending = fanAvatarInFlight.get(key);
  if (pending) return pending;

  const work = (async () => {
    try {
      const existing = await pool.query(
        `SELECT "avatarUrl" FROM telegram_fan_profiles
         WHERE "creatorId" = $1 AND "telegramUserId" = $2`,
        [creatorId, telegramUserId]
      );
      const current = existing.rows[0]?.avatarUrl || null;
      if (current && fanAvatarFileExists(current)) return current;

      if (!peer.photo) return current;

      const destPath = fanAvatarAbsPath(creatorId, telegramUserId);
      const saved = await downloadPhotoToFile(client, peer.photo, destPath);
      if (!saved) return current;

      const avatarUrl = fanAvatarPublicUrl(creatorId, telegramUserId);
      await pool.query(
        `UPDATE telegram_fan_profiles
         SET "avatarUrl" = $3, "updatedAt" = NOW()
         WHERE "creatorId" = $1 AND "telegramUserId" = $2`,
        [creatorId, telegramUserId, avatarUrl]
      );
      return avatarUrl;
    } catch (err) {
      console.warn('[telegram] Fan avatar cache failed:', err.message || err);
      return null;
    } finally {
      fanAvatarInFlight.delete(key);
    }
  })();

  fanAvatarInFlight.set(key, work);
  return work;
}

async function mapWithLimit(items, limit, fn) {
  const queue = [...items];
  const workerCount = Math.min(Math.max(Number(limit) || 1, 1), queue.length);
  if (!workerCount) return [];
  let firstError = null;
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (queue.length) {
        const item = queue.shift();
        try {
          await fn(item);
        } catch (err) {
          if (!firstError) firstError = err;
        }
      }
    })
  );
  if (firstError) throw firstError;
  return [];
}

function scheduleFanAvatarPrefetch(creatorId, client, peers, profiles) {
  const missing = peers.filter((peer) => {
    const url = profiles.get(String(peer.id))?.avatarUrl;
    return !url || !fanAvatarFileExists(url);
  });
  if (!missing.length) return;

  void (async () => {
    const queue = [...missing];
    const workerCount = Math.min(FAN_AVATAR_PREFETCH_CONCURRENCY, queue.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (queue.length) {
          const peer = queue.shift();
          if (!peer) break;
          try {
            await cachePeerAvatar(creatorId, client, peer);
          } catch {
            // best-effort
          }
        }
      })
    );
  })();
}

async function downloadProfilePhoto(client, user, destId) {
  const photo = user?.photo;
  if (!client || !photo || !destId) return null;
  const locations = [photo.big, photo.small, photo].filter(Boolean);
  const tmp = path.join(os.tmpdir(), `tg-avatar-${destId}-${Date.now()}.jpg`);
  try {
    let downloaded = false;
    for (const location of locations) {
      try {
        await client.downloadToFile(tmp, location);
        downloaded = true;
        break;
      } catch {
        // ChatPhoto.big/small or the photo itself may be the valid location
      }
    }
    if (!downloaded) return null;
    const buffer = fs.readFileSync(tmp);
    if (!buffer.length) return null;
    return saveCreatorAvatarFromBuffer(destId, buffer, 'image/jpeg');
  } catch (err) {
    console.warn('[telegram] Profile photo download failed:', err.message || err);
    return null;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function cacheTelegramSelfAvatar(creatorId, client, self) {
  const user = self || client;
  let me = self;
  if (!me && client?.getMe) {
    try {
      me = await client.getMe();
    } catch {
      me = null;
    }
  }
  const avatarUrl = await downloadProfilePhoto(client, me || user, creatorId);
  if (!avatarUrl) return null;
  await pool.query(
    `UPDATE creators SET "avatarUrl" = $2, "avatarSource" = 'telegram', "updatedAt" = NOW()
     WHERE id = $1`,
    [creatorId, avatarUrl]
  );
  return avatarUrl;
}

function sessionPayload(user, storageKey, phone) {
  return {
    platform: 'telegram',
    storageKey,
    providerUserId: user ? String(user.id) : null,
    username: user?.username || null,
    displayName: user?.displayName || user?.firstName || null,
    phone: phone || user?.phoneNumber || null,
    savedAt: new Date().toISOString(),
  };
}

async function destroyClient(client) {
  if (!client) return;
  try {
    await client.destroy();
  } catch {
    try {
      await client.close?.();
    } catch {
      // ignore
    }
  }
}

async function abortPendingLogin(accountId) {
  const pending = pendingLogins.get(accountId);
  if (!pending) return;
  pendingLogins.delete(accountId);
  try {
    pending.abort?.();
  } catch {
    // ignore
  }
  await destroyClient(pending.client);
}

function waitForLoginEvent(pending, timeoutMs = LOGIN_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.notify = null;
      reject(new TelegramWorkerError('Telegram login timed out', 408));
    }, timeoutMs);

    const finish = (result, err) => {
      clearTimeout(timer);
      pending.notify = null;
      if (err) reject(err);
      else resolve(result);
    };

    const prevNotify = pending.notify;
    pending.notify = (event) => {
      prevNotify?.(event);
      if (event?.type === 'waiting_2fa') {
        finish({ status: 'waiting_2fa' });
      } else if (event?.type === 'waiting_code' && pending.lastInvalid) {
        finish({
          status: 'invalid',
          field: pending.lastInvalid,
        });
      }
    };

    pending.startPromise
      .then((user) => finish({ status: 'ready', user }))
      .catch((err) => finish(null, err));
  });
}

async function startPhoneLogin({ accountId, phone, storageKey, wipeStorage }) {
  if (!accountId || !isValidUuid(accountId)) {
    throw new TelegramWorkerError('Invalid account ID');
  }
  const normalizedPhone = String(phone || '').replace(/[^\d+]/g, '');
  if (!normalizedPhone || normalizedPhone.replace(/\D/g, '').length < 8) {
    throw new TelegramWorkerError('Enter a valid phone number with country code');
  }

  await abortPendingLogin(accountId);
  if (wipeStorage) {
    removeStorage(storageKey || accountId);
  }

  const key = storageKey || accountId;
  const client = createClient(key);
  const pending = {
    accountId,
    phone: normalizedPhone,
    storageKey: key,
    client,
    state: 'starting',
    lastInvalid: null,
    resolveCode: null,
    resolvePassword: null,
    notify: null,
    startPromise: null,
  };
  pendingLogins.set(accountId, pending);

  let settleFirst;
  const firstEvent = new Promise((resolve) => {
    settleFirst = resolve;
  });
  pending.notify = (event) => {
    if (event?.type === 'waiting_code' || event?.type === 'waiting_2fa') {
      settleFirst({ from: 'wait', event });
    }
  };

  pending.startPromise = client.start({
    phone: () => pending.phone,
    code: () =>
      new Promise((resolve) => {
        pending.state = 'waiting_code';
        pending.resolveCode = resolve;
        pending.notify?.({ type: 'waiting_code' });
      }),
    password: () =>
      new Promise((resolve) => {
        pending.state = 'waiting_2fa';
        pending.resolvePassword = resolve;
        pending.notify?.({ type: 'waiting_2fa' });
      }),
    invalidCodeCallback: (type) => {
      pending.lastInvalid = type;
      pending.state = type === 'password' ? 'waiting_2fa' : 'waiting_code';
      pending.notify?.({ type: 'waiting_code' });
    },
    codeSentCallback: () => {
      pending.state = 'waiting_code';
      pending.notify?.({ type: 'waiting_code' });
    },
  });
  pending.startPromise.catch(() => {});

  const first = await Promise.race([
    firstEvent,
    pending.startPromise.then((user) => ({ from: 'ready', user })),
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new TelegramWorkerError('Telegram did not send a code in time', 408)),
        LOGIN_TIMEOUT_MS
      )
    ),
  ]).catch((err) => {
    void abortPendingLogin(accountId);
    throw err instanceof TelegramWorkerError
      ? err
      : new TelegramWorkerError(describeError(err), 400);
  });

  if (first.from === 'ready') {
    pendingLogins.delete(accountId);
    await destroyClient(client);
    throw new TelegramWorkerError(
      'This Telegram session is already authorized. Reconnect from Manage Creators.',
      400
    );
  }

  return { status: first.event?.type === 'waiting_2fa' ? 'waiting_2fa' : 'waiting_code' };
}

async function completePhoneLogin({ accountId, code, password }) {
  const pending = pendingLogins.get(accountId);
  if (!pending) {
    throw new TelegramWorkerError(
      'No Telegram login in progress. Send a code first.',
      400
    );
  }

  if (pending.state === 'waiting_2fa') {
    const pwd = String(password || '');
    if (!pwd) {
      throw new TelegramWorkerError('Two-factor password is required');
    }
    const wait = waitForLoginEvent(pending);
    pending.lastInvalid = null;
    pending.resolvePassword?.(pwd);
    let outcome;
    try {
      outcome = await wait;
    } catch (err) {
      throw err instanceof TelegramWorkerError
        ? err
        : new TelegramWorkerError(describeError(err), 400);
    }
    if (outcome.status === 'invalid') {
      throw new TelegramWorkerError('Invalid two-factor password');
    }
    if (outcome.status === 'waiting_2fa') {
      return { status: 'waiting_2fa' };
    }
    return finishPendingReady(pending, outcome.user);
  }

  const submitted = String(code || '').trim();
  if (!submitted) {
    throw new TelegramWorkerError('Telegram code is required');
  }
  if (typeof pending.resolveCode !== 'function') {
    throw new TelegramWorkerError('Telegram is not waiting for a code yet', 409);
  }

  const wait = waitForLoginEvent(pending);
  pending.lastInvalid = null;
  pending.resolveCode(submitted);
  let outcome;
  try {
    outcome = await wait;
  } catch (err) {
    throw err instanceof TelegramWorkerError
      ? err
      : new TelegramWorkerError(describeError(err), 400);
  }

  if (outcome.status === 'invalid') {
    throw new TelegramWorkerError(
      outcome.field === 'password'
        ? 'Invalid two-factor password'
        : 'Invalid or expired Telegram code'
    );
  }
  if (outcome.status === 'waiting_2fa') {
    return { status: 'waiting_2fa' };
  }
  return finishPendingReady(pending, outcome.user);
}

async function finishPendingReady(pending, user) {
  let avatarUrl = null;
  try {
    avatarUrl = await downloadProfilePhoto(
      pending.client,
      user,
      pending.accountId
    );
  } catch (err) {
    console.warn('[telegram] Avatar download failed:', err.message || err);
  }
  pendingLogins.delete(pending.accountId);
  await destroyClient(pending.client);
  return {
    status: 'ready',
    user: serializeUserPreview(user),
    phone: pending.phone,
    storageKey: pending.storageKey,
    encryptedSession: encryptJson(
      sessionPayload(user, pending.storageKey, pending.phone)
    ),
    avatarUrl,
  };
}

async function persistPendingConnect({
  accountId,
  createdBy,
  user,
  phone,
  storageKey,
  encryptedSession,
  avatarUrl,
}) {
  const accountToken = require('./crypto').generateAccountToken();
  const accountTokenHash = require('./crypto').hashToken(accountToken);
  const partitionId = `telegram:${accountId}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const displayName = user?.displayName || user?.firstName || 'Telegram';
  const username = user?.username || null;
  const postLoginUrl = username
    ? `https://t.me/${username}`
    : 'https://t.me/';
  const providerUserId = user?.telegramUserId || null;

  await pool.query('DELETE FROM creator_connect_pending WHERE "accountId" = $1', [
    accountId,
  ]);

  await pool.query(
    `INSERT INTO creator_connect_pending (
       "accountId", "accountTokenHash", "partitionId", platform,
       "displayName", username, "postLoginUrl", "avatarUrl", "encryptedSession",
       "loginEmail", "providerUserId",
       "createdBy", "expiresAt"
     )
     VALUES ($1, $2, $3, 'telegram', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      accountId,
      accountTokenHash,
      partitionId,
      displayName,
      username,
      postLoginUrl,
      avatarUrl || null,
      encryptedSession,
      phone,
      providerUserId,
      createdBy,
      expiresAt,
    ]
  );

  return {
    accountToken,
    accountId,
    partitionId,
    displayName,
    username,
    postLoginUrl,
    avatarUrl: avatarUrl || null,
    providerUserId,
  };
}

async function attachCreatorClient(creatorId) {
  const existing = hotClients.get(creatorId);
  if (existing?.client) return existing.client;

  const result = await pool.query(
    `SELECT id, platform, "encryptedSession", "connectionStatus"
     FROM creators WHERE id = $1 AND platform = 'telegram'`,
    [creatorId]
  );
  if (result.rows.length === 0) {
    throw new TelegramWorkerError('Creator not found', 404);
  }
  return connectHotClient(result.rows[0]);
}

async function connectHotClient(row) {
  const creatorId = row.id;
  await disconnectCreator(creatorId);

  let session = {};
  try {
    if (row.encryptedSession) session = decryptJson(row.encryptedSession) || {};
  } catch {
    session = {};
  }

  const storageKey = session.storageKey || creatorId;
  const client = createClient(storageKey);
  try {
    const self = await client.start();
    subscribeUpdates(creatorId, client);
    hotClients.set(creatorId, { client, self });
    await pool.query(
      `UPDATE creators
       SET "connectionStatus" = 'connected',
           "lastValidatedAt" = NOW(),
           "authRefreshState" = 'active',
           "updatedAt" = NOW()
       WHERE id = $1`,
      [creatorId]
    );
    return client;
  } catch (err) {
    await destroyClient(client);
    await pool.query(
      `UPDATE creators
       SET "connectionStatus" = 'error',
           "authRefreshState" = 'needs_reauth',
           "updatedAt" = NOW()
       WHERE id = $1`,
      [creatorId]
    );
    throw new TelegramWorkerError(describeError(err), 400);
  }
}

async function disconnectCreator(creatorId) {
  const existing = hotClients.get(creatorId);
  if (!existing) return;
  hotClients.delete(creatorId);
  await destroyClient(existing.client);
}

async function onCreatorSaved(creatorId, accountId) {
  try {
    if (accountId && accountId !== creatorId) {
      moveStorage(accountId, creatorId);
      const encryptedSession = encryptJson(
        sessionPayload(null, creatorId, null)
      );
      const current = await pool.query(
        `SELECT "encryptedSession" FROM creators WHERE id = $1`,
        [creatorId]
      );
      let session = {};
      try {
        if (current.rows[0]?.encryptedSession) {
          session = decryptJson(current.rows[0].encryptedSession) || {};
        }
      } catch {
        session = {};
      }
      session.storageKey = creatorId;
      session.savedAt = new Date().toISOString();
      await pool.query(
        `UPDATE creators SET "encryptedSession" = $2, "updatedAt" = NOW() WHERE id = $1`,
        [creatorId, encryptJson(session)]
      );
      void encryptedSession;
    }
    const client = await attachCreatorClient(creatorId);
    const self = hotClients.get(creatorId)?.self || null;
    await cacheTelegramSelfAvatar(creatorId, client, self);
  } catch (err) {
    console.warn('[telegram] Failed to start client after save:', err.message || err);
  }
}

async function applyReconnectReady(creatorId, loginResult) {
  await disconnectCreator(creatorId);
  moveStorage(loginResult.storageKey, creatorId);
  const session = sessionPayload(
    loginResult.user
      ? {
          id: loginResult.user.telegramUserId,
          username: loginResult.user.username,
          displayName: loginResult.user.displayName,
          phoneNumber: loginResult.phone,
        }
      : null,
    creatorId,
    loginResult.phone
  );
  const updated = await pool.query(
    `UPDATE creators
     SET "encryptedSession" = $2,
         username = COALESCE($3, username),
         "displayName" = COALESCE($4, "displayName"),
         "loginEmail" = COALESCE($5, "loginEmail"),
         "providerUserId" = COALESCE($6, "providerUserId"),
         "postLoginUrl" = COALESCE($7, "postLoginUrl"),
         "connectionStatus" = 'connected',
         "authRefreshState" = 'active',
         "lastValidatedAt" = NOW(),
         "updatedAt" = NOW()
     WHERE id = $1
     RETURNING id, "displayName", username, platform, "connectionStatus",
               "postLoginUrl", "avatarUrl", "avatarSource", "staffCount", "accountId",
               "partitionId", "loginEmail", "lastValidatedAt", "authRefreshState",
               "accessTokenExpiresAt", "createdAt", "updatedAt"`,
    [
      creatorId,
      encryptJson(session),
      loginResult.user?.username || null,
      loginResult.user?.displayName || null,
      loginResult.phone || null,
      loginResult.user?.telegramUserId || null,
      loginResult.user?.username
        ? `https://t.me/${loginResult.user.username}`
        : null,
    ]
  );
  const client = await attachCreatorClient(creatorId);
  const self = hotClients.get(creatorId)?.self || null;
  const avatarUrl = await cacheTelegramSelfAvatar(creatorId, client, self);
  if (avatarUrl && updated.rows[0]) {
    updated.rows[0].avatarUrl = avatarUrl;
    updated.rows[0].avatarSource = 'telegram';
  }
  return updated.rows[0];
}

async function getClient(creatorId) {
  const existing = hotClients.get(creatorId);
  if (existing?.client) return existing.client;
  return attachCreatorClient(creatorId);
}

const DIALOG_FLOOD_RETRY_MAX_SECONDS = 20;
const DIALOG_LIST_TTL_MS = 8_000;
const dialogFloodUntil = new Map();
const dialogListInflight = new Map();
/** @type {Map<string, { expiresAt: number, limit: number, dialogs: object[] }>} */
const dialogListCache = new Map();
/** @type {Map<string, number>} */
const dialogListGeneration = new Map();
/** @type {Map<string, Promise<object>>} */
const messageListInflight = new Map();

function dialogListLimit(limit) {
  return Math.min(Math.max(Number(limit) || 80, 1), 200);
}

function invalidateDialogList(creatorId) {
  const key = String(creatorId);
  dialogListCache.delete(key);
  dialogListGeneration.set(key, (dialogListGeneration.get(key) || 0) + 1);
}

function rememberDialogList(creatorId, limit, dialogs, generation) {
  const key = String(creatorId);
  if ((dialogListGeneration.get(key) || 0) !== generation) return;
  dialogListCache.set(key, {
    expiresAt: Date.now() + DIALOG_LIST_TTL_MS,
    limit,
    dialogs,
  });
}

function freshDialogList(creatorId, limit) {
  const key = String(creatorId);
  const entry = dialogListCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    dialogListCache.delete(key);
    return null;
  }
  if (entry.limit !== limit) return null;
  return entry.dialogs.slice();
}

function floodWaitSeconds(err) {
  const fromField = Number(err?.seconds);
  if (Number.isFinite(fromField) && fromField > 0) return Math.ceil(fromField);
  const raw = String(err?.message || '');
  const match = raw.match(/FLOOD_WAIT[_ ]?(\d+)/i);
  if (!match) return 0;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
}

function dialogFloodRemaining(creatorId) {
  const until = dialogFloodUntil.get(creatorId) || 0;
  const remainMs = until - Date.now();
  if (remainMs <= 0) {
    if (until) dialogFloodUntil.delete(creatorId);
    return 0;
  }
  return Math.ceil(remainMs / 1000);
}

function assertDialogsAllowed(creatorId) {
  const remain = dialogFloodRemaining(creatorId);
  if (remain > 0) {
    throw new TelegramWorkerError(`Telegram rate limit. Try again in ${remain}s`, 429);
  }
}

function noteDialogFlood(creatorId, err) {
  const seconds = floodWaitSeconds(err);
  if (!seconds) return 0;
  const until = Date.now() + seconds * 1000;
  const prev = dialogFloodUntil.get(creatorId) || 0;
  if (until > prev) dialogFloodUntil.set(creatorId, until);
  return seconds;
}

function dialogFloodError(seconds) {
  return new TelegramWorkerError(
    seconds
      ? `Telegram rate limit. Try again in ${seconds}s`
      : 'Telegram rate limit. Try again later',
    429
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function throwIfDialogFlood(creatorId, err) {
  const seconds = noteDialogFlood(creatorId, err);
  if (!seconds) throw err;
  throw dialogFloodError(seconds);
}

async function listChannels(creatorId, { limit = 200 } = {}) {
  const dialogs = await listDialogs(creatorId, { limit });
  return dialogs
    .filter((dialog) => dialog.kind === 'channel')
    .map((dialog) => ({
      peerId: String(dialog.peerId),
      kind: 'channel',
      title: dialog.title || dialog.displayName || 'Channel',
      displayName: dialog.displayName || dialog.title || 'Channel',
      username: dialog.username || null,
      avatarUrl: dialog.avatarUrl || null,
      canPost: dialog.canPost !== false,
    }));
}

async function listDialogs(creatorId, { limit = 80 } = {}) {
  const cap = dialogListLimit(limit);
  const cached = freshDialogList(creatorId, cap);
  if (cached) return cached;
  const inflightKey = `${creatorId}:${cap}`;
  const existing = dialogListInflight.get(inflightKey);
  if (existing) return existing;
  const generation = dialogListGeneration.get(String(creatorId)) || 0;
  const work = listDialogsOnce(creatorId, { limit: cap })
    .then((dialogs) => {
      rememberDialogList(creatorId, cap, dialogs, generation);
      return dialogs;
    })
    .finally(() => {
      if (dialogListInflight.get(inflightKey) === work) dialogListInflight.delete(inflightKey);
    });
  dialogListInflight.set(inflightKey, work);
  return work;
}

async function listDialogsOnce(creatorId, { limit = 80 } = {}) {
  try {
    return await collectDialogs(creatorId, limit);
  } catch (err) {
    const seconds = noteDialogFlood(creatorId, err);
    if (!seconds) throw err;
    if (seconds > DIALOG_FLOOD_RETRY_MAX_SECONDS) throw dialogFloodError(seconds);
    const deadline = Date.now() + seconds * 1000;
    await sleep(seconds * 1000);
    if ((dialogFloodUntil.get(creatorId) || 0) <= deadline + 1000) {
      dialogFloodUntil.delete(creatorId);
    }
    try {
      return await collectDialogs(creatorId, limit);
    } catch (retryErr) {
      await throwIfDialogFlood(creatorId, retryErr);
    }
  }
}

async function collectDialogs(creatorId, limit = 80) {
  assertDialogsAllowed(creatorId);
  const client = await getClient(creatorId);
  const dialogs = [];
  const peers = [];
  const cap = Math.min(Math.max(Number(limit) || 80, 1), 200);
  for await (const dialog of client.iterDialogs({ limit: cap })) {
    const peer = dialog.peer;
    if (!isInboxPeer(peer)) continue;
    peers.push(peer);
    const kind = peerKind(peer);
    dialogs.push({
      peerId: String(peer.id),
      kind,
      title: peerTitle(peer),
      unreadCount: Number(dialog.unreadCount) || 0,
      lastMessage: serializeMessage(dialog.lastMessage),
      user: kind === 'dm' ? serializeUserPreview(peer) : null,
      canPost: peerCanPost(peer),
      ...dmCountryFields(peer, kind),
    });
  }
  void mapWithLimit(peers, FANOUT_CONCURRENCY, (peer) => upsertFanProfile(creatorId, peer)).catch(
    (err) => {
      console.warn('[telegram] Fan profile upsert failed:', err.message || err);
    }
  );
  const profiles = await loadProfiles(
    creatorId,
    dialogs.map((d) => d.peerId)
  );
  scheduleFanAvatarPrefetch(creatorId, client, peers, profiles);
  return dialogs.map((dialog) => {
    const profile = profiles.get(dialog.peerId);
    return {
      ...dialog,
      nickname: profile?.nickname || '',
      notes: profile?.notes || '',
      displayName:
        (profile?.nickname && profile.nickname.trim()) ||
        profile?.displayName ||
        dialog.title ||
        dialog.user?.displayName ||
        'Fan',
      username: profile?.username || dialog.user?.username || null,
      avatarUrl: profile?.avatarUrl || null,
    };
  });
}

const ALL_DM_DIALOG_CAP = 10_000;
const PROFILE_UPSERT_BATCH = 20;

function isPeerCacheMiss(err) {
  return (
    err?.name === 'MtPeerNotFoundError' ||
    /not found in local cache/i.test(String(err?.message || ''))
  );
}

async function ensureCachedPeer(client, creatorId, numericId) {
  try {
    return await client.resolvePeer(numericId);
  } catch (err) {
    if (!isPeerCacheMiss(err)) throw err;
  }
  assertDialogsAllowed(creatorId);
  try {
    for await (const dialog of client.iterDialogs({ limit: ALL_DM_DIALOG_CAP })) {
      if (String(dialog.peer?.id) !== String(numericId)) continue;
      try {
        return await client.resolvePeer(numericId);
      } catch (err) {
        if (!isPeerCacheMiss(err)) throw err;
        break;
      }
    }
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    await throwIfDialogFlood(creatorId, err);
  }
  throw new TelegramWorkerError('This chat is no longer available in Telegram', 404);
}

function messageTimeMs(message) {
  const date = message && message.date;
  if (date instanceof Date) {
    const ms = date.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof date === 'number' && Number.isFinite(date)) {
    return date > 1e12 ? date : date * 1000;
  }
  return null;
}

async function listRecentDmPeerIds(creatorId, windowMs) {
  const window = Number(windowMs);
  if (!Number.isFinite(window) || window < 0) {
    throw new TelegramWorkerError('Invalid recent-chat window', 400);
  }
  assertDialogsAllowed(creatorId);
  const client = await getClient(creatorId);
  const cutoff = Date.now() - window;
  const peerIds = [];
  const seen = new Set();
  try {
    for await (const dialog of client.iterDialogs({ limit: ALL_DM_DIALOG_CAP })) {
      const peer = dialog.peer;
      if (!isInboxPeer(peer)) continue;
      if (peerKind(peer) !== 'dm') continue;
      if (isTelegramServicePeer(peer)) continue;
      const peerId = String(peer.id || '').trim();
      if (!peerId || seen.has(peerId)) continue;
      seen.add(peerId);
      const sentAt = messageTimeMs(dialog.lastMessage || dialog.message);
      if (sentAt != null && sentAt >= cutoff) peerIds.push(peerId);
    }
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    await throwIfDialogFlood(creatorId, err);
  }
  return peerIds;
}

async function listAllDmPeers(creatorId) {
  assertDialogsAllowed(creatorId);
  const client = await getClient(creatorId);
  const peers = [];
  const seen = new Set();
  try {
    for await (const dialog of client.iterDialogs({ limit: ALL_DM_DIALOG_CAP })) {
      const peer = dialog.peer;
      if (!isInboxPeer(peer)) continue;
      if (peerKind(peer) !== 'dm') continue;
      if (isTelegramServicePeer(peer)) continue;
      const peerId = String(peer.id || '').trim();
      if (!peerId || seen.has(peerId)) continue;
      seen.add(peerId);
      peers.push(peer);
    }
  } catch (err) {
    await throwIfDialogFlood(creatorId, err);
  }
  for (let index = 0; index < peers.length; index += PROFILE_UPSERT_BATCH) {
    const batch = peers.slice(index, index + PROFILE_UPSERT_BATCH);
    await mapWithLimit(batch, FANOUT_CONCURRENCY, (peer) => upsertFanProfile(creatorId, peer));
  }
  return peers.map((peer) => ({
    peerId: String(peer.id),
    peer,
  }));
}

async function outgoingReadCursor(client, numericId) {
  try {
    const dialogs = await client.getPeerDialogs(numericId);
    const dialog = Array.isArray(dialogs) ? dialogs[0] : null;
    const value = Number(dialog && dialog.lastReadOutgoing);
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
  } catch (err) {
    console.warn('[telegram] getPeerDialogs failed:', err.message || err);
    return null;
  }
}

async function markPeerRead(client, peerId, { creatorId, force = false } = {}) {
  const key = `${creatorId || ''}:${peerId}`;
  if (!force) {
    const prev = lastReadAt.get(key) || 0;
    if (Date.now() - prev < READ_COOLDOWN_MS) return;
  }
  try {
    await client.readHistory(peerId, { clearMentions: true });
    lastReadAt.set(key, Date.now());
  } catch (err) {
    console.warn('[telegram] readHistory failed:', err.message || err);
  }
}

function messageListInflightKey(creatorId, peerId, options) {
  const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 100);
  const offsetId = options.offsetId ?? '';
  const offsetDate = options.offsetDate ?? '';
  const markRead = options.markRead === false ? '0' : '1';
  return `${creatorId}:${peerId}:${limit}:${offsetId}:${offsetDate}:${markRead}`;
}

async function listMessages(creatorId, peerId, options = {}) {
  const key = messageListInflightKey(creatorId, peerId, options);
  const existing = messageListInflight.get(key);
  if (existing) return existing;
  const work = listMessagesOnce(creatorId, peerId, options).finally(() => {
    if (messageListInflight.get(key) === work) messageListInflight.delete(key);
  });
  messageListInflight.set(key, work);
  return work;
}

async function getHistoryForPeer(client, creatorId, numericId, params) {
  try {
    return { history: await client.getHistory(numericId, params), recovered: false };
  } catch (err) {
    if (!isPeerCacheMiss(err)) throw err;
  }
  await ensureCachedPeer(client, creatorId, numericId);
  return { history: await client.getHistory(numericId, params), recovered: true };
}

async function listMessagesOnce(
  creatorId,
  peerId,
  { limit = 50, offsetId, offsetDate, markRead = true } = {}
) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  const clamped = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const numericOffsetId = Number(offsetId);
  const hasOffset = Number.isFinite(numericOffsetId) && numericOffsetId > 0;
  const numericOffsetDate = Number(offsetDate);
  let readCursorPromise = hasOffset
    ? Promise.resolve(null)
    : outgoingReadCursor(client, numericId);
  const selfPromise = (async () => {
    try {
      if (typeof client.getMe !== 'function') return null;
      const me = await client.getMe();
      return me?.id != null ? String(me.id) : null;
    } catch {
      return null;
    }
  })();
  const profilesPromise = loadProfiles(creatorId, [String(numericId)]).catch((err) => {
    console.warn('[telegram] Fan profile load failed:', err.message || err);
    return new Map();
  });
  const historyParams = {
    limit: clamped,
    ...(hasOffset
      ? {
          offset: {
            id: numericOffsetId,
            date: Number.isFinite(numericOffsetDate) ? numericOffsetDate : 0,
          },
        }
      : {}),
  };
  const loaded = await getHistoryForPeer(client, creatorId, numericId, historyParams);
  if (loaded.recovered && !hasOffset) {
    readCursorPromise = outgoingReadCursor(client, numericId);
  }
  const history = loaded.history;
  const nextRaw = history.next || null;
  const messages = [...history]
    .map(serializeMessage)
    .filter(Boolean)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const next =
    nextRaw && nextRaw.id != null
      ? { id: String(nextRaw.id), date: Number(nextRaw.date) || 0 }
      : null;
  const hasMore = Boolean(next) && messages.length >= clamped;
  let peer = null;
  if (!hasOffset) {
    try {
      const users = await client.getUsers(numericId);
      if (users[0] && users[0].type === 'user') peer = users[0];
    } catch {
      peer = null;
    }
  }
  if (!peer) {
    try {
      peer = await client.getChat(numericId);
    } catch {
      peer = null;
    }
  }
  if (peer && !hasOffset) {
    void upsertFanProfile(creatorId, peer).catch((err) => {
      console.warn('[telegram] Fan profile upsert failed:', err.message || err);
    });
    void cachePeerAvatar(creatorId, client, peer).catch(() => undefined);
  }
  if (!hasOffset && markRead !== false) {
    void markPeerRead(client, numericId, { creatorId });
  }
  const profiles = await profilesPromise;
  const profile = profiles.get(String(numericId));
  const kind = peerKind(peer);
  const withSenders =
    kind === 'group' ? await attachStoredSenderAvatars(creatorId, messages) : messages;
  if (kind === 'group') {
    scheduleMissingSenderAvatars(creatorId, client, messages);
  }
  scheduleChatThumbPrewarm(creatorId, String(numericId), withSenders);
  const readOutboxMaxId = await readCursorPromise;
  const selfId = await selfPromise;
  return {
    peerId: String(numericId),
    ...(selfId ? { selfId } : {}),
    kind,
    canPost: peerCanPost(peer),
    messageable: peerCanBeMessaged(peer),
    ...(readOutboxMaxId != null ? { readOutboxMaxId } : {}),
    fan: {
      telegramUserId: String(numericId),
      kind,
      displayName:
        (profile?.nickname && profile.nickname.trim()) ||
        profile?.displayName ||
        peerTitle(peer),
      nickname: profile?.nickname || '',
      notes: profile?.notes || '',
      username: profile?.username || peer?.username || null,
      avatarUrl: profile?.avatarUrl || null,
      ...dmCountryFields(peer, kind),
    },
    messages: withSenders,
    next,
    hasMore,
  };
}

function searchNextOffset(result) {
  const rawNext = result && typeof result === 'object' ? result.next : null;
  if (typeof rawNext === 'number' && Number.isFinite(rawNext) && rawNext > 0) {
    return rawNext;
  }
  if (rawNext && typeof rawNext === 'object' && rawNext.id != null) {
    const id = Number(rawNext.id);
    if (Number.isFinite(id) && id > 0) return id;
  }
  return null;
}

async function searchMessagesInChat(
  creatorId,
  peerId,
  { query, limit = 30, offset } = {}
) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  await ensureCachedPeer(client, creatorId, numericId);
  const trimmed = String(query || '').trim();
  if (!trimmed) {
    throw new TelegramWorkerError('Search query is required', 400);
  }
  const clamped = Math.min(Math.max(Number(limit) || 30, 1), 50);
  const numericOffset = Number(offset);
  const result = await client.searchMessages({
    chatId: numericId,
    query: trimmed,
    limit: clamped,
    ...(Number.isFinite(numericOffset) && numericOffset > 0
      ? { offset: numericOffset }
      : {}),
  });
  const messages = [...result]
    .map(serializeMessage)
    .filter(Boolean)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const nextOffset = searchNextOffset(result);
  let peer = null;
  try {
    peer = await client.getChat(numericId);
  } catch {
    peer = null;
  }
  const kind = peerKind(peer);
  const withSenders =
    kind === 'group'
      ? await attachSenderAvatars(creatorId, client, messages)
      : messages;
  scheduleChatThumbPrewarm(creatorId, String(numericId), withSenders);
  return {
    peerId: String(numericId),
    kind,
    messages: withSenders,
    nextOffset,
    hasMore: Boolean(nextOffset) && messages.length > 0,
  };
}

function isListedChatMember(member) {
  const status = member?.status;
  if (status === 'creator' || status === 'admin' || status === 'member') return true;
  if (status === 'restricted') return Boolean(member.isMember);
  return false;
}

function serializeChatMember(member) {
  const user = member?.user;
  if (!user) return null;
  const status = member.status;
  return {
    telegramUserId: String(user.id),
    displayName: user.displayName || user.firstName || 'Fan',
    username: user.username || null,
    isBot: Boolean(user.isBot),
    isSelf: Boolean(user.isSelf),
    status:
      status === 'creator' || status === 'admin' || status === 'member'
        ? status
        : 'member',
    title: member.title || null,
    avatarUrl: null,
  };
}

async function listChatMembers(creatorId, peerId) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }

  let peer = null;
  try {
    peer = await client.getChat(numericId);
  } catch {
    peer = null;
  }
  if (!peer || peerKind(peer) !== 'group') {
    throw new TelegramWorkerError('Not a group chat');
  }

  let fetched = [];
  try {
    fetched = await client.getChatMembers(numericId, {
      type: 'recent',
      limit: 200,
    });
  } catch (err) {
    throw new TelegramWorkerError(
      err?.message ? String(err.message).slice(0, 240) : 'Failed to list group members'
    );
  }

  const rawList = Array.isArray(fetched) ? fetched : fetched ? [fetched] : [];
  const listed = rawList.filter(isListedChatMember);
  const members = listed.map(serializeChatMember).filter(Boolean);
  const users = listed.map((member) => member.user).filter(Boolean);

  let memberCount = Number(fetched?.total);
  if (!Number.isFinite(memberCount) || memberCount <= 0) {
    try {
      const full = await client.getFullChat(numericId);
      memberCount = Number(full?.membersCount);
    } catch {
      memberCount = NaN;
    }
  }
  if (!Number.isFinite(memberCount) || memberCount <= 0) {
    memberCount = members.length;
  }
  await mapWithLimit(users, FANOUT_CONCURRENCY, (user) => upsertFanProfile(creatorId, user));
  const profiles = await loadProfiles(
    creatorId,
    members.map((m) => m.telegramUserId)
  );
  scheduleFanAvatarPrefetch(creatorId, client, users, profiles);

  return {
    peerId: String(numericId),
    memberCount,
    members: members.map((member) => ({
      ...member,
      avatarUrl: profiles.get(member.telegramUserId)?.avatarUrl || null,
    })),
  };
}

function senderIdsFromMessages(messages) {
  return [
    ...new Set(
      (Array.isArray(messages) ? messages : [])
        .filter((msg) => !msg.isOutgoing && msg.senderId)
        .map((msg) => msg.senderId)
    ),
  ];
}

async function attachStoredSenderAvatars(creatorId, messages) {
  const senderIds = senderIdsFromMessages(messages);
  if (!senderIds.length) return messages;
  const senderProfiles = await loadProfiles(creatorId, senderIds);
  return messages.map((msg) => {
    if (msg.isOutgoing || !msg.senderId) return msg;
    return {
      ...msg,
      senderAvatarUrl: senderProfiles.get(msg.senderId)?.avatarUrl || null,
    };
  });
}

function scheduleMissingSenderAvatars(creatorId, client, messages) {
  const senderIds = senderIdsFromMessages(messages);
  if (!senderIds.length) return;
  void refreshMissingSenderAvatars(creatorId, client, senderIds).catch((err) => {
    console.warn('[telegram] Sender avatar refresh failed:', err.message || err);
  });
}

async function refreshMissingSenderAvatars(creatorId, client, senderIds) {
  const profiles = await loadProfiles(creatorId, senderIds);
  const missing = senderIds.filter((id) => {
    const profile = profiles.get(id);
    return !profile?.avatarUrl || !fanAvatarFileExists(profile.avatarUrl);
  });
  if (!missing.length) return;
  const numericIds = missing.map((id) => Number(id)).filter((id) => Number.isFinite(id));
  let users = [];
  try {
    users = numericIds.length ? await client.getUsers(numericIds) : [];
  } catch {
    users = [];
  }
  const userList = Array.isArray(users) ? users : users ? [users] : [];
  await mapWithLimit(userList, FANOUT_CONCURRENCY, async (user) => {
    if (!user) return;
    try {
      await upsertFanProfile(creatorId, user);
      await cachePeerAvatar(creatorId, client, user);
    } catch {
      // best-effort
    }
  });
}

async function attachSenderAvatars(creatorId, client, messages) {
  const senderIds = senderIdsFromMessages(messages);
  if (!senderIds.length) return messages;

  const numericIds = senderIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id));
  let users = [];
  try {
    users = numericIds.length ? await client.getUsers(numericIds) : [];
  } catch {
    users = [];
  }
  const userList = Array.isArray(users) ? users : users ? [users] : [];
  await mapWithLimit(userList, FANOUT_CONCURRENCY, async (user) => {
    if (!user) return;
    try {
      await upsertFanProfile(creatorId, user);
      await cachePeerAvatar(creatorId, client, user);
    } catch {
      // best-effort
    }
  });
  return attachStoredSenderAvatars(creatorId, messages);
}

async function sendText(creatorId, peerId, text, { replyToMessageId } = {}) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  await ensureCachedPeer(client, creatorId, numericId);
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    throw new TelegramWorkerError('Message text is required');
  }
  const sent = await client.sendText(numericId, trimmed, sendReplyParams(replyToMessageId));
  await markPeerRead(client, numericId, { creatorId, force: true });
  return serializeMessage(sent);
}

async function sendTypingAction(creatorId, peerId, active = true) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  try {
    if (active) {
      await client.sendTyping(numericId, 'typing');
    } else {
      await client.setTyping({ peerId: numericId, status: 'cancel' });
    }
  } catch {
    // Typing is best-effort
  }
}

async function fetchSavedMessages(client, messageIds) {
  const numericIds = messageIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id));
  if (!numericIds.length) return [];
  const fetched = await client.getMessages('me', numericIds);
  const list = asMessageList(fetched);
  const byId = new Map(list.map((msg) => [Number(msg.id), msg]));
  return numericIds.map((id) => byId.get(id) || null);
}

function guessUploadAudioMime(mime, fileName) {
  if (mime && mime.startsWith('audio/')) return mime;
  const name = String(fileName || '').toLowerCase();
  if (name.endsWith('.mp3')) return 'audio/mpeg';
  if (name.endsWith('.m4a') || name.endsWith('.aac')) return 'audio/mp4';
  if (name.endsWith('.wav')) return 'audio/wav';
  if (name.endsWith('.webm')) return 'audio/webm';
  return 'audio/ogg';
}

async function prepareOutboundVideo(item, dir) {
  try {
    return await prepareTelegramVideo(item.filePath, dir, { fileName: item.fileName });
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    if (err instanceof TelegramVideoError) {
      throw new TelegramWorkerError(err.message, err.status || 400);
    }
    throw new TelegramWorkerError(err.message || 'Video could not be prepared', 400);
  }
}

async function buildUploadedVideoMedia(client, prepared) {
  const uploaded = await client.uploadFile({
    file: prepared.filePath,
    fileName: prepared.fileName,
    fileMime: 'video/mp4',
  });
  const thumb = await client.uploadFile({
    file: prepared.thumbPath,
    fileName: 'thumb.jpg',
    fileMime: 'image/jpeg',
  });
  return {
    _: 'inputMediaUploadedDocument',
    nosoundVideo: !prepared.hasAudio,
    file: uploaded.inputFile,
    thumb: thumb.inputFile,
    mimeType: 'video/mp4',
    attributes: [
      { _: 'documentAttributeFilename', fileName: prepared.fileName },
      {
        _: 'documentAttributeVideo',
        duration: prepared.duration,
        w: prepared.width,
        h: prepared.height,
        supportsStreaming: true,
      },
    ],
  };
}

async function sendPreparedTelegramVideo(client, peerId, prepared, { caption, replyParams } = {}) {
  const media = await buildUploadedVideoMedia(client, prepared);
  return client.sendMedia(peerId, media, {
    ...(caption ? { caption } : {}),
    ...(replyParams || {}),
  });
}

async function uploadVideoForAlbum(client, peerId, prepared, caption) {
  const media = await buildUploadedVideoMedia(client, prepared);
  const peer = await client.resolvePeer(peerId);
  const res = await client.call({
    _: 'messages.uploadMedia',
    peer,
    media,
  });
  const doc = res?.document;
  if (!doc || doc._ !== 'document') {
    throw new TelegramWorkerError('Telegram did not accept the video', 502);
  }
  return {
    _: 'inputMediaDocument',
    id: {
      _: 'inputDocument',
      id: doc.id,
      accessHash: doc.accessHash,
      fileReference: doc.fileReference,
    },
    ...(caption ? { caption } : {}),
  };
}

async function uploadVaultMedia(creatorId, { filePath, mimeType, fileName, thumbPath }) {
  const client = await getClient(creatorId);
  const abs = path.resolve(String(filePath || ''));
  if (!abs || !fs.existsSync(abs)) {
    throw new TelegramWorkerError('Upload file is missing', 400);
  }
  const mime = String(mimeType || '').toLowerCase();
  const name = String(fileName || path.basename(abs) || '');
  const isVideo = mime.startsWith('video/');
  const isPhoto = mime.startsWith('image/');
  const isAudio =
    mime.startsWith('audio/') ||
    (!isVideo && !isPhoto && AUDIO_FILE_RE.test(name));
  if (!isVideo && !isPhoto && !isAudio) {
    throw new TelegramWorkerError('Only photos, videos, and audio can be added to the vault');
  }
  const thumbAbs = thumbPath ? path.resolve(String(thumbPath)) : '';
  let localThumb = thumbAbs;
  let photoDir = '';
  try {
    let sendPath = abs;
    let sendName = fileName || path.basename(abs);
    let sendMime = isAudio ? guessUploadAudioMime(mime, name) : mime || undefined;
    let sent;
    if (isVideo) {
      photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domx-vault-video-'));
      const prepared = await prepareOutboundVideo(
        { filePath: abs, fileName: sendName },
        photoDir
      );
      if (!localThumb) localThumb = prepared.thumbPath;
      sent = await sendPreparedTelegramVideo(client, 'me', prepared, {});
    } else {
      if (isPhoto) {
        photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domx-vault-photo-'));
        const prepared = await prepareTelegramPhoto(abs, photoDir);
        sendPath = prepared.filePath;
        if (prepared.rewritten) {
          sendName = telegramJpegName(sendName);
          sendMime = 'image/jpeg';
        }
      }
      sent = await client.sendMedia('me', {
        type: isAudio ? 'voice' : 'photo',
        // mtcute treats a bare string as a File ID; local paths need the file: prefix.
        file: `file:${sendPath}`,
        fileName: sendName,
        fileMime: sendMime,
      });
    }
    const fields = extractVaultFields(sent);
    if (!fields) {
      throw new TelegramWorkerError('Telegram did not return vault media', 502);
    }
    if (isAudio) {
      return fields;
    }
    let wroteThumb = false;
    try {
      if (localThumb && fs.existsSync(localThumb)) {
        wroteThumb = await writePhotoThumbFromFile(
          creatorId,
          fields.savedMessageId,
          localThumb
        );
      }
      if (!wroteThumb && isPhoto) {
        wroteThumb = await writePhotoThumbFromFile(
          creatorId,
          fields.savedMessageId,
          abs
        );
      }
      if (!wroteThumb) {
        wroteThumb = await writeVaultThumbFromMedia(
          creatorId,
          client,
          fields.savedMessageId,
          sent.media
        );
      }
      if (!wroteThumb) {
        const fetched = await fetchSavedMessages(client, [fields.savedMessageId]);
        wroteThumb = await writeVaultThumbFromMedia(
          creatorId,
          client,
          fields.savedMessageId,
          fetched[0]?.media
        );
      }
    } catch (err) {
      console.warn('[telegram] Vault thumb write failed:', err.message || err);
    }
    if (!wroteThumb) {
      void prewarmVaultThumb(creatorId, fields.savedMessageId);
    }
    return fields;
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    throw new TelegramWorkerError(describeError(err), 400);
  } finally {
    if (photoDir) fs.rmSync(photoDir, { recursive: true, force: true });
  }
}

async function materializeVaultSendItem(item, dir) {
  if (!item?.storageKey) {
    throw new TelegramWorkerError('Vault item has not been migrated to storage', 409);
  }
  const ext = path.extname(String(item.fileName || '')) || '';
  const filePath = path.join(dir, `${item.id || Date.now()}${ext}`);
  await downloadVaultObjectToFile(item.storageKey, filePath);
  let thumbPath = '';
  if (item.thumbKey) {
    thumbPath = path.join(dir, `${item.id || 'item'}-thumb.jpg`);
    try {
      await downloadVaultObjectToFile(item.thumbKey, thumbPath);
      if (!cachedJpegReady(thumbPath)) thumbPath = '';
    } catch (err) {
      console.warn('[telegram] Vault thumb download failed:', err.message || err);
      thumbPath = '';
    }
  }
  return {
    id: item.id,
    kind: item.kind,
    fileName: item.fileName || null,
    mimeType: item.mimeType || null,
    filePath,
    thumbPath,
  };
}

async function sendVaultToPeer(creatorId, peerId, { items, caption, replyToMessageId } = {}) {
  const client = await getClient(creatorId);
  const numericPeer = Number(peerId);
  if (!Number.isFinite(numericPeer)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  await ensureCachedPeer(client, creatorId, numericPeer);
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) {
    throw new TelegramWorkerError('vaultIds are required');
  }
  if (list.some((item) => !item.storageKey)) {
    throw new TelegramWorkerError('Vault item has not been migrated to storage', 409);
  }
  const captionText = typeof caption === 'string' ? caption.trim() : '';
  const sentMessages = [];
  let captionUsed = false;
  let replyUsed = false;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domx-vault-send-'));

  const takeCaption = () => {
    if (captionUsed || !captionText) return '';
    captionUsed = true;
    return captionText;
  };

  const takeReplyParams = () => {
    if (replyUsed) return undefined;
    const params = sendReplyParams(replyToMessageId);
    if (params) replyUsed = true;
    return params;
  };

  const pushSent = (sent, thumbPath) => {
    const serialized = serializeMessage(sent);
    if (!serialized) return;
    if (thumbPath) {
      copyThumbFileToChat(creatorId, thumbPath, numericPeer, serialized.id);
    }
    sentMessages.push(serialized);
  };

  const sendOne = async (item) => {
    const nextCaption = takeCaption();
    const replyParams = takeReplyParams();
    if (item.kind === 'video') {
      const prepared = await prepareOutboundVideo(item, dir);
      const sent = await sendPreparedTelegramVideo(client, numericPeer, prepared, {
        caption: nextCaption,
        replyParams,
      });
      pushSent(sent, prepared.thumbPath);
      return;
    }
    const file = await telegramOutboundFile(item, dir);
    const sent = await client.sendMedia(numericPeer, {
      type: vaultSendType(item),
      file: `file:${file.filePath}`,
      fileName: file.fileName,
      fileMime: file.fileMime,
      caption: nextCaption || undefined,
      ...(replyParams || {}),
    });
    pushSent(sent, item.thumbPath);
  };

  const sendAlbum = async (chunk) => {
    if (chunk.length === 1) {
      await sendOne(chunk[0]);
      return;
    }
    const medias = [];
    const thumbs = [];
    for (let i = 0; i < chunk.length; i += 1) {
      const item = chunk[i];
      if (item.kind !== 'photo' && item.kind !== 'video') {
        throw new TelegramWorkerError('Vault item is not a photo or video', 400);
      }
      const useCaption = i === 0 ? takeCaption() : '';
      if (item.kind === 'video') {
        const prepared = await prepareOutboundVideo(item, dir);
        medias.push(
          await uploadVideoForAlbum(client, numericPeer, prepared, useCaption)
        );
        thumbs.push(prepared.thumbPath);
        continue;
      }
      const file = await telegramOutboundFile(item, dir);
      medias.push({
        type: item.kind,
        file: `file:${file.filePath}`,
        fileName: file.fileName,
        fileMime: file.fileMime,
        ...(useCaption ? { caption: useCaption } : {}),
      });
      thumbs.push(item.thumbPath);
    }
    const sent = await client.sendMediaGroup(numericPeer, medias, takeReplyParams());
    const sentList = asMessageList(sent);
    for (let i = 0; i < sentList.length; i += 1) {
      pushSent(sentList[i], thumbs[i]);
    }
  };

  try {
    const ready = [];
    for (const item of list) {
      ready.push(await materializeVaultSendItem(item, dir));
    }
    if (ready.length === 1) {
      await sendOne(ready[0]);
      await markPeerRead(client, numericPeer, { creatorId, force: true });
      return sentMessages;
    }

    let album = [];
    const flushAlbum = async () => {
      if (!album.length) return;
      await sendAlbum(album);
      album = [];
    };

    for (const item of ready) {
      if (item.kind === 'voice') {
        await flushAlbum();
        await sendOne(item);
        continue;
      }
      if (item.kind !== 'photo' && item.kind !== 'video') {
        throw new TelegramWorkerError(
          'Vault item is not a photo, video, or voice note',
          400
        );
      }
      album.push(item);
      if (album.length >= VAULT_ALBUM_MAX) {
        await flushAlbum();
      }
    }
    await flushAlbum();
    await markPeerRead(client, numericPeer, { creatorId, force: true });
    return sentMessages;
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    if (err?.name === 'B2StorageError' || err?.name === 'TelegramVideoError') throw err;
    throw new TelegramWorkerError(describeError(err), 400);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function deleteClientMessages(client, chatId, ids, foundMessages = []) {
  const idList = (ids || []).map((id) => Number(id)).filter(Number.isFinite);
  if (idList.length === 0) return;

  if (typeof client.deleteMessagesById === 'function') {
    await client.deleteMessagesById(chatId, idList, { revoke: true });
    return;
  }

  if (typeof client.deleteMessages === 'function') {
    let msgs = (foundMessages || []).filter(Boolean);
    if (msgs.length === 0) {
      const fetched = await client.getMessages(chatId, idList);
      msgs = asMessageList(fetched);
    }
    if (msgs.length === 0) {
      throw new TelegramWorkerError('Message not found', 404);
    }
    await client.deleteMessages(msgs, { revoke: true });
    return;
  }

  throw new TelegramWorkerError('Telegram delete is not available', 500);
}

async function deleteSavedVaultMessage(creatorId, savedMessageId) {
  const client = await getClient(creatorId);
  const msgId = Number(savedMessageId);
  if (!Number.isFinite(msgId)) {
    throw new TelegramWorkerError('Invalid vault message id');
  }
  try {
    await deleteClientMessages(client, 'me', [msgId]);
  } catch (err) {
    throw new TelegramWorkerError(describeError(err), 400);
  }
}

function telegramPhotoFits(meta, byteLength) {
  if (!meta || meta.format !== 'jpeg' || meta.isProgressive) return false;
  if (String(meta.space || '').toLowerCase() === 'cmyk') return false;
  const width = Number(meta.width) || 0;
  const height = Number(meta.height) || 0;
  if (width < 1 || height < 1) return false;
  if (width + height > TELEGRAM_PHOTO_MAX_SUM) return false;
  if (Math.max(width, height) / Math.min(width, height) > TELEGRAM_PHOTO_MAX_RATIO) return false;
  if (byteLength > TELEGRAM_PHOTO_MAX_BYTES) return false;
  return true;
}

function orientedPhotoSize(meta) {
  const width = Math.max(1, Number(meta.width) || 1);
  const height = Math.max(1, Number(meta.height) || 1);
  const orientation = Number(meta.orientation) || 1;
  if (orientation >= 5 && orientation <= 8) return { width: height, height: width };
  return { width, height };
}

function fitTelegramSum(width, height) {
  if (width + height <= TELEGRAM_PHOTO_MAX_SUM) return { width, height };
  const scale = TELEGRAM_PHOTO_MAX_SUM / (width + height);
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

function telegramPhotoCanvas(width, height) {
  const fitted = fitTelegramSum(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  let contentW = fitted.width;
  let contentH = fitted.height;
  let canvasW = contentW;
  let canvasH = contentH;
  const longSide = Math.max(contentW, contentH);
  const shortSide = Math.min(contentW, contentH);
  if (longSide / shortSide > TELEGRAM_PHOTO_MAX_RATIO) {
    const neededShort = Math.ceil(longSide / TELEGRAM_PHOTO_MAX_RATIO);
    if (contentW >= contentH) canvasH = neededShort;
    else canvasW = neededShort;
  }
  if (canvasW + canvasH > TELEGRAM_PHOTO_MAX_SUM) {
    const scaled = fitTelegramSum(canvasW, canvasH);
    const contentScale = TELEGRAM_PHOTO_MAX_SUM / (canvasW + canvasH);
    contentW = Math.max(1, Math.floor(contentW * contentScale));
    contentH = Math.max(1, Math.floor(contentH * contentScale));
    canvasW = scaled.width;
    canvasH = scaled.height;
  }
  const canvasLong = Math.max(canvasW, canvasH);
  const canvasShort = Math.min(canvasW, canvasH);
  if (canvasLong / canvasShort > TELEGRAM_PHOTO_MAX_RATIO) {
    const maxLong = Math.max(1, Math.floor(canvasShort * TELEGRAM_PHOTO_MAX_RATIO));
    if (canvasW >= canvasH) canvasW = maxLong;
    else canvasH = maxLong;
  }
  contentW = Math.min(contentW, canvasW);
  contentH = Math.min(contentH, canvasH);
  const extraW = Math.max(0, canvasW - contentW);
  const extraH = Math.max(0, canvasH - contentH);
  return {
    width: contentW,
    height: contentH,
    padLeft: Math.floor(extraW / 2),
    padRight: extraW - Math.floor(extraW / 2),
    padTop: Math.floor(extraH / 2),
    padBottom: extraH - Math.floor(extraH / 2),
  };
}

function telegramJpegName(name) {
  const base = path.basename(String(name || 'photo'), path.extname(String(name || '')));
  return `${base || 'photo'}.jpg`;
}

async function writeTelegramJpeg(filePath, dest, layout, quality) {
  let pipeline = sharp(filePath, { failOn: 'none' })
    .rotate()
    .toColourspace('srgb')
    .resize(layout.width, layout.height, { fit: 'fill' });
  if (layout.padTop || layout.padBottom || layout.padLeft || layout.padRight) {
    pipeline = pipeline.extend({
      top: layout.padTop,
      bottom: layout.padBottom,
      left: layout.padLeft,
      right: layout.padRight,
      background: { r: 0, g: 0, b: 0 },
    });
  }
  await pipeline.jpeg({ quality, progressive: false }).toFile(dest);
}

async function prepareTelegramPhoto(filePath, dir) {
  const abs = path.resolve(String(filePath || ''));
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).size) {
    throw new TelegramWorkerError('Upload file is missing', 400);
  }
  const bytes = fs.statSync(abs).size;
  let meta;
  try {
    meta = await sharp(abs, { failOn: 'none' }).metadata();
  } catch {
    throw new TelegramWorkerError('Photo could not be read', 400);
  }
  if (telegramPhotoFits(meta, bytes)) {
    return { filePath: abs, rewritten: false };
  }
  if (!meta.width || !meta.height) {
    throw new TelegramWorkerError('Photo could not be read', 400);
  }
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `tg-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`);
  const oriented = orientedPhotoSize(meta);
  let scale = 1;
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const layout = telegramPhotoCanvas(
        Math.max(1, Math.floor(oriented.width * scale)),
        Math.max(1, Math.floor(oriented.height * scale))
      );
      for (const quality of TELEGRAM_PHOTO_QUALITIES) {
        await writeTelegramJpeg(abs, dest, layout, quality);
        const written = fs.statSync(dest).size;
        if (written > TELEGRAM_PHOTO_MAX_BYTES || !fileLooksLikeJpeg(dest)) continue;
        const out = await sharp(dest, { failOn: 'none' }).metadata();
        const width = Number(out.width) || 0;
        const height = Number(out.height) || 0;
        const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height));
        if (
          out.format === 'jpeg' &&
          !out.isProgressive &&
          String(out.space || '').toLowerCase() !== 'cmyk' &&
          width + height <= TELEGRAM_PHOTO_MAX_SUM &&
          ratio <= TELEGRAM_PHOTO_MAX_RATIO
        ) {
          return { filePath: dest, rewritten: true };
        }
      }
      scale *= 0.7;
    }
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    throw new TelegramWorkerError('Photo could not be read', 400);
  }
  throw new TelegramWorkerError('Photo is too large to send', 400);
}

async function telegramOutboundFile(item, dir) {
  const originalName = item.fileName || path.basename(item.filePath);
  if (vaultSendType(item) !== 'photo') {
    return {
      filePath: item.filePath,
      fileName: originalName,
      fileMime: vaultSendMime(item),
    };
  }
  const prepared = await prepareTelegramPhoto(item.filePath, dir);
  return {
    filePath: prepared.filePath,
    fileName: prepared.rewritten ? telegramJpegName(originalName) : originalName,
    fileMime: prepared.rewritten ? 'image/jpeg' : vaultSendMime(item),
  };
}

async function writePhotoThumbFromFile(creatorId, savedMessageId, filePath) {
  const dest = vaultThumbAbs(creatorId, savedMessageId);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${Date.now()}.tmp`;
  try {
    await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize(320, 320, { fit: 'cover' })
      .jpeg({ quality: 80 })
      .toFile(tmp);
    if (!fs.existsSync(tmp) || !fs.statSync(tmp).size || !fileLooksLikeJpeg(tmp)) {
      return false;
    }
    fs.copyFileSync(tmp, dest);
    return true;
  } catch (err) {
    console.warn('[telegram] Local vault thumb failed:', err.message || err);
    return false;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function ensureJpegThumb(filePath) {
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).size) {
    return false;
  }
  if (fileLooksLikeJpeg(filePath)) return true;
  const tmp = `${filePath}.${Date.now()}.jpg`;
  try {
    await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize(320, 320, { fit: 'cover' })
      .jpeg({ quality: 80 })
      .toFile(tmp);
    if (!fs.existsSync(tmp) || !fs.statSync(tmp).size || !fileLooksLikeJpeg(tmp)) {
      return false;
    }
    fs.copyFileSync(tmp, filePath);
    return true;
  } catch (err) {
    console.warn('[telegram] Thumb convert failed:', err.message || err);
    return false;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function writeVaultThumbFromMedia(creatorId, client, savedMessageId, media) {
  const location = pickMediaThumb(media);
  if (!location) return false;
  const dest = vaultThumbAbs(creatorId, savedMessageId);
  const saved = await downloadLocationToFile(client, location, dest);
  if (!saved) return false;
  return ensureJpegThumb(dest);
}

async function writeChatThumbFromFile(srcPath, destPath) {
  if (!srcPath || !destPath) return false;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmp = `${destPath}.${Date.now()}.tmp`;
  try {
    await sharp(srcPath, { failOn: 'none' })
      .rotate()
      .resize(320, 320, { fit: 'cover' })
      .jpeg({ quality: 80 })
      .toFile(tmp);
    if (!fs.existsSync(tmp) || !fs.statSync(tmp).size || !fileLooksLikeJpeg(tmp)) {
      return false;
    }
    fs.copyFileSync(tmp, destPath);
    return true;
  } catch (err) {
    console.warn('[telegram] Self-destruct thumb failed:', err.message || err);
    return false;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function downloadSelfDestructMedia({
  client,
  location,
  destPath,
  thumbPath,
  mimeType,
  kind,
  cacheKey,
  acquireSlot = true,
}) {
  const work = (async () => {
    if (acquireSlot) await acquireMediaDownloadSlot();
    try {
      if (!cachedFileReady(destPath)) {
        const saved = await downloadLocationToFile(client, location, destPath);
        if (!saved) {
          throw new TelegramWorkerError(
            kind === 'video' ? 'Video self-destructed' : 'Photo self-destructed',
            410
          );
        }
      }
      if (thumbPath && !cachedJpegReady(thumbPath)) {
        await writeChatThumbFromFile(destPath, thumbPath);
      }
      return { filePath: destPath, mimeType, kind };
    } finally {
      if (acquireSlot) releaseMediaDownloadSlot();
    }
  })();
  mediaInFlight.set(cacheKey, work);
  try {
    return { file: await work };
  } finally {
    if (mediaInFlight.get(cacheKey) === work) mediaInFlight.delete(cacheKey);
  }
}

async function downloadLocationToFile(client, location, destPath) {
  if (!client || !location || !destPath) return false;
  const tmp = path.join(
    os.tmpdir(),
    `tg-media-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  try {
    await client.downloadToFile(tmp, location);
    if (!fs.existsSync(tmp) || !fs.statSync(tmp).size) return false;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(tmp, destPath);
    return true;
  } catch (err) {
    console.warn('[telegram] Media download failed:', err.message || err);
    return false;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function resolveChatMessage(client, peerId, messageId) {
  const numericPeer = peerId === 'me' || peerId === 'self' ? 'me' : Number(peerId);
  const msgId = Number(messageId);
  if (numericPeer !== 'me' && !Number.isFinite(numericPeer)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  if (!Number.isFinite(msgId)) {
    throw new TelegramWorkerError('Invalid message id');
  }
  const fetched = await client.getMessages(numericPeer, [msgId]);
  const found = asMessageList(fetched)[0] || null;
  if (found) return found;
  if (numericPeer === 'me') return null;
  try {
    const history = await client.getHistory(numericPeer, { limit: 100 });
    return [...history].find((msg) => Number(msg.id) === msgId) || null;
  } catch {
    return null;
  }
}

function stickerThumbLocations(media) {
  const out = [];
  const seen = new Set();
  const add = (item) => {
    if (!item || seen.has(item)) return;
    seen.add(item);
    out.push(item);
  };
  if (media && typeof media.getThumbnail === 'function') {
    for (const type of ['m', 'x', 'y', 'w', 's', 'j']) {
      try {
        add(media.getThumbnail(type));
      } catch {
        // Some sticker objects only implement a subset of thumbnail sizes.
      }
    }
  }
  if (Array.isArray(media?.thumbnails)) {
    for (const thumb of media.thumbnails) add(thumb);
  }
  return out;
}

async function writeStickerJpegPreview(client, media, destPath) {
  if (cachedJpegReady(destPath)) return true;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  for (const location of stickerThumbLocations(media)) {
    try {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch {
      // ignore
    }
    const saved = await downloadLocationToFile(client, location, destPath);
    if (saved && (await ensureJpegThumb(destPath))) return true;
    try {
      fs.unlinkSync(destPath);
    } catch {
      // ignore
    }
  }
  const tmp = path.join(
    os.tmpdir(),
    `tg-sticker-preview-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  const savedFull = await downloadLocationToFile(client, media, tmp);
  if (!savedFull) return false;
  try {
    const sniff = sniffStickerFile(tmp);
    if (sniff !== 'webp' && sniff !== 'jpeg' && sniff !== 'png') return false;
    fs.copyFileSync(tmp, destPath);
    if (sniff === 'jpeg' && fileLooksLikeJpeg(destPath)) return true;
    const ok = await ensureJpegThumb(destPath);
    if (!ok) {
      try {
        fs.unlinkSync(destPath);
      } catch {
        // ignore
      }
    }
    return ok;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function saveSniffedSticker(client, media, destForExt) {
  const tmp = path.join(
    os.tmpdir(),
    `tg-sticker-full-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  const saved = await downloadLocationToFile(client, media, tmp);
  if (!saved) {
    throw new TelegramWorkerError('Failed to download sticker', 502);
  }
  try {
    const sniff = sniffStickerFile(tmp);
    const mimeType = stickerMimeForSniff(sniff) || guessMediaMime('sticker', 'full', media);
    const ext = fullMediaExt('sticker', mimeType);
    const dest = destForExt(ext);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(tmp, dest);
    if (!stickerCacheMatchesMime(dest, mimeType)) {
      try {
        fs.unlinkSync(dest);
      } catch {
        // ignore
      }
      throw new TelegramWorkerError('Failed to download sticker', 502);
    }
    return { filePath: dest, mimeType, kind: 'sticker' };
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

async function cacheChatSticker(client, creatorId, peerId, messageId, media, wantThumb) {
  if (wantThumb) {
    const dest = chatThumbAbs(creatorId, peerId, messageId);
    const ok = await writeStickerJpegPreview(client, media, dest);
    if (!ok) {
      throw new TelegramWorkerError('Failed to download sticker', 502);
    }
    return { filePath: dest, mimeType: 'image/jpeg', kind: 'sticker' };
  }
  const cached = findCachedFullMedia(creatorId, peerId, messageId);
  if (cached) return cached;
  return saveSniffedSticker(client, media, (ext) =>
    vaultCacheAbs(vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${ext}`))
  );
}

async function fetchAndCacheMessageMedia(creatorId, peerId, messageId, variant) {
  const client = await getClient(creatorId);
  const wantThumb = variant !== 'full';
  const msg = await resolveChatMessage(client, peerId, messageId);
  if (!msg) {
    throw new TelegramWorkerError('Message not found', 404);
  }
  const media = msg.media;
  const destruct = describeSelfDestruct(msg);
  if (destruct?.selfDestruct) {
    if (destruct.expired || !media) {
      throw new TelegramWorkerError(destruct.placeholder, 410);
    }
    if (wantThumb) {
      const thumb = chatThumbAbs(creatorId, peerId, messageId);
      if (cachedJpegReady(thumb)) {
        return { filePath: thumb, mimeType: 'image/jpeg', kind: 'photo' };
      }
      throw new TelegramWorkerError('Self-destructing media has not been opened', 409);
    }
    const location = pickMediaFull(media);
    if (!location) {
      throw new TelegramWorkerError(destruct.placeholder, 410);
    }
    const destructKind = destruct.kind === 'video' ? 'video' : 'photo';
    const mimeType = guessMediaMime(destructKind, 'full', media);
    const ext = destructKind === 'photo' ? 'jpg' : fullMediaExt(destructKind, mimeType);
    const downloaded = await downloadSelfDestructMedia({
      client,
      location,
      destPath: vaultCacheAbs(
        vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${ext}`)
      ),
      thumbPath: chatThumbAbs(creatorId, peerId, messageId),
      mimeType,
      kind: destructKind,
      cacheKey: fullMediaCacheKey(creatorId, peerId, messageId),
      acquireSlot: false,
    });
    return downloaded.file;
  }
  const kind = resolvedMediaKind(media) || 'media';
  if (kind === 'sticker') {
    return cacheChatSticker(client, creatorId, peerId, messageId, media, wantThumb);
  }
  if (wantThumb && isPlayableAudioKind(kind)) {
    throw new TelegramWorkerError('No media on this message', 404);
  }
  const location = wantThumb ? pickMediaThumb(media) : pickMediaFull(media);
  if (!location) {
    throw new TelegramWorkerError('No media on this message', 404);
  }
  const mimeType = guessMediaMime(kind, wantThumb ? 'thumb' : 'full', media);
  const ext = wantThumb || kind === 'photo' ? 'jpg' : fullMediaExt(kind, mimeType);
  const rel = vaultCacheRel(
    creatorId,
    String(peerId),
    `${messageId}_${wantThumb ? 'thumb' : 'full'}.${ext}`
  );
  const dest = vaultCacheAbs(rel);
  if (wantThumb && fs.existsSync(dest) && fs.statSync(dest).size && !fileLooksLikeJpeg(dest)) {
    if (!(await ensureJpegThumb(dest))) {
      try {
        fs.unlinkSync(dest);
      } catch {
        // ignore
      }
    }
  }
  if (!fs.existsSync(dest) || !fs.statSync(dest).size) {
    const saved = await downloadLocationToFile(client, location, dest);
    if (!saved) {
      throw new TelegramWorkerError('Failed to download media', 502);
    }
    if (wantThumb && !(await ensureJpegThumb(dest))) {
      try {
        fs.unlinkSync(dest);
      } catch {
        // ignore
      }
      throw new TelegramWorkerError('Failed to download media', 502);
    }
  }
  return {
    filePath: dest,
    mimeType,
    kind,
  };
}

async function awaitCachedSelfDestructThumb(creatorId, peerId, messageId) {
  const dest = chatThumbAbs(creatorId, peerId, messageId);
  if (cachedJpegReady(dest)) {
    return { filePath: dest, mimeType: 'image/jpeg', kind: 'photo' };
  }
  const fullPending = mediaInFlight.get(fullMediaCacheKey(creatorId, peerId, messageId));
  if (!fullPending) return null;
  try {
    await fullPending;
  } catch {
    // The full download reports its own error to the opener.
  }
  if (cachedJpegReady(dest)) {
    return { filePath: dest, mimeType: 'image/jpeg', kind: 'photo' };
  }
  return null;
}

function readyChatThumb(creatorId, peerId, messageId) {
  const dest = chatThumbAbs(creatorId, peerId, messageId);
  if (!cachedJpegReady(dest)) return null;
  return { filePath: dest, mimeType: 'image/jpeg', kind: 'photo' };
}

async function getCachedMessageMedia(creatorId, peerId, messageId, variant) {
  const wantThumb = variant !== 'full';
  if (wantThumb) {
    const onDisk = readyChatThumb(creatorId, peerId, messageId);
    if (onDisk) return onDisk;
    const ready = await awaitCachedSelfDestructThumb(creatorId, peerId, messageId);
    if (ready) return ready;
  } else {
    const cached = findCachedFullMedia(creatorId, peerId, messageId);
    if (cached) return cached;
  }

  const cacheKey = `${creatorId}:${peerId}:${messageId}:${wantThumb ? 'thumb' : 'full'}`;
  const pending = mediaInFlight.get(cacheKey);
  if (pending) return pending;

  const work = (async () => {
    await acquireMediaDownloadSlot();
    try {
      if (wantThumb) {
        const ready = await awaitCachedSelfDestructThumb(creatorId, peerId, messageId);
        if (ready) return ready;
      } else {
        const cached = findCachedFullMedia(creatorId, peerId, messageId);
        if (cached) return cached;
      }
      return await fetchAndCacheMessageMedia(creatorId, peerId, messageId, variant);
    } finally {
      releaseMediaDownloadSlot();
    }
  })();

  mediaInFlight.set(cacheKey, work);
  try {
    return await work;
  } finally {
    if (mediaInFlight.get(cacheKey) === work) mediaInFlight.delete(cacheKey);
  }
}

function mediaByteSize(media) {
  const value = media?.fileSize ?? media?.raw?.size;
  const size = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isFinite(size) || size <= 0) return 0;
  return Math.floor(size);
}

function fullMediaCacheKey(creatorId, peerId, messageId) {
  return `${creatorId}:${peerId}:${messageId}:full`;
}

function beginVideoDownload(key, runner) {
  const existing = videoDownloads.get(key);
  if (existing) return existing;
  let resolveGate;
  let rejectGate;
  const gate = new Promise((resolve, reject) => {
    resolveGate = resolve;
    rejectGate = reject;
  });
  const entry = { gate, job: null };
  videoDownloads.set(key, entry);
  entry.job = (async () => {
    try {
      const result = await runner();
      resolveGate(result);
      if (result?.session) await result.session.finished;
    } catch (err) {
      rejectGate(err);
    } finally {
      if (videoDownloads.get(key) === entry) videoDownloads.delete(key);
    }
  })();
  return entry;
}

async function downloadFullChatMedia({
  client,
  location,
  destPath,
  mimeType,
  kind,
  cacheKey,
}) {
  const work = (async () => {
    await acquireMediaDownloadSlot();
    try {
      if (cachedFileReady(destPath)) {
        return { filePath: destPath, mimeType, kind };
      }
      const saved = await downloadLocationToFile(client, location, destPath);
      if (!saved) {
        throw new TelegramWorkerError('Failed to download media', 502);
      }
      return { filePath: destPath, mimeType, kind };
    } finally {
      releaseMediaDownloadSlot();
    }
  })();
  mediaInFlight.set(cacheKey, work);
  try {
    return { file: await work };
  } finally {
    if (mediaInFlight.get(cacheKey) === work) mediaInFlight.delete(cacheKey);
  }
}

async function startChatVideoDownload(creatorId, peerId, messageId, cacheKey) {
  const cached = findCachedFullMedia(creatorId, peerId, messageId);
  if (cached) return { file: cached };
  const existing = mediaInFlight.get(cacheKey);
  if (existing) {
    return { file: await existing };
  }

  const client = await getClient(creatorId);
  const msg = await resolveChatMessage(client, peerId, messageId);
  if (!msg) {
    throw new TelegramWorkerError('Message not found', 404);
  }
  const media = msg.media;
  const kind = resolvedMediaKind(media) || 'media';
  if (kind === 'sticker') {
    await acquireMediaDownloadSlot();
    try {
      const stickerReady = findCachedFullMedia(creatorId, peerId, messageId);
      if (stickerReady) return { file: stickerReady };
      const file = await saveSniffedSticker(client, media, (ext) =>
        vaultCacheAbs(vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${ext}`))
      );
      return { file };
    } finally {
      releaseMediaDownloadSlot();
    }
  }
  const mimeType = guessMediaMime(kind, 'full', media);
  const ready = findCachedFullMedia(creatorId, peerId, messageId);
  if (ready) return { file: ready };
  const location = pickMediaFull(media);
  const destruct = describeSelfDestruct(msg);
  if (destruct?.expired || (destruct?.selfDestruct && !location)) {
    throw new TelegramWorkerError(destruct.placeholder || 'Photo self-destructed', 410);
  }
  if (destruct?.selfDestruct) {
    const destructKind = destruct.kind === 'video' ? 'video' : kind === 'photo' ? 'photo' : kind;
    const destructMime = guessMediaMime(destructKind, 'full', media);
    const destructExt =
      destructKind === 'photo' ? 'jpg' : fullMediaExt(destructKind, destructMime);
    return downloadSelfDestructMedia({
      client,
      location,
      destPath: vaultCacheAbs(
        vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${destructExt}`)
      ),
      thumbPath: chatThumbAbs(creatorId, peerId, messageId),
      mimeType: destructMime,
      kind: destructKind,
      cacheKey,
    });
  }
  if (!location) {
    throw new TelegramWorkerError('No media on this message', 404);
  }
  const ext = kind === 'photo' ? 'jpg' : fullMediaExt(kind, mimeType);
  const destPath = vaultCacheAbs(
    vaultCacheRel(creatorId, String(peerId), `${messageId}_full.${ext}`)
  );
  const totalSize = mediaByteSize(media);
  const canStream =
    String(mimeType).startsWith('video/') &&
    totalSize > 0 &&
    typeof client.downloadAsIterable === 'function';
  if (!canStream) {
    return downloadFullChatMedia({
      client,
      location,
      destPath,
      mimeType,
      kind,
      cacheKey,
    });
  }
  const filename = mediaFileName(media) || `video.${ext}`;

  await acquireMediaDownloadSlot();
  let handedOff = false;
  try {
    const again = findCachedFullMedia(creatorId, peerId, messageId);
    if (again) return { file: again };
    const session = startProgressiveDownload({
      destPath,
      totalSize,
      iterate: () => client.downloadAsIterable(location, { fileSize: totalSize }),
    });
    handedOff = true;
    const pending = session.finished.then((info) => {
      if (info?.error) {
        throw info.error instanceof TelegramWorkerError
          ? info.error
          : new TelegramWorkerError('Failed to download media', 502);
      }
      return (
        findCachedFullMedia(creatorId, peerId, messageId) || {
          filePath: destPath,
          mimeType,
          kind,
        }
      );
    });
    pending.catch((err) => {
      console.warn('[telegram] Chat video download failed:', err.message || err);
    });
    mediaInFlight.set(cacheKey, pending);
    session.finished.finally(() => {
      if (mediaInFlight.get(cacheKey) === pending) mediaInFlight.delete(cacheKey);
      releaseMediaDownloadSlot();
    });
    return { session, mimeType, filename };
  } finally {
    if (!handedOff) releaseMediaDownloadSlot();
  }
}

async function streamChatVideo(res, creatorId, peerId, messageId, rangeHeader) {
  const cached = findCachedFullMedia(creatorId, peerId, messageId);
  if (cached) return { file: cached };

  const cacheKey = fullMediaCacheKey(creatorId, peerId, messageId);
  const entry = beginVideoDownload(cacheKey, () =>
    startChatVideoDownload(creatorId, peerId, messageId, cacheKey)
  );
  let result;
  try {
    result = await entry.gate;
  } catch (err) {
    if (res.headersSent) {
      if (!res.destroyed) res.destroy(err);
      return { streamed: true };
    }
    throw err;
  }
  if (!result || result.skip) return null;
  if (result.file) return { file: result.file };

  try {
    await pipeProgressiveMedia(res, result.session, {
      rangeHeader,
      mimeType: result.mimeType,
      filename: result.filename,
    });
    return { streamed: true };
  } catch (err) {
    if (res.headersSent || res.writableEnded) {
      console.warn('[telegram] Chat video stream failed:', err.message || err);
      if (!res.destroyed) res.destroy(err);
      return { streamed: true };
    }
    throw err instanceof TelegramWorkerError
      ? err
      : new TelegramWorkerError('Failed to download media', 502);
  }
}

async function getCachedVaultMedia(creatorId, savedMessageId, variant) {
  return getCachedMessageMedia(creatorId, 'me', savedMessageId, variant);
}

async function prewarmVaultThumb(creatorId, savedMessageId) {
  try {
    await getCachedVaultMedia(creatorId, savedMessageId, 'thumb');
  } catch (err) {
    console.warn('[telegram] Vault thumb prewarm failed:', err.message || err);
  }
}

async function prewarmChatThumb(creatorId, peerId, messageId) {
  try {
    await getCachedMessageMedia(creatorId, peerId, messageId, 'thumb');
  } catch (err) {
    console.warn('[telegram] Chat thumb prewarm failed:', err.message || err);
  }
}

const CHAT_THUMB_PREWARM_LIMIT = 12;

function messageRecency(msg) {
  const date = Date.parse(msg?.date || '');
  const id = Number(msg?.id);
  return {
    date: Number.isFinite(date) ? date : 0,
    id: Number.isFinite(id) ? id : 0,
  };
}

function selectChatThumbPrewarmIds(
  messages,
  { limit = CHAT_THUMB_PREWARM_LIMIT, hasThumb } = {}
) {
  const cap = Math.max(0, Number(limit) || 0);
  if (!cap) return [];
  const visual = (Array.isArray(messages) ? messages : []).filter(
    (msg) =>
      msg &&
      msg.hasMedia &&
      msg.id &&
      !msg.selfDestruct &&
      (isVisualMediaKind(msg.kind) || isStickerKind(msg.kind))
  );
  visual.sort((a, b) => {
    const left = messageRecency(a);
    const right = messageRecency(b);
    if (right.date !== left.date) return right.date - left.date;
    return right.id - left.id;
  });
  const ids = [];
  for (const msg of visual) {
    if (typeof hasThumb === 'function' && hasThumb(msg)) continue;
    ids.push(String(msg.id));
    if (ids.length >= cap) break;
  }
  return ids;
}

function scheduleChatThumbPrewarm(creatorId, peerId, messages) {
  const ids = selectChatThumbPrewarmIds(messages, {
    hasThumb: (msg) => cachedJpegReady(chatThumbAbs(creatorId, peerId, msg.id)),
  });
  if (!ids.length) return;
  void Promise.all(ids.map((id) => prewarmChatThumb(creatorId, peerId, id)));
}

async function sendReaction(creatorId, peerId, messageId, emoji) {
  const client = await getClient(creatorId);
  const numericPeer = Number(peerId);
  const msgId = Number(messageId);
  if (!Number.isFinite(numericPeer) || !Number.isFinite(msgId)) {
    throw new TelegramWorkerError('Invalid chat or message id');
  }
  await ensureCachedPeer(client, creatorId, numericPeer);
  const trimmed = emoji == null ? '' : String(emoji).trim();
  const reactionEmoji = trimmed || null;
  let sent = null;
  try {
    sent = await client.sendReaction({
      chatId: numericPeer,
      message: msgId,
      emoji: reactionEmoji,
    });
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    throw new TelegramWorkerError(describeError(err), 400);
  }
  const serialized = serializeMessage(sent);
  if (serialized) return serialized;
  try {
    const fetched = await client.getMessages(numericPeer, [msgId]);
    const found = Array.isArray(fetched) ? fetched[0] : fetched;
    const fromFetch = serializeMessage(found);
    if (fromFetch) return fromFetch;
  } catch {
    // fall through
  }
  throw new TelegramWorkerError('Telegram did not return the updated message', 502);
}

async function deleteText(creatorId, peerId, messageId) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  const msgId = Number(messageId);
  if (!Number.isFinite(numericId) || !Number.isFinite(msgId)) {
    throw new TelegramWorkerError('Invalid chat or message id');
  }
  await ensureCachedPeer(client, creatorId, numericId);

  let found = null;
  try {
    const fetched = await client.getMessages(numericId, [msgId]);
    found = Array.isArray(fetched) ? fetched[0] : fetched;
  } catch {
    found = null;
  }
  if (!found) {
    try {
      const history = await client.getHistory(numericId, { limit: 100 });
      found = [...history].find((msg) => Number(msg.id) === msgId) || null;
    } catch {
      found = null;
    }
  }
  if (!found) {
    throw new TelegramWorkerError('Message not found', 404);
  }
  if (!found.isOutgoing) {
    throw new TelegramWorkerError('Only outgoing messages can be unsent', 400);
  }

  try {
    await deleteClientMessages(client, numericId, [msgId], found ? [found] : []);
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    throw new TelegramWorkerError(describeError(err), 400);
  }
  return serializeMessage(found);
}

async function deleteStoredMessages(creatorId, peerId, messageIds) {
  const client = await getClient(creatorId);
  const numericId = Number(peerId);
  if (!Number.isFinite(numericId)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  const ids = (Array.isArray(messageIds) ? messageIds : [])
    .map((id) => Number(id))
    .filter(Number.isFinite);
  if (ids.length === 0) {
    throw new TelegramWorkerError('No stored Telegram message');
  }
  await ensureCachedPeer(client, creatorId, numericId);
  try {
    await deleteClientMessages(client, numericId, ids);
  } catch (err) {
    if (err instanceof TelegramWorkerError) throw err;
    throw new TelegramWorkerError(describeError(err), 400);
  }
}

async function resolveUsername(creatorId, username) {
  const client = await getClient(creatorId);
  const handle = String(username || '')
    .trim()
    .replace(/^@/, '');
  if (!handle) {
    throw new TelegramWorkerError('Username is required');
  }
  const [user] = await client.getUsers(handle);
  if (!user || user.type !== 'user' || user.isBot) {
    throw new TelegramWorkerError('Telegram user not found');
  }
  await upsertFanProfile(creatorId, user);
  await cachePeerAvatar(creatorId, client, user);
  const profiles = await loadProfiles(creatorId, [String(user.id)]);
  const profile = profiles.get(String(user.id));
  return {
    peerId: String(user.id),
    fan: {
      telegramUserId: String(user.id),
      kind: 'dm',
      displayName:
        (profile?.nickname && profile.nickname.trim()) ||
        user.displayName ||
        'Fan',
      nickname: profile?.nickname || '',
      notes: profile?.notes || '',
      username: user.username || null,
      avatarUrl: profile?.avatarUrl || null,
      ...dmCountryFields(user, 'dm'),
    },
  };
}

async function unreadCount(creatorId, { hideService = false } = {}) {
  const dialogs = await listDialogs(creatorId, { limit: 80 });
  let messages = 0;
  for (const dialog of dialogs) {
    if (hideService && isTelegramServiceDialog(dialog)) continue;
    messages += Number(dialog.unreadCount) || 0;
  }
  return { messages, notifications: 0 };
}

let telegramManagerStarted = false;

async function startTelegramManager() {
  if (telegramManagerStarted) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(FAN_AVATARS_DIR, { recursive: true });
  try {
    getApiCreds();
  } catch (err) {
    noteTickFailure('telegramManager', err);
    console.warn('[telegram]', err.message);
    return;
  }
  telegramManagerStarted = true;
  startHeartbeat('telegramManager');
  const result = await pool.query(
    `SELECT id, platform, "encryptedSession", "connectionStatus"
     FROM creators
     WHERE platform = 'telegram' AND "connectionStatus" = 'connected'`
  );
  for (const row of result.rows) {
    try {
      await connectHotClient(row);
      console.log(`[telegram] Connected creator ${row.id}`);
    } catch (err) {
      console.warn(
        `[telegram] Failed to start creator ${row.id}:`,
        err.message || err
      );
    }
  }
}

function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '')
  );
}

function normalizeStickerSetShortName(value) {
  const name = String(value || '').trim();
  if (!STICKER_SET_SHORT_NAME_RE.test(name)) return '';
  return name;
}

function safeStickerUniqueId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function rememberStickerSetStickers(creatorId, shortName, raw) {
  const stickers = raw && typeof raw === 'object' ? raw.stickers : null;
  if (!Array.isArray(stickers)) return;
  for (const info of stickers) {
    const uniqueId = info?.sticker?.uniqueFileId
      ? String(info.sticker.uniqueFileId)
      : '';
    if (uniqueId) {
      stickerSetByUniqueId.set(`${creatorId}:${uniqueId}`, shortName);
    }
  }
}

function serializePackSticker(info) {
  const sticker = info?.sticker;
  if (!sticker) return null;
  const uniqueId = sticker.uniqueFileId ? String(sticker.uniqueFileId) : '';
  const fileId = sticker.fileId ? String(sticker.fileId) : '';
  if (!uniqueId || !fileId) return null;
  return {
    uniqueId,
    fileId,
    emoji: String(info.emoji || info.alt || sticker.emoji || ''),
    sourceType: stickerSourceType(sticker) || 'static',
    width: Number(sticker.width) > 0 ? Math.round(Number(sticker.width)) : 512,
    height: Number(sticker.height) > 0 ? Math.round(Number(sticker.height)) : 512,
  };
}

async function listInstalledStickerSets(creatorId) {
  const cached = installedStickerSetsCache.get(creatorId);
  if (cached && cached.expiresAt > Date.now()) return cached.sets;
  const client = await getClient(creatorId);
  const raw = await client.getInstalledStickers();
  const sets = (Array.isArray(raw) ? raw : [])
    .filter((set) => set && set.type === 'sticker' && !set.isArchived)
    .map((set) => ({
      id: String(set.brief?.id || set.shortName || ''),
      shortName: String(set.shortName || ''),
      title: String(set.title || set.shortName || 'Stickers'),
      count: Number(set.count) || 0,
    }))
    .filter((set) => set.shortName);
  installedStickerSetsCache.set(creatorId, {
    expiresAt: Date.now() + STICKER_CACHE_TTL_MS,
    sets,
  });
  return sets;
}

async function getFullStickerSet(creatorId, shortName) {
  const name = normalizeStickerSetShortName(shortName);
  if (!name) {
    throw new TelegramWorkerError('Sticker set is required', 400);
  }
  const cacheKey = `${creatorId}:${name}`;
  const cached = fullStickerSetCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.raw;
  const client = await getClient(creatorId);
  const raw = await client.getStickerSet(name);
  if (!raw || raw.type !== 'sticker') {
    throw new TelegramWorkerError('Sticker set not found', 404);
  }
  fullStickerSetCache.set(cacheKey, {
    expiresAt: Date.now() + STICKER_CACHE_TTL_MS,
    raw,
  });
  rememberStickerSetStickers(creatorId, name, raw);
  return raw;
}

async function listStickerSet(creatorId, shortName) {
  const raw = await getFullStickerSet(creatorId, shortName);
  return {
    shortName: String(raw.shortName || shortName),
    title: String(raw.title || raw.shortName || 'Stickers'),
    count: Number(raw.count) || 0,
    stickers: (raw.stickers || []).map(serializePackSticker).filter(Boolean),
  };
}

function stickerThumbAbs(creatorId, uniqueId) {
  return vaultCacheAbs(vaultCacheRel(creatorId, 'stickers', `${uniqueId}_thumb.jpg`));
}

function findCachedStickerFull(creatorId, uniqueId) {
  const exts = [
    { ext: 'webp', mimeType: 'image/webp' },
    { ext: 'webm', mimeType: 'video/webm' },
    { ext: 'png', mimeType: 'image/png' },
    { ext: 'jpg', mimeType: 'image/jpeg' },
    { ext: 'tgs', mimeType: 'application/x-tgsticker' },
  ];
  for (const { ext, mimeType } of exts) {
    const dest = vaultCacheAbs(
      vaultCacheRel(creatorId, 'stickers', `${uniqueId}_full.${ext}`)
    );
    if (!cachedFileReady(dest)) continue;
    if (dropMismatchedStickerCache(dest, mimeType)) continue;
    return { filePath: dest, mimeType, kind: 'sticker' };
  }
  return null;
}

async function resolvePackSticker(creatorId, uniqueId) {
  const id = String(uniqueId || '');
  if (!id) return null;
  const knownSet = stickerSetByUniqueId.get(`${creatorId}:${id}`);
  const names = knownSet
    ? [knownSet]
    : (await listInstalledStickerSets(creatorId)).map((set) => set.shortName);
  for (const name of names) {
    try {
      const full = await getFullStickerSet(creatorId, name);
      const found = (full.stickers || []).find(
        (info) => String(info?.sticker?.uniqueFileId || '') === id
      );
      if (found?.sticker) return found.sticker;
    } catch {
      // keep looking
    }
  }
  return null;
}

async function fetchAndCacheStickerMedia(creatorId, uniqueId, variant) {
  const safeId = safeStickerUniqueId(uniqueId);
  if (!safeId) {
    throw new TelegramWorkerError('Invalid sticker id', 400);
  }
  const sticker = await resolvePackSticker(creatorId, uniqueId);
  if (!sticker) {
    throw new TelegramWorkerError('Sticker not found', 404);
  }
  const client = await getClient(creatorId);
  const wantThumb = variant !== 'full';
  if (wantThumb) {
    const dest = stickerThumbAbs(creatorId, safeId);
    const ok = await writeStickerJpegPreview(client, sticker, dest);
    if (!ok) {
      throw new TelegramWorkerError('Failed to download sticker', 502);
    }
    return { filePath: dest, mimeType: 'image/jpeg', kind: 'sticker' };
  }
  return saveSniffedSticker(client, sticker, (ext) =>
    vaultCacheAbs(vaultCacheRel(creatorId, 'stickers', `${safeId}_full.${ext}`))
  );
}

async function getCachedStickerMedia(creatorId, uniqueId, variant) {
  const safeId = safeStickerUniqueId(uniqueId);
  if (!safeId) {
    throw new TelegramWorkerError('Invalid sticker id', 400);
  }
  const wantThumb = variant !== 'full';
  if (wantThumb) {
    const dest = stickerThumbAbs(creatorId, safeId);
    if (cachedJpegReady(dest)) {
      return { filePath: dest, mimeType: 'image/jpeg', kind: 'sticker' };
    }
  } else {
    const cached = findCachedStickerFull(creatorId, safeId);
    if (cached) return cached;
  }

  const cacheKey = `${creatorId}:sticker:${safeId}:${wantThumb ? 'thumb' : 'full'}`;
  const pending = mediaInFlight.get(cacheKey);
  if (pending) return pending;

  const work = (async () => {
    await acquireMediaDownloadSlot();
    try {
      if (wantThumb) {
        const dest = stickerThumbAbs(creatorId, safeId);
        if (cachedJpegReady(dest)) {
          return { filePath: dest, mimeType: 'image/jpeg', kind: 'sticker' };
        }
      } else {
        const cached = findCachedStickerFull(creatorId, safeId);
        if (cached) return cached;
      }
      return await fetchAndCacheStickerMedia(creatorId, uniqueId, variant);
    } finally {
      releaseMediaDownloadSlot();
    }
  })();

  mediaInFlight.set(cacheKey, work);
  try {
    return await work;
  } finally {
    mediaInFlight.delete(cacheKey);
  }
}

async function sendSticker(creatorId, peerId, fileId, { replyToMessageId } = {}) {
  const client = await getClient(creatorId);
  const numericPeer = Number(peerId);
  if (!Number.isFinite(numericPeer)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  const id = String(fileId || '').trim();
  if (!id) {
    throw new TelegramWorkerError('Sticker file id is required', 400);
  }
  const sent = await client.sendMedia(
    numericPeer,
    {
      type: 'sticker',
      file: id,
    },
    sendReplyParams(replyToMessageId)
  );
  await markPeerRead(client, numericPeer, { creatorId, force: true });
  const serialized = serializeMessage(sent);
  if (serialized) {
    void prewarmChatThumb(creatorId, String(numericPeer), serialized.id);
  }
  return serialized;
}

function safeGifUniqueId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function longToString(value) {
  if (value == null) return '';
  return String(value);
}

function parseTlLong(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

function gifDocumentMeta(raw) {
  const attrs = Array.isArray(raw?.attributes) ? raw.attributes : [];
  let width = null;
  let height = null;
  let duration = null;
  for (const attr of attrs) {
    if (!attr || typeof attr !== 'object') continue;
    if (attr._ === 'documentAttributeVideo' || attr._ === 'documentAttributeImageSize') {
      const w = Number(attr.w);
      const h = Number(attr.h);
      if (w > 0) width = Math.round(w);
      if (h > 0) height = Math.round(h);
    }
    if (attr._ === 'documentAttributeVideo') {
      const secs = Number(attr.duration);
      if (Number.isFinite(secs) && secs > 0) duration = Math.round(secs);
    }
  }
  return { width, height, duration };
}

function wrapGifDocument(raw) {
  if (!raw || raw._ !== 'document') return null;
  try {
    const attrs = Array.isArray(raw.attributes) ? raw.attributes : [];
    const videoAttr = attrs.find(
      (attr) =>
        attr &&
        (attr._ === 'documentAttributeVideo' || attr._ === 'documentAttributeImageSize')
    );
    if (videoAttr) return new Video(raw, videoAttr, null);
    return new Document(raw);
  } catch {
    return null;
  }
}

function rememberGifDocument(creatorId, uniqueId, extra = {}) {
  const id = String(uniqueId || '');
  if (!creatorId || !id) return;
  gifByUniqueId.set(`${creatorId}:${id}`, {
    expiresAt: Date.now() + GIF_CACHE_TTL_MS,
    fileId: extra.fileId ? String(extra.fileId) : '',
    raw: extra.raw || null,
    queryId: extra.queryId ? String(extra.queryId) : undefined,
    resultId: extra.resultId ? String(extra.resultId) : undefined,
  });
}

function serializeGifItem(creatorId, raw, extra = {}) {
  const doc = wrapGifDocument(raw);
  if (!doc) return null;
  const uniqueId = doc.uniqueFileId ? String(doc.uniqueFileId) : '';
  const fileId = doc.fileId ? String(doc.fileId) : '';
  if (!uniqueId || !fileId) return null;
  const meta = gifDocumentMeta(raw);
  rememberGifDocument(creatorId, uniqueId, {
    fileId,
    raw,
    queryId: extra.queryId,
    resultId: extra.resultId,
  });
  return {
    uniqueId,
    fileId,
    resultId: extra.resultId || undefined,
    queryId: extra.queryId || undefined,
    width: meta.width,
    height: meta.height,
    duration: meta.duration,
  };
}

async function fetchSavedGifs(creatorId) {
  const cached = savedGifsCache.get(creatorId);
  if (cached && cached.expiresAt > Date.now()) return cached.gifs;
  const client = await getClient(creatorId);
  let raw;
  try {
    raw = await client.call({ _: 'messages.getSavedGifs', hash: 0n });
  } catch (err) {
    try {
      raw = await client.call({ _: 'messages.getSavedGifs', hash: 0 });
    } catch {
      throw err;
    }
  }
  const docs = Array.isArray(raw?.gifs) ? raw.gifs : [];
  const gifs = docs
    .map((doc) => serializeGifItem(creatorId, doc))
    .filter(Boolean);
  savedGifsCache.set(creatorId, {
    expiresAt: Date.now() + GIF_CACHE_TTL_MS,
    gifs,
  });
  return gifs;
}

async function listSavedGifs(creatorId) {
  return { gifs: await fetchSavedGifs(creatorId) };
}

async function resolveGifSearchBot(creatorId, client) {
  const cached = gifSearchBotCache.get(creatorId);
  if (cached && cached.expiresAt > Date.now()) return cached.username;
  let username = DEFAULT_GIF_SEARCH_BOT;
  try {
    const config = await client.call({ _: 'help.getConfig' });
    const fromConfig = String(
      config?.gifSearchUsername || config?.gif_search_username || ''
    )
      .trim()
      .replace(/^@/, '');
    if (fromConfig) username = fromConfig;
  } catch (err) {
    console.warn('[telegram] GIF search bot lookup failed:', err.message || err);
  }
  gifSearchBotCache.set(creatorId, {
    expiresAt: Date.now() + GIF_SEARCH_BOT_TTL_MS,
    username,
  });
  return username;
}

function extractInlineGifDocument(result) {
  if (!result || typeof result !== 'object') return null;
  if (result.document && result.document._ === 'document') return result.document;
  if (result.media && result.media._ === 'document') return result.media;
  return null;
}

async function searchGifs(creatorId, query, offset) {
  const q = String(query || '').trim();
  if (!q) {
    throw new TelegramWorkerError('Search query is required', 400);
  }
  const client = await getClient(creatorId);
  const botUsername = await resolveGifSearchBot(creatorId, client);
  const bot = await client.resolveUser(botUsername);
  let raw;
  try {
    raw = await client.call(
      {
        _: 'messages.getInlineBotResults',
        bot,
        peer: { _: 'inputPeerEmpty' },
        query: q,
        offset: String(offset || ''),
      },
      { throw503: true }
    );
  } catch (err) {
    throw new TelegramWorkerError(
      describeError(err) || 'GIF search failed',
      502
    );
  }
  const queryId = longToString(raw?.queryId);
  const nextOffset = raw?.nextOffset ? String(raw.nextOffset) : '';
  const results = Array.isArray(raw?.results) ? raw.results : [];
  const gifs = [];
  for (const result of results) {
    const resultId = String(result?.id || '');
    if (!resultId) continue;
    const type = String(result?.type || '').toLowerCase();
    const rawDoc = extractInlineGifDocument(result);
    if (!rawDoc) continue;
    if (type && type !== 'gif' && type !== 'mpeg4_gif' && type !== 'video') {
      continue;
    }
    const item = serializeGifItem(creatorId, rawDoc, { queryId, resultId });
    if (item) gifs.push(item);
  }
  return { queryId, nextOffset, gifs };
}

function gifThumbAbs(creatorId, uniqueId) {
  return vaultCacheAbs(vaultCacheRel(creatorId, 'gifs', `${uniqueId}_thumb.jpg`));
}

function findCachedGifFull(creatorId, uniqueId) {
  const exts = [
    { ext: 'mp4', mimeType: 'video/mp4' },
    { ext: 'webm', mimeType: 'video/webm' },
    { ext: 'gif', mimeType: 'image/gif' },
  ];
  for (const { ext, mimeType } of exts) {
    const dest = vaultCacheAbs(
      vaultCacheRel(creatorId, 'gifs', `${uniqueId}_full.${ext}`)
    );
    if (cachedFileReady(dest)) {
      return { filePath: dest, mimeType, kind: 'gif' };
    }
  }
  return null;
}

async function resolveGifDocument(creatorId, uniqueId) {
  const id = String(uniqueId || '');
  if (!id) return null;
  const cached = gifByUniqueId.get(`${creatorId}:${id}`);
  if (cached && cached.expiresAt > Date.now() && cached.raw) {
    return cached.raw;
  }
  const saved = await fetchSavedGifs(creatorId);
  if (saved.some((gif) => gif.uniqueId === id)) {
    const again = gifByUniqueId.get(`${creatorId}:${id}`);
    if (again?.raw) return again.raw;
  }
  return cached?.raw || null;
}

async function fetchAndCacheGifMedia(creatorId, uniqueId, variant) {
  const safeId = safeGifUniqueId(uniqueId);
  if (!safeId) {
    throw new TelegramWorkerError('Invalid GIF id', 400);
  }
  const raw = await resolveGifDocument(creatorId, uniqueId);
  const doc = wrapGifDocument(raw);
  if (!doc) {
    throw new TelegramWorkerError('GIF not found', 404);
  }
  const client = await getClient(creatorId);
  const wantThumb = variant !== 'full';
  if (wantThumb) {
    const dest = gifThumbAbs(creatorId, safeId);
    const location = pickMediaThumb(doc);
    if (location) {
      const saved = await downloadLocationToFile(client, location, dest);
      if (saved && (await ensureJpegThumb(dest))) {
        return { filePath: dest, mimeType: 'image/jpeg', kind: 'gif' };
      }
    }
    const savedFull = await downloadLocationToFile(client, doc, dest);
    if (savedFull && (await ensureJpegThumb(dest))) {
      return { filePath: dest, mimeType: 'image/jpeg', kind: 'gif' };
    }
    throw new TelegramWorkerError('Failed to download GIF', 502);
  }
  const mimeType = guessMediaMime('gif', 'full', doc);
  const ext = fullMediaExt('gif', mimeType);
  const dest = vaultCacheAbs(vaultCacheRel(creatorId, 'gifs', `${safeId}_full.${ext}`));
  const saved = await downloadLocationToFile(client, doc, dest);
  if (!saved) {
    throw new TelegramWorkerError('Failed to download GIF', 502);
  }
  return { filePath: dest, mimeType, kind: 'gif' };
}

async function getCachedGifMedia(creatorId, uniqueId, variant) {
  const safeId = safeGifUniqueId(uniqueId);
  if (!safeId) {
    throw new TelegramWorkerError('Invalid GIF id', 400);
  }
  const wantThumb = variant !== 'full';
  if (wantThumb) {
    const dest = gifThumbAbs(creatorId, safeId);
    if (cachedJpegReady(dest)) {
      return { filePath: dest, mimeType: 'image/jpeg', kind: 'gif' };
    }
  } else {
    const cached = findCachedGifFull(creatorId, safeId);
    if (cached) return cached;
  }

  const cacheKey = `${creatorId}:gif:${safeId}:${wantThumb ? 'thumb' : 'full'}`;
  const pending = mediaInFlight.get(cacheKey);
  if (pending) return pending;

  const work = (async () => {
    await acquireMediaDownloadSlot();
    try {
      if (wantThumb) {
        const dest = gifThumbAbs(creatorId, safeId);
        if (cachedJpegReady(dest)) {
          return { filePath: dest, mimeType: 'image/jpeg', kind: 'gif' };
        }
      } else {
        const cached = findCachedGifFull(creatorId, safeId);
        if (cached) return cached;
      }
      return await fetchAndCacheGifMedia(creatorId, uniqueId, variant);
    } finally {
      releaseMediaDownloadSlot();
    }
  })();

  mediaInFlight.set(cacheKey, work);
  try {
    return await work;
  } finally {
    mediaInFlight.delete(cacheKey);
  }
}

function extractSentMessageId(res) {
  if (!res || typeof res !== 'object') return null;
  if (res._ === 'updateShortSentMessage' && res.id != null) {
    return Number(res.id);
  }
  const updates = Array.isArray(res.updates) ? res.updates : [];
  for (const update of updates) {
    if (!update || typeof update !== 'object') continue;
    if (
      (update._ === 'updateNewMessage' || update._ === 'updateNewChannelMessage') &&
      update.message &&
      update.message._ !== 'messageEmpty' &&
      update.message.id != null
    ) {
      return Number(update.message.id);
    }
    if (update._ === 'updateMessageID' && update.id != null) {
      return Number(update.id);
    }
  }
  return null;
}

async function finishGifSend(client, creatorId, numericPeer, sent) {
  await markPeerRead(client, numericPeer, { creatorId, force: true });
  const serialized = serializeMessage(sent);
  if (serialized) {
    void prewarmChatThumb(creatorId, String(numericPeer), serialized.id);
  }
  return serialized;
}

async function sendGif(creatorId, peerId, { fileId, queryId, resultId, replyToMessageId } = {}) {
  const client = await getClient(creatorId);
  const numericPeer = Number(peerId);
  if (!Number.isFinite(numericPeer)) {
    throw new TelegramWorkerError('Invalid chat id');
  }
  const resolvedPeer = await ensureCachedPeer(client, creatorId, numericPeer);
  const id = String(fileId || '').trim();
  const inlineQueryId = String(queryId || '').trim();
  const inlineResultId = String(resultId || '').trim();
  const replyParams = sendReplyParams(replyToMessageId);

  if (id) {
    const sent = await client.sendMedia(numericPeer, id, replyParams);
    return finishGifSend(client, creatorId, numericPeer, sent);
  }

  if (inlineQueryId && inlineResultId) {
    const peer = resolvedPeer;
    const parsedQueryId = parseTlLong(inlineQueryId);
    if (parsedQueryId == null) {
      throw new TelegramWorkerError('Invalid GIF search result', 400);
    }
    const res = await client.call({
      _: 'messages.sendInlineBotResult',
      peer,
      randomId: randomLong(),
      queryId: parsedQueryId,
      id: inlineResultId,
      ...(replyParams
        ? { replyTo: { _: 'inputReplyToMessage', replyToMsgId: replyParams.replyTo } }
        : {}),
    });
    try {
      client.handleClientUpdate(res, true);
    } catch (err) {
      console.warn('[telegram] GIF inline update handle failed:', err.message || err);
    }
    const sentId = extractSentMessageId(res);
    if (Number.isFinite(sentId)) {
      const fetched = await client.getMessages(numericPeer, [sentId]);
      const found = asMessageList(fetched)[0] || null;
      if (found) {
        return finishGifSend(client, creatorId, numericPeer, found);
      }
    }
    const history = await client.getHistory(numericPeer, { limit: 8 });
    const latest = [...history].find((msg) => msg && msg.isOutgoing);
    if (latest) {
      return finishGifSend(client, creatorId, numericPeer, latest);
    }
    throw new TelegramWorkerError('Failed to send GIF', 502);
  }

  throw new TelegramWorkerError('GIF file id or search result is required', 400);
}

module.exports = {
  mapWithLimit,
  TelegramWorkerError,
  describeError,
  startPhoneLogin,
  completePhoneLogin,
  abortPendingLogin,
  persistPendingConnect,
  onCreatorSaved,
  applyReconnectReady,
  attachCreatorClient,
  disconnectCreator,
  getClient,
  listDialogs,
  listChannels,
  listAllDmPeers,
  listRecentDmPeerIds,
  listMessages,
  searchMessagesInChat,
  listChatMembers,
  sendText,
  sendTypingAction,
  sendReaction,
  sendSticker,
  sendGif,
  sendVaultToPeer,
  prepareTelegramPhoto,
  listInstalledStickerSets,
  listStickerSet,
  getCachedStickerMedia,
  listSavedGifs,
  searchGifs,
  getCachedGifMedia,
  uploadVaultMedia,
  deleteSavedVaultMessage,
  getCachedMessageMedia,
  selectChatThumbPrewarmIds,
  streamChatVideo,
  getCachedVaultMedia,
  prewarmVaultThumb,
  deleteText,
  deleteStoredMessages,
  resolveUsername,
  unreadCount,
  startTelegramManager,
  upsertFanProfile,
  loadFanProfile,
  upsertFanNotes,
  isTelegramServicePeer,
  isTelegramServiceDialog,
};
