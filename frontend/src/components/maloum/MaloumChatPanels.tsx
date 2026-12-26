import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from 'react';
import {
  BadgePercent,
  Ban,
  Banknote,
  Bell,
  Box,
  Check,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Languages,
  Loader2,
  Lock,
  MessageSquare,
  PanelRight,
  PanelRightClose,
  Play,
  RefreshCw,
  Send,
  Trash2,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';
import CreatorAvatar from '@/components/CreatorAvatar';
import GermanTimeClock from '@/components/GermanTimeClock';
import TranslationModeSelects from '@/components/TranslationModeSelects';
import TranslationReviewStrip from '@/components/TranslationReviewStrip';
import QuickEmojiBar from '@/components/QuickEmojiBar';
import ToggleSwitch from '@/components/ToggleSwitch';
import FittedMediaPlayer, { isHlsUrl } from '@/components/FittedMediaPlayer';
import VaultMediaLightbox from '@/components/VaultMediaLightbox';
import { WorkspaceDrawer } from '@/components/WorkspaceDrawer';
import { useSyncedDrawer } from '@/context/ShellContext';
import VaultMediaNoteModal, {
  VaultMediaNoteButton,
} from '@/components/VaultMediaNoteModal';
import ScriptToolbarButton from '@/components/scripts/ScriptToolbarButton';
import SuggestReplyToolbarButton from '@/components/suggest/SuggestReplyToolbarButton';
import AiWarmupChatBadge from '@/components/ai/AiWarmupChatBadge';
import MaloumFanPanel from '@/components/maloum/MaloumFanPanel';
import maloumIcon from '@/assets/maloum_icon.png';
import {
  createMessagingDashboardEntry,
  deleteMaloumMessage,
  getMaloumChat,
  getMaloumMessages,
  getMessageUnsends,
  getMessagingDashboardSenders,
  listMaloumChats,
  listMaloumChatLists,
  listAllMaloumVaultFolders,
  listMaloumVaultMedia,
  listMassMessageLocks,
  listMaloumVaultSent,
  listVaultMediaNotes,
  maloumMediaUrl,
  markScriptSent,
  recordMaloumVaultSent,
  isContentBlockedError,
  sendMaloumMessage,
  submitTranslationFeedback,
  translateProposedMessage,
  type Creator,
  type CreatorScript,
  type CreatorScriptMediaItem,
  type MaloumChat,
  type MaloumChatListItem,
  type MaloumChatPartner,
  type MaloumMessage,
  type MassMessageLock,
  type MaloumVaultFolder,
  type MaloumVaultMediaItem,
  type MessageUnsendRecord,
  type TranslateHistoryItem,
} from '@/lib/api';
import { chatCopyIsLocked } from '@/lib/massMessageLock';
import {
  createHistoryTranslateQueue,
  selectAutoHistoryTranslations,
  type HistoryTranslateQueue,
} from '@/lib/historyTranslateQueue';
import { stripModelTokens } from '@/lib/stripModelTokens';
import {
  fanContextFrom,
  readStoredTranslationChoice,
  resolveOutgoingTranslation,
  type TranslationReviewState,
} from '@/lib/translationReview';
import {
  addVaultSentIds,
  getVaultListingCache,
  loadVaultListingCache,
  setVaultListingCache,
  vaultCacheKey,
} from '@/lib/vaultListingCache';
import { VirtualizedRows } from '@/components/VirtualizedRows';
import { useAuth } from '@/context/AuthContext';
import { useAutoGrowTextarea } from '@/hooks/useAutoGrowTextarea';
import { useConfirm } from '@/context/ConfirmDialogContext';
import { useStaffSync } from '@/context/StaffSyncContext';

type MaloumMediaPreview = {
  url: string;
  kind: 'picture' | 'video' | 'embed';
  poster?: string | null;
  width?: number | null;
  height?: number | null;
};

const CHAT_LIST_POLL_MS = 10_000;
const MESSAGE_POLL_MS = 10_000;
const MESSAGE_PAGE_LIMIT = 30;
const CHAT_PAGE_LIMIT = 30;
const NEAR_BOTTOM_PX = 120;
const NEAR_TOP_PX = 80;
const CHAT_LIST_NEAR_BOTTOM_PX = 240;

type MaloumInboxFilterId = 'all' | 'unread' | 'waiting' | 'needs_reply';

const MALOUM_INBOX_FILTERS: Array<{ id: MaloumInboxFilterId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'needs_reply', label: 'Needs reply' },
];

function maloumInboxFilterParams(filterId: MaloumInboxFilterId): {
  filter?: 'unread';
  lastMessageSender?: 'sentByMe' | 'sentByOther';
} {
  if (filterId === 'unread') return { filter: 'unread' };
  if (filterId === 'waiting') {
    return { filter: 'unread', lastMessageSender: 'sentByMe' };
  }
  if (filterId === 'needs_reply') {
    return { filter: 'unread', lastMessageSender: 'sentByOther' };
  }
  return {};
}

function maloumListTag(list: MaloumChatListItem): string | null {
  const tag = typeof list.tag === 'string' ? list.tag.trim() : '';
  return tag || null;
}

function mergeMaloumChatPages(
  prev: MaloumChat[],
  incoming: MaloumChat[]
): MaloumChat[] {
  const incomingIds = new Set(incoming.map((c) => c._id));
  const rest = prev.filter((c) => c._id && !incomingIds.has(c._id));
  return [...incoming, ...rest];
}

function sameMaloumChats(prev: MaloumChat[], next: MaloumChat[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (a._id !== b._id) return false;
    if (Boolean(a.unreadMessages) !== Boolean(b.unreadMessages)) return false;
    if (a.lastRelevantMessage?._id !== b.lastRelevantMessage?._id) return false;
    if (a.lastRelevantMessage?.text !== b.lastRelevantMessage?.text) return false;
    if (a.lastRelevantMessage?.sentAt !== b.lastRelevantMessage?.sentAt) return false;
  }
  return true;
}

function sameMaloumMessages(prev: MaloumMessage[], next: MaloumMessage[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (maloumMessageId(a) !== maloumMessageId(b)) return false;
    if (a.sentAt !== b.sentAt) return false;
    if (a.isBought !== b.isBought) return false;
    if ((a.content?.text || '') !== (b.content?.text || '')) return false;
  }
  return true;
}

function appendMaloumChats(
  prev: MaloumChat[],
  incoming: MaloumChat[]
): MaloumChat[] {
  const seen = new Set(prev.map((c) => c._id));
  const next = [...prev];
  for (const chat of incoming) {
    if (!chat._id || seen.has(chat._id)) continue;
    seen.add(chat._id);
    next.push(chat);
  }
  return next;
}
const AUTO_TRANSLATE_OUTGOING_KEY = 'domx_auto_translate_outgoing';
const AUTO_TRANSLATE_HISTORY_KEY = 'domx_auto_translate_history';
const TRANSLATION_SETTINGS_EVENT = 'domx-translation-settings';
const FAN_PANEL_OPEN_KEY = 'domx-maloum-fan-panel';

function readStoredBoolean(key: string, defaultValue: boolean): boolean {
  const stored = localStorage.getItem(key);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return defaultValue;
}

function emitTranslationSettings() {
  window.dispatchEvent(new Event(TRANSLATION_SETTINGS_EVENT));
}

export function UnreadBadge({
  icon: Icon,
  count,
  label,
  accentClass = 'text-maloum-500',
}: {
  icon: LucideIcon;
  count: number;
  label: string;
  accentClass?: string;
}) {
  const hasUnread = count > 0;

  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-medium ${
        hasUnread ? accentClass : 'text-gray-500 dark:text-zinc-500'
      }`}
      title={label}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden />
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  );
}

function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function TranslationToggles({
  autoTranslateOutgoing,
  autoTranslateHistory,
  onOutgoingChange,
  onHistoryChange,
}: {
  autoTranslateOutgoing: boolean;
  autoTranslateHistory: boolean;
  onOutgoingChange: (enabled: boolean) => void;
  onHistoryChange: (enabled: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-500">
        Assist Settings
      </p>
      <label className="flex items-center justify-between cursor-pointer group gap-3">
        <span className="text-xs font-medium text-gray-700 dark:text-zinc-300 group-hover:text-gray-900 dark:group-hover:text-white transition-colors">
          Auto-translate Out
        </span>
        <ToggleSwitch
          checked={autoTranslateOutgoing}
          onChange={onOutgoingChange}
          aria-label="Auto-translate outgoing messages"
        />
      </label>
      <label className="flex items-center justify-between cursor-pointer group gap-3">
        <span className="text-xs font-medium text-gray-700 dark:text-zinc-300 group-hover:text-gray-900 dark:group-hover:text-white transition-colors">
          Show Translation UI
        </span>
        <ToggleSwitch
          checked={autoTranslateHistory}
          onChange={onHistoryChange}
          aria-label="Auto-translate chat history"
        />
      </label>
      <TranslationModeSelects />
    </div>
  );
}

export function partnerName(chat: MaloumChat | null | undefined): string {
  if (!chat?.chatPartner) return 'Fan';
  return (
    chat.chatPartner.nickname ||
    chat.chatPartner.username ||
    chat.chatPartner._id ||
    'Fan'
  );
}

export function partnerId(chat: MaloumChat | null | undefined): string | null {
  return chat?.chatPartner?._id ? String(chat.chatPartner._id) : null;
}

export function formatRelativeTime(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export function formatSpend(amount?: number | null, currency = 'EUR'): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

function parseMessageTime(value?: string | null): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function computeMaloumResponseTime(
  messages: MaloumMessage[],
  providerUserId: string | null
): { responseTimeSeconds: number | null; previousFanMessageAt: string | null } {
  if (!providerUserId) {
    return { responseTimeSeconds: null, previousFanMessageAt: null };
  }

  let latestFanAt: number | null = null;
  let latestCreatorAt: number | null = null;

  for (const msg of messages) {
    const at = parseMessageTime(msg.sentAt);
    if (at == null) continue;
    if (msg.senderId === providerUserId) {
      if (latestCreatorAt == null || at > latestCreatorAt) latestCreatorAt = at;
    } else if (msg.senderId) {
      if (latestFanAt == null || at > latestFanAt) latestFanAt = at;
    }
  }

  if (latestFanAt == null) {
    return { responseTimeSeconds: null, previousFanMessageAt: null };
  }
  if (latestCreatorAt != null && latestFanAt <= latestCreatorAt) {
    return { responseTimeSeconds: null, previousFanMessageAt: null };
  }

  return {
    responseTimeSeconds: Math.max(0, Math.floor((Date.now() - latestFanAt) / 1000)),
    previousFanMessageAt: new Date(latestFanAt).toISOString(),
  };
}

export function vaultUploadId(item: MaloumVaultMediaItem): string | null {
  return item.media?.uploadId || item.thumbnail?.uploadId || null;
}

export function maloumVaultItemToScriptMedia(
  item: MaloumVaultMediaItem
): CreatorScriptMediaItem | null {
  const mediaKey = vaultUploadId(item);
  if (!mediaKey) return null;
  return {
    mediaKey,
    type: item.media?.type || item.thumbnail?.type,
    previewUrl: vaultDirectUrl(item) || undefined,
    width: item.media?.width,
    height: item.media?.height,
  };
}

export function scriptMediaToMaloumVaultItem(
  media: CreatorScriptMediaItem
): MaloumVaultMediaItem {
  return {
    media: {
      uploadId: media.mediaKey,
      type: media.type || 'picture',
      url: media.previewUrl,
      width: media.width,
      height: media.height,
    },
    thumbnail: media.previewUrl
      ? {
          uploadId: media.mediaKey,
          url: media.previewUrl,
          type: media.type || 'picture',
        }
      : undefined,
  };
}

const MANAGED_VAULT_FOLDER_LABELS: Record<string, string> = {
  __q8h2j5p4__: 'All media',
};

/** Maloum managed vault folders arrive as opaque codes like __q8h2j5p4__. */
export function friendlyVaultFolderName(
  folder: Pick<MaloumVaultFolder, 'name' | 'isManaged'> | null | undefined
): string {
  const raw = (folder?.name || '').trim();
  if (raw && MANAGED_VAULT_FOLDER_LABELS[raw]) {
    return MANAGED_VAULT_FOLDER_LABELS[raw];
  }
  if (folder?.isManaged || /^__[\w]+__$/.test(raw)) {
    return 'All media';
  }
  return raw || 'Folder';
}

function nearScrollEnd(
  target: HTMLElement,
  thresholdPx = 80,
  axis: 'vertical' | 'horizontal' = 'vertical'
): boolean {
  if (axis === 'horizontal') {
    const remaining =
      target.scrollWidth - target.scrollLeft - target.clientWidth;
    return remaining <= thresholdPx;
  }
  const remaining =
    target.scrollHeight - target.scrollTop - target.clientHeight;
  return remaining <= thresholdPx;
}

function mergeVaultMediaItems(
  prev: MaloumVaultMediaItem[],
  incoming: MaloumVaultMediaItem[]
): MaloumVaultMediaItem[] {
  const seen = new Set(
    prev.map((item) => vaultUploadId(item)).filter(Boolean) as string[]
  );
  const next = [...prev];
  for (const item of incoming) {
    const id = vaultUploadId(item);
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    next.push(item);
  }
  return next;
}

export function isVideoAsset(type?: string | null): boolean {
  return String(type || '').toLowerCase() === 'video';
}

export function isHttpsMediaUrl(url?: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url));
}

export function partnerAvatarUrl(
  partner?: MaloumChatPartner | null
): string | null {
  const url =
    partner?.profilePictureThumbnail?.url || partner?.profilePicture?.url;
  return isHttpsMediaUrl(url) ? url : null;
}

export function PartnerAvatar({
  partner,
  name,
  className = 'w-10 h-10',
}: {
  partner?: MaloumChatPartner | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const avatarUrl = partnerAvatarUrl(partner);
  const initial = (name || '?').charAt(0).toUpperCase();
  const showImage = Boolean(avatarUrl) && !failed;

  if (showImage && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        className={`${className} rounded-full object-cover border border-gray-300 dark:border-zinc-700 shrink-0 bg-gray-100 dark:bg-zinc-800`}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div
      className={`${className} rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center text-sm font-medium border border-gray-300 dark:border-zinc-700 shrink-0 text-gray-700 dark:text-zinc-300`}
    >
      {initial}
    </div>
  );
}

function isPersistedMaloumMessageId(id?: string | null): boolean {
  if (!id) return false;
  if (id.startsWith('temp-') || id.startsWith('optimistic-')) return false;
  return /^[a-f0-9]{24}$/i.test(id);
}

export function isMediaDeliveryEmbed(url: string): boolean {
  try {
    return new URL(url).hostname.includes('mediadelivery.net');
  } catch {
    return false;
  }
}

export function previewKindFor(
  url: string,
  type?: string | null
): MaloumMediaPreview['kind'] {
  if (isHlsUrl(url)) return 'video';
  if (isMediaDeliveryEmbed(url)) return 'embed';
  if (isVideoAsset(type)) return 'video';
  return 'picture';
}

export function vaultDirectUrl(item: MaloumVaultMediaItem): string | null {
  const url = item.thumbnail?.url || item.media?.url;
  return isHttpsMediaUrl(url) ? url : null;
}

export function vaultThumbUrl(
  creatorId: string,
  item: MaloumVaultMediaItem
): string | null {
  const uploadId = vaultUploadId(item);
  const direct = vaultDirectUrl(item);
  if (uploadId) {
    return maloumMediaUrl(creatorId, {
      uploadId,
      variant: 'thumbnail',
      url: direct,
    });
  }
  return direct;
}

/** Full/playable URL for vault preview (prefer media over thumbnail). */
export function vaultPreviewUrl(item: MaloumVaultMediaItem): string | null {
  const url = item.media?.url || item.thumbnail?.url;
  return isHttpsMediaUrl(url) ? url : null;
}

export function vaultPreviewFromItem(
  item: MaloumVaultMediaItem
): MaloumMediaPreview | null {
  const url = vaultPreviewUrl(item);
  if (!url) return null;
  const type = item.media?.type || item.thumbnail?.type;
  const thumb = item.thumbnail?.url;
  return {
    url,
    kind: previewKindFor(url, type),
    poster: isHttpsMediaUrl(thumb) && thumb !== url ? thumb : null,
    width: item.media?.width ?? item.thumbnail?.width ?? null,
    height: item.media?.height ?? item.thumbnail?.height ?? null,
  };
}

function maloumPreviewFromAsset(asset: {
  thumbUrl?: string;
  fullUrl?: string;
  type?: string;
  width?: number;
  height?: number;
}): MaloumMediaPreview | null {
  const fullSrc =
    (isHttpsMediaUrl(asset.fullUrl) && asset.fullUrl) ||
    (isHttpsMediaUrl(asset.thumbUrl) && asset.thumbUrl) ||
    null;
  if (!fullSrc) return null;
  const thumbSrc = isHttpsMediaUrl(asset.thumbUrl) ? asset.thumbUrl : null;
  return {
    url: fullSrc,
    kind: previewKindFor(fullSrc, asset.type),
    poster: thumbSrc && thumbSrc !== fullSrc ? thumbSrc : null,
    width: asset.width ?? null,
    height: asset.height ?? null,
  };
}

function MaloumChatMedia({
  asset,
  onOpen,
}: {
  asset: {
    uploadId?: string;
    thumbUrl?: string;
    fullUrl?: string;
    type?: string;
    width?: number;
    height?: number;
  };
  onOpen: (preview: MaloumMediaPreview) => void;
}) {
  const preview = maloumPreviewFromAsset(asset);
  const thumbSrc =
    (isHttpsMediaUrl(asset.thumbUrl) && asset.thumbUrl) || preview?.poster || null;
  const video = isVideoAsset(asset.type) || preview?.kind === 'video' || preview?.kind === 'embed';
  const aspect =
    asset.width && asset.height ? { aspectRatio: `${asset.width} / ${asset.height}` } : undefined;

  if (preview && video) {
    return (
      <FittedMediaPlayer
        url={preview.url}
        kind={preview.kind === 'picture' ? 'video' : preview.kind}
        poster={preview.poster || thumbSrc}
        width={preview.width}
        height={preview.height}
        layout="inline"
        onExpand={() => onOpen(preview)}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (preview) onOpen(preview);
      }}
      className="relative block max-w-full rounded-xl overflow-hidden"
    >
      {thumbSrc || preview?.url ? (
        <img
          src={thumbSrc || preview?.url || ''}
          alt=""
          style={aspect}
          className="max-h-72 max-w-full object-contain bg-black/5 dark:bg-black/20"
          loading="lazy"
        />
      ) : (
        <div className="flex h-32 w-40 items-center justify-center bg-white dark:bg-zinc-900 text-gray-500 dark:text-zinc-500">
          <ImageIcon className="w-6 h-6" />
        </div>
      )}
    </button>
  );
}

export function messageText(msg: MaloumMessage): string {
  return msg.content?.text || '';
}

function maloumMessageId(msg: MaloumMessage): string {
  return String(msg._id || '');
}

function isDomxUnsentMaloumMessage(msg: MaloumMessage): boolean {
  return Boolean(msg.domxUnsent);
}

function buildMaloumUnsendTombstone(
  platformMessageId: string,
  unsend: MessageUnsendRecord,
  providerUserId: string | null
): MaloumMessage {
  return {
    _id: platformMessageId,
    senderId: providerUserId || undefined,
    sentAt: unsend.messageSentAt || unsend.unsentAt || undefined,
    domxUnsent: true,
    content: {
      type: 'text',
      text: unsend.originalText || '',
    },
  };
}

function applyMaloumUnsends(
  messages: MaloumMessage[],
  unsends: Record<string, MessageUnsendRecord>,
  providerUserId: string | null
): MaloumMessage[] {
  const byId = new Map<string, MaloumMessage>();
  for (const msg of messages) {
    const id = maloumMessageId(msg);
    if (!id) continue;
    const unsend = unsends[id];
    if (unsend) {
      byId.set(id, {
        ...msg,
        domxUnsent: true,
        content: {
          ...(msg.content || {}),
          type: 'text',
          text: unsend.originalText || messageText(msg),
        },
      });
    } else {
      byId.set(id, msg);
    }
  }

  const times = messages
    .map((m) => new Date(m.sentAt || 0).getTime())
    .filter((t) => t > 0);
  const oldest = times.length > 0 ? Math.min(...times) : null;

  for (const [id, unsend] of Object.entries(unsends)) {
    if (byId.has(id)) continue;
    const t = new Date(unsend.messageSentAt || unsend.unsentAt || 0).getTime();
    if (oldest != null && t > 0 && t < oldest) continue;
    byId.set(id, buildMaloumUnsendTombstone(id, unsend, providerUserId));
  }

  return Array.from(byId.values()).sort((a, b) => {
    const ta = new Date(a.sentAt || 0).getTime();
    const tb = new Date(b.sentAt || 0).getTime();
    return ta - tb;
  });
}

function mergeMaloumMessages(
  prev: MaloumMessage[],
  incoming: MaloumMessage[]
): MaloumMessage[] {
  if (prev.length === 0) return incoming;
  const byId = new Map<string, MaloumMessage>();
  for (const msg of prev) {
    const id = maloumMessageId(msg);
    if (id) byId.set(id, msg);
  }
  for (const msg of incoming) {
    const id = maloumMessageId(msg);
    if (id) byId.set(id, msg);
  }
  const order: string[] = [];
  const seen = new Set<string>();
  for (const msg of prev) {
    const id = maloumMessageId(msg);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  for (const msg of incoming) {
    const id = maloumMessageId(msg);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order.map((id) => byId.get(id)!).filter(Boolean);
}

export function messageMediaAssets(msg: MaloumMessage): Array<{
  uploadId?: string;
  thumbUrl?: string;
  fullUrl?: string;
  type?: string;
  width?: number;
  height?: number;
}> {
  const content = msg.content;
  if (!content) return [];
  const thumbs = Array.isArray(content.thumbnails) ? content.thumbnails : [];
  const media = Array.isArray(content.media) ? content.media : [];
  const mediaById = new Map<string, (typeof media)[number]>();
  for (const m of media) {
    const id = m.uploadId || m.mediaId;
    if (id) mediaById.set(String(id), m);
  }

  if (thumbs.length > 0) {
    return thumbs.map((t) => {
      const uploadId = t.uploadId || t.mediaId;
      const full = uploadId ? mediaById.get(String(uploadId)) : undefined;
      return {
        uploadId,
        thumbUrl: t.url,
        fullUrl: full?.url || t.url,
        type: full?.type || t.type,
        width: full?.width ?? t.width,
        height: full?.height ?? t.height,
      };
    });
  }

  return media.map((m) => ({
    uploadId: m.uploadId || m.mediaId,
    thumbUrl: m.url,
    fullUrl: m.url,
    type: m.type,
    width: m.width,
    height: m.height,
  }));
}

function formatComposerPrice(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  if (!Number.isFinite(rounded) || rounded <= 0) return '';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function maloumPpvPriceNet(msg: MaloumMessage): number | null {
  const net =
    typeof msg.content?.price?.net === 'number'
      ? msg.content.price.net
      : typeof msg.content?.priceNet === 'number'
        ? msg.content.priceNet
        : null;
  return net != null && net > 0 ? net : null;
}

function maloumPpvVaultItems(msg: MaloumMessage): MaloumVaultMediaItem[] {
  const items: MaloumVaultMediaItem[] = [];
  for (const asset of messageMediaAssets(msg)) {
    if (!asset.uploadId) continue;
    items.push({
      media: {
        uploadId: asset.uploadId,
        type: asset.type || 'picture',
        url: asset.fullUrl || asset.thumbUrl,
        width: asset.width,
        height: asset.height,
      },
      thumbnail: asset.thumbUrl
        ? {
            uploadId: asset.uploadId,
            url: asset.thumbUrl,
            type: asset.type || 'picture',
          }
        : undefined,
    });
  }
  return items;
}

const MaloumChatRow = memo(function MaloumChatRow({
  chat,
  active,
  openActionLabel,
  onSelectChat,
}: {
  chat: MaloumChat;
  active: boolean;
  openActionLabel?: string;
  onSelectChat: (chat: MaloumChat) => void;
}) {
  const name = partnerName(chat);
  const spend = formatSpend(chat.chatPartner?.totalSpendForCreator, 'EUR');
  const relative = formatRelativeTime(chat.lastRelevantMessage?.sentAt);
  const preview =
    stripModelTokens(chat.lastRelevantMessage?.text || '') ||
    (chat.lastRelevantMessage?.type === 'chat_product'
      ? 'PPV'
      : chat.lastRelevantMessage?.type === 'media'
        ? 'Media'
        : chat.lastRelevantMessage?.type === 'tip'
          ? 'Tip'
          : '—');
  return (
    <button
      type="button"
      onClick={() => onSelectChat(chat)}
      className={`w-full text-left p-3 border-l-2 transition-colors relative ${
        active
          ? 'border-maloum-500 bg-gray-50/60 dark:bg-zinc-900/60 hover:bg-white/80 dark:hover:bg-zinc-900/80'
          : 'border-transparent hover:bg-gray-100 dark:hover:bg-zinc-900/40 border-b border-b-gray-200 dark:border-b-zinc-800/30'
      }`}
    >
      <div className="flex items-start gap-3">
        <PartnerAvatar partner={chat.chatPartner} name={name} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between min-w-0 mb-0.5">
            <span
              className={`text-sm truncate ${
                active
                  ? 'font-semibold text-gray-900 dark:text-white'
                  : 'font-medium text-gray-800 dark:text-zinc-200'
              }`}
            >
              {name}
            </span>
            <span className="text-[10px] text-gray-500 dark:text-zinc-500 shrink-0 ml-2">
              {relative || ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-xs text-gray-500 dark:text-zinc-400 truncate flex-1">{preview}</p>
            {spend && (
              <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                {spend}
              </span>
            )}
            {openActionLabel && (
              <span className="text-[10px] text-maloum-500 shrink-0">
                {openActionLabel}
              </span>
            )}
          </div>
        </div>
      </div>
      {chat.unreadMessages && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-maloum-500 shadow-[0_0_8px_rgba(59,130,246,0.6)]" />
      )}
    </button>
  );
});

type MaloumChatListProps = {
  creatorId: string;
  creatorName?: string;
  selectedChatId?: string | null;
  onSelectChat: (chat: MaloumChat) => void;
  className?: string;
  showHeader?: boolean;
  openActionLabel?: string;
  /** When false, stop polling and keep cached chats (Message Pro keep-alive). */
  pollEnabled?: boolean;
  /** Messages badge count; silent refresh on return only when > 0. */
  messagesUnread?: number;
};

export function MaloumChatList({
  creatorId,
  creatorName,
  selectedChatId,
  onSelectChat,
  className = '',
  showHeader = true,
  openActionLabel,
  pollEnabled = true,
  messagesUnread = 0,
}: MaloumChatListProps) {
  const [chats, setChats] = useState<MaloumChat[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inboxFilter, setInboxFilter] = useState<MaloumInboxFilterId>('all');
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [taggedLists, setTaggedLists] = useState<MaloumChatListItem[]>([]);
  const [listsCreatorId, setListsCreatorId] = useState(creatorId);
  if (listsCreatorId !== creatorId) {
    setListsCreatorId(creatorId);
    setSelectedListId(null);
    setTaggedLists([]);
    setInboxFilter('all');
  }
  const chatCountRef = useRef(0);
  const nextCursorRef = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);
  const paginatedBeyondFirstRef = useRef(false);
  const prevPollEnabledRef = useRef(pollEnabled);
  const prevLoadChatsRef = useRef<((opts?: {
    append?: boolean;
    next?: string | null;
    silent?: boolean;
  }) => Promise<void>) | null>(null);
  const prevMessagesUnreadRef = useRef(messagesUnread);
  const chatListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatCountRef.current = chats.length;
  }, [chats.length]);

  useEffect(() => {
    nextCursorRef.current = nextCursor;
  }, [nextCursor]);

  const loadTaggedLists = useCallback(async () => {
    const result = await listMaloumChatLists(creatorId, { limit: 100 });
    return (result.lists || []).filter((list) => maloumListTag(list));
  }, [creatorId]);

  const loadChats = useCallback(
    async (opts?: { append?: boolean; next?: string | null; silent?: boolean }) => {
      const append = Boolean(opts?.append);
      const silent = Boolean(opts?.silent);
      const next = opts?.next ?? (append ? nextCursorRef.current : null);

      if (append) {
        if (loadingMoreRef.current || !next) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (!silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const result = await listMaloumChats(creatorId, {
          limit: CHAT_PAGE_LIMIT,
          next: next || undefined,
          ...(selectedListId
            ? { listIds: selectedListId }
            : maloumInboxFilterParams(inboxFilter)),
        });
        const page = result.chats || [];
        const resultNext = result.next || null;

        if (append) {
          setChats((prev) => appendMaloumChats(prev, page));
          setNextCursor(resultNext);
          nextCursorRef.current = resultNext;
          paginatedBeyondFirstRef.current = true;
        } else if (silent) {
          setChats((prev) => {
            const next = prev.length === 0 ? page : mergeMaloumChatPages(prev, page);
            return sameMaloumChats(prev, next) ? prev : next;
          });
          // Keep the deeper cursor when the user already loaded past page 1.
          if (!paginatedBeyondFirstRef.current) {
            setNextCursor(resultNext);
            nextCursorRef.current = resultNext;
          }
        } else {
          setChats(page);
          setNextCursor(resultNext);
          nextCursorRef.current = resultNext;
          paginatedBeyondFirstRef.current = false;
        }
      } catch (err) {
        if (!silent && !append) {
          setError(err instanceof Error ? err.message : 'Failed to load chats');
        }
      } finally {
        if (append) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        } else if (!silent) {
          setLoading(false);
        }
      }
    },
    [creatorId, inboxFilter, selectedListId]
  );

  useEffect(() => {
    let cancelled = false;
    void loadTaggedLists()
      .then((tagged) => {
        if (!cancelled) setTaggedLists(tagged);
      })
      .catch(() => {
        if (!cancelled) setTaggedLists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId, loadTaggedLists]);

  useEffect(() => {
    if (!selectedListId) return;
    if (taggedLists.some((list) => list._id === selectedListId)) return;
    setSelectedListId(null);
  }, [selectedListId, taggedLists]);

  function handleChatsScroll(e: UIEvent<HTMLDivElement>) {
    if (!nearScrollEnd(e.currentTarget, CHAT_LIST_NEAR_BOTTOM_PX)) return;
    const next = nextCursorRef.current;
    if (!next || loadingMoreRef.current) return;
    void loadChats({ append: true, next });
  }

  useEffect(() => {
    if (!pollEnabled) {
      prevPollEnabledRef.current = false;
      return;
    }

    const loadChatsChanged =
      prevLoadChatsRef.current !== null && prevLoadChatsRef.current !== loadChats;
    prevLoadChatsRef.current = loadChats;
    const justEnabled = !prevPollEnabledRef.current;
    prevPollEnabledRef.current = true;
    const unreadIncreased = messagesUnread > prevMessagesUnreadRef.current;
    prevMessagesUnreadRef.current = messagesUnread;

    if (chatCountRef.current === 0 || loadChatsChanged) {
      void loadChats();
    } else if (justEnabled && messagesUnread > 0) {
      void loadChats({ silent: true });
    } else if (!justEnabled && unreadIncreased) {
      void loadChats({ silent: true });
    }

    const timer = window.setInterval(() => {
      void loadChats({ silent: true });
    }, CHAT_LIST_POLL_MS);
    return () => window.clearInterval(timer);
  }, [pollEnabled, loadChats, messagesUnread]);

  return (
    <div className={`flex flex-col h-full min-h-0 bg-[#F7F8FA] dark:bg-[#0a0a0c] ${className}`}>
      {showHeader && (
        <div className="h-16 px-5 border-b border-gray-200 dark:border-zinc-800/60 flex items-center justify-between gap-2 shrink-0 bg-gray-100/40 dark:bg-zinc-900/20">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2 min-w-0">
            <span className="truncate">{creatorName || 'Creator'}</span>
            {creatorName && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400 border border-gray-300 dark:border-zinc-700 shrink-0">
                Active
              </span>
            )}
          </h2>
          <button
            type="button"
            onClick={() => {
              void loadTaggedLists()
                .then(setTaggedLists)
                .catch(() => setTaggedLists([]));
              void loadChats();
            }}
            disabled={loading}
            className="p-1.5 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all disabled:opacity-40"
            title="Refresh chats"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
          </button>
        </div>
      )}
      <div className="px-2 py-2 border-b border-gray-200 dark:border-zinc-800/60 shrink-0">
        <div className="flex flex-wrap gap-1">
          {MALOUM_INBOX_FILTERS.map((chip) => {
            const active = !selectedListId && inboxFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setSelectedListId(null);
                  setInboxFilter(chip.id);
                }}
                className={`px-2 py-1 rounded-full text-[10px] font-semibold transition-colors ${
                  active
                    ? 'bg-maloum-500 text-white'
                    : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {taggedLists.map((list) => {
            const tag = maloumListTag(list);
            if (!tag) return null;
            const active = selectedListId === list._id;
            return (
              <button
                key={list._id}
                type="button"
                onClick={() => {
                  setInboxFilter('all');
                  setSelectedListId(list._id);
                }}
                className={`px-2 py-1 rounded-full text-[10px] font-semibold transition-colors ${
                  active
                    ? 'bg-maloum-500 text-white'
                    : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>
      <VirtualizedRows
        parentRef={chatListRef}
        items={chats}
        estimateSize={76}
        getKey={(chat) => chat._id}
        onScroll={handleChatsScroll}
        className="flex-1 overflow-y-auto min-h-0 animate-fade-in"
        renderRow={(chat) => (
          <MaloumChatRow
            chat={chat}
            active={chat._id === selectedChatId}
            openActionLabel={openActionLabel}
            onSelectChat={onSelectChat}
          />
        )}
      />
      {error && (
        <p className="text-xs text-red-400 px-3 pb-2">{error}</p>
      )}
      {!loading && !error && chats.length === 0 && (
        <p className="text-xs text-gray-500 dark:text-zinc-500 px-3 pb-2">No chats yet.</p>
      )}
      {nextCursor && (
        <button
          type="button"
          onClick={() => void loadChats({ append: true, next: nextCursor })}
          disabled={loadingMore}
          className="w-full py-2 text-xs text-maloum-500 hover:underline disabled:opacity-50"
        >
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  );
}

type MaloumChatThreadProps = {
  creator: Creator;
  chatId: string;
  initialChat?: MaloumChat | null;
  className?: string;
  onClose?: () => void;
  /** Show translation toggles under the composer (e.g. Message Pro). */
  showTranslationToggles?: boolean;
  pollEnabled?: boolean;
};

export function MaloumChatThread({
  creator,
  chatId,
  initialChat = null,
  className = '',
  onClose,
  showTranslationToggles = false,
  pollEnabled = true,
}: MaloumChatThreadProps) {
  const { user, hasPermission } = useAuth();
  const { onSyncEvent } = useStaffSync();
  const confirm = useConfirm();
  const creatorId = creator.id;
  const canEditVaultNotes = hasPermission('vault.notes.edit');
  const canManageScripts = hasPermission('scripts.manage');

  const [chat, setChat] = useState<MaloumChat | null>(initialChat);
  const [providerUserId, setProviderUserId] = useState<string | null>(
    creator.accountId || null
  );
  const providerUserIdRef = useRef<string | null>(creator.accountId || null);
  providerUserIdRef.current = providerUserId;
  const [messages, setMessages] = useState<MaloumMessage[]>([]);
  const [messagesNext, setMessagesNext] = useState<string | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [massLocks, setMassLocks] = useState<MassMessageLock[]>([]);

  useEffect(() => {
    let cancelled = false;
    void listMassMessageLocks(creatorId, 'maloum')
      .then((result) => {
        if (!cancelled) setMassLocks(result.locks || []);
      })
      .catch(() => {
        if (!cancelled) setMassLocks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId]);

  const [draft, setDraft] = useState('');
  const [skipOutgoingTranslate, setSkipOutgoingTranslate] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [translatingOutgoing, setTranslatingOutgoing] = useState(false);
  const [translationReview, setTranslationReview] = useState<TranslationReviewState | null>(null);
  const approvedGermanRef = useRef<string | null>(null);
  const reviewLockRef = useRef(false);
  const [autoTranslateOutgoing, setAutoTranslateOutgoing] = useState(() =>
    readStoredBoolean(AUTO_TRANSLATE_OUTGOING_KEY, true)
  );
  const [autoTranslateHistory, setAutoTranslateHistory] = useState(() =>
    readStoredBoolean(AUTO_TRANSLATE_HISTORY_KEY, true)
  );
  const [historyTranslations, setHistoryTranslations] = useState<
    Record<string, string>
  >({});
  const historyTranslationsRef = useRef<Record<string, string>>({});
  const [manualTranslateOnlyIds, setManualTranslateOnlyIds] = useState<
    Set<string>
  >(() => new Set());
  const manualTranslateOnlyIdsRef = useRef<Set<string>>(new Set());
  const [translatingMessageKeys, setTranslatingMessageKeys] = useState<
    Set<string>
  >(() => new Set());
  const historyTranslateQueueRef = useRef<HistoryTranslateQueue | null>(null);

  useEffect(() => {
    const queue = createHistoryTranslateQueue({
      platform: 'maloum',
      concurrency: 4,
      onStart: (key) => {
        setTranslatingMessageKeys((prev) => new Set(prev).add(key));
      },
      onResult: (key, translated) => {
        historyTranslationsRef.current = {
          ...historyTranslationsRef.current,
          [key]: translated,
        };
        setHistoryTranslations((prev) => ({ ...prev, [key]: translated }));
      },
      onSettle: (key) => {
        setTranslatingMessageKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      },
    });
    historyTranslateQueueRef.current = queue;
    return () => {
      queue.dispose();
      if (historyTranslateQueueRef.current === queue) {
        historyTranslateQueueRef.current = null;
      }
    };
  }, []);

  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultPickMode, setVaultPickMode] = useState<'composer' | 'script'>('composer');
  const [scriptPickItems, setScriptPickItems] = useState<MaloumVaultMediaItem[]>([]);
  const [pendingScriptVaultMedia, setPendingScriptVaultMedia] = useState<
    CreatorScriptMediaItem[] | null
  >(null);
  const [appliedScriptId, setAppliedScriptId] = useState<string | null>(null);
  const [scriptsRefreshKey, setScriptsRefreshKey] = useState(0);
  const [vaultFolders, setVaultFolders] = useState<MaloumVaultFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [vaultItems, setVaultItems] = useState<MaloumVaultMediaItem[]>([]);
  const [vaultMediaNext, setVaultMediaNext] = useState<number | null>(null);
  const [vaultFoldersLoading, setVaultFoldersLoading] = useState(false);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [loadingMoreMedia, setLoadingMoreMedia] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [selectedVaultItems, setSelectedVaultItems] = useState<MaloumVaultMediaItem[]>(
    []
  );
  const [vaultTypeFilter, setVaultTypeFilter] = useState<'all' | 'image' | 'video'>(
    'all'
  );
  const [vaultSentFilter, setVaultSentFilter] = useState<'all' | 'sent' | 'not_sent'>(
    'all'
  );
  const [sentUploadIds, setSentUploadIds] = useState<Record<string, true>>({});
  const [vaultNotes, setVaultNotes] = useState<Record<string, string>>({});
  const [vaultNoteModal, setVaultNoteModal] = useState<{
    mediaKey: string;
    note: string;
  } | null>(null);
  const [ppvPrice, setPpvPrice] = useState('');
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState('');
  const [preview, setPreview] = useState<MaloumMediaPreview | null>(null);
  const [messageSenders, setMessageSenders] = useState<Record<string, string>>(
    {}
  );
  const [messageUnlockMeta, setMessageUnlockMeta] = useState<
    Record<string, { purchased: boolean; unlockedAt: string | null }>
  >({});
  const [messageUnsends, setMessageUnsends] = useState<
    Record<string, MessageUnsendRecord>
  >({});
  const messageUnsendsRef = useRef<Record<string, MessageUnsendRecord>>({});
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [fanPanelOpen, setFanPanelOpen] = useState(() =>
    readStoredBoolean(FAN_PANEL_OPEN_KEY, true)
  );
  useSyncedDrawer(`maloum-fan-${chatId}`, 'xl', fanPanelOpen, setFanPanelOpen);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const reusedCaptionRef = useRef<string | null>(null);
  const setDraftInputRef = useAutoGrowTextarea(draftInputRef, draft);
  const loadingOlderRef = useRef(false);
  const nearBottomRef = useRef(true);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);
  const messagesNextRef = useRef<string | null>(null);
  const loadingMoreMediaRef = useRef(false);
  const vaultMediaNextRef = useRef<number | null>(null);
  const threadKeyRef = useRef(`${creatorId}:${chatId}`);
  threadKeyRef.current = `${creatorId}:${chatId}`;
  const chatRef = useRef(chat);
  chatRef.current = chat;
  /** Maloum is EUR-only in the chatter UI. */
  const currency = 'EUR';

  const loadMessages = useCallback(
    async (opts?: { append?: boolean; next?: string | null; silent?: boolean }) => {
      const append = Boolean(opts?.append);
      const silent = Boolean(opts?.silent);
      const key = `${creatorId}:${chatId}`;
      if (append) {
        if (loadingOlderRef.current) return;
        loadingOlderRef.current = true;
        setLoadingOlder(true);
      } else if (!silent) {
        setMessagesLoading(true);
      }
      if (!silent) setMessagesError(null);
      try {
        const [chatResult, msgResult] = await Promise.all([
          append || silent
            ? Promise.resolve(null)
            : getMaloumChat(creatorId, chatId).catch(() => null),
          getMaloumMessages(creatorId, chatId, {
            limit: MESSAGE_PAGE_LIMIT,
            next: opts?.next || undefined,
          }),
        ]);
        if (threadKeyRef.current !== key) return;
        if (chatResult?.chat) {
          setChat(chatResult.chat);
        }
        const resolvedProviderUserId =
          chatResult?.providerUserId ||
          msgResult.providerUserId ||
          providerUserIdRef.current;
        if (chatResult?.providerUserId) {
          setProviderUserId(chatResult.providerUserId);
          providerUserIdRef.current = chatResult.providerUserId;
        } else if (msgResult.providerUserId) {
          setProviderUserId(msgResult.providerUserId);
          providerUserIdRef.current = msgResult.providerUserId;
        }
        const incoming = msgResult.messages || [];
        // API returns newest-first; reverse for chronological display
        const chronological = [...incoming].reverse();
        if (append) {
          const scrollEl = messagesScrollRef.current;
          if (scrollEl) {
            preserveScrollRef.current = {
              height: scrollEl.scrollHeight,
              top: scrollEl.scrollTop,
            };
          }
          const olderIds = chronological
            .map(maloumMessageId)
            .filter(Boolean);
          if (olderIds.length > 0) {
            setManualTranslateOnlyIds((prev) => {
              const next = new Set(prev);
              for (const id of olderIds) next.add(id);
              manualTranslateOnlyIdsRef.current = next;
              return next;
            });
          }
          setMessages((prev) => {
            const existing = new Set(prev.map(maloumMessageId).filter(Boolean));
            const fresh = chronological.filter((msg) => {
              const id = maloumMessageId(msg);
              return id && !existing.has(id);
            });
            const merged =
              fresh.length > 0 ? [...fresh, ...prev] : prev;
            return applyMaloumUnsends(
              merged,
              messageUnsendsRef.current,
              resolvedProviderUserId
            );
          });
        } else {
          setMessages((prev) => {
            const base =
              prev.length > 0 && manualTranslateOnlyIdsRef.current.size > 0
                ? mergeMaloumMessages(prev, chronological)
                : chronological;
            const next = applyMaloumUnsends(
              base,
              messageUnsendsRef.current,
              resolvedProviderUserId
            );
            return sameMaloumMessages(prev, next) ? prev : next;
          });
        }
        const nextCursor = msgResult.next || null;
        // Keep the oldest-page cursor when a live refresh merges into already-loaded history.
        if (append || manualTranslateOnlyIdsRef.current.size === 0) {
          messagesNextRef.current = nextCursor;
          setMessagesNext(nextCursor);
        }
      } catch (err) {
        if (!silent && threadKeyRef.current === key) {
          setMessagesError(
            err instanceof Error ? err.message : 'Failed to load messages'
          );
        }
      } finally {
        if (append) {
          loadingOlderRef.current = false;
          if (threadKeyRef.current === key) setLoadingOlder(false);
        } else if (!silent && threadKeyRef.current === key) {
          setMessagesLoading(false);
        }
      }
    },
    [creatorId, chatId]
  );

  const loadSenders = useCallback(async () => {
    const key = `${creatorId}:${chatId}`;
    try {
      const result = await getMessagingDashboardSenders({
        creatorId,
        chatId,
        limit: 200,
      });
      if (threadKeyRef.current !== key) return;
      setMessageSenders(result.senders || {});
      setMessageUnlockMeta(result.unlockMeta || {});
    } catch {
      // best-effort
    }
  }, [creatorId, chatId]);

  const loadUnsends = useCallback(async () => {
    const key = `${creatorId}:${chatId}`;
    try {
      const result = await getMessageUnsends({
        creatorId,
        chatId,
        platform: 'maloum',
        limit: 500,
      });
      if (threadKeyRef.current !== key) return;
      const next = result.unsends || {};
      messageUnsendsRef.current = next;
      setMessageUnsends(next);
      setMessages((prev) =>
        applyMaloumUnsends(prev, next, providerUserIdRef.current)
      );
    } catch {
      // best-effort
    }
  }, [creatorId, chatId]);

  const historySentUploadIds = useMemo(() => {
    const ids: Record<string, true> = {};
    for (const msg of messages) {
      for (const asset of messageMediaAssets(msg)) {
        const id = asset.uploadId ? String(asset.uploadId) : '';
        if (id) ids[id] = true;
      }
    }
    return ids;
  }, [messages]);

  const loadVaultSent = useCallback(async () => {
    const fanId = partnerId(chat);
    if (!fanId && !chatId) return;
    const key = `${creatorId}:${chatId}`;
    const cacheKey = vaultCacheKey({
      platform: 'maloum',
      creatorId,
      kind: 'sent',
      fanId: fanId || chatId,
    });
    const cached =
      getVaultListingCache<{ uploadIds: string[] }>(cacheKey) ||
      (await loadVaultListingCache<{ uploadIds: string[] }>(cacheKey));
    if (threadKeyRef.current !== key) return;
    if (cached?.uploadIds?.length) {
      const fromCache: Record<string, true> = {};
      for (const id of cached.uploadIds) fromCache[id] = true;
      setSentUploadIds((prev) => ({ ...prev, ...fromCache }));
    }
    try {
      const result = await listMaloumVaultSent(creatorId, {
        fanId: fanId || undefined,
        chatId,
      });
      if (threadKeyRef.current !== key) return;
      const fromApi: Record<string, true> = {};
      const uploadIds: string[] = [];
      for (const id of result.uploadIds || []) {
        if (!id) continue;
        fromApi[String(id)] = true;
        uploadIds.push(String(id));
      }
      setSentUploadIds((prev) => ({ ...prev, ...fromApi }));
      setVaultListingCache(cacheKey, { uploadIds });
    } catch {
      // best-effort
    }
  }, [creatorId, chat, chatId]);

  useEffect(() => {
    setSentUploadIds((prev) => ({ ...prev, ...historySentUploadIds }));
  }, [historySentUploadIds]);

  useEffect(() => {
    if (!vaultOpen) return;
    void loadVaultSent();
  }, [vaultOpen, loadVaultSent]);

  const initialChatRef = useRef(initialChat);
  initialChatRef.current = initialChat;

  useEffect(() => {
    setChat(initialChatRef.current);
    setMessages([]);
    setMessagesNext(null);
    messagesNextRef.current = null;
    setDraft('');
    reusedCaptionRef.current = null;
    setSendError(null);
    setSelectedVaultItems([]);
    setPpvPrice('');
    setPriceModalOpen(false);
    setPriceDraft('');
    setVaultOpen(false);
    setVaultSentFilter('all');
    setSentUploadIds({});
    setMessageSenders({});
    setMessageUnlockMeta({});
    setMessageUnsends({});
    messageUnsendsRef.current = {};
    setHistoryTranslations({});
    historyTranslationsRef.current = {};
    historyTranslateQueueRef.current?.clear();
    setManualTranslateOnlyIds(new Set());
    manualTranslateOnlyIdsRef.current = new Set();
    setTranslatingMessageKeys(new Set());
    nearBottomRef.current = true;
    preserveScrollRef.current = null;
    void loadMessages();
    void loadSenders();
    void loadUnsends();
  }, [chatId, creatorId, loadMessages, loadSenders, loadUnsends]);

  const prevThreadPollRef = useRef(pollEnabled);
  useEffect(() => {
    if (!pollEnabled) {
      prevThreadPollRef.current = false;
      return;
    }
    const justEnabled = !prevThreadPollRef.current;
    prevThreadPollRef.current = true;
    if (justEnabled) {
      void loadMessages({ silent: true });
      void loadSenders();
    }
    const timer = window.setInterval(() => {
      void loadMessages({ silent: true });
    }, MESSAGE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [pollEnabled, loadMessages, loadSenders]);

  useEffect(() => {
    setVaultFolders([]);
    setVaultItems([]);
    setSelectedFolderId(null);
    setVaultNotes({});
    vaultMediaNextRef.current = null;
    setVaultMediaNext(null);
  }, [creatorId]);

  useEffect(() => {
    return onSyncEvent((event) => {
      if (event.type !== 'messaging:sent') return;
      if (event.creatorId !== creatorId || event.chatId !== chatId) return;
      const name = event.chatterName;
      if (!name) return;
      setMessageSenders((prev) => {
        const next = { ...prev };
        if (event.maloumMessageId) next[event.maloumMessageId] = name;
        if (event.optimisticMessageId) next[event.optimisticMessageId] = name;
        return next;
      });
      void loadMessages({ silent: true });
      void loadSenders();
    });
  }, [onSyncEvent, creatorId, chatId, loadMessages, loadSenders]);

  const toggleFanPanel = useCallback(() => {
    setFanPanelOpen((prev) => {
      const next = !prev;
      localStorage.setItem(FAN_PANEL_OPEN_KEY, String(next));
      return next;
    });
  }, []);

  const handleChatUpdated = useCallback((nextChat: MaloumChat) => {
    setChat(nextChat);
  }, []);

  useEffect(() => {
    historyTranslationsRef.current = historyTranslations;
  }, [historyTranslations]);

  useEffect(() => {
    const sync = () => {
      setAutoTranslateOutgoing(readStoredBoolean(AUTO_TRANSLATE_OUTGOING_KEY, true));
      setAutoTranslateHistory(readStoredBoolean(AUTO_TRANSLATE_HISTORY_KEY, true));
    };
    window.addEventListener(TRANSLATION_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(TRANSLATION_SETTINGS_EVENT, sync);
  }, []);

  const handleAutoTranslateOutgoingChange = useCallback((enabled: boolean) => {
    setAutoTranslateOutgoing(enabled);
    localStorage.setItem(AUTO_TRANSLATE_OUTGOING_KEY, String(enabled));
    emitTranslationSettings();
  }, []);

  const handleAutoTranslateHistoryChange = useCallback((enabled: boolean) => {
    setAutoTranslateHistory(enabled);
    localStorage.setItem(AUTO_TRANSLATE_HISTORY_KEY, String(enabled));
    emitTranslationSettings();
  }, []);

  const updateNearBottom = useCallback((el: HTMLDivElement) => {
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior });
      nearBottomRef.current = true;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior });
    nearBottomRef.current = true;
  }, []);

  useLayoutEffect(() => {
    const preserved = preserveScrollRef.current;
    const el = messagesScrollRef.current;
    if (!preserved || !el) return;
    el.scrollTop = preserved.top + (el.scrollHeight - preserved.height);
    preserveScrollRef.current = null;
    updateNearBottom(el);
  }, [messages, updateNearBottom]);

  useEffect(() => {
    if (loadingOlderRef.current || preserveScrollRef.current) return;
    if (!nearBottomRef.current) return;
    scrollToBottom('smooth');
  }, [messages.length, scrollToBottom]);

  useEffect(() => {
    if (!autoTranslateHistory) return;
    if (loadingOlderRef.current || preserveScrollRef.current) return;
    if (!nearBottomRef.current) return;
    if (Object.keys(historyTranslations).length === 0) return;
    scrollToBottom('smooth');
  }, [historyTranslations, autoTranslateHistory, scrollToBottom]);

  const translateMessage = useCallback((msgKey: string, text: string) => {
    const trimmed = stripModelTokens(text);
    if (!msgKey || !trimmed) return;
    const cacheKey = `${msgKey}::${trimmed}`;
    if (historyTranslationsRef.current[cacheKey]) return;
    historyTranslateQueueRef.current?.enqueue([
      { key: cacheKey, text: trimmed },
    ]);
  }, []);

  const handleMessagesScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const el = event.currentTarget;
      updateNearBottom(el);
      if (el.scrollTop > NEAR_TOP_PX) return;
      if (!messagesNextRef.current) return;
      if (loadingOlderRef.current) return;
      void loadMessages({ append: true, next: messagesNextRef.current });
    },
    [loadMessages, updateNearBottom]
  );

  const scannedTranslateKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    scannedTranslateKeysRef.current = new Set();
  }, [chatId, creatorId]);

  useEffect(() => {
    if (!autoTranslateHistory || !pollEnabled) return;
    const eligible: Array<{ key: string; text: string }> = [];
    // Newest first so the bottom of the thread fills in first.
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      const text = stripModelTokens(messageText(msg));
      if (!text) continue;
      const msgKey = maloumMessageId(msg);
      if (!msgKey) continue;
      if (manualTranslateOnlyIdsRef.current.has(msgKey)) continue;
      eligible.push({ key: `${msgKey}::${text}`, text });
    }
    const pending = selectAutoHistoryTranslations(eligible, (key) =>
      scannedTranslateKeysRef.current.has(key) || Boolean(historyTranslationsRef.current[key])
    );
    for (const item of selectAutoHistoryTranslations(eligible)) {
      scannedTranslateKeysRef.current.add(item.key);
    }
    if (pending.length === 0) return;
    historyTranslateQueueRef.current?.enqueue(pending);
  }, [messages, autoTranslateHistory, pollEnabled]);

  const toggleVaultItem = useCallback(
    (item: MaloumVaultMediaItem) => {
      const uploadId = vaultUploadId(item);
      if (!uploadId) return;
      if (vaultPickMode === 'script') {
        setScriptPickItems((prev) => {
          const exists = prev.some((entry) => vaultUploadId(entry) === uploadId);
          return exists
            ? prev.filter((entry) => vaultUploadId(entry) !== uploadId)
            : [...prev, item];
        });
        return;
      }
      setSelectedVaultItems((prev) => {
        const exists = prev.some((entry) => vaultUploadId(entry) === uploadId);
        const next = exists
          ? prev.filter((entry) => vaultUploadId(entry) !== uploadId)
          : [...prev, item];
        if (next.length === 0) {
          setPpvPrice('');
          setPriceDraft('');
          setPriceModalOpen(false);
        }
        return next;
      });
    },
    [vaultPickMode]
  );

  const loadVaultFolders = useCallback(async (opts?: { silent?: boolean }) => {
    const cacheKey = vaultCacheKey({
      platform: 'maloum',
      creatorId,
      kind: 'folders',
    });
    const cached = getVaultListingCache<{ folders: MaloumVaultFolder[] }>(cacheKey);
    if (cached?.folders?.length) {
      setVaultFolders(cached.folders);
    } else if (!opts?.silent) {
      setVaultFoldersLoading(true);
    }
    setVaultError(null);
    try {
      const result = await listAllMaloumVaultFolders(creatorId);
      const folders = result.folders || [];
      setVaultFolders(folders);
      setVaultListingCache(cacheKey, { folders });
      return folders;
    } catch (err) {
      if (!cached?.folders?.length) {
        setVaultError(err instanceof Error ? err.message : 'Failed to load vault');
      }
      return cached?.folders || [];
    } finally {
      setVaultFoldersLoading(false);
    }
  }, [creatorId]);

  const vaultFanId = partnerId(chat) || undefined;

  const loadVaultMedia = useCallback(
    async (opts?: { append?: boolean; next?: number | null; folderId?: string }) => {
      const folderId = opts?.folderId || selectedFolderId;
      if (!folderId) return;
      const append = Boolean(opts?.append);
      const cacheKey = vaultCacheKey({
        platform: 'maloum',
        creatorId,
        kind: 'media',
        folderId,
        fanId: vaultFanId,
      });
      if (append) {
        if (
          loadingMoreMediaRef.current ||
          opts?.next == null ||
          !Number.isFinite(opts.next)
        ) {
          return;
        }
        loadingMoreMediaRef.current = true;
        setLoadingMoreMedia(true);
      } else {
        const cached =
          getVaultListingCache<{
            items: MaloumVaultMediaItem[];
            next: number | null;
            notes: Record<string, string>;
          }>(cacheKey) ||
          (await loadVaultListingCache<{
            items: MaloumVaultMediaItem[];
            next: number | null;
            notes: Record<string, string>;
          }>(cacheKey));
        if (cached?.items?.length) {
          setVaultItems(cached.items);
          setVaultNotes(cached.notes || {});
          vaultMediaNextRef.current = cached.next;
          setVaultMediaNext(cached.next);
        } else {
          setVaultLoading(true);
          setVaultItems([]);
          setVaultNotes({});
          vaultMediaNextRef.current = null;
          setVaultMediaNext(null);
        }
      }
      const hadCachedItems = !append && Boolean(getVaultListingCache(cacheKey));
      setVaultError(null);
      try {
        const result = await listMaloumVaultMedia(creatorId, folderId, {
          fanId: vaultFanId,
          limit: 50,
          next: append && opts?.next != null ? opts.next : undefined,
        });
        const items = result.items || [];
        const next =
          typeof result.next === 'number' && Number.isFinite(result.next)
            ? result.next
            : null;
        vaultMediaNextRef.current = next;
        setVaultMediaNext(next);
        setVaultItems((prev) =>
          append ? mergeVaultMediaItems(prev, items) : items
        );
        let notes: Record<string, string> = {};
        const keys = items
          .map((item) => vaultUploadId(item))
          .filter((key): key is string => Boolean(key));
        if (keys.length > 0) {
          try {
            const notesResult = await listVaultMediaNotes(creatorId, 'maloum', keys);
            notes = notesResult.notes || {};
            setVaultNotes((prev) =>
              append ? { ...prev, ...notes } : notes
            );
          } catch {
            // Notes are optional; vault grid still works without them.
          }
        }
        if (append) {
          const prev =
            getVaultListingCache<{
              items: MaloumVaultMediaItem[];
              next: number | null;
              notes: Record<string, string>;
            }>(cacheKey);
          setVaultListingCache(cacheKey, {
            items: mergeVaultMediaItems(prev?.items || [], items),
            next,
            notes: { ...(prev?.notes || {}), ...notes },
          });
        } else {
          setVaultListingCache(cacheKey, { items, next, notes });
        }
      } catch (err) {
        if (append || !hadCachedItems) {
          setVaultError(err instanceof Error ? err.message : 'Failed to load media');
        }
      } finally {
        if (append) {
          loadingMoreMediaRef.current = false;
          setLoadingMoreMedia(false);
        } else {
          setVaultLoading(false);
        }
      }
    },
    [creatorId, selectedFolderId, vaultFanId]
  );

  const loadMoreVaultMedia = useCallback(() => {
    const next = vaultMediaNextRef.current;
    if (next == null) return;
    void loadVaultMedia({ append: true, next });
  }, [loadVaultMedia]);

  const hydrateMaloumVault = useCallback(async () => {
    const folderKey = vaultCacheKey({
      platform: 'maloum',
      creatorId,
      kind: 'folders',
    });
    const cached =
      getVaultListingCache<{ folders: MaloumVaultFolder[] }>(folderKey) ||
      (await loadVaultListingCache<{ folders: MaloumVaultFolder[] }>(folderKey));
    if (cached?.folders?.length) {
      setVaultFolders(cached.folders);
      setSelectedFolderId((prev) => prev || cached.folders[0]?._id || null);
    }
    const folders = await loadVaultFolders({ silent: Boolean(cached?.folders?.length) });
    setSelectedFolderId((prev) => prev || folders[0]?._id || null);
  }, [creatorId, loadVaultFolders]);

  const openVault = useCallback(async () => {
    setVaultPickMode('composer');
    setVaultOpen(true);
    setVaultTypeFilter('all');
    setVaultSentFilter('all');
    setVaultError(null);
    await hydrateMaloumVault();
  }, [hydrateMaloumVault]);

  const openVaultForScript = useCallback(async () => {
    setVaultPickMode('script');
    setScriptPickItems([]);
    setVaultOpen(true);
    setVaultTypeFilter('all');
    setVaultSentFilter('all');
    setVaultError(null);
    await hydrateMaloumVault();
  }, [hydrateMaloumVault]);

  const applyScriptToComposer = useCallback((script: CreatorScript) => {
    reusedCaptionRef.current = null;
    setSkipOutgoingTranslate(false);
    setDraft(script.messageText || '');
    setSelectedVaultItems(
      (script.media || []).map(scriptMediaToMaloumVaultItem)
    );
    setPpvPrice(
      script.price != null && script.price > 0 ? String(script.price) : ''
    );
    setPriceDraft('');
    setPriceModalOpen(false);
    setAppliedScriptId(script.id);
  }, []);

  const reusePpvInComposer = useCallback((msg: MaloumMessage) => {
    const items = maloumPpvVaultItems(msg);
    const priceNet = maloumPpvPriceNet(msg);
    if (items.length === 0 || priceNet == null) return;
    const caption = stripModelTokens(messageText(msg)).trim();
    const priceText = formatComposerPrice(priceNet);
    reusedCaptionRef.current = caption;
    setSkipOutgoingTranslate(false);
    setDraft(caption);
    setSelectedVaultItems(items);
    setPpvPrice(priceText);
    setPriceDraft(priceText);
    setPriceModalOpen(true);
    setAppliedScriptId(null);
    setSendError(null);
  }, []);

  const activeVaultSelection =
    vaultPickMode === 'script' ? scriptPickItems : selectedVaultItems;

  useEffect(() => {
    if (!vaultOpen || !selectedFolderId) return;
    void loadVaultMedia({ folderId: selectedFolderId });
  }, [vaultOpen, selectedFolderId, loadVaultMedia]);

  const handleVaultMediaScroll = useCallback(
    (event: UIEvent<HTMLElement>) => {
      if (!nearScrollEnd(event.currentTarget)) return;
      const next = vaultMediaNextRef.current;
      if (next == null) return;
      void loadVaultMedia({ append: true, next });
    },
    [loadVaultMedia]
  );

  const handleSend = useCallback(async () => {
    const englishDraft = draft.trim();
    const vaultItemsSelected = selectedVaultItems;
    if (!englishDraft && vaultItemsSelected.length === 0) return;
    if (sending || translatingOutgoing) return;
    if (reviewLockRef.current && !approvedGermanRef.current) return;

    const reusedCaption = reusedCaptionRef.current;
    const sendCaptionAsIs = reusedCaption != null && englishDraft === reusedCaption;
    const usedSuggestedReply = skipOutgoingTranslate && Boolean(englishDraft);
    const composerSnapshot = {
      draft,
      skipOutgoingTranslate,
      selectedVaultItems: vaultItemsSelected,
      ppvPrice,
      priceModalOpen,
      priceDraft,
      reusedCaption,
    };
    const restoreComposer = () => {
      setDraft(composerSnapshot.draft);
      setSkipOutgoingTranslate(composerSnapshot.skipOutgoingTranslate);
      setSelectedVaultItems(composerSnapshot.selectedVaultItems);
      setPpvPrice(composerSnapshot.ppvPrice);
      setPriceModalOpen(composerSnapshot.priceModalOpen);
      setPriceDraft(composerSnapshot.priceDraft);
      reusedCaptionRef.current = composerSnapshot.reusedCaption;
    };

    setSending(true);
    setSendError(null);
    setDraft('');
    setSkipOutgoingTranslate(false);
    reusedCaptionRef.current = null;
    setSelectedVaultItems([]);
    setPpvPrice('');
    setPriceModalOpen(false);
    setPriceDraft('');
    draftInputRef.current?.blur();

    try {
      let textToSend = englishDraft;
      if (approvedGermanRef.current) {
        textToSend = approvedGermanRef.current;
        approvedGermanRef.current = null;
      } else if (autoTranslateOutgoing && englishDraft && !sendCaptionAsIs && !usedSuggestedReply) {
        setTranslatingOutgoing(true);
        try {
          const history: TranslateHistoryItem[] = messages
            .filter((m) => messageText(m).trim())
            .slice(-(readStoredTranslationChoice().contextWindow || 20))
            .map((m) => ({
              role:
                providerUserId && m.senderId === providerUserId
                  ? 'assistant'
                  : 'user',
              content: messageText(m).trim(),
            }));
          const choice = readStoredTranslationChoice();
          const resolved = await resolveOutgoingTranslation(
            {
              text: englishDraft,
              history,
              platform: 'maloum',
              creatorId,
              fanId: partnerId(chat) || undefined,
              fanContext: chat?.chatPartner
                ? fanContextFrom({
                    nickname: chat.chatPartner.nickname,
                    preferredName: chat.chatPartner.username || chat.chatPartner.nickname,
                  })
                : undefined,
              ...choice,
            },
            translateProposedMessage
          );
          if (resolved.action === 'review') {
            reviewLockRef.current = true;
            setTranslationReview(resolved.review);
            restoreComposer();
            return;
          }
          textToSend = resolved.text;
        } catch (err) {
          setSendError(
            err instanceof Error
              ? err.message
              : 'Translation failed. Message was not sent.'
          );
          restoreComposer();
          return;
        } finally {
          setTranslatingOutgoing(false);
        }
      }

      const optimisticMessageId = crypto.randomUUID();
      const priceNet = Number(ppvPrice) || 0;
      const responseSnapshot = computeMaloumResponseTime(messages, providerUserId);

      let mediaPayload:
        | Array<{ mediaId: string; type?: string; width?: number; height?: number }>
        | undefined;
      if (vaultItemsSelected.length > 0) {
        mediaPayload = [];
        for (const vaultItem of vaultItemsSelected) {
          const uploadId = vaultUploadId(vaultItem);
          if (!uploadId) {
            throw new Error('Selected vault item is missing uploadId');
          }
          mediaPayload.push({
            mediaId: uploadId,
            type: vaultItem.media?.type || 'picture',
            width: vaultItem.media?.width,
            height: vaultItem.media?.height,
          });
        }
      }

      const result = await sendMaloumMessage(creatorId, chatId, {
        text: textToSend,
        media: mediaPayload,
        priceNet: mediaPayload && priceNet > 0 ? priceNet : undefined,
        optimisticMessageId,
        fanId: partnerId(chat),
        fanUsername: partnerName(chat),
        englishText: englishDraft || null,
      });

      const messageId = result.messageId || result.message?._id;
      if (user?.id && messageId) {
        const hasMedia = Boolean(mediaPayload?.length);
        const pictureCount = vaultItemsSelected.filter(
          (item) => !isVideoAsset(item.media?.type)
        ).length;
        const videoCount = vaultItemsSelected.filter((item) =>
          isVideoAsset(item.media?.type)
        ).length;
        const chatterName = user.name;
        setMessageSenders((prev) => ({
          ...prev,
          [messageId]: chatterName,
          [optimisticMessageId]: chatterName,
        }));
        if (hasMedia && mediaPayload) {
          const sentIds = mediaPayload
            .map((entry) => entry.mediaId)
            .filter(Boolean);
          if (sentIds.length > 0) {
            setSentUploadIds((prev) => {
              const next = { ...prev };
              for (const id of sentIds) next[id] = true;
              return next;
            });
            const fanId = partnerId(chat);
            if (fanId) {
              addVaultSentIds(
                vaultCacheKey({
                  platform: 'maloum',
                  creatorId,
                  kind: 'sent',
                  fanId,
                }),
                sentIds
              );
              void recordMaloumVaultSent(creatorId, {
                fanId,
                chatId,
                uploadIds: sentIds,
              }).catch(() => {
                // Non-blocking
              });
            }
          }
        }
        const loggedEnglish = englishDraft || textToSend || null;
        void createMessagingDashboardEntry({
          id: crypto.randomUUID(),
          creatorId,
          creatorName: creator.displayName,
          creatorUsername: creator.username,
          creatorAvatarUrl: creator.avatarUrl,
          chatterId: user.id,
          chatterName,
          chatterEmail: user.email,
          chatId,
          fanId: partnerId(chat),
          fanUsername: partnerName(chat),
          maloumMessageId: messageId,
          optimisticMessageId,
          contentType: hasMedia
            ? priceNet > 0
              ? 'chat_product'
              : 'media'
            : 'text',
          englishMessage: loggedEnglish,
          germanTranslatedMessage: textToSend || null,
          actualSentText: textToSend || null,
          priceNet: hasMedia && priceNet > 0 ? priceNet : null,
          currency: 'EUR',
          purchased: false,
          mediaCount: mediaPayload?.length || 0,
          pictureCount,
          videoCount,
          mediaJson: hasMedia
            ? mediaPayload!.map((entry) => ({
                mediaId: entry.mediaId,
                type: isVideoAsset(entry.type) ? 'video' : 'image',
              }))
            : null,
          previousFanMessageAt: responseSnapshot.previousFanMessageAt,
          responseTimeSeconds: responseSnapshot.responseTimeSeconds,
          sentAt: new Date().toISOString(),
        }).catch(() => {
          // Non-blocking
        });
      }

      if (appliedScriptId) {
        const fanId = partnerId(chat);
        if (fanId) {
          void markScriptSent(creatorId, appliedScriptId, {
            fanId,
            chatId,
          })
            .then(() => setScriptsRefreshKey((k) => k + 1))
            .catch(() => {
              // Non-blocking
            });
        }
        setAppliedScriptId(null);
      }
      await loadMessages();
      requestAnimationFrame(() => {
        scrollToBottom();
      });
    } catch (err) {
      restoreComposer();
      if (isContentBlockedError(err)) {
        setSendError(err.message);
        void confirm({
          title: 'Message blocked',
          message: err.message,
          confirmLabel: 'OK',
          cancelLabel: 'Close',
          variant: 'default',
        });
      } else {
        setSendError(err instanceof Error ? err.message : 'Failed to send');
      }
    } finally {
      setSending(false);
      setTranslatingOutgoing(false);
    }
  }, [
    draft,
    selectedVaultItems,
    sending,
    translatingOutgoing,
    autoTranslateOutgoing,
    skipOutgoingTranslate,
    ppvPrice,
    priceModalOpen,
    priceDraft,
    messages,
    providerUserId,
    creatorId,
    chatId,
    user,
    confirm,
    creator,
    chat,
    currency,
    loadMessages,
    scrollToBottom,
    appliedScriptId,
  ]);

  function rejectTranslationReview() {
    const pending = translationReview;
    reviewLockRef.current = false;
    setTranslationReview(null);
    if (pending?.eventId) {
      void submitTranslationFeedback(pending.eventId, { decision: 'rejected' });
    }
  }

  function acceptTranslationReview(german: string, edited: boolean) {
    const pending = translationReview;
    reviewLockRef.current = false;
    setTranslationReview(null);
    approvedGermanRef.current = german;
    if (pending?.eventId) {
      void submitTranslationFeedback(pending.eventId, {
        decision: edited ? 'edited' : 'accepted',
        editedText: edited ? german : undefined,
      });
    }
    void handleSend();
  }

  async function regenerateTranslation() {
    if (!translationReview) return;
    setTranslatingOutgoing(true);
    setSendError(null);
    try {
      const resolved = await resolveOutgoingTranslation(
        translationReview.request,
        translateProposedMessage
      );
      if (resolved.action === 'review') {
        reviewLockRef.current = true;
        setTranslationReview(resolved.review);
        return;
      }
      reviewLockRef.current = false;
      approvedGermanRef.current = resolved.text;
      setTranslationReview(null);
      void handleSend();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Translation failed. Message was not sent.');
    } finally {
      setTranslatingOutgoing(false);
    }
  }

  const getSuggestMessages = useCallback((): TranslateHistoryItem[] => {
    return messages
      .filter((m) => messageText(m).trim())
      .slice(-20)
      .map((m) => ({
        role:
          providerUserId && m.senderId === providerUserId
            ? 'assistant'
            : 'user',
        content: messageText(m).trim(),
      }));
  }, [messages, providerUserId]);

  const applySuggestedReply = useCallback((text: string) => {
    reusedCaptionRef.current = null;
    setDraft(text);
    setSkipOutgoingTranslate(true);
    setAppliedScriptId(null);
  }, []);

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!isPersistedMaloumMessageId(messageId) || deletingMessageId) return;
      const ok = await confirm({
        title: 'Unsend message',
        message: 'Unsend this message? It will remain visible in DomX for audit.',
        confirmLabel: 'Unsend',
        variant: 'danger',
      });
      if (!ok) return;
      const existing = messages.find((m) => maloumMessageId(m) === messageId);
      const originalText = existing ? messageText(existing).trim() : '';
      const messageSentAt =
        typeof existing?.sentAt === 'string' ? existing.sentAt : null;
      setDeletingMessageId(messageId);
      setDeleteError(null);
      try {
        const existingMedia = existing ? messageMediaAssets(existing) : [];
        const result = await deleteMaloumMessage(creatorId, chatId, messageId, {
          deleteTextOnly: false,
          originalText,
          messageSentAt,
          mediaIds: existingMedia
            .map((asset) => asset.uploadId)
            .filter((id): id is string => Boolean(id)),
        });
        const unsendRecord: MessageUnsendRecord = result.unsend
          ? {
              originalText: result.unsend.originalText || originalText,
              unsentByUserName:
                result.unsend.unsentByUserName || user?.name || 'Unknown',
              unsentAt: result.unsend.unsentAt || new Date().toISOString(),
              messageSentAt: result.unsend.messageSentAt || messageSentAt,
            }
          : {
              originalText,
              unsentByUserName: user?.name || 'Unknown',
              unsentAt: new Date().toISOString(),
              messageSentAt,
            };
        messageUnsendsRef.current = {
          ...messageUnsendsRef.current,
          [messageId]: unsendRecord,
        };
        setMessageUnsends(messageUnsendsRef.current);
        setMessages((prev) =>
          applyMaloumUnsends(
            prev.map((m) =>
              maloumMessageId(m) === messageId
                ? {
                    ...m,
                    domxUnsent: true,
                    content: {
                      ...(m.content || {}),
                      type: 'text',
                      text: unsendRecord.originalText || messageText(m),
                    },
                  }
                : m
            ),
            messageUnsendsRef.current,
            providerUserIdRef.current
          )
        );
      } catch (err) {
        setDeleteError(err instanceof Error ? err.message : 'Failed to delete message');
      } finally {
        setDeletingMessageId(null);
      }
    },
    [creatorId, chatId, deletingMessageId, confirm, messages, user?.name]
  );

  const title = partnerName(chat);
  const spend = formatSpend(chat?.chatPartner?.totalSpendForCreator, 'EUR');
  const currencySymbol = '€';

  const filteredVaultItems = useMemo(() => {
    let items = vaultItems;
    if (vaultTypeFilter !== 'all') {
      items = items.filter((item) => {
        const video = isVideoAsset(item.media?.type);
        return vaultTypeFilter === 'video' ? video : !video;
      });
    }
    if (vaultSentFilter === 'sent') {
      items = items.filter((item) => {
        const id = vaultUploadId(item);
        return Boolean(id && sentUploadIds[id]);
      });
    } else if (vaultSentFilter === 'not_sent') {
      items = items.filter((item) => {
        const id = vaultUploadId(item);
        return Boolean(id && !sentUploadIds[id]);
      });
    }
    return items;
  }, [vaultItems, vaultTypeFilter, vaultSentFilter, sentUploadIds]);

  return (
    <div className={`flex h-full min-h-0 overflow-hidden relative ${className}`}>
      <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden relative chatter-thread-bg">
      <div className="absolute inset-0 bg-white/95 dark:bg-zinc-950/95 z-0 pointer-events-none" />

      <div className="h-16 px-4 md:px-6 border-b border-gray-200 dark:border-zinc-800/60 flex items-center justify-between gap-3 shrink-0 relative z-10 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative shrink-0 hidden sm:block">
            <PartnerAvatar partner={chat?.chatPartner} name={title} />
            <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-gray-200 dark:border-zinc-950" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-base font-bold text-gray-900 dark:text-white truncate">{title}</h2>
              {spend && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  LTV: {spend}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-500 truncate mt-0.5">
              @{chat?.chatPartner?.username || 'fan'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <GermanTimeClock />
          <button
            type="button"
            onClick={() => void loadMessages()}
            className="p-2 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all border border-transparent hover:border-gray-300 dark:hover:border-zinc-700"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleFanPanel}
            className={`p-2 rounded-lg transition-all border ${
              fanPanelOpen
                ? 'text-orange-500 bg-orange-500/10 border-orange-500/30'
                : 'text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 border-transparent hover:border-gray-300 dark:hover:border-zinc-700'
            }`}
            title={fanPanelOpen ? 'Hide fan info' : 'Show fan info'}
            aria-label={fanPanelOpen ? 'Hide fan info' : 'Show fan info'}
            aria-pressed={fanPanelOpen}
          >
            {fanPanelOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRight className="w-4 h-4" />
            )}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all border border-transparent hover:border-gray-300 dark:hover:border-zinc-700"
              title="Close chat"
              aria-label="Close chat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={messagesScrollRef}
        onScroll={handleMessagesScroll}
        className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 min-h-0 relative z-10 scroll-smooth animate-fade-in chat-thread-scroll"
      >
        {(loadingOlder || (messagesNext && messages.length > 0)) && (
          <div className="flex justify-center py-1">
            {loadingOlder ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-zinc-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Loading older messages…
              </span>
            ) : (
              <span className="text-[11px] text-gray-400 dark:text-zinc-600">
                Scroll up for older messages
              </span>
            )}
          </div>
        )}
        {messagesLoading && messages.length === 0 && (
          <p className="text-xs text-gray-500 dark:text-zinc-500 text-center py-8">Loading messages…</p>
        )}
        {messagesError && (
          <p className="text-xs text-red-400">{messagesError}</p>
        )}
        {deleteError && (
          <p className="text-xs text-red-400">{deleteError}</p>
        )}
        {messages.map((msg) => {
          const mine = Boolean(
            providerUserId && msg.senderId && msg.senderId === providerUserId
          );
          const msgKey = maloumMessageId(msg);
          const unsent =
            isDomxUnsentMaloumMessage(msg) ||
            Boolean(msgKey && messageUnsends[msgKey]);
          const unsendInfo = msgKey ? messageUnsends[msgKey] : undefined;
          const unsentBy = unsendInfo?.unsentByUserName;
          const unsentOriginalText = stripModelTokens(
            unsendInfo?.originalText || messageText(msg) || ''
          );
          const assets = unsent ? [] : messageMediaAssets(msg);
          const rawText = unsent ? '' : messageText(msg);
          const lockMediaIds = messageMediaAssets(msg)
            .map((asset) => asset.uploadId)
            .filter((id): id is string => Boolean(id));
          const lockedCopy =
            !unsent &&
            chatCopyIsLocked(massLocks, {
              text: rawText,
              mediaIds: lockMediaIds,
            });
          const text = stripModelTokens(rawText);
          const canDelete =
            mine && !unsent && isPersistedMaloumMessageId(msgKey) && !lockedCopy;
          const deleting = deletingMessageId === msgKey;
          const optimisticKey =
            typeof msg.optimisticMessageId === 'string'
              ? msg.optimisticMessageId
              : '';
          const sentBy =
            mine && !unsent && msgKey
              ? messageSenders[msgKey] ||
                (optimisticKey ? messageSenders[optimisticKey] : undefined)
              : undefined;
          const unlockInfo =
            msgKey
              ? messageUnlockMeta[msgKey] ||
                (optimisticKey ? messageUnlockMeta[optimisticKey] : undefined)
              : undefined;
          const unlockedLabel =
            unlockInfo?.purchased && unlockInfo.unlockedAt
              ? (() => {
                  try {
                    const d = new Date(unlockInfo.unlockedAt);
                    return d.toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    });
                  } catch {
                    return null;
                  }
                })()
              : null;
          const trimmedText = text.trim();
          const cacheKey =
            msgKey && trimmedText ? `${msgKey}::${trimmedText}` : '';
          const historyEn =
            !unsent && autoTranslateHistory && cacheKey
              ? historyTranslations[cacheKey]
              : undefined;
          const translatingThis =
            Boolean(cacheKey) && translatingMessageKeys.has(cacheKey);
          const showManualTranslate =
            !unsent &&
            autoTranslateHistory &&
            Boolean(msgKey && trimmedText) &&
            !historyEn &&
            manualTranslateOnlyIds.has(msgKey);
          const isPpv = !unsent && msg.content?.type === 'chat_product';
          const isFreeMedia =
            !unsent &&
            !isPpv &&
            (msg.content?.type === 'media' || assets.length > 0);
          const priceNet =
            typeof msg.content?.price?.net === 'number'
              ? msg.content.price.net
              : typeof msg.content?.priceNet === 'number'
                ? msg.content.priceNet
                : null;
          const priceGross =
            typeof msg.content?.price?.gross === 'number'
              ? msg.content.price.gross
              : null;
          const priceCurrency =
            typeof msg.content?.price?.currency === 'string'
              ? msg.content.price.currency
              : 'EUR';
          const isTip =
            !unsent &&
            (msg.content?.type === 'tip' ||
              (priceNet != null && !isPpv && !text && assets.length === 0) ||
              (priceGross != null && !isPpv && !text && assets.length === 0));
          const tipAmount = priceNet ?? priceGross;
          const tipLabel =
            isTip && tipAmount != null
              ? (() => {
                  try {
                    return new Intl.NumberFormat(undefined, {
                      style: 'currency',
                      currency: priceCurrency,
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(tipAmount);
                  } catch {
                    return `${tipAmount} ${priceCurrency}`;
                  }
                })()
              : null;
          const ppvLabel =
            isPpv && priceNet != null
              ? formatSpend(priceNet, priceCurrency)
              : null;
          const isSold = isPpv && msg.isBought === true;
          const canReusePpv =
            mine &&
            isPpv &&
            !isSold &&
            maloumPpvPriceNet(msg) != null &&
            maloumPpvVaultItems(msg).length > 0;
          return (
            <div
              key={msg._id}
              className={`group/msg flex animate-slide-up ${mine ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] md:max-w-[70%] flex flex-col ${
                  mine ? 'items-end' : 'items-start'
                }`}
              >
                {(canDelete || canReusePpv) && (
                  <div className={`mb-1 flex gap-0.5 ${mine ? 'justify-end' : 'justify-start'}`}>
                    {canReusePpv && (
                      <button
                        type="button"
                        onClick={() => reusePpvInComposer(msg)}
                        className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1 rounded-md text-gray-500 dark:text-zinc-500 hover:text-domx-500 hover:bg-domx-500/10 transition-all"
                        title="Change price and resend"
                        aria-label="Change price and resend"
                      >
                        <BadgePercent className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteMessage(msgKey)}
                      disabled={deleting}
                      className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1 rounded-md text-gray-500 dark:text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-50"
                      title="Unsend message"
                      aria-label="Unsend message"
                    >
                      {deleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    )}
                  </div>
                )}
                {unsent ? (
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm shadow-sm backdrop-blur-sm flex flex-col gap-1.5 ${
                      mine
                        ? 'bg-maloum-600/70 text-white/90 chat-bubble-out'
                        : 'bg-gray-100/80 dark:bg-zinc-800/80 border border-gray-200 dark:border-zinc-700/50 text-gray-500 dark:text-zinc-400 chat-bubble-in'
                    }`}
                  >
                    <div className="italic flex items-center gap-2">
                      <Ban className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Message unsent</span>
                    </div>
                    {unsentOriginalText ? (
                      <p
                        className={`text-xs whitespace-pre-wrap break-words ${
                          mine ? 'text-white/70' : 'text-gray-400 dark:text-zinc-500'
                        }`}
                      >
                        {unsentOriginalText}
                      </p>
                    ) : null}
                  </div>
                ) : isTip ? (
                  <div className="rounded-2xl px-4 py-3 shadow-lg bg-zinc-900 border border-emerald-500/30 text-white chat-bubble-in min-w-[140px]">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300/90 uppercase tracking-wide">
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Tip</span>
                    </div>
                    <div className="mt-1 text-2xl font-semibold tracking-tight">
                      {tipLabel || 'Tip'}
                    </div>
                  </div>
                ) : assets.length > 0 || isPpv ? (
                  <div
                    className={`rounded-2xl p-1.5 shadow-lg relative overflow-hidden ${
                      mine
                        ? 'bg-blue-50 dark:bg-zinc-900 border border-maloum-500/30 text-gray-900 dark:text-white chat-bubble-out'
                        : 'bg-gray-100/80 dark:bg-zinc-800/80 border border-gray-200 dark:border-zinc-700/50 text-gray-800 dark:text-zinc-200 chat-bubble-in'
                    }`}
                  >
                    {isSold && ppvLabel ? (
                      <div className="absolute top-3 right-3 z-10 px-2 py-1 rounded bg-emerald-600/90 backdrop-blur border border-emerald-400/40 text-[10px] font-bold tracking-widest text-white flex items-center gap-1">
                        <Check className="w-3 h-3" /> Sold · {ppvLabel}
                      </div>
                    ) : ppvLabel ? (
                      <div className="absolute top-3 right-3 z-10 px-2 py-1 rounded bg-black/35 dark:bg-black/60 backdrop-blur border border-gray-200 dark:border-white/10 text-[10px] font-bold tracking-widest text-amber-300 flex items-center gap-1">
                        <Lock className="w-3 h-3" /> PPV · {ppvLabel}
                      </div>
                    ) : isFreeMedia ? (
                      <div className="absolute top-3 right-3 z-10 px-2 py-1 rounded bg-black/35 dark:bg-black/60 backdrop-blur border border-gray-200 dark:border-white/10 text-[10px] font-bold tracking-widest text-zinc-300 flex items-center gap-1">
                        Free
                      </div>
                    ) : null}
                    {assets.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {assets.map((asset, idx) => (
                          <MaloumChatMedia
                            key={`${msg._id}-${asset.uploadId || idx}`}
                            asset={asset}
                            onOpen={setPreview}
                          />
                        ))}
                      </div>
                    )}
                    {text && (
                      <div className="px-3 pb-2 pt-1 text-sm">
                        <p className="whitespace-pre-wrap break-words">{text}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm shadow-sm backdrop-blur-sm ${
                      mine
                        ? 'bg-maloum-600 text-white chat-bubble-out shadow-md'
                        : 'bg-gray-100/80 dark:bg-zinc-800/80 border border-gray-200 dark:border-zinc-700/50 text-gray-800 dark:text-zinc-200 chat-bubble-in'
                    }`}
                  >
                    {text && (
                      <p className="whitespace-pre-wrap break-words">{text}</p>
                    )}
                  </div>
                )}

                {historyEn && (
                  <div
                    className={`mt-1.5 rounded-xl px-3 py-2 text-[11px] italic shadow-sm w-fit max-w-full flex items-center gap-1.5 ${
                      mine
                        ? 'bg-gray-100/60 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700/50 text-gray-700 dark:text-zinc-300'
                        : 'bg-white/80 dark:bg-zinc-900/80 border border-gray-200 dark:border-zinc-800 text-gray-500 dark:text-zinc-400'
                    }`}
                  >
                    {!mine && (
                      <Languages className="w-3 h-3 text-gray-500 dark:text-zinc-500 shrink-0" />
                    )}
                    <span className="whitespace-pre-wrap break-words">{historyEn}</span>
                  </div>
                )}

                {showManualTranslate && (
                  <button
                    type="button"
                    onClick={() => void translateMessage(msgKey, trimmedText)}
                    disabled={translatingThis}
                    className={`mt-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                      mine
                        ? 'text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800'
                        : 'text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800'
                    }`}
                    title="Translate to English"
                    aria-label="Translate message to English"
                  >
                    {translatingThis ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Languages className="w-3 h-3" />
                    )}
                    Translate
                  </button>
                )}

                <div
                  className={`mt-2 flex flex-col gap-1.5 ${
                    mine ? 'items-end mr-1' : 'items-start ml-1'
                  }`}
                >
                  <span className="text-[10px] text-gray-400 dark:text-zinc-600">
                    {formatRelativeTime(msg.sentAt) || ''}
                  </span>
                  {sentBy && (
                    <div className="px-2.5 py-0.5 rounded-full bg-white/90 dark:bg-zinc-900/90 border border-gray-200 dark:border-zinc-800 text-[9px] font-medium text-gray-500 dark:text-zinc-400 shadow-sm">
                      Sent by {sentBy}
                    </div>
                  )}
                  {unlockedLabel && (
                    <div className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-[9px] font-medium text-emerald-700 dark:text-emerald-400 shadow-sm">
                      Unlocked {unlockedLabel}
                    </div>
                  )}
                  {unsent && unsentBy && (
                    <div className="px-2.5 py-0.5 rounded-full bg-white/90 dark:bg-zinc-900/90 border border-gray-200 dark:border-zinc-800 text-[9px] font-medium text-gray-500 dark:text-zinc-400 shadow-sm">
                      Unsent by {unsentBy}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-gray-200 dark:border-zinc-800/80 bg-white dark:bg-zinc-950 p-4 shrink-0 relative z-10 shadow-[0_-10px_40px_rgba(0,0,0,0.3)]">
        {selectedVaultItems.length > 0 && (
          <div className="flex items-center gap-3 mb-3 px-1 animate-fade-in">
            <div className="flex gap-2 max-w-[50%] overflow-x-auto">
              {selectedVaultItems.map((item) => {
                const uploadId = vaultUploadId(item);
                const src = vaultThumbUrl(creatorId, item);
                return (
                  <button
                    key={uploadId || src || 'vault-chip'}
                    type="button"
                    onClick={() => toggleVaultItem(item)}
                    className="w-12 h-12 rounded-lg relative group overflow-hidden border border-gray-300 dark:border-zinc-700 shrink-0"
                    title="Remove"
                  >
                    {src ? (
                      <img src={src} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-white dark:bg-zinc-900 text-gray-500 dark:text-zinc-500">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                    )}
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/35 dark:bg-black/60 hover:bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <X className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              {Number(ppvPrice) > 0 ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPriceDraft(ppvPrice);
                      setPriceModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-domx-500/40 bg-domx-600/10 text-sm font-semibold text-domx-600 dark:text-domx-400 hover:bg-domx-600/20 transition-colors"
                    title="Edit media price"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {currencySymbol}
                    {ppvPrice}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPpvPrice('');
                      setPriceDraft('');
                    }}
                    className="p-1 text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
                    aria-label="Remove price"
                    title="Remove price (send free)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPriceDraft('');
                    setPriceModalOpen(true);
                  }}
                  className="text-sm font-medium text-domx-600 dark:text-domx-400 hover:text-domx-500 dark:hover:text-domx-300 transition-colors whitespace-nowrap"
                >
                  Add price for your media +
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedVaultItems([]);
                  setPpvPrice('');
                  setPriceDraft('');
                  setPriceModalOpen(false);
                }}
                className="p-1 text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
                aria-label="Clear attachment"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {sendError && (
          <p className="text-xs text-red-400 mb-2">{sendError}</p>
        )}
        {translationReview && (
          <TranslationReviewStrip
            original={translationReview.original}
            german={translationReview.german}
            meta={translationReview.meta}
            busy={translatingOutgoing || sending}
            onAccept={acceptTranslationReview}
            onReject={rejectTranslationReview}
            onRegenerate={() => void regenerateTranslation()}
          />
        )}
        {translatingOutgoing && (
          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">Translating to German…</p>
        )}
        {skipOutgoingTranslate && !translatingOutgoing && (
          <p className="text-xs text-domx-600 dark:text-domx-400 mb-2">
            Suggested reply — won’t re-translate
          </p>
        )}

        <QuickEmojiBar
          onInsert={(emoji) => setDraft((d) => d + emoji)}
          trailing={
            <div className="flex items-center gap-0.5">
              <AiWarmupChatBadge
                creatorId={creatorId}
                platform="maloum"
                chatId={chatId}
              />
              <SuggestReplyToolbarButton
                creatorId={creatorId}
                platform="maloum"
                disabled={sending || translatingOutgoing || messages.length === 0}
                getMessages={getSuggestMessages}
                getFanNotes={() =>
                  typeof chat?.chatPartner?.notes === 'string'
                    ? chat.chatPartner.notes
                    : ''
                }
                fanNickname={chat?.chatPartner?.nickname || null}
                onApply={applySuggestedReply}
              />
              <ScriptToolbarButton
                creatorId={creatorId}
                platform="maloum"
                fanId={partnerId(chat)}
                canManage={canManageScripts}
                onApply={applyScriptToComposer}
                onRequestVaultPick={() => void openVaultForScript()}
                pendingVaultMedia={pendingScriptVaultMedia}
                onPendingVaultMediaConsumed={() => setPendingScriptVaultMedia(null)}
                refreshKey={scriptsRefreshKey}
              />
            </div>
          }
        />

        <div className="flex items-end gap-2 bg-white/80 dark:bg-zinc-900/80 border border-gray-200 dark:border-zinc-800 rounded-2xl p-2 focus-within:border-domx-500/50 focus-within:bg-white dark:focus-within:bg-zinc-900 transition-all shadow-inner">
          <button
            type="button"
            onClick={() => void openVault()}
            className="p-2 rounded-xl text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
            title="Open Media Vault"
          >
            <ImageIcon className="w-5 h-5" />
          </button>
          <textarea
            ref={setDraftInputRef}
            value={draft}
            disabled={sending || translatingOutgoing}
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              if (!next.trim()) setSkipOutgoingTranslate(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={1}
            placeholder={
              skipOutgoingTranslate
                ? 'Edit suggested reply… (won’t re-translate)'
                : autoTranslateOutgoing
                ? 'Type a message… (Auto-translates to German)'
                : 'Type a message…'
            }
            className="flex-1 max-h-32 min-h-[44px] resize-none overflow-y-auto px-2 py-3 text-sm bg-transparent text-gray-900 dark:text-white focus:outline-none placeholder:text-gray-400 dark:placeholder:text-zinc-600 leading-relaxed disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={
              sending ||
              translatingOutgoing ||
              (!draft.trim() && selectedVaultItems.length === 0)
            }
            className="p-3 mb-0.5 rounded-xl bg-domx-600 text-white hover:bg-domx-500 transition-all shadow-lg shadow-domx-600/20 shrink-0 transform hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100"
            title="Send"
          >
            {sending || translatingOutgoing ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
          </button>
        </div>
        {showTranslationToggles && (
          <div className="mt-3">
            <TranslationToggles
              autoTranslateOutgoing={autoTranslateOutgoing}
              autoTranslateHistory={autoTranslateHistory}
              onOutgoingChange={handleAutoTranslateOutgoingChange}
              onHistoryChange={handleAutoTranslateHistoryChange}
            />
          </div>
        )}
      </div>

      {vaultOpen && (
        <div
          className={`fixed inset-0 flex items-center justify-center p-4 sm:p-6 animate-fade-in ${
            vaultPickMode === 'script' ? 'z-[95]' : 'z-50'
          }`}
        >
          <button
            type="button"
            aria-label="Close vault"
            className="absolute inset-0 bg-black/30 dark:bg-black/80 backdrop-blur-sm"
            onClick={() => {
              setVaultOpen(false);
              setVaultPickMode('composer');
              setScriptPickItems([]);
            }}
          />
          <div className="relative bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800/80 rounded-2xl shadow-2xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden animate-slide-up">
            <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-zinc-800/60 bg-gray-50 dark:bg-zinc-900/50 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-domx-600/20 flex items-center justify-center border border-domx-500/30">
                  <Box className="w-5 h-5 text-domx-400" />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-gray-900 dark:text-white">
                    {vaultPickMode === 'script' ? 'Add media to script' : 'Media Vault'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {activeVaultSelection.length} item
                    {activeVaultSelection.length === 1 ? '' : 's'} selected
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {activeVaultSelection.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (vaultPickMode === 'script') {
                        setScriptPickItems([]);
                      } else {
                        setSelectedVaultItems([]);
                        setPpvPrice('');
                        setPriceDraft('');
                        setPriceModalOpen(false);
                      }
                    }}
                    className="px-3 py-2 text-sm text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white transition-colors"
                  >
                    Clear Selection
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (vaultPickMode === 'script') {
                      const media = scriptPickItems
                        .map(maloumVaultItemToScriptMedia)
                        .filter((m): m is CreatorScriptMediaItem => Boolean(m));
                      setPendingScriptVaultMedia(media);
                      setScriptPickItems([]);
                      setVaultPickMode('composer');
                    }
                    setVaultOpen(false);
                  }}
                  className="px-5 py-2 text-sm font-semibold rounded-lg bg-domx-600 text-white hover:bg-domx-500 transition-colors shadow-lg shadow-domx-600/20"
                >
                  {vaultPickMode === 'script' ? 'Add to Script' : 'Insert Media'}
                </button>
                <div className="w-px h-6 bg-gray-100 dark:bg-zinc-800 mx-1" />
                <button
                  type="button"
                  onClick={() => {
                    setVaultOpen(false);
                    setVaultPickMode('composer');
                    setScriptPickItems([]);
                  }}
                  className="p-2 text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg transition-colors"
                  aria-label="Close vault"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 overflow-hidden min-h-0">
              <div className="w-48 sm:w-56 border-r border-gray-200 dark:border-zinc-800/60 bg-gray-100/40 dark:bg-zinc-900/20 p-3 overflow-y-auto hidden md:block shrink-0">
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-3 px-2">
                  Folders
                </h4>
                {vaultFoldersLoading && vaultFolders.length === 0 && (
                  <div className="flex justify-center py-6">
                    <Loader2 className="w-5 h-5 animate-spin text-gray-500 dark:text-zinc-400" />
                  </div>
                )}
                <ul className="space-y-1">
                  {vaultFolders.map((folder) => {
                    const active = selectedFolderId === folder._id;
                    const folderLabel = friendlyVaultFolderName(folder);
                    return (
                      <li key={folder._id}>
                        <button
                          type="button"
                          onClick={() => setSelectedFolderId(folder._id)}
                          className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 truncate ${
                            active
                              ? 'bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-white font-medium'
                              : 'hover:bg-gray-100 dark:hover:bg-zinc-800/50 text-gray-500 dark:text-zinc-400 hover:text-gray-800 dark:hover:text-zinc-200'
                          }`}
                          title={folderLabel}
                        >
                          {active ? (
                            <FolderOpen className="w-4 h-4 text-domx-400 shrink-0" />
                          ) : (
                            <Folder className="w-4 h-4 shrink-0" />
                          )}
                          <span className="truncate">{folderLabel}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="flex-1 flex flex-col min-w-0">
                <div className="p-3 border-b border-gray-200 dark:border-zinc-800/60 flex gap-2 overflow-x-auto shrink-0 md:hidden">
                  {vaultFolders.map((folder) => {
                    const folderLabel = friendlyVaultFolderName(folder);
                    return (
                      <button
                        key={folder._id}
                        type="button"
                        onClick={() => setSelectedFolderId(folder._id)}
                        className={`shrink-0 px-3 py-1.5 text-xs rounded-full border transition-colors max-w-[160px] truncate ${
                          selectedFolderId === folder._id
                            ? 'bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-white border-gray-300 dark:border-zinc-700'
                            : 'bg-gray-50 dark:bg-zinc-900/50 text-gray-500 dark:text-zinc-400 border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700'
                        }`}
                        title={folderLabel}
                      >
                        {folderLabel}
                      </button>
                    );
                  })}
                </div>
                <div className="p-3 border-b border-gray-200 dark:border-zinc-800/60 flex gap-2 overflow-x-auto shrink-0">
                  {(
                    [
                      { id: 'all', label: 'All Types' },
                      { id: 'image', label: 'Images', icon: ImageIcon },
                      { id: 'video', label: 'Videos', icon: Video },
                    ] as const
                  ).map((chip) => {
                    const active = vaultTypeFilter === chip.id;
                    const Icon = 'icon' in chip ? chip.icon : null;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setVaultTypeFilter(chip.id)}
                        className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                          active
                            ? 'bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-white border-gray-300 dark:border-zinc-700'
                            : 'bg-gray-50 dark:bg-zinc-900/50 text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        {Icon && <Icon className="w-3 h-3" />}
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
                <div className="px-3 pb-3 border-b border-gray-200 dark:border-zinc-800/60 flex gap-2 overflow-x-auto shrink-0">
                  {(
                    [
                      { id: 'all' as const, label: 'All' },
                      { id: 'sent' as const, label: 'Sent' },
                      { id: 'not_sent' as const, label: 'Not Sent' },
                    ] as const
                  ).map((chip) => {
                    const active = vaultSentFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setVaultSentFilter(chip.id)}
                        className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-white border-gray-300 dark:border-zinc-700'
                            : 'bg-gray-50 dark:bg-zinc-900/50 text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="flex-1 overflow-y-auto p-4"
                  onScroll={handleVaultMediaScroll}
                >
                  {vaultLoading && vaultItems.length === 0 && selectedFolderId && (
                    <div className="flex justify-center py-12">
                      <Loader2 className="w-6 h-6 animate-spin text-gray-500 dark:text-zinc-400" />
                    </div>
                  )}
                  {vaultError && (
                    <p className="text-sm text-red-400">{vaultError}</p>
                  )}
                  {!vaultLoading &&
                    !vaultError &&
                    !vaultFoldersLoading &&
                    filteredVaultItems.length === 0 && (
                      <p className="text-sm text-gray-500 dark:text-zinc-500">
                        {selectedFolderId
                          ? 'No media in this folder.'
                          : 'Select a folder to browse media.'}
                      </p>
                    )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {filteredVaultItems.map((item) => {
                      const uploadId = vaultUploadId(item);
                      const src = vaultThumbUrl(creatorId, item);
                      const selected = activeVaultSelection.some(
                        (entry) => vaultUploadId(entry) === uploadId
                      );
                      const alreadySent = Boolean(uploadId && sentUploadIds[uploadId]);
                      const video = isVideoAsset(item.media?.type);
                      const durationSec =
                        typeof item.media?.length === 'number'
                          ? item.media.length
                          : undefined;
                      const durationLabel = formatDuration(durationSec);
                      const openPreview = () => {
                        const next = vaultPreviewFromItem(item);
                        if (next) setPreview(next);
                      };
                      return (
                        <div
                          key={uploadId || src || 'vault-item'}
                          className={`relative aspect-square rounded-xl overflow-hidden group transition-all ${
                            selected
                              ? 'ring-2 ring-domx-500 ring-offset-2 ring-offset-white dark:ring-offset-zinc-950'
                              : 'border border-gray-200 dark:border-zinc-800 hover:border-gray-400 dark:hover:border-zinc-600'
                          }`}
                          title="Click to select · double-click to preview"
                        >
                          <button
                            type="button"
                            onClick={() => toggleVaultItem(item)}
                            onDoubleClick={(e) => {
                              e.preventDefault();
                              openPreview();
                            }}
                            className="absolute inset-0 w-full h-full text-left"
                            aria-label={video ? 'Select video' : 'Select image'}
                          >
                            {src ? (
                              <img
                                src={src}
                                alt=""
                                className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-500"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-white dark:bg-zinc-900 text-gray-500 dark:text-zinc-500">
                                <ImageIcon className="w-6 h-6" />
                              </div>
                            )}
                          </button>
                          {uploadId ? (
                            <VaultMediaNoteButton
                              hasNote={Boolean(vaultNotes[uploadId]?.trim())}
                              onOpen={() =>
                                setVaultNoteModal({
                                  mediaKey: uploadId,
                                  note: vaultNotes[uploadId] || '',
                                })
                              }
                            />
                          ) : null}
                          {alreadySent && (
                            <span className="absolute bottom-2 left-2 z-10 text-[10px] font-bold px-1.5 py-0.5 rounded bg-domx-600/90 text-white backdrop-blur pointer-events-none">
                              Sent
                            </span>
                          )}
                          {selected && (
                            <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-domx-500 text-white flex items-center justify-center z-10 shadow-lg pointer-events-none">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {video && (
                            <div className="absolute inset-0 z-[5] flex items-center justify-center bg-black/5 dark:bg-black/20 group-hover:bg-black/5 dark:group-hover:bg-black/10 transition-colors pointer-events-none">
                              <button
                                type="button"
                                aria-label="Play video"
                                className="w-10 h-10 rounded-full bg-black/30 dark:bg-black/50 backdrop-blur flex items-center justify-center text-white/90 pointer-events-auto hover:bg-black/20 dark:hover:bg-black/70 transition-colors"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openPreview();
                                }}
                              >
                                <Play className="w-5 h-5 ml-0.5" />
                              </button>
                            </div>
                          )}
                          {video && durationLabel && (
                            <span className="absolute bottom-2 right-2 z-10 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/20 dark:bg-black/70 text-white backdrop-blur pointer-events-none">
                              {durationLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {vaultMediaNext != null && (
                    <button
                      type="button"
                      onClick={loadMoreVaultMedia}
                      disabled={loadingMoreMedia}
                      className="w-full mt-4 py-2.5 text-sm font-medium text-domx-600 dark:text-domx-400 hover:underline disabled:opacity-40"
                    >
                      {loadingMoreMedia ? 'Loading…' : 'Load more'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {priceModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 animate-fade-in">
          <button
            type="button"
            aria-label="Close media price"
            className="absolute inset-0 bg-black/40 dark:bg-black/70 backdrop-blur-sm"
            onClick={() => setPriceModalOpen(false)}
          />
          <div className="relative w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 shadow-2xl p-6 animate-slide-up">
            <button
              type="button"
              onClick={() => setPriceModalOpen(false)}
              className="absolute top-4 right-4 p-1 text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-center text-lg font-bold text-gray-800 dark:text-white mb-6">
              Media price
            </h3>
            <div className="flex items-center gap-3 border-b border-gray-200 dark:border-zinc-700 pb-3 mb-5">
              <span className="text-2xl font-medium text-gray-700 dark:text-zinc-300">
                {currencySymbol}
              </span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                value={priceDraft}
                onChange={(e) => setPriceDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const net = Number(priceDraft);
                    if (Number.isFinite(net) && net > 0) {
                      setPpvPrice(String(net));
                      setPriceModalOpen(false);
                    }
                  }
                }}
                placeholder="0.00"
                className="flex-1 bg-transparent text-2xl text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const net = Number(priceDraft);
                if (!Number.isFinite(net) || net <= 0) return;
                setPpvPrice(String(net));
                setPriceModalOpen(false);
              }}
              disabled={!Number.isFinite(Number(priceDraft)) || Number(priceDraft) <= 0}
              className="w-full py-3 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-base transition-colors"
            >
              Set price
            </button>
          </div>
        </div>
      )}

      {preview && (
        <VaultMediaLightbox
          url={preview.url}
          kind={preview.kind}
          poster={preview.poster}
          width={preview.width}
          height={preview.height}
          onClose={() => setPreview(null)}
          zClassName={vaultOpen ? 'z-[100]' : 'z-[60]'}
        />
      )}

      {vaultNoteModal && (
        <VaultMediaNoteModal
          creatorId={creatorId}
          platform="maloum"
          mediaKey={vaultNoteModal.mediaKey}
          initialNote={vaultNoteModal.note}
          canEdit={canEditVaultNotes}
          onClose={() => setVaultNoteModal(null)}
          onSaved={(note) => {
            setVaultNotes((prev) => ({
              ...prev,
              [vaultNoteModal.mediaKey]: note,
            }));
          }}
        />
      )}
      </div>

      {fanPanelOpen && (
        <div className="workspace-drawer drawer-xl workspace-open w-72 shrink-0 flex flex-col min-h-0 bg-white dark:bg-zinc-950">
          <MaloumFanPanel
            creatorId={creatorId}
            chatId={chatId}
            chat={chat}
            onChatUpdated={handleChatUpdated}
            onClose={toggleFanPanel}
            className="w-full flex-1 min-h-0"
          />
        </div>
      )}
    </div>
  );
}

type MaloumSingleCreatorChatProps = {
  creators: Creator[];
  creatorsLoading?: boolean;
  selectedCreatorId: string | null;
  onSelectCreator: (id: string) => void;
  unreadByCreatorId?: Record<string, number>;
  notificationUnreadByCreatorId?: Record<string, number>;
  initialChatId?: string | null;
  onDeepLinkConsumed?: () => void;
  pollEnabled?: boolean;
};

export function MaloumSingleCreatorChat({
  creators,
  creatorsLoading = false,
  selectedCreatorId,
  onSelectCreator,
  unreadByCreatorId = {},
  notificationUnreadByCreatorId = {},
  initialChatId = null,
  onDeepLinkConsumed,
  pollEnabled = true,
}: MaloumSingleCreatorChatProps) {
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedChat, setSelectedChat] = useState<MaloumChat | null>(null);
  const [openChatError, setOpenChatError] = useState<string | null>(null);
  const userPickedChatRef = useRef(false);
  const selectedChatIdRef = useRef<string | null>(null);
  selectedChatIdRef.current = selectedChatId;
  const [autoTranslateOutgoing, setAutoTranslateOutgoing] = useState(() =>
    readStoredBoolean(AUTO_TRANSLATE_OUTGOING_KEY, true)
  );
  const [autoTranslateHistory, setAutoTranslateHistory] = useState(() =>
    readStoredBoolean(AUTO_TRANSLATE_HISTORY_KEY, true)
  );

  const selectedCreator = useMemo(
    () => creators.find((c) => c.id === selectedCreatorId) || null,
    [creators, selectedCreatorId]
  );

  useEffect(() => {
    userPickedChatRef.current = false;
    setSelectedChatId(null);
    setSelectedChat(null);
    setOpenChatError(null);
  }, [selectedCreatorId]);

  useEffect(() => {
    if (!selectedCreatorId || !initialChatId || initialChatId.includes(':')) {
      return;
    }
    let cancelled = false;
    setOpenChatError(null);
    void getMaloumChat(selectedCreatorId, initialChatId)
      .then((result) => {
        if (cancelled || !result.chat?._id) return;
        if (userPickedChatRef.current && selectedChatIdRef.current !== result.chat._id) {
          onDeepLinkConsumed?.();
          return;
        }
        setSelectedChatId(result.chat._id);
        setSelectedChat(result.chat);
        onDeepLinkConsumed?.();
      })
      .catch((err) => {
        if (cancelled) return;
        onDeepLinkConsumed?.();
        setOpenChatError(
          err instanceof Error ? err.message : 'Could not open this chat.'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCreatorId, initialChatId, onDeepLinkConsumed]);

  useEffect(() => {
    const sync = () => {
      setAutoTranslateOutgoing(readStoredBoolean(AUTO_TRANSLATE_OUTGOING_KEY, true));
      setAutoTranslateHistory(readStoredBoolean(AUTO_TRANSLATE_HISTORY_KEY, true));
    };
    window.addEventListener(TRANSLATION_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(TRANSLATION_SETTINGS_EVENT, sync);
  }, []);

  const handleAutoTranslateOutgoingChange = useCallback((enabled: boolean) => {
    setAutoTranslateOutgoing(enabled);
    localStorage.setItem(AUTO_TRANSLATE_OUTGOING_KEY, String(enabled));
    emitTranslationSettings();
  }, []);

  const handleAutoTranslateHistoryChange = useCallback((enabled: boolean) => {
    setAutoTranslateHistory(enabled);
    localStorage.setItem(AUTO_TRANSLATE_HISTORY_KEY, String(enabled));
    emitTranslationSettings();
  }, []);

  return (
    <div className="flex-1 flex min-w-0 min-h-0 bg-white dark:bg-zinc-950 text-gray-700 dark:text-zinc-300">
      <WorkspaceDrawer
        id="maloum-creators"
        size="lg"
        className="w-64 border-r border-gray-200 dark:border-zinc-800/60 flex flex-col shrink-0 bg-white/50 dark:bg-zinc-950/50 glass-panel"
      >
        <div className="h-16 px-4 border-b border-gray-200 dark:border-zinc-800/60 flex items-center gap-2">
          <img src={maloumIcon} alt="" className="w-5 h-5 rounded" />
          <span className="text-sm font-semibold text-gray-900 dark:text-white">Maloum</span>
        </div>
        <div data-drawer-list className="flex-1 overflow-y-auto p-3 space-y-1.5 animate-fade-in">
          {creatorsLoading && (
            <p className="text-xs text-gray-500 dark:text-zinc-500 p-3">Loading creators…</p>
          )}
          {!creatorsLoading && creators.length === 0 && (
            <p className="text-xs text-gray-500 dark:text-zinc-500 p-3">
              No Maloum creators yet. Connect one from Manage Creators.
            </p>
          )}
          {creators.map((creator) => {
            const unread = unreadByCreatorId[creator.id] || 0;
            const notificationUnread = notificationUnreadByCreatorId[creator.id] || 0;
            const active = selectedCreatorId === creator.id;
            return (
              <button
                key={creator.id}
                type="button"
                onClick={() => onSelectCreator(creator.id)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-all group ${
                  active
                    ? 'bg-gray-100 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-700/50 hover:bg-gray-100 dark:hover:bg-zinc-800'
                    : 'hover:bg-gray-100 dark:hover:bg-zinc-800/30 border border-transparent'
                }`}
              >
                <div className="relative shrink-0">
                  <CreatorAvatar
                    avatarUrl={creator.avatarUrl}
                    displayName={creator.displayName}
                    className={`w-10 h-10 rounded-full object-cover shrink-0 ${
                      active ? 'shadow-md' : 'opacity-80 group-hover:opacity-100'
                    }`}
                    initialsClassName={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 ${
                      active
                        ? 'shadow-md bg-gradient-to-br from-orange-400 to-rose-500'
                        : 'opacity-80 group-hover:opacity-100 bg-gradient-to-br from-pink-400 to-purple-500'
                    }`}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <span
                    className={`text-sm truncate block transition-colors ${
                      active
                        ? 'font-semibold text-gray-900 dark:text-zinc-100 group-hover:text-gray-900 dark:group-hover:text-white'
                        : 'font-medium text-gray-700 dark:text-zinc-300 group-hover:text-gray-900 dark:group-hover:text-white'
                    }`}
                  >
                    {creator.displayName}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <UnreadBadge
                      icon={MessageSquare}
                      count={unread}
                      label="Unread messages"
                      accentClass="text-maloum-500"
                    />
                    <UnreadBadge
                      icon={Bell}
                      count={notificationUnread}
                      label="Unread notifications"
                      accentClass="text-gray-500 dark:text-zinc-400"
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800/60 p-4 bg-white/80 dark:bg-zinc-950/80">
          <TranslationToggles
            autoTranslateOutgoing={autoTranslateOutgoing}
            autoTranslateHistory={autoTranslateHistory}
            onOutgoingChange={handleAutoTranslateOutgoingChange}
            onHistoryChange={handleAutoTranslateHistoryChange}
          />
        </div>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        id="maloum-inbox"
        size="md"
        className="w-80 border-r border-gray-200 dark:border-zinc-800/60 flex flex-col shrink-0 bg-[#F7F8FA] dark:bg-[#0a0a0c] glass-panel"
      >
        {selectedCreatorId ? (
          <div data-drawer-list className="flex flex-col flex-1 min-h-0">
          <MaloumChatList
            creatorId={selectedCreatorId}
            creatorName={selectedCreator?.displayName}
            selectedChatId={selectedChatId}
            pollEnabled={pollEnabled}
            messagesUnread={unreadByCreatorId[selectedCreatorId] || 0}
            onSelectChat={(chat) => {
              userPickedChatRef.current = true;
              setSelectedChatId(chat._id);
              setSelectedChat(chat);
              onDeepLinkConsumed?.();
            }}
          />
          </div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-500 p-4">Select a creator</p>
        )}
      </WorkspaceDrawer>

      <main className="flex-1 min-w-0 min-h-0 flex flex-col">
        {selectedCreator && selectedChatId ? (
          <MaloumChatThread
            key={`${selectedCreator.id}:${selectedChatId}`}
            creator={selectedCreator}
            chatId={selectedChatId}
            initialChat={selectedChat}
            pollEnabled={pollEnabled}
            onClose={() => {
              setSelectedChatId(null);
              setSelectedChat(null);
            }}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-gray-500 dark:text-zinc-500 chatter-thread-bg relative">
            <div className="absolute inset-0 bg-white/95 dark:bg-zinc-950/95" />
            <span className="relative z-10">
              {openChatError || 'Select a creator chat to start'}
            </span>
          </div>
        )}
      </main>
    </div>
  );
}
