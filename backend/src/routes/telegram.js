const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/authorize');
const { userCanAccessCreator } = require('../services/creatorAccess');
const { applyModeration } = require('../services/contentModeration');
const { pauseOnHumanSend } = require('../services/aiWarmupRunner');
const {
  TelegramWorkerError,
  describeError,
  startPhoneLogin,
  completePhoneLogin,
  abortPendingLogin,
  persistPendingConnect,
  applyReconnectReady,
  listDialogs,
  listChannels,
  listMessages,
  searchMessagesInChat,
  listChatMembers,
  sendText,
  sendTypingAction,
  sendReaction,
  sendSticker,
  sendGif,
  sendVaultToPeer,
  listInstalledStickerSets,
  listStickerSet,
  getCachedStickerMedia,
  listSavedGifs,
  searchGifs,
  getCachedGifMedia,
  getCachedMessageMedia,
  streamChatVideo,
  deleteText,
  resolveUsername,
  unreadCount,
  disconnectCreator,
  isTelegramServiceDialog,
  loadFanProfile,
  upsertFanNotes,
} = require('../services/telegramWorker');
const fanCrmActivity = require('../services/fanCrmActivity');
const { scheduleHistoryArchive, scheduleSentArchive } = require('../services/fanChatArchive');
const {
  canOpenChatByUsername,
  canSeeTelegramServiceChats,
  redactFan,
  redactDialog,
  redactMessage,
  redactMember,
} = require('../services/telegramFanView');
const {
  B2StorageError,
  vaultOriginalKey,
  vaultThumbKey,
  putVaultObject,
  downloadVaultObjectToFile,
  presignVaultPut,
  headVaultObject,
  presignVaultObject,
  streamVaultObject,
  deleteVaultObjects,
} = require('../services/b2Storage');
const { prepareTelegramVideo, TelegramVideoError } = require('../services/telegramVideo');
const { upsertMessageUnsend } = require('../services/messageUnsend');
const {
  isChatCopyLocked,
  LOCKED_MESSAGE,
} = require('../services/massMessageLocks');

const router = express.Router();

const connectLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: { error: 'Too many Telegram connect attempts, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

function isSingleUnicodeEmoji(value) {
  const s = String(value || '').trim();
  if (!s || s.length > 24) return false;
  if (/\s/.test(s)) return false;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)];
    if (parts.length !== 1) return false;
  }
  return /\p{Extended_Pictographic}/u.test(s) || /\p{Emoji_Presentation}/u.test(s);
}

function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '')
  );
}

function parseReplyToMessageId(value) {
  if (value == null || value === '') return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  const id = Number(raw);
  if (!Number.isFinite(id) || id <= 0 || !Number.isInteger(id)) return null;
  return id;
}

function handleTelegramError(res, err, logLabel) {
  if (
    err instanceof TelegramWorkerError ||
    err instanceof B2StorageError ||
    err instanceof TelegramVideoError
  ) {
    return res.status(err.status || 400).json({ error: err.message });
  }
  console.error(logLabel, err);
  return res.status(400).json({ error: describeError(err) });
}

const FOLDER_NAME_MAX = 120;
const VAULT_UPLOAD_MAX_BYTES = Math.floor(1.5 * 1024 * 1024 * 1024);

function authenticateMedia(req, res, next) {
  if (!req.headers.authorization && typeof req.query.access_token === 'string') {
    req.headers.authorization = `Bearer ${req.query.access_token}`;
  }
  return authenticate(req, res, next);
}

function sendLocalFile(res, filePath, mimeType) {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved);
  const base = path.basename(resolved) || 'media';
  const filename =
    ext || !(mimeType && String(mimeType).startsWith('video/'))
      ? base
      : `${base}.mp4`;
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${String(filename).replace(/"/g, '')}"`
  );
  return res.sendFile(resolved);
}

function isVaultManager(user) {
  return user?.role === 'owner' || user?.role === 'manager';
}

function classifyVaultUpload(mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase();
  const name = String(fileName || '').toLowerCase();
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (
    mime.startsWith('audio/') ||
    /\.(ogg|opus|mp3|m4a|wav|aac)$/i.test(name)
  ) {
    return 'voice';
  }
  return null;
}

function parseVaultByteSize(value) {
  const size = Number(value);
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  return size;
}

function parseVaultDimension(value) {
  if (value == null || value === '') return null;
  const size = Number(value);
  if (!Number.isFinite(size) || size <= 0 || size > 20000) return null;
  return Math.round(size);
}

function parseVaultDuration(value) {
  if (value == null || value === '') return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const rounded = Math.round(seconds);
  if (!Number.isSafeInteger(rounded) || rounded > 2147483647) return null;
  return rounded;
}

function vaultUploadMeta(body) {
  const fileName =
    typeof body?.fileName === 'string' ? body.fileName.trim().slice(0, 255) : '';
  const mimeType =
    typeof body?.mimeType === 'string' ? body.mimeType.trim().slice(0, 200) : '';
  return {
    fileName,
    mimeType,
    contentType: mimeType || 'application/octet-stream',
    kind: classifyVaultUpload(mimeType, fileName),
  };
}

const VAULT_ITEM_RETURNING = `id, "folderId", "savedMessageId", "fileUniqueId", kind,
  "fileName", duration, width, height, "uploadedBy", "createdAt", FALSE AS sent`;

function parseVaultItemIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || '').trim()).filter(isValidUuid))];
}

async function removeVaultItems(creatorId, itemIds) {
  const existing = await pool.query(
    `SELECT id, "storageKey", "thumbKey"
     FROM telegram_vault_items
     WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
    [creatorId, itemIds]
  );
  if (existing.rows.length === 0) return 0;
  const keys = [];
  for (const row of existing.rows) {
    if (row.storageKey) keys.push(row.storageKey);
    if (row.thumbKey) keys.push(row.thumbKey);
  }
  await deleteVaultObjects(keys);
  await pool.query(
    `DELETE FROM telegram_vault_items
     WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
    [creatorId, existing.rows.map((row) => row.id)]
  );
  return existing.rows.length;
}

async function loadTelegramCreator(id) {
  const result = await pool.query(
    `SELECT id, "displayName", platform FROM creators WHERE id = $1`,
    [id]
  );
  if (result.rows.length === 0) {
    return { error: { status: 404, message: 'Creator not found' } };
  }
  if (result.rows[0].platform !== 'telegram') {
    return { error: { status: 400, message: 'Creator is not a Telegram account' } };
  }
  return { creator: result.rows[0] };
}

async function requireTelegramCreator(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    res.status(400).json({ error: 'Invalid creator ID' });
    return null;
  }
  const allowed = await userCanAccessCreator(req.user, id);
  if (!allowed) {
    res.status(403).json({ error: 'You do not have access to this creator' });
    return null;
  }
  const loaded = await loadTelegramCreator(id);
  if (loaded.error) {
    res.status(loaded.error.status).json({ error: loaded.error.message });
    return null;
  }
  return loaded.creator;
}

function serializeVaultFolder(row) {
  const coverKind = row.coverKind === 'photo' || row.coverKind === 'video' ? row.coverKind : null;
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    coverItemId: row.coverItemId || null,
    coverKind,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function queryVaultFolders(db, creatorId, folderId = null) {
  const vals = [creatorId];
  let where = 'f."creatorId" = $1';
  if (folderId) {
    vals.push(folderId);
    where += ` AND f.id = $${vals.length}`;
  }
  return db.query(
    `SELECT f.id, f.name, f."sortOrder", f."createdAt", f."updatedAt",
            cover.id AS "coverItemId",
            cover.kind AS "coverKind"
     FROM telegram_vault_folders f
     LEFT JOIN LATERAL (
       SELECT i.id, i.kind
       FROM telegram_vault_items i
       WHERE i."folderId" = f.id
         AND i."creatorId" = f."creatorId"
         AND i.kind IN ('photo', 'video')
       ORDER BY i."createdAt" DESC
       LIMIT 1
     ) cover ON TRUE
     WHERE ${where}
     ORDER BY f."sortOrder" ASC, f."createdAt" ASC`,
    vals
  );
}

function serializeVaultItem(row) {
  return {
    id: row.id,
    folderId: row.folderId || null,
    savedMessageId: row.savedMessageId,
    fileUniqueId: row.fileUniqueId || null,
    kind: row.kind,
    fileName: row.fileName || null,
    duration: row.duration,
    width: row.width,
    height: row.height,
    uploadedBy: row.uploadedBy || null,
    createdAt: row.createdAt,
    sent: Boolean(row.sent),
  };
}

async function recordVaultSent({ creatorId, fanId, itemIds, userId }) {
  const ids = (itemIds || []).filter((id) => isValidUuid(id));
  if (!ids.length) return;
  await pool.query(
    `INSERT INTO telegram_vault_sent ("creatorId", "fanId", "itemId", "sentByUserId")
     SELECT $1, $2, x.item_id, $3
     FROM unnest($4::uuid[]) AS x(item_id)
     ON CONFLICT ("creatorId", "fanId", "itemId")
     DO UPDATE SET
       "sentByUserId" = COALESCE(EXCLUDED."sentByUserId", telegram_vault_sent."sentByUserId"),
       "sentAt" = NOW()`,
    [creatorId, String(fanId), userId || null, ids]
  );
}

router.post(
  '/connect/telegram/start',
  authenticate,
  requirePermission('creators.manage'),
  connectLimiter,
  async (req, res) => {
    const { accountId, phone } = req.body || {};
    if (!isValidUuid(accountId)) {
      return res.status(400).json({ error: 'Invalid account ID' });
    }
    try {
      const result = await startPhoneLogin({ accountId, phone });
      return res.json(result);
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram connect start error:');
    }
  }
);

router.post(
  '/connect/telegram/complete',
  authenticate,
  requirePermission('creators.manage'),
  connectLimiter,
  async (req, res) => {
    const { accountId, code, password } = req.body || {};
    if (!isValidUuid(accountId)) {
      return res.status(400).json({ error: 'Invalid account ID' });
    }
    try {
      const result = await completePhoneLogin({ accountId, code, password });
      if (result.status !== 'ready') {
        return res.json({ status: result.status });
      }
      const pending = await persistPendingConnect({
        accountId,
        createdBy: req.user.id,
        user: result.user,
        phone: result.phone,
        storageKey: result.storageKey,
        encryptedSession: result.encryptedSession,
        avatarUrl: result.avatarUrl || null,
      });
      return res.status(201).json({
        status: 'ready',
        ...pending,
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram connect complete error:');
    }
  }
);

router.post(
  '/connect/telegram/abort',
  authenticate,
  requirePermission('creators.manage'),
  async (req, res) => {
    const { accountId } = req.body || {};
    if (!isValidUuid(accountId)) {
      return res.status(400).json({ error: 'Invalid account ID' });
    }
    await abortPendingLogin(accountId);
    return res.json({ ok: true });
  }
);

router.post(
  '/:id/telegram/reconnect/start',
  authenticate,
  requirePermission('creators.manage'),
  connectLimiter,
  async (req, res) => {
    const { id } = req.params;
    const { phone } = req.body || {};
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const creator = await pool.query(
        `SELECT id, platform FROM creators WHERE id = $1`,
        [id]
      );
      if (creator.rows.length === 0) {
        return res.status(404).json({ error: 'Creator not found' });
      }
      if (creator.rows[0].platform !== 'telegram') {
        return res.status(400).json({ error: 'Creator is not a Telegram account' });
      }
      await disconnectCreator(id);
      const result = await startPhoneLogin({
        accountId: id,
        phone,
        storageKey: id,
        wipeStorage: true,
      });
      return res.json(result);
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram reconnect start error:');
    }
  }
);

router.post(
  '/:id/telegram/reconnect/complete',
  authenticate,
  requirePermission('creators.manage'),
  connectLimiter,
  async (req, res) => {
    const { id } = req.params;
    const { code, password } = req.body || {};
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const creator = await pool.query(
        `SELECT id, platform FROM creators WHERE id = $1`,
        [id]
      );
      if (creator.rows.length === 0) {
        return res.status(404).json({ error: 'Creator not found' });
      }
      if (creator.rows[0].platform !== 'telegram') {
        return res.status(400).json({ error: 'Creator is not a Telegram account' });
      }
      const result = await completePhoneLogin({
        accountId: id,
        code,
        password,
      });
      if (result.status !== 'ready') {
        return res.json({ status: result.status });
      }
      const row = await applyReconnectReady(id, result);
      return res.json({
        status: 'ready',
        creator: {
          id: row.id,
          displayName: row.displayName,
          username: row.username,
          platform: row.platform,
          connectionStatus: row.connectionStatus,
          postLoginUrl: row.postLoginUrl,
          avatarUrl: row.avatarUrl,
          avatarSource: row.avatarSource,
          staffCount: row.staffCount,
          accountId: row.accountId,
          partitionId: row.partitionId,
          loginEmail: row.loginEmail,
          lastValidatedAt: row.lastValidatedAt,
          authRefreshState: row.authRefreshState,
          accessTokenExpiresAt: row.accessTokenExpiresAt,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram reconnect complete error:');
    }
  }
);

router.get(
  '/:id/telegram/channels',
  authenticate,
  requirePermission('mass_messages.send'),
  async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const channels = await listChannels(id, {
        limit: Number(req.query.limit) || 200,
      });
      return res.json({ channels });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram channels error:');
    }
  }
);

router.get(
  '/:id/telegram/dialogs',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const dialogs = await listDialogs(id, {
        limit: Number(req.query.limit) || 80,
      });
      const visible = canSeeTelegramServiceChats(req.user)
        ? dialogs
        : dialogs.filter((dialog) => !isTelegramServiceDialog(dialog));
      return res.json({
        dialogs: visible.map((dialog) => redactDialog(dialog, req.user)),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram dialogs error:');
    }
  }
);

router.get(
  '/:id/telegram/dialogs/:peerId/messages',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      if (
        !canSeeTelegramServiceChats(req.user) &&
        isTelegramServiceDialog({ peerId, kind: 'dm' })
      ) {
        return res.status(403).json({ error: 'You do not have access to this chat' });
      }
      const offsetId = req.query.offsetId ? String(req.query.offsetId) : undefined;
      const offsetDateRaw = Number(req.query.offsetDate);
      const result = await listMessages(id, peerId, {
        limit: Number(req.query.limit) || 50,
        offsetId,
        offsetDate: Number.isFinite(offsetDateRaw) ? offsetDateRaw : undefined,
      });
      if (
        !canSeeTelegramServiceChats(req.user) &&
        isTelegramServiceDialog({
          peerId: result.peerId,
          kind: result.kind,
          displayName: result.fan?.displayName,
          username: result.fan?.username,
        })
      ) {
        return res.status(403).json({ error: 'You do not have access to this chat' });
      }
      const visibleMessages = result.messages.map((msg) => redactMessage(msg, req.user));
      if (result.kind !== 'channel') {
        scheduleHistoryArchive({
          creatorId: id,
          platform: 'telegram',
          platformChatId: result.peerId || peerId,
          platformFanId: result.fan?.telegramUserId || peerId,
          fanUsername: result.fan?.username || null,
          fanLabel: result.fan?.displayName || result.fan?.nickname || '',
          rawMessages: visibleMessages,
        });
      }
      return res.json({
        peerId: result.peerId,
        kind: result.kind || 'dm',
        canPost: result.canPost !== false,
        fan: redactFan(result.fan, req.user),
        messages: visibleMessages,
        next: result.next || null,
        hasMore: Boolean(result.hasMore),
        ...(Number.isFinite(result.readOutboxMaxId)
          ? { readOutboxMaxId: result.readOutboxMaxId }
          : {}),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram messages error:');
    }
  }
);

router.get(
  '/:id/telegram/dialogs/:peerId/messages/search',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId } = req.params;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    if (!q) {
      return res.status(400).json({ error: 'q is required' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      if (
        !canSeeTelegramServiceChats(req.user) &&
        isTelegramServiceDialog({ peerId, kind: 'dm' })
      ) {
        return res.status(403).json({ error: 'You do not have access to this chat' });
      }
      const offsetRaw = Number(req.query.offset);
      const result = await searchMessagesInChat(id, peerId, {
        query: q,
        limit: Number(req.query.limit) || 30,
        offset: Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : undefined,
      });
      const visibleMessages = result.messages.map((msg) => redactMessage(msg, req.user));
      if (result.kind !== 'channel') {
        scheduleHistoryArchive({
          creatorId: id,
          platform: 'telegram',
          platformChatId: result.peerId || peerId,
          platformFanId: peerId,
          rawMessages: visibleMessages,
        });
      }
      return res.json({
        peerId: result.peerId,
        kind: result.kind || 'dm',
        messages: visibleMessages,
        nextOffset: result.nextOffset,
        hasMore: Boolean(result.hasMore),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Search Telegram messages error:');
    }
  }
);

router.get(
  '/:id/telegram/dialogs/:peerId/members',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const result = await listChatMembers(id, peerId);
      return res.json({
        peerId: result.peerId,
        memberCount: result.memberCount,
        members: result.members.map((member) => redactMember(member, req.user)),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram group members error:');
    }
  }
);

router.get(
  '/:id/telegram/dialogs/:peerId/messages/:messageId/media',
  authenticateMedia,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId, messageId } = req.params;
    const variant = req.query.variant === 'full' ? 'full' : 'thumb';
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      if (variant === 'full') {
        const rangeHeader = Array.isArray(req.headers.range)
          ? req.headers.range[0]
          : req.headers.range;
        const streamed = await streamChatVideo(res, id, peerId, messageId, rangeHeader);
        if (streamed?.streamed) return undefined;
        if (streamed?.file) {
          return sendLocalFile(res, streamed.file.filePath, streamed.file.mimeType);
        }
      }
      const media = await getCachedMessageMedia(id, peerId, messageId, variant);
      return sendLocalFile(res, media.filePath, media.mimeType);
    } catch (err) {
      return handleTelegramError(res, err, 'Get Telegram chat media error:');
    }
  }
);

router.post(
  '/:id/telegram/dialogs/:peerId/messages',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId } = req.params;
    const { text, englishText, vaultIds, replyToMessageId: replyToRaw } = req.body || {};
    const trimmed = typeof text === 'string' ? text.trim() : '';
    const vaultIdList = Array.isArray(vaultIds)
      ? [...new Set(vaultIds.map((value) => String(value || '').trim()).filter(isValidUuid))]
      : [];
    const replyToMessageId = parseReplyToMessageId(replyToRaw);
    if (replyToMessageId === null) {
      return res.status(400).json({ error: 'Invalid replyToMessageId' });
    }
    if (!trimmed && vaultIdList.length === 0) {
      return res.status(400).json({ error: 'Message text or vault media is required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;

      if (trimmed) {
        const moderation = await applyModeration({
          germanText: trimmed,
          englishText: typeof englishText === 'string' ? englishText : '',
          userId: req.user.id,
          creatorId: id,
          platform: 'telegram',
          chatId: String(peerId),
          fanId: String(peerId),
          fanUsername: null,
          creatorName: creator.displayName,
          chatterName: req.user.name || null,
        });
        if (moderation.blocked) {
          return res.status(403).json({
            error: moderation.message,
            code: 'CONTENT_BLOCKED',
            matchedKeyword: moderation.matchedKeyword,
            matchedStage: moderation.matchedStage,
          });
        }
      }

      if (vaultIdList.length === 0) {
        const message = await sendText(id, peerId, trimmed, { replyToMessageId });
        const visible = redactMessage(message, req.user);
        scheduleSentArchive({
          creatorId: id,
          platform: 'telegram',
          platformChatId: peerId,
          platformFanId: peerId,
          rawMessages: [visible],
          englishDraft: typeof englishText === 'string' ? englishText : '',
          chatter: req.user,
        });
        void pauseOnHumanSend(id, 'telegram', peerId);
        return res.status(201).json({
          message: visible,
          messages: [visible],
        });
      }

      const items = await pool.query(
        `SELECT id, kind, "storageKey", "thumbKey", "fileName", "mimeType"
         FROM telegram_vault_items
         WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
        [id, vaultIdList]
      );
      if (items.rows.length !== vaultIdList.length) {
        return res.status(400).json({ error: 'One or more vault items were not found' });
      }
      const byId = new Map(items.rows.map((row) => [row.id, row]));
      const ordered = vaultIdList.map((itemId) => byId.get(itemId)).filter(Boolean);
      const sent = await sendVaultToPeer(id, peerId, {
        items: ordered,
        caption: trimmed,
        replyToMessageId,
      });
      await recordVaultSent({
        creatorId: id,
        fanId: peerId,
        itemIds: ordered.map((row) => row.id),
        userId: req.user.id,
      });
      const messages = sent.map((msg) => redactMessage(msg, req.user));
      scheduleSentArchive({
        creatorId: id,
        platform: 'telegram',
        platformChatId: peerId,
        platformFanId: peerId,
        rawMessages: messages,
        englishDraft: typeof englishText === 'string' ? englishText : '',
        chatter: req.user,
      });
      void pauseOnHumanSend(id, 'telegram', peerId);
      return res.status(201).json({
        message: messages[0] || null,
        messages,
        vaultIds: ordered.map((row) => row.id),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Send Telegram message error:');
    }
  }
);

router.post(
  '/:id/telegram/dialogs/:peerId/typing',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId } = req.params;
    const active = req.body?.active !== false;
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      await sendTypingAction(id, peerId, active);
      return res.status(204).end();
    } catch (err) {
      return handleTelegramError(res, err, 'Send Telegram typing error:');
    }
  }
);

router.get(
  '/:id/telegram/stickers/sets',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const sets = await listInstalledStickerSets(creator.id);
      return res.json({ sets });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram sticker sets error:');
    }
  }
);

router.get(
  '/:id/telegram/stickers/sets/:shortName',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const set = await listStickerSet(creator.id, req.params.shortName);
      return res.json(set);
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram sticker set error:');
    }
  }
);

router.get(
  '/:id/telegram/stickers/:uniqueId/media',
  authenticateMedia,
  requirePermission('creators.view'),
  async (req, res) => {
    const variant = req.query.variant === 'full' ? 'full' : 'thumb';
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const media = await getCachedStickerMedia(creator.id, req.params.uniqueId, variant);
      return sendLocalFile(res, media.filePath, media.mimeType);
    } catch (err) {
      return handleTelegramError(res, err, 'Get Telegram sticker media error:');
    }
  }
);

router.post(
  '/:id/telegram/dialogs/:peerId/stickers',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { peerId } = req.params;
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
    const replyToMessageId = parseReplyToMessageId(req.body?.replyToMessageId);
    if (!fileId) {
      return res.status(400).json({ error: 'fileId is required' });
    }
    if (replyToMessageId === null) {
      return res.status(400).json({ error: 'Invalid replyToMessageId' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const message = await sendSticker(creator.id, peerId, fileId, { replyToMessageId });
      return res.status(201).json({
        message: redactMessage(message, req.user),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Send Telegram sticker error:');
    }
  }
);

router.get(
  '/:id/telegram/gifs',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const result = await listSavedGifs(creator.id);
      return res.json(result);
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram saved GIFs error:');
    }
  }
);

router.get(
  '/:id/telegram/gifs/search',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const offset = typeof req.query.offset === 'string' ? req.query.offset : '';
    if (!q) {
      return res.status(400).json({ error: 'q is required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const result = await searchGifs(creator.id, q, offset);
      return res.json(result);
    } catch (err) {
      return handleTelegramError(res, err, 'Search Telegram GIFs error:');
    }
  }
);

router.get(
  '/:id/telegram/gifs/:uniqueId/media',
  authenticateMedia,
  requirePermission('creators.view'),
  async (req, res) => {
    const variant = req.query.variant === 'full' ? 'full' : 'thumb';
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const media = await getCachedGifMedia(creator.id, req.params.uniqueId, variant);
      return sendLocalFile(res, media.filePath, media.mimeType);
    } catch (err) {
      return handleTelegramError(res, err, 'Get Telegram GIF media error:');
    }
  }
);

router.post(
  '/:id/telegram/dialogs/:peerId/gifs',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { peerId } = req.params;
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
    const queryId = typeof req.body?.queryId === 'string' ? req.body.queryId.trim() : '';
    const resultId = typeof req.body?.resultId === 'string' ? req.body.resultId.trim() : '';
    const replyToMessageId = parseReplyToMessageId(req.body?.replyToMessageId);
    if (!fileId && !(queryId && resultId)) {
      return res.status(400).json({ error: 'fileId or queryId and resultId are required' });
    }
    if (replyToMessageId === null) {
      return res.status(400).json({ error: 'Invalid replyToMessageId' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const message = await sendGif(creator.id, peerId, {
        fileId,
        queryId,
        resultId,
        replyToMessageId,
      });
      return res.status(201).json({
        message: redactMessage(message, req.user),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Send Telegram GIF error:');
    }
  }
);

router.delete(
  '/:id/telegram/dialogs/:peerId/messages/:messageId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId, messageId } = req.params;
    const { originalText, messageSentAt } = req.body || {};
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      if (
        await isChatCopyLocked(id, 'telegram', {
          telegramMessageId: messageId,
        })
      ) {
        return res.status(409).json({ error: LOCKED_MESSAGE });
      }
      await deleteText(id, peerId, messageId);
      let unsend = null;
      try {
        unsend = await upsertMessageUnsend({
          creatorId: id,
          platform: 'telegram',
          chatId: String(peerId),
          platformMessageId: String(messageId),
          originalText,
          messageSentAt,
          user: req.user,
        });
      } catch (auditErr) {
        console.error('Persist Telegram message unsend error:', auditErr);
      }
      return res.json({ ok: true, unsend });
    } catch (err) {
      return handleTelegramError(res, err, 'Delete Telegram message error:');
    }
  }
);

router.put(
  '/:id/telegram/dialogs/:peerId/messages/:messageId/reaction',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, peerId, messageId } = req.params;
    const rawEmoji = req.body?.emoji;
    let emoji = null;
    if (rawEmoji != null && String(rawEmoji).trim() !== '') {
      emoji = String(rawEmoji).trim();
      if (!isSingleUnicodeEmoji(emoji)) {
        return res.status(400).json({ error: 'Reaction must be a single emoji' });
      }
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      if (
        !canSeeTelegramServiceChats(req.user) &&
        isTelegramServiceDialog({ peerId, kind: 'dm' })
      ) {
        return res.status(403).json({ error: 'You do not have access to this chat' });
      }
      const message = await sendReaction(id, peerId, messageId, emoji);
      return res.json({ message: redactMessage(message, req.user) });
    } catch (err) {
      return handleTelegramError(res, err, 'Set Telegram reaction error:');
    }
  }
);

router.patch(
  '/:id/telegram/fans/:telegramUserId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id, telegramUserId } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    const fanId = String(telegramUserId || '').trim();
    if (!fanId) {
      return res.status(400).json({ error: 'telegramUserId is required' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const nickname =
        typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : undefined;
      const notes =
        typeof req.body?.notes === 'string' ? req.body.notes : undefined;
      if (nickname === undefined && notes === undefined) {
        return res.status(400).json({ error: 'nickname or notes is required' });
      }

      const existing = await pool.query(
        `SELECT p."telegramUserId", p.nickname, p."displayName", p.username,
                COALESCE(n.notes, '') AS notes
         FROM telegram_fan_profiles p
         LEFT JOIN telegram_fan_notes n ON n."telegramUserId" = p."telegramUserId"
         WHERE p."creatorId" = $1 AND p."telegramUserId" = $2`,
        [id, fanId]
      );
      const previous = existing.rows[0] || null;
      if (!previous) {
        await pool.query(
          `INSERT INTO telegram_fan_profiles (
             "creatorId", "telegramUserId", "displayName", nickname
           )
           VALUES ($1, $2, $3, $4)`,
          [id, fanId, 'Fan', nickname || '']
        );
      } else if (nickname !== undefined) {
        await pool.query(
          `UPDATE telegram_fan_profiles
           SET nickname = $3, "updatedAt" = NOW()
           WHERE "creatorId" = $1 AND "telegramUserId" = $2`,
          [id, fanId, nickname]
        );
      }

      if (notes !== undefined) {
        await upsertFanNotes(fanId, notes);
      }

      const events = [];
      const fanLabel =
        (nickname !== undefined && nickname.trim()) ||
        fanCrmActivity.textValue(previous?.nickname).trim() ||
        fanCrmActivity.textValue(previous?.displayName).trim() ||
        fanCrmActivity.textValue(previous?.username).trim();
      const base = {
        ...fanCrmActivity.actorFrom(req.user),
        creatorId: id,
        platform: 'telegram',
        fanId,
        fanLabel,
      };
      if (nickname !== undefined) {
        const prevName = previous ? fanCrmActivity.textValue(previous.nickname) : '';
        if (!previous || prevName !== nickname) {
          if (previous || nickname) {
            events.push({
              ...base,
              action: 'rename',
              previousValue: prevName,
              nextValue: nickname,
            });
          }
        }
      }
      if (notes !== undefined) {
        const prevNotes = previous ? fanCrmActivity.textValue(previous.notes) : '';
        const action = previous
          ? fanCrmActivity.noteAction(prevNotes, notes)
          : notes.trim()
            ? 'note_add'
            : null;
        if (action) {
          events.push({
            ...base,
            action,
            previousValue: prevNotes,
            nextValue: notes,
          });
        }
      }
      await fanCrmActivity.recordFanCrmEvents(events);

      const row = await loadFanProfile(id, fanId);
      return res.json({ fan: redactFan(row, req.user) });
    } catch (err) {
      return handleTelegramError(res, err, 'Update Telegram fan error:');
    }
  }
);

router.post(
  '/:id/telegram/resolve-username',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    if (!canOpenChatByUsername(req.user)) {
      return res.status(403).json({ error: 'Only owners and managers can open chats by username' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const resolved = await resolveUsername(id, req.body?.username);
      return res.json({
        peerId: resolved.peerId,
        fan: redactFan(resolved.fan, req.user),
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Resolve Telegram username error:');
    }
  }
);

router.get(
  '/:id/telegram/unread',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const counts = await unreadCount(id, {
        hideService: !canSeeTelegramServiceChats(req.user),
      });
      return res.json(counts);
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram unread error:');
    }
  }
);

router.get(
  '/:id/telegram/badges',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'Invalid creator ID' });
    }
    try {
      const allowed = await userCanAccessCreator(req.user, id);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      const counts = await unreadCount(id, {
        hideService: !canSeeTelegramServiceChats(req.user),
      });
      return res.json(counts);
    } catch (err) {
      return handleTelegramError(res, err, 'Telegram badges error:');
    }
  }
);

router.get(
  '/:id/telegram/vault/folders',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      let result = await queryVaultFolders(pool, creator.id);
      if (result.rows.length === 0) {
        await pool.query(
          `INSERT INTO telegram_vault_folders ("creatorId", name, "sortOrder", "createdBy", "updatedBy")
           VALUES ($1, 'Vault', 0, $2, $2)`,
          [creator.id, req.user.id]
        );
        result = await queryVaultFolders(pool, creator.id);
      }
      return res.json({ folders: result.rows.map(serializeVaultFolder) });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram vault folders error:');
    }
  }
);

router.post(
  '/:id/telegram/vault/folders',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Folder name is required' });
    }
    if (name.length > FOLDER_NAME_MAX) {
      return res.status(400).json({ error: `Folder name must be ${FOLDER_NAME_MAX} characters or fewer` });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const sort = await pool.query(
        `SELECT COALESCE(MAX("sortOrder"), -1) + 1 AS next
         FROM telegram_vault_folders WHERE "creatorId" = $1`,
        [creator.id]
      );
      const created = await pool.query(
        `INSERT INTO telegram_vault_folders ("creatorId", name, "sortOrder", "createdBy", "updatedBy")
         VALUES ($1, $2, $3, $4, $4)
         RETURNING id`,
        [creator.id, name, Number(sort.rows[0]?.next) || 0, req.user.id]
      );
      const loaded = await queryVaultFolders(pool, creator.id, created.rows[0].id);
      return res.status(201).json({ folder: serializeVaultFolder(loaded.rows[0]) });
    } catch (err) {
      return handleTelegramError(res, err, 'Create Telegram vault folder error:');
    }
  }
);

router.put(
  '/:id/telegram/vault/folders/order',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : null;
    if (!raw?.length || raw.some((id) => !isValidUuid(id))) {
      return res.status(400).json({ error: 'Folder ids are required' });
    }
    const ids = raw.map((id) => String(id).toLowerCase());
    if (new Set(ids).size !== ids.length) {
      return res.status(400).json({ error: 'Folder ids must be unique' });
    }
    let client;
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      client = await pool.connect();
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT id FROM telegram_vault_folders WHERE "creatorId" = $1`,
        [creator.id]
      );
      const existingIds = new Set(existing.rows.map((row) => String(row.id).toLowerCase()));
      if (existingIds.size !== ids.length || ids.some((id) => !existingIds.has(id))) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Folder order must include every folder' });
      }
      await client.query(
        `UPDATE telegram_vault_folders AS f
         SET "sortOrder" = (v.ord - 1)::int, "updatedBy" = $3, "updatedAt" = NOW()
         FROM unnest($2::uuid[]) WITH ORDINALITY AS v(id, ord)
         WHERE f.id = v.id AND f."creatorId" = $1`,
        [creator.id, ids, req.user.id]
      );
      const listed = await queryVaultFolders(client, creator.id);
      await client.query('COMMIT');
      return res.json({ folders: listed.rows.map(serializeVaultFolder) });
    } catch (err) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // connection already closed
        }
      }
      return handleTelegramError(res, err, 'Reorder Telegram vault folders error:');
    } finally {
      client?.release();
    }
  }
);

router.patch(
  '/:id/telegram/vault/folders/:folderId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { folderId } = req.params;
    if (!isValidUuid(folderId)) {
      return res.status(400).json({ error: 'Invalid folder ID' });
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Folder name is required' });
    }
    if (name.length > FOLDER_NAME_MAX) {
      return res.status(400).json({ error: `Folder name must be ${FOLDER_NAME_MAX} characters or fewer` });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const updated = await pool.query(
        `UPDATE telegram_vault_folders
         SET name = $3, "updatedBy" = $4, "updatedAt" = NOW()
         WHERE id = $1 AND "creatorId" = $2
         RETURNING id`,
        [folderId, creator.id, name, req.user.id]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      const loaded = await queryVaultFolders(pool, creator.id, folderId);
      return res.json({ folder: serializeVaultFolder(loaded.rows[0]) });
    } catch (err) {
      return handleTelegramError(res, err, 'Update Telegram vault folder error:');
    }
  }
);

router.delete(
  '/:id/telegram/vault/folders/:folderId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { folderId } = req.params;
    if (!isValidUuid(folderId)) {
      return res.status(400).json({ error: 'Invalid folder ID' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const deleted = await pool.query(
        `DELETE FROM telegram_vault_folders
         WHERE id = $1 AND "creatorId" = $2
         RETURNING id`,
        [folderId, creator.id]
      );
      if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      return res.json({ ok: true });
    } catch (err) {
      return handleTelegramError(res, err, 'Delete Telegram vault folder error:');
    }
  }
);

router.get(
  '/:id/telegram/vault',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const folderId =
      typeof req.query.folderId === 'string' && isValidUuid(req.query.folderId)
        ? req.query.folderId
        : null;
    const kind =
      req.query.kind === 'photo' ||
      req.query.kind === 'video' ||
      req.query.kind === 'voice'
        ? req.query.kind
        : null;
    const fanId =
      typeof req.query.fanId === 'string' && req.query.fanId.trim()
        ? req.query.fanId.trim()
        : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 120);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const vals = [creator.id];
      const where = ['i."creatorId" = $1'];
      if (folderId) {
        vals.push(folderId);
        where.push(`i."folderId" = $${vals.length}`);
      }
      if (kind) {
        vals.push(kind);
        where.push(`i.kind = $${vals.length}`);
      }
      vals.push(limit);
      const limitIdx = vals.length;
      vals.push(offset);
      const offsetIdx = vals.length;
      let sentJoin = '';
      let sentSelect = 'FALSE AS sent';
      if (fanId) {
        vals.push(fanId);
        sentJoin = `LEFT JOIN telegram_vault_sent s
          ON s."itemId" = i.id AND s."creatorId" = i."creatorId" AND s."fanId" = $${vals.length}`;
        sentSelect = 's.id IS NOT NULL AS sent';
      }
      const result = await pool.query(
        `SELECT i.id, i."folderId", i."savedMessageId", i."fileUniqueId", i.kind,
                i."fileName", i.duration, i.width, i.height, i."uploadedBy", i."createdAt",
                ${sentSelect}
         FROM telegram_vault_items i
         ${sentJoin}
         WHERE ${where.join(' AND ')}
         ORDER BY i."createdAt" DESC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        vals
      );
      return res.json({
        items: result.rows.map(serializeVaultItem),
        hasMore: result.rows.length === limit,
      });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram vault error:');
    }
  }
);

function vaultUploadSizeError(byteSize) {
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) return 'byteSize is required';
  if (byteSize > VAULT_UPLOAD_MAX_BYTES) return 'Files must be 1.5 GB or smaller';
  return null;
}

async function findVaultFolder(creatorId, folderId) {
  const folder = await pool.query(
    `SELECT id FROM telegram_vault_folders WHERE id = $1 AND "creatorId" = $2`,
    [folderId, creatorId]
  );
  return folder.rows[0] || null;
}

async function storePlayableVaultVideo({
  kind,
  storageKey,
  fileName,
  contentType,
  byteSize,
  width,
  height,
  duration,
  hasThumb,
  creatorId,
  itemId,
}) {
  if (kind !== 'video') {
    return {
      byteSize,
      fileName: fileName || null,
      contentType,
      width,
      height,
      duration,
      thumbKey: hasThumb ? vaultThumbKey(creatorId, itemId) : null,
    };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domx-vault-video-'));
  try {
    const src = path.join(dir, 'upload');
    await downloadVaultObjectToFile(storageKey, src);
    const prepared = await prepareTelegramVideo(src, dir, { fileName });
    let nextSize = byteSize;
    if (prepared.rewritten) {
      nextSize = await putVaultObject(storageKey, prepared.filePath, 'video/mp4');
    }
    let thumbKey = hasThumb ? vaultThumbKey(creatorId, itemId) : null;
    if (!thumbKey && prepared.thumbPath) {
      thumbKey = vaultThumbKey(creatorId, itemId);
      await putVaultObject(thumbKey, prepared.thumbPath, 'image/jpeg');
    }
    return {
      byteSize: nextSize,
      fileName: prepared.fileName,
      contentType: 'video/mp4',
      width: prepared.width || width,
      height: prepared.height || height,
      duration: prepared.duration || duration,
      thumbKey,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function findVaultItemRow(creatorId, itemId) {
  const existing = await pool.query(
    `SELECT ${VAULT_ITEM_RETURNING}
     FROM telegram_vault_items
     WHERE id = $1 AND "creatorId" = $2`,
    [itemId, creatorId]
  );
  return existing.rows[0] || null;
}

router.post(
  '/:id/telegram/vault/upload-session',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const folderId = isValidUuid(req.body?.folderId) ? req.body.folderId : null;
    if (!folderId) {
      return res.status(400).json({ error: 'folderId is required' });
    }
    const byteSize = parseVaultByteSize(req.body?.byteSize);
    const sizeError = vaultUploadSizeError(byteSize);
    if (sizeError) {
      return res.status(400).json({ error: sizeError });
    }
    const meta = vaultUploadMeta(req.body);
    if (!meta.kind) {
      return res.status(400).json({ error: 'Only photos, videos, and audio can be added to the vault' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const folder = await findVaultFolder(creator.id, folderId);
      if (!folder) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      const itemId = crypto.randomUUID();
      const original = await presignVaultPut(
        vaultOriginalKey(creator.id, itemId),
        meta.contentType
      );
      let thumb = null;
      if (meta.kind === 'photo' || meta.kind === 'video') {
        thumb = await presignVaultPut(vaultThumbKey(creator.id, itemId), 'image/jpeg');
      }
      return res.status(201).json({
        itemId,
        kind: meta.kind,
        original: { url: original.url, contentType: original.contentType },
        thumb: thumb ? { url: thumb.url, contentType: thumb.contentType } : null,
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Start Telegram vault upload error:');
    }
  }
);

router.post(
  '/:id/telegram/vault/complete',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const itemId = isValidUuid(req.body?.itemId) ? req.body.itemId : null;
    const folderId = isValidUuid(req.body?.folderId) ? req.body.folderId : null;
    if (!itemId) {
      return res.status(400).json({ error: 'Invalid vault item ID' });
    }
    if (!folderId) {
      return res.status(400).json({ error: 'folderId is required' });
    }
    const byteSize = parseVaultByteSize(req.body?.byteSize);
    const sizeError = vaultUploadSizeError(byteSize);
    if (sizeError) {
      return res.status(400).json({ error: sizeError });
    }
    const meta = vaultUploadMeta(req.body);
    if (!meta.kind) {
      return res.status(400).json({ error: 'Only photos, videos, and audio can be added to the vault' });
    }
    const hasThumb = req.body?.hasThumb === true && meta.kind !== 'voice';
    const width = parseVaultDimension(req.body?.width);
    const height = parseVaultDimension(req.body?.height);
    const duration = meta.kind === 'video' ? parseVaultDuration(req.body?.duration) : null;
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const existing = await findVaultItemRow(creator.id, itemId);
      if (existing) {
        return res.json({ item: serializeVaultItem(existing) });
      }
      const folder = await findVaultFolder(creator.id, folderId);
      if (!folder) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      const storageKey = vaultOriginalKey(creator.id, itemId);
      const thumbKey = hasThumb ? vaultThumbKey(creator.id, itemId) : null;
      const stored = await headVaultObject(storageKey);
      if (stored.contentLength !== byteSize) {
        return res.status(400).json({ error: 'Uploaded file size does not match' });
      }
      if (thumbKey) {
        await headVaultObject(thumbKey);
      }
      const storedVideo = await storePlayableVaultVideo({
        kind: meta.kind,
        storageKey,
        fileName: meta.fileName,
        contentType: meta.contentType,
        byteSize: stored.contentLength,
        width,
        height,
        duration,
        hasThumb,
        creatorId: creator.id,
        itemId,
      });
      try {
        const inserted = await pool.query(
          `INSERT INTO telegram_vault_items (
             id, "creatorId", "folderId", "savedMessageId", kind, "fileName",
             "mimeType", "storageKey", "thumbKey", "byteSize", width, height,
             duration, "uploadedBy"
           )
           VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING ${VAULT_ITEM_RETURNING}`,
          [
            itemId,
            creator.id,
            folderId,
            meta.kind,
            storedVideo.fileName,
            storedVideo.contentType,
            storageKey,
            storedVideo.thumbKey,
            storedVideo.byteSize,
            storedVideo.width,
            storedVideo.height,
            storedVideo.duration,
            req.user.id,
          ]
        );
        return res.status(201).json({ item: serializeVaultItem(inserted.rows[0]) });
      } catch (err) {
        if (err?.code === '23505') {
          const raced = await findVaultItemRow(creator.id, itemId);
          if (raced) return res.json({ item: serializeVaultItem(raced) });
        }
        throw err;
      }
    } catch (err) {
      return handleTelegramError(res, err, 'Complete Telegram vault upload error:');
    }
  }
);

router.post(
  '/:id/telegram/vault/upload-abort',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const itemId = isValidUuid(req.body?.itemId) ? req.body.itemId : null;
    if (!itemId) {
      return res.status(400).json({ error: 'Invalid vault item ID' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const existing = await findVaultItemRow(creator.id, itemId);
      if (existing) {
        return res.json({ ok: true, kept: true });
      }
      await deleteVaultObjects([
        vaultOriginalKey(creator.id, itemId),
        vaultThumbKey(creator.id, itemId),
      ]);
      return res.json({ ok: true });
    } catch (err) {
      return handleTelegramError(res, err, 'Abort Telegram vault upload error:');
    }
  }
);

router.patch(
  '/:id/telegram/vault/:itemId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const { itemId } = req.params;
    if (!isValidUuid(itemId)) {
      return res.status(400).json({ error: 'Invalid vault item ID' });
    }
    if (req.body?.folderId == null && req.body?.duration != null) {
      const duration = parseVaultDuration(req.body.duration);
      if (duration == null) {
        return res.status(400).json({ error: 'Invalid duration' });
      }
      try {
        const creator = await requireTelegramCreator(req, res);
        if (!creator) return undefined;
        const updated = await pool.query(
          `UPDATE telegram_vault_items
           SET duration = $3, "updatedAt" = NOW()
           WHERE id = $1 AND "creatorId" = $2 AND kind = 'video'
           RETURNING ${VAULT_ITEM_RETURNING}`,
          [itemId, creator.id, duration]
        );
        if (updated.rows.length === 0) {
          return res.status(404).json({ error: 'Vault item not found' });
        }
        return res.json({ item: serializeVaultItem(updated.rows[0]) });
      } catch (err) {
        return handleTelegramError(res, err, 'Update Telegram vault duration error:');
      }
    }
    const folderId =
      req.body?.folderId == null
        ? undefined
        : isValidUuid(req.body.folderId)
          ? req.body.folderId
          : null;
    if (folderId === undefined) {
      return res.status(400).json({ error: 'folderId is required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      if (folderId) {
        const folder = await pool.query(
          `SELECT id FROM telegram_vault_folders WHERE id = $1 AND "creatorId" = $2`,
          [folderId, creator.id]
        );
        if (folder.rows.length === 0) {
          return res.status(404).json({ error: 'Folder not found' });
        }
      }
      const updated = await pool.query(
        `UPDATE telegram_vault_items
         SET "folderId" = $3, "updatedAt" = NOW()
         WHERE id = $1 AND "creatorId" = $2
         RETURNING id, "folderId", "savedMessageId", "fileUniqueId", kind,
                   "fileName", duration, width, height, "uploadedBy", "createdAt"`,
        [itemId, creator.id, folderId]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Vault item not found' });
      }
      return res.json({ item: serializeVaultItem(updated.rows[0]) });
    } catch (err) {
      return handleTelegramError(res, err, 'Update Telegram vault item error:');
    }
  }
);

router.post(
  '/:id/telegram/vault/move',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const itemIds = parseVaultItemIds(req.body?.itemIds);
    const folderId = isValidUuid(req.body?.folderId) ? req.body.folderId : null;
    if (!itemIds.length) {
      return res.status(400).json({ error: 'itemIds are required' });
    }
    if (!folderId) {
      return res.status(400).json({ error: 'folderId is required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const folder = await pool.query(
        `SELECT id FROM telegram_vault_folders WHERE id = $1 AND "creatorId" = $2`,
        [folderId, creator.id]
      );
      if (folder.rows.length === 0) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      const updated = await pool.query(
        `UPDATE telegram_vault_items
         SET "folderId" = $3, "updatedAt" = NOW()
         WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
        [creator.id, itemIds, folderId]
      );
      return res.json({ ok: true, moved: updated.rowCount });
    } catch (err) {
      return handleTelegramError(res, err, 'Move Telegram vault items error:');
    }
  }
);

router.post(
  '/:id/telegram/vault/bulk-delete',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    if (!isVaultManager(req.user)) {
      return res.status(403).json({ error: 'Only owners and managers can delete vault items' });
    }
    const itemIds = parseVaultItemIds(req.body?.itemIds);
    if (!itemIds.length) {
      return res.status(400).json({ error: 'itemIds are required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const deleted = await removeVaultItems(creator.id, itemIds);
      if (!deleted) {
        return res.status(404).json({ error: 'Vault item not found' });
      }
      return res.json({ ok: true, deleted });
    } catch (err) {
      return handleTelegramError(res, err, 'Bulk delete Telegram vault items error:');
    }
  }
);

router.delete(
  '/:id/telegram/vault/:itemId',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    if (!isVaultManager(req.user)) {
      return res.status(403).json({ error: 'Only owners and managers can delete vault items' });
    }
    const { itemId } = req.params;
    if (!isValidUuid(itemId)) {
      return res.status(400).json({ error: 'Invalid vault item ID' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const deleted = await removeVaultItems(creator.id, [itemId]);
      if (!deleted) {
        return res.status(404).json({ error: 'Vault item not found' });
      }
      return res.json({ ok: true });
    } catch (err) {
      return handleTelegramError(res, err, 'Delete Telegram vault item error:');
    }
  }
);

router.get(
  '/:id/telegram/vault/:itemId/media',
  authenticateMedia,
  requirePermission('creators.view'),
  async (req, res) => {
    const { itemId } = req.params;
    if (!isValidUuid(itemId)) {
      return res.status(400).json({ error: 'Invalid vault item ID' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const item = await pool.query(
        `SELECT kind, "storageKey", "thumbKey", "mimeType", "fileName"
         FROM telegram_vault_items
         WHERE id = $1 AND "creatorId" = $2`,
        [itemId, creator.id]
      );
      if (item.rows.length === 0) {
        return res.status(404).json({ error: 'Vault item not found' });
      }
      const row = item.rows[0];
      if (!row.storageKey) {
        return res.status(409).json({ error: 'Vault item has not been migrated to storage' });
      }
      const requested = req.query.variant === 'full' ? 'full' : 'thumb';
      const variant = row.kind === 'voice' ? 'full' : requested;
      if (variant === 'thumb' && row.thumbKey) {
        return streamVaultObject(res, row.thumbKey, {
          contentType: 'image/jpeg',
          filename: 'thumb.jpg',
        });
      }
      if (variant === 'thumb' && row.kind !== 'photo') {
        return res.status(404).json({ error: 'No thumbnail' });
      }
      if (row.kind === 'video' && variant === 'full') {
        const url = await presignVaultObject(row.storageKey, {
          contentType: row.mimeType || 'video/mp4',
          filename: row.fileName || 'video',
        });
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        return res.redirect(url);
      }
      return streamVaultObject(res, row.storageKey, {
        contentType: row.mimeType || (row.kind === 'photo' ? 'image/jpeg' : 'application/octet-stream'),
        filename: row.fileName || 'media',
      });
    } catch (err) {
      return handleTelegramError(res, err, 'Get Telegram vault media error:');
    }
  }
);

router.get(
  '/:id/telegram/vault-sent',
  authenticate,
  requirePermission('creators.view'),
  async (req, res) => {
    const fanId =
      typeof req.query.fanId === 'string' && req.query.fanId.trim()
        ? req.query.fanId.trim()
        : '';
    if (!fanId) {
      return res.status(400).json({ error: 'fanId is required' });
    }
    try {
      const creator = await requireTelegramCreator(req, res);
      if (!creator) return undefined;
      const result = await pool.query(
        `SELECT "itemId"
         FROM telegram_vault_sent
         WHERE "creatorId" = $1 AND "fanId" = $2`,
        [creator.id, fanId]
      );
      return res.json({ itemIds: result.rows.map((row) => row.itemId) });
    } catch (err) {
      return handleTelegramError(res, err, 'List Telegram vault sent error:');
    }
  }
);

module.exports = router;
