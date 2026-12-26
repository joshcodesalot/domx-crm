import { WorkspaceDrawer, WorkspaceDrawerButton } from '@/components/WorkspaceDrawer';
import AppShell from '@/components/AppShell';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { ArrowUpDown, BadgePercent, Banknote, Check, Eye, ImagePlus, Images, Loader2, Lock, PanelRight, PanelRightClose, Pencil, Play, RefreshCw, Search, Send, Trash2, X } from 'lucide-react';
import CreatorAvatar from '@/components/CreatorAvatar';
import FanslyFanPanel from '@/components/fansly/FanslyFanPanel';
import FanslyKindBadge from '@/components/fansly/FanslyKindBadge';
import QuickEmojiBar from '@/components/QuickEmojiBar';
import SuggestReplyToolbarButton from '@/components/suggest/SuggestReplyToolbarButton';
import AiWarmupChatBadge from '@/components/ai/AiWarmupChatBadge';
import FittedMediaPlayer from '@/components/FittedMediaPlayer';
import VaultMediaLightbox from '@/components/VaultMediaLightbox';
import { useAuth } from '@/context/AuthContext';
import { useConfirm } from '@/context/ConfirmDialogContext';
import { useCreatorLive } from '@/context/CreatorLiveContext';
import { useSyncedDrawer } from '@/context/ShellContext';
import { useAutoGrowTextarea } from '@/hooks/useAutoGrowTextarea';
import { usePollEnabled } from '@/hooks/useDocumentVisible';
import { useLocation, useSearchParams } from 'react-router-dom';
import fanslyIcon from '@/assets/fansly.svg';
import {
  createMessagingDashboardEntry,
  deleteFanslyMessage,
  getMessagingDashboardSenders,
  listFanslyChats,
  listFanslyMessages,
  listFanslyThreadGallery,
  openFanslyChat,
  listFanslySubscriptionTiers,
  fanslyMediaKind,
  fanslyOpenSrc,
  fanslyVaultPreviewSrc,
  listFanslyLists,
  listFanslyVaultAlbums,
  listFanslyVaultMedia,
  getFanslyFan,
  listFanslyPurchasedMedia,
  sendFanslyMessage,
  updateMessagingDashboardPurchased,
  type FanslyAttachmentMedia,
  type FanslyChat,
  type FanslyFanList,
  type FanslyMediaPermissions,
  type FanslyMessage,
  type FanslyThreadMedia,
  type FanslySubscriptionTier,
  type FanslyVaultAlbum,
  type FanslyVaultMedia,
  type TranslateHistoryItem,
} from '@/lib/api';

function SentTag({ light }: { light?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-semibold uppercase tracking-wide ${
        light ? 'text-white/90' : ''
      }`}
    >
      <Check className="w-3 h-3" />
      Sent
    </span>
  );
}

function SentByTag({ name, light }: { name: string; light?: boolean }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9px] font-medium shadow-sm ${
        light
          ? 'bg-white/20 border-white/30 text-white'
          : 'bg-white/90 dark:bg-zinc-900/90 border-gray-200 dark:border-zinc-800 text-gray-500 dark:text-zinc-400'
      }`}
    >
      Sent by {name}
    </span>
  );
}

function formatTime(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '';
  const numeric = Number(value);
  const ms = numeric < 1e12 ? numeric * 1000 : numeric;
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function attachmentCount(message: FanslyMessage): number {
  if (Array.isArray(message.media) && message.media.length > 0) return message.media.length;
  return Array.isArray(message.attachments) ? message.attachments.length : 0;
}

function messageKey(id: unknown): string {
  return id == null ? '' : String(id);
}

function isDeletedFanslyMessage(message: FanslyMessage): boolean {
  const deletedAt = Number(message.deletedAt);
  return Number.isFinite(deletedAt) && deletedAt > 0;
}

function hasVisibleBody(message: FanslyMessage): boolean {
  if (message.content && message.content.trim()) return true;
  if (fanslyTipDollars(message) != null) return true;
  if ((message.media || []).length > 0) return true;
  if ((message.lockedText || []).length > 0) return true;
  return attachmentCount(message) > 0;
}

function formatFanslySpend(mills: number | null | undefined): string | null {
  const dollars = (Number(mills) || 0) / 1000;
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    }).format(dollars);
  } catch {
    return `$${Math.round(dollars)}`;
  }
}

function formatFanslyPrice(price: number): string {
  const rounded = Math.round(price * 100) / 100;
  return Number.isInteger(rounded) ? `$${rounded}` : `$${rounded.toFixed(2)}`;
}

function isFanslyVideo(item: { kind?: string | null; mediaType?: number | null }): boolean {
  return fanslyMediaKind(item) === 'video';
}

function FanslyChatMedia({
  creatorId,
  item,
  onOpen,
}: {
  creatorId: string;
  item: FanslyAttachmentMedia;
  onOpen: (item: FanslyAttachmentMedia) => void;
}) {
  const previewSrc = fanslyVaultPreviewSrc(creatorId, item);
  const video = isFanslyVideo(item);
  const opened = fanslyOpenSrc(creatorId, item);

  if (video && opened?.kind === 'video') {
    return (
      <FittedMediaPlayer
        url={opened.url}
        kind="video"
        poster={opened.poster}
        fallbackUrl={opened.fallbackUrl}
        layout="inline"
        onExpand={() => onOpen(item)}
      />
    );
  }

  return (
    <button
      type="button"
      aria-label={video ? 'Play video' : 'View picture'}
      onClick={() => onOpen(item)}
      className="relative block max-w-full overflow-hidden rounded-md bg-black/10"
    >
      {previewSrc ? (
        <img src={previewSrc} alt="" className="max-h-72 max-w-full object-contain" />
      ) : (
        <span className="flex h-16 w-24 items-center justify-center px-1 text-[10px]">
          Media
        </span>
      )}
    </button>
  );
}

function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function letterFromName(name: string): string {
  const trimmed = name.trim();
  return (trimmed[0] || '?').toUpperCase();
}

function formatRelativeTime(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '';
  const numeric = Number(value);
  const ms = numeric < 1e12 ? numeric * 1000 : numeric;
  const delta = Date.now() - ms;
  if (delta < 60_000) return 'now';
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return formatTime(value);
}

function LetterAvatar({ name }: { name: string }) {
  return (
    <span className="w-9 h-9 shrink-0 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 text-sm font-semibold flex items-center justify-center">
      {letterFromName(name)}
    </span>
  );
}

function FanAvatar({ name, url }: { name: string; url?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) return <LetterAvatar name={name} />;
  return (
    <img
      src={url}
      alt=""
      onError={() => setFailedUrl(url)}
      className="w-9 h-9 shrink-0 rounded-full object-cover bg-gray-100 dark:bg-white/10"
    />
  );
}

type InboxFilter =
  | { kind: 'all' }
  | { kind: 'subscribers' }
  | { kind: 'followers' }
  | { kind: 'staff' }
  | { kind: 'tier'; id: string }
  | { kind: 'list'; id: string };

type LockedPermissionSet = {
  requirePurchase: boolean;
  price: string;
  requireSubscription: boolean;
  subscriptionTierId: string;
  requireFollow: boolean;
};

const EMPTY_LOCK: LockedPermissionSet = {
  requirePurchase: true,
  price: '',
  requireSubscription: false,
  subscriptionTierId: '',
  requireFollow: false,
};

function filterQuery(filter: InboxFilter): {
  flags: 0 | 2 | 4 | 32;
  subscriptionTierId?: string;
  listIds?: string;
} {
  if (filter.kind === 'staff') return { flags: 32 };
  if (filter.kind === 'subscribers') return { flags: 4 };
  if (filter.kind === 'followers') return { flags: 2 };
  if (filter.kind === 'tier') return { flags: 4, subscriptionTierId: filter.id };
  if (filter.kind === 'list') return { flags: 0, listIds: filter.id };
  return { flags: 0 };
}

function sameFilter(a: InboxFilter, b: InboxFilter): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'tier' && b.kind === 'tier') return a.id === b.id;
  if (a.kind === 'list' && b.kind === 'list') return a.id === b.id;
  return true;
}

function pinnedListsStorageKey(creatorId: string): string {
  return `domx.fansly.inboxListFilters.${creatorId}`;
}

function readPinnedListIds(creatorId: string): string[] {
  try {
    const raw = localStorage.getItem(pinnedListsStorageKey(creatorId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id));
  } catch {
    return [];
  }
}

function writePinnedListIds(creatorId: string, ids: string[]) {
  localStorage.setItem(pinnedListsStorageKey(creatorId), JSON.stringify(ids));
}

function isLockedAttachment(message: FanslyMessage): boolean {
  if (Array.isArray(message.lockedText) && message.lockedText.length > 0) return true;
  return (Array.isArray(message.attachments) ? message.attachments : []).some((item) => {
    if (!item || typeof item !== 'object') return false;
    return Number((item as { contentType?: number }).contentType) === 32001;
  });
}

function inboxPreview(message: FanslyMessage | null | undefined): string {
  if (!message) return 'Open conversation';
  if (message.content) return message.content;
  if (isLockedAttachment(message)) return 'Locked text';
  if (attachmentCount(message) > 0) return 'Attachment';
  return 'Open conversation';
}

function sentAtIso(createdAt: number | null | undefined): string {
  const numeric = Number(createdAt);
  if (!Number.isFinite(numeric) || numeric <= 0) return new Date().toISOString();
  return new Date(numeric < 1e12 ? numeric * 1000 : numeric).toISOString();
}

function fanslyContentIds(message: FanslyMessage): Array<{ contentId: string }> {
  const seen = new Set<string>();
  const items: Array<{ contentId: string }> = [];
  const add = (value: unknown) => {
    const contentId = value == null ? '' : String(value).trim();
    if (!/^\d+$/.test(contentId) || seen.has(contentId)) return;
    seen.add(contentId);
    items.push({ contentId });
  };
  for (const row of message.attachments || []) {
    if (row && typeof row === 'object') add((row as { contentId?: unknown }).contentId);
  }
  for (const row of message.lockedText || []) add(row.id);
  return items;
}

function messagePriceDollars(message: FanslyMessage): number | null {
  const prices = [
    ...(message.media || []).map((item) => item.price),
    ...(message.lockedText || []).map((item) => item.price),
  ].filter((price): price is number => typeof price === 'number' && price > 0);
  return prices.length > 0 ? prices[0] : null;
}

function fanslyMessageTimeMs(createdAt: number | null | undefined): number | null {
  const numeric = Number(createdAt);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return numeric < 1e12 ? numeric * 1000 : numeric;
}

function computeFanslyResponseTime(
  rows: FanslyMessage[],
  providerUserId: string | null
): { responseTimeSeconds: number | null; previousFanMessageAt: string | null } {
  if (!providerUserId) {
    return { responseTimeSeconds: null, previousFanMessageAt: null };
  }

  let latestFanAt: number | null = null;
  let latestCreatorAt: number | null = null;
  for (const message of rows) {
    const at = fanslyMessageTimeMs(message.createdAt);
    if (at == null) continue;
    if (String(message.senderId) === String(providerUserId)) {
      if (latestCreatorAt == null || at > latestCreatorAt) latestCreatorAt = at;
    } else if (message.senderId) {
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

function fanslyTipDollars(message: FanslyMessage): number | null {
  const mills = Number(message.totalTipAmount);
  if (!Number.isFinite(mills) || mills <= 0) return null;
  return mills / 1000;
}

function fanslyPriceInput(price: number): string {
  const rounded = Math.round(price * 100) / 100;
  if (!Number.isFinite(rounded) || rounded <= 0) return '';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function fanslyVaultMediaFromAttachment(item: FanslyAttachmentMedia): FanslyVaultMedia | null {
  const mediaId = String(item.mediaId || '').trim();
  if (!/^\d+$/.test(mediaId)) return null;
  const mediaType = item.kind === 'video' ? 2 : item.kind === 'audio' ? 100 : 1;
  return {
    id: mediaId,
    mediaId,
    mediaType,
    filename: '',
    kind: item.kind,
    previewUrl: item.previewUrl,
    previewLocked: item.previewLocked,
    fullUrl: item.fullUrl,
    fullLocked: item.fullLocked,
    playlistUrl: item.playlistUrl,
    playlistLocked: item.playlistLocked,
    duration: item.duration,
  };
}

function fanslyReusablePpvMedia(message: FanslyMessage): FanslyVaultMedia[] {
  const price = messagePriceDollars(message);
  if (price == null || fanslyPpvSold(message)) return [];
  return (message.media || [])
    .map(fanslyVaultMediaFromAttachment)
    .filter((item): item is FanslyVaultMedia => item != null);
}

function fanslyPpvSold(message: FanslyMessage): boolean {
  const items = [
    ...(message.media || []).filter((item) => item.price != null && item.price > 0),
    ...(message.lockedText || []).filter((item) => item.price != null && item.price > 0),
  ];
  if (items.length === 0) return false;
  return items.every((item) => item.purchased === true);
}

function messageUnlocked(message: FanslyMessage): boolean {
  return (
    (message.media || []).some((item) => item.purchased === true) ||
    (message.lockedText || []).some((item) => item.purchased === true)
  );
}

function readOpenChat(state: unknown): { creatorId: string; fanAccountId: string } | null {
  if (!state || typeof state !== 'object') return null;
  const creatorId = (state as { creatorId?: unknown }).creatorId;
  const fanAccountId = (state as { fanAccountId?: unknown }).fanAccountId;
  if (typeof creatorId !== 'string' || !creatorId) return null;
  if (typeof fanAccountId !== 'string' || !/^\d+$/.test(fanAccountId)) return null;
  return { creatorId, fanAccountId };
}

function lockPermissions(set: LockedPermissionSet): FanslyMediaPermissions {
  return {
    requirePurchase: set.requirePurchase,
    price: Number(set.price),
    requireSubscription: set.requireSubscription,
    subscriptionTierId: set.subscriptionTierId || null,
    requireFollow: set.requireFollow,
  };
}

const MESSAGE_PAGE_SIZE = 25;
const GALLERY_PAGE_SIZE = 30;

function snowflakeOlder(id: string, than: string) {
  if (id.length !== than.length) return id.length < than.length;
  return id < than;
}

function visibleThreadMessages(page: FanslyMessage[], hidden: Set<string>) {
  return page.filter(
    (message) =>
      !isDeletedFanslyMessage(message) && !hidden.has(messageKey(message.id)) && hasVisibleBody(message)
  );
}

function mergeLatestPage(prev: FanslyMessage[], page: FanslyMessage[]) {
  if (page.length === 0) return prev;
  const seen = new Set(page.map((message) => message.id));
  const oldest = page[page.length - 1]?.id;
  const older = oldest
    ? prev.filter(
        (message) => !seen.has(message.id) && snowflakeOlder(String(message.id), String(oldest))
      )
    : [];
  return [...page, ...older];
}

export default function ChatterFansly() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const pollEnabled = usePollEnabled(location.pathname === '/chatter/fansly');
  const { creators, creatorsLoading, creatorsError, badgesByCreatorId, refreshBadges } = useCreatorLive({
    platform: 'fansly',
    wantBadges: true,
    pollEnabled,
  });
  const [selectedCreatorId, setSelectedCreatorId] = useState<string | null>(null);
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>({ kind: 'all' });
  const [sortOrder, setSortOrder] = useState<1 | 2 | 3>(1);
  const [sortOpen, setSortOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [chats, setChats] = useState<FanslyChat[]>([]);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const openedChatRef = useRef<FanslyChat | null>(null);
  const openChatKeyRef = useRef<string | null>(null);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [inboxRefreshing, setInboxRefreshing] = useState(false);
  const [chatsLoadingMore, setChatsLoadingMore] = useState(false);
  const [chatsHasMore, setChatsHasMore] = useState(false);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [fanLists, setFanLists] = useState<FanslyFanList[]>([]);
  const [fanListsLoading, setFanListsLoading] = useState(false);
  const [pinnedListIds, setPinnedListIds] = useState<string[]>([]);
  const [listPickerOpen, setListPickerOpen] = useState(false);
  const [inboxTiers, setInboxTiers] = useState<FanslySubscriptionTier[]>([]);
  const [lockedOpen, setLockedOpen] = useState(false);
  const [lockedContent, setLockedContent] = useState('');
  const [lockedSets, setLockedSets] = useState<LockedPermissionSet[]>([{ ...EMPTY_LOCK }]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<FanslyMessage[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const historyCursorRef = useRef<string | null>(null);
  const loadedOlderRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const stickToBottomRef = useRef(true);
  const pendingScrollRef = useRef<'bottom' | { height: number; top: number } | null>(null);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryItems, setGalleryItems] = useState<FanslyThreadMedia[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [galleryHasMore, setGalleryHasMore] = useState(false);
  const galleryOffsetRef = useRef(0);
  const [messageSenders, setMessageSenders] = useState<Record<string, string>>({});
  const [selfId, setSelfId] = useState<string | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const priceInputRef = useRef<HTMLInputElement | null>(null);
  const setDraftInputRef = useAutoGrowTextarea(draftInputRef, draft);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([]);
  const hiddenMessageIdsRef = useRef<Set<string>>(new Set());
  const [vaultOpen, setVaultOpen] = useState(false);
  const [albums, setAlbums] = useState<FanslyVaultAlbum[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [vaultMedia, setVaultMedia] = useState<FanslyVaultMedia[]>([]);
  const [purchasedMediaIds, setPurchasedMediaIds] = useState<Set<string>>(() => new Set());
  const [mediaLoading, setMediaLoading] = useState(false);
  const [vaultLoadingMore, setVaultLoadingMore] = useState(false);
  const vaultCursorRef = useRef<string | null>(null);
  const vaultHasMoreRef = useRef(false);
  const vaultLoadingMoreRef = useRef(false);
  const vaultRequestRef = useRef(0);
  const [viewer, setViewer] = useState<{
    url: string;
    kind: 'picture' | 'video';
    poster: string | null;
    fallbackUrl?: string | null;
  } | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<FanslyVaultMedia[]>([]);
  const [requirePurchase, setRequirePurchase] = useState(false);
  const [price, setPrice] = useState('');
  const [requireSubscription, setRequireSubscription] = useState(false);
  const [tierId, setTierId] = useState('');
  const [requireFollow, setRequireFollow] = useState(false);
  const [tiers, setTiers] = useState<FanslySubscriptionTier[]>([]);
  const [fanPanelOpen, setFanPanelOpen] = useState(false);
  const [fanNickname, setFanNickname] = useState('');
  const markedPurchasedRef = useRef<Set<string>>(new Set());
  const fanScope = `${selectedCreatorId || ''}:${selectedGroupId || ''}`;
  const [openFanScope, setOpenFanScope] = useState(fanScope);
  const threadKeyRef = useRef(fanScope);
  threadKeyRef.current = fanScope;
  if (fanScope !== openFanScope) {
    setOpenFanScope(fanScope);
    setFanPanelOpen(false);
    setFanNickname('');
    setMessageSenders({});
    historyCursorRef.current = null;
    loadedOlderRef.current = false;
    stickToBottomRef.current = true;
    pendingScrollRef.current = 'bottom';
    setMessages([]);
    setHistoryHasMore(false);
    setGalleryOpen(false);
    setGalleryItems([]);
    setGalleryError(null);
    setGalleryHasMore(false);
    galleryOffsetRef.current = 0;
  }
  useSyncedDrawer('fansly-fan', 'xl', fanPanelOpen, setFanPanelOpen);

  useEffect(() => {
    setSelectedCreatorId((prev) => {
      const requested = readOpenChat(location.state);
      const queryCreatorId = searchParams.get('creatorId') || '';
      if (
        queryCreatorId &&
        creators.some((creator) => creator.id === queryCreatorId)
      ) {
        return queryCreatorId;
      }
      if (!prev && requested && creators.some((creator) => creator.id === requested.creatorId)) {
        return requested.creatorId;
      }
      if (prev && creators.some((creator) => creator.id === prev)) return prev;
      return creators[0]?.id || null;
    });
  }, [creators, location.state, searchParams]);

  const selectedCreator = useMemo(
    () => creators.find((creator) => creator.id === selectedCreatorId) || null,
    [creators, selectedCreatorId]
  );
  const selectedChat = chats.find((chat) => chat.groupId === selectedGroupId) || null;

  function logSentFanslyMessage(
    message: FanslyMessage,
    details: {
      text: string;
      contentType: 'text' | 'media' | 'chat_product';
      priceNet: number | null;
      media: FanslyVaultMedia[];
    }
  ) {
    if (!user?.id || !selectedCreator || !selectedGroupId || !message.id) return;
    const responseSnapshot = computeFanslyResponseTime(messages, selfId);
    const pictureCount = details.media.filter(
      (item) => item.kind !== 'video' && item.mediaType !== 2
    ).length;
    const videoCount = details.media.length - pictureCount;
    const mediaItems = [
      ...details.media.map((item) => ({
        mediaId: item.mediaId,
        type: item.kind === 'video' || item.mediaType === 2 ? ('video' as const) : ('image' as const),
      })),
      ...fanslyContentIds(message),
    ];
    void createMessagingDashboardEntry({
      id: crypto.randomUUID(),
      creatorId: selectedCreator.id,
      creatorName: selectedCreator.displayName,
      creatorUsername: selectedCreator.username,
      creatorAvatarUrl: selectedCreator.avatarUrl,
      chatterId: user.id,
      chatterName: user.name,
      chatterEmail: user.email,
      chatId: selectedGroupId,
      fanId: selectedChat?.partnerAccountId || null,
      fanUsername: selectedChat?.partnerUsername || null,
      maloumMessageId: String(message.id),
      contentType: details.contentType,
      englishMessage: details.text || null,
      actualSentText: details.text || null,
      priceNet: details.priceNet,
      currency: 'USD',
      purchased: false,
      mediaCount: details.media.length,
      pictureCount,
      videoCount,
      mediaJson: mediaItems.length ? mediaItems : null,
      previousFanMessageAt: responseSnapshot.previousFanMessageAt,
      responseTimeSeconds: responseSnapshot.responseTimeSeconds,
      sentAt: sentAtIso(message.createdAt),
    }).catch((err) => {
      console.error('Fansly chat log failed:', err);
    });
  }

  function markUnlockedMessages(rows: FanslyMessage[], providerUserId: string | null) {
    for (const message of rows) {
      const messageId = String(message.id || '');
      if (!messageId || markedPurchasedRef.current.has(messageId)) continue;
      if (
        providerUserId &&
        message.senderId &&
        String(message.senderId) !== String(providerUserId)
      ) {
        continue;
      }
      if (!messageUnlocked(message)) continue;
      const priceNet = messagePriceDollars(message);
      if (priceNet == null) continue;
      markedPurchasedRef.current.add(messageId);
      void updateMessagingDashboardPurchased(messageId, true, priceNet).catch(() => {
        markedPurchasedRef.current.delete(messageId);
      });
    }
  }

  useEffect(() => {
    setVaultOpen(false);
    setAlbums([]);
    setSelectedAlbumId(null);
    setVaultMedia([]);
    setSelectedMedia([]);
    setVaultError(null);
    setTiers([]);
    hiddenMessageIdsRef.current = new Set();
    setHiddenMessageIds([]);
    setRequirePurchase(false);
    setPrice('');
    setRequireSubscription(false);
    setTierId('');
    setRequireFollow(false);
    markedPurchasedRef.current = new Set();
  }, [selectedCreatorId, selectedGroupId]);

  const pageSize = inboxFilter.kind === 'staff' ? 10 : 20;

  const loadChats = useCallback(async (offset = 0) => {
    if (!selectedCreatorId) {
      setChats([]);
      setChatsHasMore(false);
      return;
    }
    setChatsError(null);
    const query = filterQuery(inboxFilter);
    try {
      const result = await listFanslyChats(selectedCreatorId, {
        ...query,
        sortOrder,
        search,
        limit: pageSize,
        offset,
      });
      const next = result.chats || [];
      setChats((prev) => {
        const page =
          offset === 0
            ? next
            : [...prev, ...next.filter((chat) => !prev.some((row) => row.groupId === chat.groupId))];
        const opened = openedChatRef.current;
        if (opened && !page.some((chat) => chat.groupId === opened.groupId)) {
          return [opened, ...page];
        }
        return page;
      });
      setChatsHasMore(next.length >= pageSize);
      setSelfId(result.providerUserId);
    } catch (err) {
      setChatsError(err instanceof Error ? err.message : 'Failed to load inbox');
    }
  }, [inboxFilter, pageSize, search, selectedCreatorId, sortOrder]);

  const refreshInbox = useCallback(async () => {
    if (!selectedCreatorId || inboxRefreshing) return;
    setInboxRefreshing(true);
    try {
      await Promise.all([loadChats(0), refreshBadges([selectedCreatorId])]);
    } finally {
      setInboxRefreshing(false);
    }
  }, [inboxRefreshing, loadChats, refreshBadges, selectedCreatorId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!selectedCreatorId) {
      setFanLists([]);
      setFanListsLoading(false);
      setInboxTiers([]);
      setPinnedListIds([]);
      setListPickerOpen(false);
      return;
    }
    const creatorId = selectedCreatorId;
    setPinnedListIds(readPinnedListIds(creatorId));
    setListPickerOpen(false);
    setFanListsLoading(true);
    let cancelled = false;
    listFanslyLists(creatorId)
      .then((result) => {
        if (cancelled) return;
        const lists = result.lists || [];
        setFanLists(lists);
        const known = new Set(lists.map((list) => list.id));
        setPinnedListIds((prev) => {
          const next = prev.filter((id) => known.has(id));
          if (next.length !== prev.length) writePinnedListIds(creatorId, next);
          return next.length === prev.length ? prev : next;
        });
      })
      .catch(() => {
        if (!cancelled) setFanLists([]);
      })
      .finally(() => {
        if (!cancelled) setFanListsLoading(false);
      });
    listFanslySubscriptionTiers(selectedCreatorId)
      .then((result) => {
        if (!cancelled) setInboxTiers(result.tiers || []);
      })
      .catch(() => {
        if (!cancelled) setInboxTiers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCreatorId]);

  useEffect(() => {
    if (inboxFilter.kind === 'staff') {
      setInboxFilter({ kind: 'all' });
      return;
    }
    if (inboxFilter.kind !== 'list') return;
    if (pinnedListIds.includes(inboxFilter.id)) return;
    setInboxFilter({ kind: 'all' });
  }, [inboxFilter, pinnedListIds]);

  function togglePinnedList(listId: string) {
    if (!selectedCreatorId) return;
    const creatorId = selectedCreatorId;
    setPinnedListIds((prev) => {
      const next = prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId];
      writePinnedListIds(creatorId, next);
      return next;
    });
  }

  const pinnedLists = pinnedListIds
    .map((id) => fanLists.find((list) => list.id === id))
    .filter((list): list is FanslyFanList => Boolean(list));

  useEffect(() => {
    if (!selectedCreatorId) return;
    let cancelled = false;
    setChatsLoading(true);
    loadChats(0).finally(() => {
      if (!cancelled) setChatsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadChats, selectedCreatorId]);

  useEffect(() => {
    const requested = readOpenChat(location.state);
    if (requested && selectedCreatorId === requested.creatorId) return;
    openedChatRef.current = null;
  }, [location.state, selectedCreatorId]);

  useEffect(() => {
    const queryGroupId = searchParams.get('groupId') || '';
    const queryCreatorId = searchParams.get('creatorId') || '';
    if (
      queryGroupId &&
      queryCreatorId &&
      selectedCreatorId === queryCreatorId
    ) {
      setSelectedGroupId(queryGroupId);
      return;
    }
    const requested = readOpenChat(location.state);
    if (!requested || selectedCreatorId !== requested.creatorId) return;
    const key = `${requested.creatorId}:${requested.fanAccountId}`;
    if (openChatKeyRef.current === key) return;
    openChatKeyRef.current = key;
    let cancelled = false;
    setThreadError(null);
    setThreadLoading(true);
    openFanslyChat(requested.creatorId, requested.fanAccountId)
      .then((result) => {
        if (cancelled) return;
        const chat: FanslyChat = {
          groupId: result.groupId,
          partnerAccountId: result.partnerAccountId,
          partnerUsername: result.partnerUsername || 'Fan',
          unreadCount: 0,
          lastMessageId: null,
          lastMessage: null,
        };
        openedChatRef.current = chat;
        setChats((prev) => (prev.some((row) => row.groupId === chat.groupId) ? prev : [chat, ...prev]));
        setSelectedGroupId(result.groupId);
      })
      .catch((err) => {
        if (cancelled) return;
        setThreadLoading(false);
        setThreadError(err instanceof Error ? err.message : 'Failed to open chat');
      });
    return () => {
      cancelled = true;
      if (openChatKeyRef.current === key) openChatKeyRef.current = null;
    };
  }, [location.state, searchParams, selectedCreatorId]);

  const loadThread = useCallback(async () => {
    if (!selectedCreatorId || !selectedGroupId) {
      setMessages([]);
      return;
    }
    setThreadError(null);
    const requestKey = `${selectedCreatorId}:${selectedGroupId}`;
    try {
      const lastUnreadMessageId = chatsRef.current.find(
        (chat) => chat.groupId === selectedGroupId
      )?.lastUnreadMessageId;
      const result = await listFanslyMessages(selectedCreatorId, selectedGroupId, {
        lastUnreadMessageId,
      });
      if (threadKeyRef.current !== requestKey) return;
      const page = result.messages || [];
      const rows = visibleThreadMessages(page, hiddenMessageIdsRef.current);
      const oldest = page[page.length - 1]?.id;
      if (!loadedOlderRef.current && oldest) historyCursorRef.current = String(oldest);
      if (!loadedOlderRef.current) setHistoryHasMore(page.length >= MESSAGE_PAGE_SIZE);
      setMessages((prev) => (loadedOlderRef.current ? mergeLatestPage(prev, rows) : rows));
      setSelfId(result.providerUserId);
      markUnlockedMessages(rows, result.providerUserId);
      const openedGroupId = selectedGroupId;
      setChats((prev) =>
        prev.map((chat) =>
          chat.groupId === openedGroupId
            ? { ...chat, unreadCount: 0, lastUnreadMessageId: null }
            : chat
        )
      );
      void refreshBadges([selectedCreatorId]);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Failed to load messages');
    }
  }, [refreshBadges, selectedCreatorId, selectedGroupId]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedCreatorId || !selectedGroupId || loadingOlderRef.current) return;
    const before = historyCursorRef.current;
    if (!before || !/^\d+$/.test(before)) return;
    const scroller = threadScrollRef.current;
    const snapshot = scroller
      ? { height: scroller.scrollHeight, top: scroller.scrollTop }
      : null;
    if (snapshot) pendingScrollRef.current = snapshot;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const result = await listFanslyMessages(selectedCreatorId, selectedGroupId, { before });
      if (threadKeyRef.current !== `${selectedCreatorId}:${selectedGroupId}`) {
        pendingScrollRef.current = null;
        return;
      }
      const page = result.messages || [];
      const nextCursor = page[page.length - 1]?.id;
      if (nextCursor) historyCursorRef.current = String(nextCursor);
      loadedOlderRef.current = true;
      setHistoryHasMore(page.length >= MESSAGE_PAGE_SIZE);
      const rows = visibleThreadMessages(page, hiddenMessageIdsRef.current);
      setMessages((prev) => {
        const seen = new Set(prev.map((message) => message.id));
        return [...prev, ...rows.filter((message) => !seen.has(message.id))];
      });
    } catch (err) {
      pendingScrollRef.current = null;
      setThreadError(err instanceof Error ? err.message : 'Failed to load older messages');
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [selectedCreatorId, selectedGroupId]);

  const loadSenders = useCallback(async () => {
    if (!selectedCreatorId || !selectedGroupId) return;
    const key = `${selectedCreatorId}:${selectedGroupId}`;
    try {
      const result = await getMessagingDashboardSenders({
        creatorId: selectedCreatorId,
        chatId: selectedGroupId,
        limit: 200,
      });
      if (threadKeyRef.current !== key) return;
      setMessageSenders((prev) => ({ ...prev, ...(result.senders || {}) }));
    } catch {
      // best-effort
    }
  }, [selectedCreatorId, selectedGroupId]);

  function rememberSender(messageId: unknown) {
    const id = messageKey(messageId);
    const name = user?.name?.trim();
    if (!id || !name) return;
    setMessageSenders((prev) => (prev[id] === name ? prev : { ...prev, [id]: name }));
  }

  useEffect(() => {
    if (!selectedGroupId) return;
    let cancelled = false;
    setThreadLoading(true);
    loadThread().finally(() => {
      if (!cancelled) setThreadLoading(false);
    });
    void loadSenders();
    return () => {
      cancelled = true;
    };
  }, [loadSenders, loadThread, selectedGroupId]);

  useLayoutEffect(() => {
    const el = threadScrollRef.current;
    if (!el) return;
    const pending = pendingScrollRef.current;
    if (pending && pending !== 'bottom') {
      pendingScrollRef.current = null;
      el.scrollTop = el.scrollHeight - pending.height + pending.top;
      return;
    }
    if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, threadLoading]);

  const loadGallery = useCallback(
    async (offset: number) => {
      if (!selectedCreatorId || !selectedGroupId) return;
      const accountId = chatsRef.current.find((chat) => chat.groupId === selectedGroupId)
        ?.partnerAccountId;
      if (!accountId) {
        setGalleryError('This chat has no fan to show media for.');
        return;
      }
      setGalleryLoading(true);
      setGalleryError(null);
      try {
        const result = await listFanslyThreadGallery(selectedCreatorId, selectedGroupId, {
          accountId,
          offset,
        });
        if (threadKeyRef.current !== `${selectedCreatorId}:${selectedGroupId}`) return;
        setGalleryItems((prev) => (offset === 0 ? result.items : [...prev, ...result.items]));
        setGalleryHasMore(result.hasMore);
        galleryOffsetRef.current = offset + GALLERY_PAGE_SIZE;
      } catch (err) {
        setGalleryError(err instanceof Error ? err.message : 'Failed to load gallery');
      } finally {
        setGalleryLoading(false);
      }
    },
    [selectedCreatorId, selectedGroupId]
  );

  useEffect(() => {
    if (!pollEnabled || !selectedCreatorId) return;
    const timer = window.setInterval(() => {
      void (async () => {
        if (selectedGroupId) {
          await loadThread();
          await loadSenders();
        }
        await loadChats();
      })();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [loadChats, loadSenders, loadThread, pollEnabled, selectedCreatorId, selectedGroupId]);

  useEffect(() => {
    if (!vaultOpen || !selectedCreatorId) return;
    let cancelled = false;
    setAlbumsLoading(true);
    setVaultError(null);
    listFanslyVaultAlbums(selectedCreatorId)
      .then((result) => {
        if (!cancelled) setAlbums(result.albums || []);
      })
      .catch((err) => {
        if (!cancelled) setVaultError(err instanceof Error ? err.message : 'Failed to load vault');
      })
      .finally(() => {
        if (!cancelled) setAlbumsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCreatorId, vaultOpen]);

  useEffect(() => {
    const fanId = selectedChat?.partnerAccountId;
    if (!vaultOpen || !selectedCreatorId || !fanId) {
      setPurchasedMediaIds(new Set());
      return;
    }
    let cancelled = false;
    listFanslyPurchasedMedia(selectedCreatorId, fanId)
      .then((result) => {
        if (cancelled) return;
        setPurchasedMediaIds(new Set((result.mediaIds || []).map((id) => String(id))));
      })
      .catch(() => {
        if (!cancelled) setPurchasedMediaIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [selectedChat?.partnerAccountId, selectedCreatorId, vaultOpen]);

  const loadVaultMedia = useCallback(
    async (append: boolean) => {
      if (!selectedCreatorId || !selectedAlbumId) return;
      if (append) {
        if (vaultLoadingMoreRef.current || !vaultHasMoreRef.current || !vaultCursorRef.current) return;
        vaultLoadingMoreRef.current = true;
        setVaultLoadingMore(true);
      } else {
        vaultRequestRef.current += 1;
        vaultCursorRef.current = null;
        vaultHasMoreRef.current = false;
        setVaultMedia([]);
        setMediaLoading(true);
      }
      const requestId = vaultRequestRef.current;
      setVaultError(null);
      try {
        const result = await listFanslyVaultMedia(selectedCreatorId, selectedAlbumId, {
          before: append ? vaultCursorRef.current : undefined,
        });
        if (requestId !== vaultRequestRef.current) return;
        const items = result.media || [];
        setVaultMedia((prev) => (append ? [...prev, ...items] : items));
        const last = items[items.length - 1];
        if (last?.id) vaultCursorRef.current = String(last.id);
        vaultHasMoreRef.current = Boolean(result.hasMore) && items.length > 0;
      } catch (err) {
        if (requestId !== vaultRequestRef.current) return;
        setVaultError(err instanceof Error ? err.message : 'Failed to load media');
        if (!append) setVaultMedia([]);
      } finally {
        if (requestId !== vaultRequestRef.current) return;
        setMediaLoading(false);
        setVaultLoadingMore(false);
        vaultLoadingMoreRef.current = false;
      }
    },
    [selectedAlbumId, selectedCreatorId]
  );

  useEffect(() => {
    if (!vaultOpen || !selectedCreatorId || !selectedAlbumId) return;
    void loadVaultMedia(false);
  }, [loadVaultMedia, selectedAlbumId, selectedCreatorId, vaultOpen]);

  function onVaultScroll(event: UIEvent<HTMLDivElement>) {
    const target = event.currentTarget;
    if (target.scrollHeight - target.scrollTop - target.clientHeight > 80) return;
    void loadVaultMedia(true);
  }

  useEffect(() => {
    if (!selectedCreatorId || selectedMedia.length === 0) return;
    let cancelled = false;
    listFanslySubscriptionTiers(selectedCreatorId)
      .then((result) => {
        if (!cancelled) setTiers(result.tiers || []);
      })
      .catch(() => {
        if (!cancelled) setTiers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCreatorId, selectedMedia.length > 0]);

  function toggleMedia(item: FanslyVaultMedia) {
    setSelectedMedia((prev) =>
      prev.some((row) => row.mediaId === item.mediaId)
        ? prev.filter((row) => row.mediaId !== item.mediaId)
        : [...prev, item]
    );
  }

  function openViewer(item: Parameters<typeof fanslyOpenSrc>[1]) {
    if (!selectedCreatorId) return;
    const next = fanslyOpenSrc(selectedCreatorId, item);
    if (next) setViewer(next);
  }

  async function handleDelete(messageId: string) {
    if (!selectedCreatorId || !selectedGroupId || deletingId) return;
    const key = messageKey(messageId);
    if (!key) return;
    const ok = await confirm({
      title: 'Delete message',
      message: 'Delete this message? It will be removed from the Fansly chat.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingId(key);
    setThreadError(null);
    try {
      await deleteFanslyMessage(selectedCreatorId, selectedGroupId, key);
      hiddenMessageIdsRef.current.add(key);
      setHiddenMessageIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
      setMessages((prev) => prev.filter((row) => messageKey(row.id) !== key));
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Failed to delete message');
    } finally {
      setDeletingId(null);
    }
  }

  function reuseFanslyPpv(message: FanslyMessage) {
    const mediaItems = fanslyReusablePpvMedia(message);
    const amount = messagePriceDollars(message);
    if (mediaItems.length === 0 || amount == null) return;
    setDraft(message.content || '');
    setSelectedMedia(mediaItems);
    setRequirePurchase(true);
    setPrice(fanslyPriceInput(amount));
    setRequireSubscription(false);
    setTierId('');
    setRequireFollow(false);
    setThreadError(null);
    window.setTimeout(() => {
      priceInputRef.current?.focus();
      priceInputRef.current?.select();
    }, 0);
  }

  async function handleSend() {
    const text = draft.trim();
    if (!selectedCreatorId || !selectedGroupId || sending) return;
    if (!text && selectedMedia.length === 0) return;
    if (selectedMedia.length > 0 && requirePurchase && !(Number(price) > 0)) {
      setThreadError('Enter a purchase price');
      return;
    }
    const sentMedia = selectedMedia;
    const priceNet = requirePurchase && Number(price) > 0 ? Number(price) : null;
    setSending(true);
    setThreadError(null);
    try {
      const result = await sendFanslyMessage(
        selectedCreatorId,
        selectedGroupId,
        text,
        selectedMedia.length
          ? {
              media: selectedMedia.map((item) => ({
                mediaId: item.mediaId,
                mediaType: item.mediaType,
              })),
              permissions: {
                requirePurchase,
                price: Number(price),
                requireSubscription,
                subscriptionTierId: tierId || null,
                requireFollow,
              },
            }
          : undefined
      );
      setDraft('');
      setSelectedMedia([]);
      setVaultOpen(false);
      if (result.message) {
        stickToBottomRef.current = true;
        setMessages((prev) => [result.message, ...prev.filter((row) => row.id !== result.message.id)]);
        rememberSender(result.message.id);
        logSentFanslyMessage(result.message, {
          text,
          contentType: sentMedia.length > 0 ? (priceNet ? 'chat_product' : 'media') : 'text',
          priceNet: sentMedia.length > 0 ? priceNet : null,
          media: sentMedia,
        });
      }
      void loadChats();
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  async function handleCreateLocked() {
    const text = lockedContent.trim();
    if (!selectedCreatorId || !selectedGroupId || sending) return;
    if (!text) {
      setThreadError('Enter locked text');
      return;
    }
    for (const set of lockedSets) {
      if (set.requirePurchase && !(Number(set.price) > 0)) {
        setThreadError('Enter a purchase price');
        return;
      }
      const hasLock =
        (set.requirePurchase && Number(set.price) > 0) || set.requireSubscription || set.requireFollow;
      if (!hasLock) {
        setThreadError('Each permission set needs a price, subscription, or follow requirement');
        return;
      }
    }
    const priceNet = lockedSets
      .filter((set) => set.requirePurchase && Number(set.price) > 0)
      .map((set) => Number(set.price))[0];
    setSending(true);
    setThreadError(null);
    try {
      const result = await sendFanslyMessage(selectedCreatorId, selectedGroupId, '', {
        lockedText: {
          content: text,
          permissionSets: lockedSets.map(lockPermissions),
        },
      });
      setLockedOpen(false);
      setLockedContent('');
      setLockedSets([{ ...EMPTY_LOCK }]);
      if (result.message) {
        stickToBottomRef.current = true;
        setMessages((prev) => [result.message, ...prev.filter((row) => row.id !== result.message.id)]);
        rememberSender(result.message.id);
        logSentFanslyMessage(result.message, {
          text,
          contentType: priceNet ? 'chat_product' : 'text',
          priceNet: priceNet || null,
          media: [],
        });
      }
      void loadChats();
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Failed to send locked text');
    } finally {
      setSending(false);
    }
  }

  const orderedMessages = [...messages]
    .reverse()
    .filter(
      (message) =>
        !isDeletedFanslyMessage(message) &&
        !hiddenMessageIds.includes(messageKey(message.id)) &&
        hasVisibleBody(message)
    );
  const canSend = !sending && (Boolean(draft.trim()) || selectedMedia.length > 0);

  const getSuggestMessages = useCallback((): TranslateHistoryItem[] => {
    return orderedMessages
      .filter((message) => typeof message.content === 'string' && message.content.trim())
      .slice(-20)
      .map((message) => ({
        role: selfId && message.senderId === selfId ? 'assistant' : 'user',
        content: message.content.trim(),
      }));
  }, [orderedMessages, selfId]);

  const getSuggestFanNotes = useCallback(async () => {
    const fanId = selectedChat?.partnerAccountId;
    if (!selectedCreatorId || !fanId) return '';
    try {
      const profile = await getFanslyFan(selectedCreatorId, fanId);
      return profile.notes || '';
    } catch {
      return '';
    }
  }, [selectedChat?.partnerAccountId, selectedCreatorId]);

  return (
    <AppShell
      title="Fansly Chat"
      activePage="chatter"
      bleed
      headerExtras={
        <>
          <WorkspaceDrawerButton id="fansly-creators" size="lg" label="Creators" className="lg:hidden" />
          <WorkspaceDrawerButton id="fansly-inbox" size="md" label="Inbox" className="md:hidden" />
        </>
      }
    >
      <div className="flex-1 flex min-w-0 min-h-0">
        <WorkspaceDrawer
          id="fansly-creators"
          size="lg"
          className="w-64 border-r border-gray-200 dark:border-zinc-800/60 flex flex-col shrink-0 bg-white/50 dark:bg-zinc-950/50"
        >
          <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800/60 flex items-center gap-2">
            <img src={fanslyIcon} alt="" className="w-5 h-5" />
            <span className="font-medium text-sm">Fansly</span>
          </div>
          <div data-drawer-list className="flex-1 overflow-y-auto">
            {creatorsLoading && <p className="px-4 py-3 text-sm text-gray-500">Loading creators…</p>}
            {creatorsError && <p className="px-4 py-3 text-sm text-red-500">{creatorsError}</p>}
            {!creatorsLoading && creators.length === 0 && (
              <p className="px-4 py-3 text-sm text-gray-500">
                No Fansly creators yet. Connect one from Manage Creators.
              </p>
            )}
            {creators.map((creator) => {
              const unread = badgesByCreatorId[creator.id]?.messages || 0;
              const active = creator.id === selectedCreatorId;
              return (
                <button
                  key={creator.id}
                  type="button"
                  onClick={() => {
                    setSelectedCreatorId(creator.id);
                    setSelectedGroupId(null);
                    setMessages([]);
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left ${
                    active ? 'bg-brand-50 dark:bg-white/5' : 'hover:bg-gray-50 dark:hover:bg-white/5'
                  }`}
                >
                  <CreatorAvatar avatarUrl={creator.avatarUrl} displayName={creator.displayName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{creator.displayName}</span>
                    <span className="block truncate text-xs text-gray-500">@{creator.username || 'fansly'}</span>
                  </span>
                  {unread > 0 && (
                    <span className="text-[10px] font-semibold bg-sky-500 text-white rounded-full px-1.5 py-0.5">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </WorkspaceDrawer>

        <WorkspaceDrawer
          id="fansly-inbox"
          size="md"
          className="w-80 border-r border-gray-200 dark:border-zinc-800/60 flex flex-col shrink-0 bg-[#F7F8FA] dark:bg-[#0a0a0c]"
        >
          <div className="px-3 py-2 border-b border-gray-200 dark:border-zinc-800/60 space-y-2">
            <div className="flex items-center gap-2">
              <label className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10">
                <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <input
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search conversations"
                  className="flex-1 min-w-0 bg-transparent text-sm outline-none text-gray-900 dark:text-white placeholder:text-gray-400"
                />
              </label>
              <button
                type="button"
                aria-label="Refresh inbox"
                title="Refresh inbox"
                disabled={!selectedCreatorId || inboxRefreshing}
                onClick={() => void refreshInbox()}
                className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40"
              >
                <RefreshCw className={`w-4 h-4 ${inboxRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <div className="relative">
                <button
                  type="button"
                  aria-label="Sort conversations"
                  onClick={() => setSortOpen((open) => !open)}
                  className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </button>
                {sortOpen && (
                  <div className="absolute right-0 top-full mt-1 z-20 w-32 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg py-1">
                    {(
                      [
                        [1, 'Newest'],
                        [2, 'Oldest'],
                        [3, 'Unread'],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setSortOrder(value);
                          setSortOpen(false);
                        }}
                        className={`block w-full text-left px-3 py-1.5 text-sm ${
                          sortOrder === value
                            ? 'text-sky-600 dark:text-sky-300 font-medium'
                            : 'text-gray-700 dark:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              {(
                [
                  { filter: { kind: 'all' } as InboxFilter, label: 'All' },
                  { filter: { kind: 'subscribers' } as InboxFilter, label: 'Subscribers' },
                  { filter: { kind: 'followers' } as InboxFilter, label: 'Followers' },
                  ...inboxTiers.map((tier) => ({
                    filter: { kind: 'tier' as const, id: tier.id },
                    label: tier.name,
                  })),
                  ...pinnedLists.map((list) => ({
                    filter: { kind: 'list' as const, id: list.id },
                    label: list.label,
                  })),
                ]
              ).map((chip) => {
                const active = sameFilter(inboxFilter, chip.filter);
                return (
                  <button
                    key={`${chip.filter.kind}-${'id' in chip.filter ? chip.filter.id : ''}`}
                    type="button"
                    onClick={() => setInboxFilter(chip.filter)}
                    className={`text-xs px-2.5 py-1 rounded-full ${
                      active
                        ? 'bg-sky-500 text-white'
                        : 'bg-white dark:bg-white/10 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Select lists"
                title="Select lists"
                disabled={!selectedCreatorId}
                onClick={() => setListPickerOpen(true)}
                className="p-1.5 rounded-full text-sky-500 hover:bg-sky-500/10 disabled:opacity-40"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
            {listPickerOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <button
                  type="button"
                  aria-label="Close list picker"
                  className="absolute inset-0 bg-black/40"
                  onClick={() => setListPickerOpen(false)}
                />
                <div className="relative w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 shadow-2xl">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
                    <h3 className="font-semibold text-gray-900 dark:text-white">Select a List</h3>
                    <button
                      type="button"
                      aria-label="Close list picker"
                      onClick={() => setListPickerOpen(false)}
                      className="p-1 text-gray-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {fanListsLoading && (
                      <p className="px-4 py-6 text-sm text-gray-500 flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading lists…
                      </p>
                    )}
                    {!fanListsLoading && fanLists.length === 0 && (
                      <p className="px-4 py-6 text-sm text-gray-500">No lists.</p>
                    )}
                    {fanLists.map((list) => {
                      const selected = pinnedListIds.includes(list.id);
                      return (
                        <button
                          key={list.id}
                          type="button"
                          onClick={() => togglePinnedList(list.id)}
                          className={`w-full flex items-center gap-3 px-4 py-3 text-left border-b border-gray-100 dark:border-zinc-800 last:border-b-0 ${
                            selected ? 'bg-sky-500/10' : 'hover:bg-gray-50 dark:hover:bg-white/5'
                          }`}
                        >
                          <span className="flex-1 min-w-0 text-sm font-medium text-gray-900 dark:text-white truncate">
                            {list.label}
                          </span>
                          {selected && <Check className="w-4 h-4 text-sky-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
          <div
            data-drawer-list
            className="flex-1 overflow-y-auto"
            onScroll={(event) => {
              const el = event.currentTarget;
              if (chatsLoading || chatsLoadingMore || !chatsHasMore) return;
              if (el.scrollHeight - el.scrollTop - el.clientHeight > 80) return;
              setChatsLoadingMore(true);
              void loadChats(chats.length).finally(() => setChatsLoadingMore(false));
            }}
          >
            {chatsLoading && (
              <p className="px-4 py-3 text-sm text-gray-500 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading inbox…
              </p>
            )}
            {chatsError && <p className="px-4 py-3 text-sm text-red-500">{chatsError}</p>}
            {!chatsLoading && !chatsError && chats.length === 0 && (
              <p className="px-4 py-3 text-sm text-gray-500">No conversations.</p>
            )}
            {chats.map((chat) => {
              const active = chat.groupId === selectedGroupId;
              const preview = inboxPreview(chat.lastMessage);
              const spend = formatFanslySpend(chat.lifetimeGrossMills);
              return (
                <button
                  key={chat.groupId}
                  type="button"
                  onClick={() => setSelectedGroupId(chat.groupId)}
                  className={`w-full text-left p-3 border-l-2 relative ${
                    active
                      ? 'border-sky-500 bg-gray-50/60 dark:bg-zinc-900/60'
                      : 'border-transparent hover:bg-gray-100 dark:hover:bg-zinc-900/40 border-b border-b-gray-200 dark:border-b-zinc-800/30'
                  }`}
                >
                  <span className="flex items-start gap-3">
                    <FanAvatar name={chat.partnerUsername} url={chat.partnerAvatarUrl} />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between gap-2 mb-0.5">
                        <span
                          className={`text-sm truncate ${
                            active
                              ? 'font-semibold text-gray-900 dark:text-white'
                              : 'font-medium text-gray-800 dark:text-zinc-200'
                          }`}
                        >
                          {chat.partnerUsername}
                        </span>
                        <span className="text-[10px] text-gray-500 dark:text-zinc-500 shrink-0">
                          {formatRelativeTime(chat.lastMessage?.createdAt)}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-gray-500 dark:text-zinc-400 truncate flex-1">
                          {preview}
                        </span>
                        {spend && (
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            {spend}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  {chat.unreadCount > 0 && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-sky-500" />
                  )}
                </button>
              );
            })}
            {chatsLoadingMore && (
              <p className="px-4 py-3 text-sm text-gray-500 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading more…
              </p>
            )}
          </div>
        </WorkspaceDrawer>

        <section className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden chatter-thread-bg">
          <div className="absolute inset-0 bg-white/95 dark:bg-zinc-950/95 pointer-events-none" />
          {!selectedChat && (
            <div className="relative z-10 flex-1 flex items-center justify-center text-sm text-gray-500 dark:text-zinc-500">
              {selectedCreator ? 'Select a conversation.' : 'Select a Fansly creator.'}
            </div>
          )}
          {selectedChat && (
            <div className="relative z-10 flex-1 min-h-0 flex flex-col">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800/60 flex items-center gap-3 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md">
                <FanAvatar
                  name={fanNickname.trim() || selectedChat.partnerUsername}
                  url={selectedChat.partnerAvatarUrl}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                      {fanNickname.trim() || selectedChat.partnerUsername}
                    </p>
                    {formatFanslySpend(selectedChat.lifetimeGrossMills) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                        LTV: {formatFanslySpend(selectedChat.lifetimeGrossMills)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 truncate">
                    @{selectedChat.partnerUsername.replace(/^@/, '')}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={galleryOpen ? 'Close gallery' : 'Open gallery'}
                  aria-pressed={galleryOpen}
                  title={galleryOpen ? 'Close gallery' : 'Thread gallery'}
                  onClick={() => {
                    if (galleryOpen) {
                      setGalleryOpen(false);
                      return;
                    }
                    setGalleryOpen(true);
                    setGalleryItems([]);
                    setGalleryError(null);
                    galleryOffsetRef.current = 0;
                    void loadGallery(0);
                  }}
                  className={`p-2 rounded-lg transition-all border ${
                    galleryOpen
                      ? 'text-orange-500 bg-orange-500/10 border-orange-500/30'
                      : 'text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 border-transparent hover:border-gray-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <Images className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Refresh messages"
                  onClick={() => {
                    void loadThread();
                    void loadSenders();
                  }}
                  className="p-2 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all border border-transparent hover:border-gray-300 dark:hover:border-zinc-700"
                >
                  <RefreshCw className={`w-4 h-4 ${threadLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setFanPanelOpen((open) => !open)}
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
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGroupId(null);
                    setMessages([]);
                    setFanPanelOpen(false);
                  }}
                  className="p-2 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all border border-transparent hover:border-gray-300 dark:hover:border-zinc-700"
                  title="Close chat"
                  aria-label="Close chat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="relative flex-1 min-h-0">
              <div
                ref={threadScrollRef}
                className="absolute inset-0 overflow-y-auto px-4 py-4 space-y-3"
                onScroll={(event) => {
                  const el = event.currentTarget;
                  stickToBottomRef.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                  if (el.scrollTop > 48 || !historyHasMore || loadingOlderRef.current) return;
                  void loadOlderMessages();
                }}
              >
                {loadingOlder && (
                  <p className="text-sm text-gray-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading older messages…
                  </p>
                )}
                {threadLoading && (
                  <p className="text-sm text-gray-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading messages…
                  </p>
                )}
                {threadError && <p className="text-sm text-red-500">{threadError}</p>}
                {orderedMessages.map((message) => {
                  const mine = Boolean(selfId && message.senderId === selfId);
                  const attachments = attachmentCount(message);
                  const media = Array.isArray(message.media) ? message.media : [];
                  const locked = Array.isArray(message.lockedText) ? message.lockedText : [];
                  const price = messagePriceDollars(message);
                  const sold = fanslyPpvSold(message);
                  const ppvLabel = price != null ? formatFanslyPrice(price) : null;
                  const tipDollars = fanslyTipDollars(message);
                  const isTip =
                    tipDollars != null && price == null && media.length === 0 && locked.length === 0;
                  const sentBy = mine ? messageSenders[messageKey(message.id)] : undefined;
                  const lightTag = Boolean(mine && !ppvLabel);
                  const canReusePpv = mine && fanslyReusablePpvMedia(message).length > 0;
                  return (
                    <div key={message.id} className={`flex items-end gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                      {mine && (
                        <div className="flex flex-col">
                        {canReusePpv && (
                          <button
                            type="button"
                            aria-label="Change price and resend"
                            title="Change price and resend"
                            onClick={() => reuseFanslyPpv(message)}
                            className="p-1 text-gray-400 hover:text-sky-500"
                          >
                            <BadgePercent className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Delete message"
                          disabled={deletingId === messageKey(message.id)}
                          onClick={() => void handleDelete(messageKey(message.id))}
                          className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-50"
                        >
                          {deletingId === messageKey(message.id) ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        </div>
                      )}
                      {isTip ? (
                        <div className="max-w-[75%] min-w-[140px] rounded-2xl px-4 py-3 shadow-lg bg-zinc-900 border border-emerald-500/30 text-white">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300/90 uppercase tracking-wide">
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Tip</span>
                          </div>
                          <div className="mt-1 text-2xl font-semibold tracking-tight">
                            {formatFanslyPrice(tipDollars)}
                          </div>
                          {message.content ? (
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-white/80">
                              {message.content}
                            </p>
                          ) : null}
                          <p className="text-[10px] mt-1 text-white/60 flex flex-wrap items-center gap-1.5">
                            {mine ? (
                              sentBy ? <SentByTag name={sentBy} /> : <SentTag light />
                            ) : null}
                            <span>{formatTime(message.createdAt)}</span>
                          </p>
                        </div>
                      ) : (
                      <div
                        className={`max-w-[75%] rounded-2xl text-sm relative overflow-hidden ${
                          ppvLabel
                            ? mine
                              ? 'bg-zinc-900 border border-sky-500/30 text-white p-1.5'
                              : 'bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 text-gray-900 dark:text-zinc-200 p-1.5'
                            : mine
                              ? 'bg-sky-500 text-white px-3 py-2'
                              : 'bg-gray-100 dark:bg-white/10 text-gray-900 dark:text-gray-100 px-3 py-2'
                        }`}
                      >
                        {ppvLabel ? (
                          <div
                            className={`absolute top-2 right-2 z-10 px-2 py-1 rounded text-[10px] font-bold tracking-widest flex items-center gap-1 ${
                              sold
                                ? 'bg-emerald-600/90 border border-emerald-400/40 text-white'
                                : 'bg-black/60 border border-white/10 text-amber-300'
                            }`}
                          >
                            {sold ? <Check className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                            {sold ? 'Sold' : 'PPV'} · {ppvLabel}
                          </div>
                        ) : null}
                        {locked.map((item) => (
                          <div
                            key={item.id}
                            className={`mb-1 rounded-lg px-2 py-1.5 ${
                              ppvLabel ? 'pt-7' : ''
                            } ${mine && !ppvLabel ? 'bg-white/15' : 'bg-black/5 dark:bg-black/20'}`}
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wide">
                              Locked text
                            </p>
                            {item.content ? (
                              <p className="whitespace-pre-wrap break-words">{item.content}</p>
                            ) : null}
                          </div>
                        ))}
                        {media.length > 0 && selectedCreatorId && (
                          <div className="flex flex-wrap gap-1 mb-1">
                            {media.map((item) => (
                              <FanslyChatMedia
                                key={item.mediaId}
                                creatorId={selectedCreatorId}
                                item={item}
                                onOpen={openViewer}
                              />
                            ))}
                          </div>
                        )}
                        {media.length === 0 && locked.length === 0 && attachments > 0 && (
                          <p className={`text-[11px] mb-1 ${mine ? 'text-white/80' : 'text-gray-500'}`}>
                            {attachments === 1 ? 'Attachment' : `${attachments} attachments`}
                          </p>
                        )}
                        {message.content ? (
                          <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        ) : null}
                        <p className={`text-[10px] mt-1 flex flex-wrap items-center gap-1.5 ${mine && !ppvLabel ? 'text-white/80' : 'text-gray-500'}`}>
                          {mine ? (
                            sentBy ? (
                              <SentByTag name={sentBy} light={lightTag} />
                            ) : (
                              <SentTag light={lightTag} />
                            )
                          ) : null}
                          <span>{formatTime(message.createdAt)}</span>
                        </p>
                      </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {galleryOpen && selectedCreatorId && (
                <div className="absolute inset-0 z-20 overflow-y-auto bg-white dark:bg-zinc-950 px-4 py-4">
                  {galleryLoading && galleryItems.length === 0 && (
                    <p className="text-sm text-gray-500 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Loading gallery…
                    </p>
                  )}
                  {galleryError && <p className="text-sm text-red-500">{galleryError}</p>}
                  {!galleryLoading && galleryItems.length === 0 && !galleryError && (
                    <p className="text-sm text-gray-500">No media in this chat.</p>
                  )}
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {galleryItems.map((item, index) => {
                      const previewSrc = fanslyVaultPreviewSrc(selectedCreatorId, item);
                      return (
                        <button
                          key={`${item.mediaId}-${index}`}
                          type="button"
                          onClick={() => openViewer(item)}
                          className="relative aspect-square overflow-hidden rounded-lg bg-gray-100 dark:bg-zinc-900"
                        >
                          {previewSrc ? (
                            <img src={previewSrc} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[10px] text-gray-500">Media</span>
                          )}
                          {item.kind === 'video' && (
                            <Play className="absolute bottom-1.5 right-1.5 w-4 h-4 text-white drop-shadow" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {galleryHasMore && (
                    <button
                      type="button"
                      disabled={galleryLoading}
                      onClick={() => void loadGallery(galleryOffsetRef.current)}
                      className="mt-4 text-sm font-medium text-sky-600 dark:text-sky-400 disabled:opacity-50"
                    >
                      {galleryLoading ? 'Loading…' : 'Load more'}
                    </button>
                  )}
                </div>
              )}
              </div>
              {selectedMedia.length > 0 && (
                <div className="border-t border-gray-200 dark:border-white/10 px-3 py-3 space-y-3">
                  <div className="flex gap-2 overflow-x-auto">
                    {selectedMedia.map((item) => {
                      const previewSrc = selectedCreatorId
                        ? fanslyVaultPreviewSrc(selectedCreatorId, item)
                        : item.previewUrl;
                      return (
                        <div key={item.mediaId} className="relative shrink-0">
                          {previewSrc ? (
                            <img src={previewSrc} alt="" className="w-14 h-14 object-cover rounded-md" />
                          ) : (
                            <span className="w-14 h-14 rounded-md bg-gray-100 dark:bg-white/10 flex items-center justify-center text-[10px] text-gray-500 px-1">
                              {item.filename || 'Media'}
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label="Remove media"
                            onClick={() =>
                              setSelectedMedia((prev) => prev.filter((row) => row.mediaId !== item.mediaId))
                            }
                            className="absolute -top-1 -right-1 bg-black/70 text-white rounded-full p-0.5"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={requirePurchase}
                      onChange={(event) => setRequirePurchase(event.target.checked)}
                    />
                    Require Purchase
                  </label>
                  {requirePurchase && (
                    <label className="block text-xs text-gray-500">
                      Amount
                      <span className="mt-1 flex items-center gap-1 px-2 py-1.5 border border-gray-200 dark:border-white/10 rounded-lg">
                        $
                        <input
                          ref={priceInputRef}
                          value={price}
                          onChange={(event) => setPrice(event.target.value)}
                          inputMode="decimal"
                          placeholder="10"
                          className="flex-1 bg-transparent text-sm text-gray-900 dark:text-gray-100 outline-none"
                        />
                      </span>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={requireSubscription}
                      onChange={(event) => setRequireSubscription(event.target.checked)}
                    />
                    Require Subscription
                  </label>
                  {requireSubscription && (
                    <label className="block text-xs text-gray-500">
                      Subscription Tier
                      <select
                        value={tierId}
                        onChange={(event) => setTierId(event.target.value)}
                        className="mt-1 w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-white/10 rounded-lg bg-white dark:bg-white/5 text-gray-900 dark:text-gray-100"
                      >
                        <option value="">Any Tier</option>
                        {tiers.map((tier) => (
                          <option key={tier.id} value={tier.id}>
                            {tier.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={requireFollow}
                      onChange={(event) => setRequireFollow(event.target.checked)}
                    />
                    Require Follow
                  </label>
                </div>
              )}
              <form
                className="p-3 border-t border-gray-200 dark:border-zinc-800/60"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSend();
                }}
              >
                <QuickEmojiBar
                  disabled={sending}
                  onInsert={(emoji) => setDraft((d) => d + emoji)}
                  trailing={
                    selectedCreatorId ? (
                      <div className="flex items-center gap-0.5">
                        <AiWarmupChatBadge
                          creatorId={selectedCreatorId}
                          platform="fansly"
                          chatId={selectedGroupId}
                        />
                        <SuggestReplyToolbarButton
                          creatorId={selectedCreatorId}
                          platform="fansly"
                          disabled={sending || orderedMessages.length === 0}
                          getMessages={getSuggestMessages}
                          getFanNotes={getSuggestFanNotes}
                          fanNickname={fanNickname.trim() || null}
                          onApply={(text) => setDraft(text)}
                        />
                      </div>
                    ) : null
                  }
                />
                <div className="flex items-end gap-2 bg-white/80 dark:bg-zinc-900/80 border border-gray-200 dark:border-zinc-800 rounded-2xl p-2 focus-within:border-sky-500/50">
                  <button
                    type="button"
                    aria-label="Open media vault"
                    onClick={() => setVaultOpen(true)}
                    className="p-2 rounded-xl text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 shrink-0"
                  >
                    <ImagePlus className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Locked text"
                    onClick={() => setLockedOpen(true)}
                    className="p-2 rounded-xl text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 shrink-0"
                  >
                    <Lock className="w-5 h-5" />
                  </button>
                  <textarea
                    ref={setDraftInputRef}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void handleSend();
                      }
                    }}
                    rows={1}
                    placeholder="Write a message"
                    className="flex-1 max-h-32 min-h-[44px] resize-none overflow-y-auto px-2 py-3 text-sm bg-transparent text-gray-900 dark:text-white outline-none placeholder:text-gray-400 dark:placeholder:text-zinc-600"
                  />
                  <button
                    type="submit"
                    disabled={!canSend}
                    className="p-3 rounded-xl bg-sky-500 text-white disabled:opacity-40 shrink-0"
                  >
                    {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                  </button>
                </div>
              </form>
              {lockedOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                  <button
                    type="button"
                    aria-label="Close locked text"
                    className="absolute inset-0 bg-black/40"
                    onClick={() => setLockedOpen(false)}
                  />
                  <div className="relative w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-gray-900 dark:text-white">Create your Locked Text</h3>
                      <button
                        type="button"
                        aria-label="Close locked text"
                        onClick={() => setLockedOpen(false)}
                        className="p-1 text-gray-500"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <textarea
                      value={lockedContent}
                      onChange={(event) => setLockedContent(event.target.value)}
                      rows={4}
                      placeholder="Locked text"
                      className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-transparent px-3 py-2 text-sm outline-none"
                    />
                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">Access Permissions</p>
                        <p className="text-xs text-gray-500">
                          Each set decides who can read the text. Extra sets are sent as separate unlock options.
                        </p>
                      </div>
                      {lockedSets.map((set, index) => (
                        <div key={index} className="space-y-2">
                          {index > 0 && (
                            <p className="text-center text-[11px] font-semibold text-sky-500">OR</p>
                          )}
                          <div className="rounded-lg border border-gray-200 dark:border-white/10 p-3 space-y-2">
                            <label className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={set.requirePurchase}
                                onChange={(event) =>
                                  setLockedSets((prev) =>
                                    prev.map((row, rowIndex) =>
                                      rowIndex === index ? { ...row, requirePurchase: event.target.checked } : row
                                    )
                                  )
                                }
                              />
                              Price
                              <span className="flex items-center gap-1">
                                $
                                <input
                                  value={set.price}
                                  onChange={(event) =>
                                    setLockedSets((prev) =>
                                      prev.map((row, rowIndex) =>
                                        rowIndex === index ? { ...row, price: event.target.value } : row
                                      )
                                    )
                                  }
                                  inputMode="decimal"
                                  placeholder="1"
                                  className="w-16 bg-transparent border-b border-gray-300 dark:border-white/20 outline-none"
                                />
                              </span>
                            </label>
                            <label className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={set.requireSubscription}
                                onChange={(event) =>
                                  setLockedSets((prev) =>
                                    prev.map((row, rowIndex) =>
                                      rowIndex === index
                                        ? { ...row, requireSubscription: event.target.checked }
                                        : row
                                    )
                                  )
                                }
                              />
                              Subscription
                            </label>
                            {set.requireSubscription && (
                              <select
                                value={set.subscriptionTierId}
                                onChange={(event) =>
                                  setLockedSets((prev) =>
                                    prev.map((row, rowIndex) =>
                                      rowIndex === index ? { ...row, subscriptionTierId: event.target.value } : row
                                    )
                                  )
                                }
                                className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-2 py-1.5"
                              >
                                <option value="">Any tier</option>
                                {inboxTiers.map((tier) => (
                                  <option key={tier.id} value={tier.id}>
                                    {tier.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            <label className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={set.requireFollow}
                                onChange={(event) =>
                                  setLockedSets((prev) =>
                                    prev.map((row, rowIndex) =>
                                      rowIndex === index ? { ...row, requireFollow: event.target.checked } : row
                                    )
                                  )
                                }
                              />
                              Follow
                            </label>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setLockedSets((prev) => (prev.length >= 5 ? prev : [...prev, { ...EMPTY_LOCK }]))}
                        className="text-sm text-sky-600 dark:text-sky-300"
                      >
                        + Add new
                      </button>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void handleCreateLocked()}
                        className="px-4 py-2 rounded-lg bg-sky-500 text-white text-sm font-semibold disabled:opacity-40"
                      >
                        {sending ? 'Creating…' : 'Create'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {vaultOpen && selectedCreatorId && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
                  <button
                    type="button"
                    aria-label="Close vault"
                    className="absolute inset-0 bg-black/30 dark:bg-black/80"
                    onClick={() => setVaultOpen(false)}
                  />
                  <div className="relative bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-2xl shadow-2xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden">
                    <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-zinc-800/60">
                      <div>
                        <h3 className="font-bold text-lg text-gray-900 dark:text-white">Media Vault</h3>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {selectedMedia.length} item{selectedMedia.length === 1 ? '' : 's'} selected
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setVaultOpen(false)}
                          className="px-5 py-2 text-sm font-semibold rounded-lg bg-sky-500 text-white"
                        >
                          Insert Media
                        </button>
                        <button
                          type="button"
                          aria-label="Close vault"
                          onClick={() => setVaultOpen(false)}
                          className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-800"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-1 min-h-0">
                      <div className="w-52 shrink-0 border-r border-gray-200 dark:border-zinc-800 overflow-y-auto p-2">
                        {albumsLoading && (
                          <p className="px-2 py-3 text-sm text-gray-500 flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
                          </p>
                        )}
                        {albums.map((album) => (
                          <button
                            key={album.id}
                            type="button"
                            onClick={() => setSelectedAlbumId(album.id)}
                            className={`w-full text-left px-3 py-2 rounded-lg text-sm truncate ${
                              album.id === selectedAlbumId
                                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 font-medium'
                                : 'text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-900'
                            }`}
                          >
                            {album.title}
                            {album.itemCount > 0 ? ` (${album.itemCount})` : ''}
                          </button>
                        ))}
                      </div>
                      <div className="flex-1 overflow-y-auto p-4" onScroll={onVaultScroll}>
                        {vaultError && <p className="text-sm text-red-500 mb-3">{vaultError}</p>}
                        {mediaLoading && (
                          <p className="text-sm text-gray-500 flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> Loading media…
                          </p>
                        )}
                        {selectedAlbumId && !mediaLoading && vaultMedia.length === 0 && (
                          <p className="text-sm text-gray-500">This album is empty.</p>
                        )}
                        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                          {vaultMedia.map((item) => {
                            const selected = selectedMedia.some((row) => row.mediaId === item.mediaId);
                            const purchased = purchasedMediaIds.has(String(item.mediaId));
                            const previewSrc = fanslyVaultPreviewSrc(selectedCreatorId, item);
                            const kind = fanslyMediaKind(item);
                            const video = kind === 'video';
                            const durationLabel = video ? formatDuration(item.duration) : '';
                            return (
                              <div
                                key={item.id}
                                className={`relative rounded-lg overflow-hidden border ${
                                  selected
                                    ? 'border-sky-500 ring-2 ring-sky-500'
                                    : 'border-gray-200 dark:border-white/10'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleMedia(item)}
                                  className="block w-full text-left"
                                >
                                  {previewSrc ? (
                                    <img src={previewSrc} alt="" className="aspect-square w-full object-cover" />
                                  ) : (
                                    <span className="aspect-square w-full flex items-center justify-center text-[10px] text-gray-500 px-1">
                                      {item.filename || 'Media'}
                                    </span>
                                  )}
                                </button>
                                <FanslyKindBadge kind={item.kind} mediaType={item.mediaType} className="top-1 left-1" />
                                {purchased && (
                                  <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-emerald-600/90 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide text-white">
                                    Purchased
                                  </span>
                                )}
                                {video && (
                                  <span
                                    className={`pointer-events-none absolute left-1 flex items-center justify-center rounded-full bg-black/55 p-1 text-white ${
                                      purchased ? 'bottom-5' : 'bottom-1'
                                    }`}
                                  >
                                    <Play className="h-3 w-3 fill-white" />
                                  </span>
                                )}
                                {durationLabel && (
                                  <span
                                    className={`pointer-events-none absolute right-1 z-10 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/70 text-white ${
                                      purchased ? 'bottom-5' : 'bottom-1'
                                    }`}
                                  >
                                    {durationLabel}
                                  </span>
                                )}
                                {kind !== 'audio' && (
                                  <button
                                    type="button"
                                    aria-label={video ? 'Play video' : 'View picture'}
                                    onClick={() => openViewer(item)}
                                    className="absolute right-1 top-1 rounded-full bg-black/55 p-1 text-white"
                                  >
                                    {video ? <Play className="h-3.5 w-3.5 fill-white" /> : <Eye className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {vaultLoadingMore && (
                          <p className="mt-3 text-sm text-gray-500 flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> Loading more…
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
        {fanPanelOpen && selectedCreatorId && selectedChat && (
          <div className="workspace-drawer drawer-xl workspace-open w-80 shrink-0 flex flex-col min-h-0">
            <FanslyFanPanel
              creatorId={selectedCreatorId}
              groupId={selectedChat.groupId}
              partnerAccountId={selectedChat.partnerAccountId}
              partnerUsername={selectedChat.partnerUsername}
              onNickname={setFanNickname}
              onClose={() => setFanPanelOpen(false)}
            />
          </div>
        )}
      </div>
      {viewer && (
        <VaultMediaLightbox
          url={viewer.url}
          kind={viewer.kind}
          poster={viewer.poster}
          fallbackUrl={viewer.fallbackUrl}
          onClose={() => setViewer(null)}
          zClassName="z-[100]"
        />
      )}
    </AppShell>
  );
}
