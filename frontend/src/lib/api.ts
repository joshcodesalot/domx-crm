import { getApiUrl } from '@/lib/apiConfig';

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  roleName: string;
  status: string;
  permissions: string[];
  mustChangePassword: boolean;
  timezone: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  ipAddressLast: string | null;
  creatorCount?: number;
}

export interface Role {
  id: string;
  slug: string;
  name: string;
  rank: number;
  permissions?: string[];
}

export interface Permission {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string | null;
}

export interface LoginResponse {
  token: string;
  user: User;
}

export interface MeResponse {
  user: User;
}

export interface SetupStatusResponse {
  needsOwnerSetup: boolean;
}

export interface StaffResponse {
  staff: User[];
}

export interface RolesResponse {
  roles: Role[];
}

export interface PermissionsResponse {
  permissions: Permission[];
}

export interface CreateStaffInput {
  name: string;
  email: string;
  role: string;
}

export interface StaffCredentialsResponse {
  user: User;
  tempPassword: string;
}

export interface UpdateStaffInput {
  name?: string;
  status?: string;
}

export interface Creator {
  id: string;
  displayName: string;
  username: string | null;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly';
  connectionStatus: 'connected' | 'error' | 'pending';
  postLoginUrl: string | null;
  avatarUrl: string | null;
  avatarSource: 'maloum' | 'manual' | null;
  staffCount: number;
  accountId: string | null;
  partitionId: string | null;
  loginEmail: string | null;
  hasSavedCredentials?: boolean;
  hasCustomProxy?: boolean;
  lastValidatedAt: string | null;
  marketingEnabled?: boolean;
  aiEnabled?: boolean;
  aiInfoSheet?: string;
  authRefreshState?: 'active' | 'needs_reauth' | 'disabled';
  accessTokenExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorStaffMember {
  id: string;
  name: string;
  email: string;
  role: string;
  roleName: string;
  assignedAt: string;
}

export interface CreatorStaffResponse {
  staff: CreatorStaffMember[];
}

export interface CreatorsResponse {
  creators: Creator[];
}

export interface CreateCreatorInput {
  displayName: string;
  username?: string;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly';
  postLoginUrl?: string;
  connectionStatus?: 'connected' | 'error' | 'pending';
  accountId?: string;
}

export interface ConnectCreatorInput {
  accountId: string;
  platform: 'maloum' | '4based';
  email: string;
  cookies: ConnectCreatorResponse['cookies'];
  origins?: ConnectCreatorResponse['origins'];
  displayName: string;
  username?: string | null;
  postLoginUrl: string;
  avatarUrl?: string | null;
  password?: string;
}

export interface ConnectCreatorResponse {
  accountToken: string;
  accountId: string;
  partitionId: string;
  displayName: string;
  username: string | null;
  postLoginUrl: string;
  avatarUrl: string | null;
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite?: string;
  }>;
  origins: Array<{
    origin: string;
    localStorage: Array<{ name: string; value: string }>;
  }>;
}

export interface ReconnectCreatorSessionInput {
  email: string;
  cookies: ConnectCreatorResponse['cookies'];
  origins?: ConnectCreatorResponse['origins'];
  displayName: string;
  username?: string | null;
  postLoginUrl: string;
  avatarUrl?: string | null;
  password?: string;
  savePassword?: boolean;
}

export interface CreatorCredentialsResponse {
  loginEmail: string | null;
  loginPassword: string;
}

export interface DeleteCreatorResponse {
  message: string;
  accountId: string | null;
  partitionId: string | null;
}

export interface CreatorSessionResponse {
  accountId: string;
  partitionId: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
  /** Cloudflare-bypass User-Agent that earned cf_clearance (Electron must reuse). */
  userAgent?: string | null;
  /** Creator residential proxy â€” required with cf_clearance (same exit IP). */
  proxyUrl?: string | null;
  sessionUpdatedAt: string | null;
}

export interface MaloumSentMessageRecord {
  id: string;
  creatorId: string;
  chatId: string;
  maloumMessageId: string | null;
  optimisticMessageId: string | null;
  contentText: string;
  sentByUserId: string;
  sentByUserName: string;
  sentAt: string;
  status: 'pending' | 'confirmed' | 'failed';
  domMarked?: boolean;
}

export interface MaloumSentMessagesResponse {
  records: MaloumSentMessageRecord[];
}

export interface UpsertMaloumSentMessageResponse {
  record: MaloumSentMessageRecord;
}

export interface MessagingDashboardEntry {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorUsername: string | null;
  creatorAvatarUrl: string | null;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly' | 'alternative' | null;
  chatterId: string;
  chatterName: string;
  chatterEmail: string | null;
  chatId: string;
  fanId: string | null;
  fanUsername: string | null;
  maloumMessageId: string;
  optimisticMessageId: string | null;
  contentType: string;
  englishMessage: string | null;
  germanTranslatedMessage: string | null;
  actualSentText: string | null;
  priceNet: number | null;
  currency: string;
  purchased: boolean;
  unlockedAt?: string | null;
  payoutVerified?: boolean;
  payoutVerifiedAt?: string | null;
  payoutTxnId?: string | null;
  attributionSource?: string | null;
  chatterSalesTotal: number;
  mediaCount: number;
  pictureCount: number;
  videoCount: number;
  mediaJson: Array<{
    mediaId?: string;
    type?: string;
    width?: number;
    height?: number;
  }> | null;
  previousFanMessageAt: string | null;
  responseTimeSeconds: number | null;
  sentAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessagingDashboardPagination {
  page: number;
  limit: number;
  total: number;
  from: number;
  to: number;
}

export interface MessagingDashboardResponse {
  data: MessagingDashboardEntry[];
  pagination: MessagingDashboardPagination;
  totals?: CurrencyAmount[];
  pendingTotals?: CurrencyAmount[];
  lastUpdated: string;
}

export interface CreateMessagingDashboardEntryInput {
  id: string;
  creatorId: string;
  creatorName?: string;
  creatorUsername?: string | null;
  creatorAvatarUrl?: string | null;
  chatterId: string;
  chatterName: string;
  chatterEmail?: string | null;
  chatId: string;
  fanId?: string | null;
  fanUsername?: string | null;
  maloumMessageId: string;
  optimisticMessageId?: string | null;
  contentType: string;
  englishMessage?: string | null;
  germanTranslatedMessage?: string | null;
  actualSentText?: string | null;
  priceNet?: number | null;
  currency?: string;
  purchased?: boolean;
  mediaCount?: number;
  pictureCount?: number;
  videoCount?: number;
  mediaJson?: Array<{
    mediaId?: string;
    vaultFileStackId?: string | null;
    fileStackId?: string | null;
    collectionId?: string | null;
    contentId?: string;
    type?: string;
    width?: number;
    height?: number;
  }> | null;
  previousFanMessageAt?: string | null;
  responseTimeSeconds?: number | null;
  sentAt: string;
}

export interface CreateMessagingDashboardEntryResponse {
  entry: MessagingDashboardEntry;
}

const API_URL = getApiUrl();

export function resolveCreatorAvatarUrl(
  avatarUrl: string | null | undefined
): string | null {
  if (!avatarUrl) return null;
  if (avatarUrl.startsWith('http://') || avatarUrl.startsWith('https://')) {
    return avatarUrl;
  }
  if (avatarUrl.startsWith('/')) {
    return `${API_URL}${avatarUrl}`;
  }
  return avatarUrl;
}

export function isBackendStoredAvatarUrl(
  avatarUrl: string | null | undefined
): boolean {
  return Boolean(avatarUrl?.startsWith('/uploads/avatars/'));
}

export function shouldFetchMaloumIcon(options: {
  profileImageUrl: string | null;
  overwriteIcon?: boolean;
  currentAvatarUrl?: string | null;
  avatarSource?: Creator['avatarSource'];
}): boolean {
  const {
    profileImageUrl,
    overwriteIcon = false,
    currentAvatarUrl = null,
    avatarSource = null,
  } = options;

  if (!profileImageUrl) {
    return false;
  }

  if (overwriteIcon) {
    return true;
  }

  if (avatarSource === 'manual') {
    return false;
  }

  return !currentAvatarUrl || !isBackendStoredAvatarUrl(currentAvatarUrl);
}

export function getToken(): string | null {
  return localStorage.getItem('domx_token');
}

export function setToken(token: string): void {
  localStorage.setItem('domx_token', token);
}

export function clearToken(): void {
  localStorage.removeItem('domx_token');
}

/** DomX JWT auth failures only â€” not Maloum/4based "Unauthorized". */
function isDomxAuthFailure(status: number, error: unknown): boolean {
  if (status !== 401) return false;
  const message = typeof error === 'string' ? error : '';
  return (
    message === 'Authentication required' ||
    message === 'Invalid or expired token'
  );
}

export class ApiError extends Error {
  status: number;
  code?: string;
  matchedKeyword?: string;
  matchedStage?: string;

  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      matchedKeyword?: string;
      matchedStage?: string;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.matchedKeyword = options.matchedKeyword;
    this.matchedStage = options.matchedStage;
  }
}

export function isContentBlockedError(
  err: unknown
): err is ApiError & { code: 'CONTENT_BLOCKED' } {
  return err instanceof ApiError && err.code === 'CONTENT_BLOCKED';
}

const inflightGets = new Map<string, Promise<unknown>>();
const GET_CACHE_TTL_MS = 5_000;
const getCache = new Map<string, { expires: number; data: unknown }>();

function shouldDedupeGet(options: RequestInit): boolean {
  const method = String(options.method || 'GET').toUpperCase();
  return method === 'GET' && !options.body;
}

function shouldCacheGet(path: string): boolean {
  if (path === '/api/creators') return true;
  return /\/api\/creators\/[^/]+\/(maloum|4based|telegram)\/badges(?:\?|$)/.test(path);
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const dedupe = shouldDedupeGet(options);
  if (dedupe) {
    if (shouldCacheGet(path)) {
      const cached = getCache.get(path);
      if (cached && cached.expires > Date.now()) {
        return cached.data as T;
      }
    }
    const inflight = inflightGets.get(path);
    if (inflight) return inflight as Promise<T>;
  }

  const run = (async () => {
  const token = getToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (isDomxAuthFailure(response.status, (data as { error?: string }).error) && token) {
    clearToken();
    window.dispatchEvent(new CustomEvent('domx:session-expired'));
  }

  if (!response.ok) {
    const payload = data as {
      error?: string;
      code?: string;
      matchedKeyword?: string;
      matchedStage?: string;
    };
    throw new ApiError(payload.error || 'Request failed', {
      status: response.status,
      code: payload.code,
      matchedKeyword: payload.matchedKeyword,
      matchedStage: payload.matchedStage,
    });
  }

    if (dedupe && shouldCacheGet(path)) {
      getCache.set(path, { expires: Date.now() + GET_CACHE_TTL_MS, data });
    }
    return data as T;
  })();

  if (dedupe) {
    inflightGets.set(path, run);
    void run.finally(() => {
      if (inflightGets.get(path) === run) inflightGets.delete(path);
    });
  }

  return run as Promise<T>;
}

export async function login(
  email: string,
  password: string,
  deviceId?: string
): Promise<LoginResponse> {
  return request<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      ...(deviceId ? { deviceId } : {}),
    }),
  });
}

export async function getSetupStatus(): Promise<SetupStatusResponse> {
  return request<SetupStatusResponse>('/api/auth/setup-status');
}

export async function registerOwner(
  name: string,
  email: string,
  password: string
): Promise<LoginResponse> {
  return request<LoginResponse>('/api/auth/register-owner', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
}

export async function getHealth(): Promise<{ status: string; database: string }> {
  return request<{ status: string; database: string }>('/api/health');
}

export async function getMe(deviceId?: string): Promise<MeResponse> {
  return request<MeResponse>('/api/auth/me', {
    headers: deviceId ? { 'X-Domx-Device-Id': deviceId } : {},
  });
}

export async function updateMyTimezone(timezone: string): Promise<MeResponse> {
  return request<MeResponse>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify({ timezone }),
  });
}

export async function logout(): Promise<void> {
  try {
    await request('/api/auth/logout', { method: 'POST' });
  } catch {
    // Client-side logout still proceeds if server call fails
  }
}

export async function getStaff(): Promise<StaffResponse> {
  return request<StaffResponse>('/api/staff');
}

export interface AssignableStaff {
  id: string;
  name: string;
  role: string;
}

export function assignableStaffLabel(member: AssignableStaff): string {
  if (member.role === 'owner') return `${member.name} (Owner)`;
  if (member.role === 'manager') return `${member.name} (Manager)`;
  return member.name;
}

export async function getAssignableStaff(): Promise<{ staff: AssignableStaff[] }> {
  return request<{ staff: AssignableStaff[] }>('/api/staff/assignable');
}

export async function getAssignableRoles(): Promise<RolesResponse> {
  return request<RolesResponse>('/api/staff/roles');
}

export async function createStaff(input: CreateStaffInput): Promise<StaffCredentialsResponse> {
  return request<StaffCredentialsResponse>('/api/staff', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateStaff(
  id: string,
  input: UpdateStaffInput
): Promise<{ user: User }> {
  return request<{ user: User }>(`/api/staff/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function assignStaffRole(
  id: string,
  role: string
): Promise<{ user: User }> {
  return request<{ user: User }>(`/api/staff/${id}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export async function deactivateStaff(id: string): Promise<{ user: User }> {
  return request<{ user: User }>(`/api/staff/${id}/deactivate`, {
    method: 'PATCH',
  });
}

export async function activateStaff(id: string): Promise<{ user: User }> {
  return request<{ user: User }>(`/api/staff/${id}/activate`, {
    method: 'PATCH',
  });
}

export async function deleteStaff(id: string): Promise<{ message: string }> {
  return request<{ message: string }>(`/api/staff/${id}`, {
    method: 'DELETE',
  });
}

export async function resetStaffPassword(id: string): Promise<StaffCredentialsResponse> {
  return request<StaffCredentialsResponse>(`/api/staff/${id}/reset-password`, {
    method: 'POST',
  });
}

export interface StaffScheduleDay {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  overnight?: boolean;
}

export interface StaffScheduleResponse {
  userId: string;
  timeZone: string;
  days: StaffScheduleDay[];
}

export async function getStaffSchedule(id: string): Promise<StaffScheduleResponse> {
  return request<StaffScheduleResponse>(`/api/staff/${id}/schedule`);
}

export async function updateStaffSchedule(
  id: string,
  days: Array<{ dayOfWeek: number; startTime: string; endTime: string }>
): Promise<StaffScheduleResponse> {
  return request<StaffScheduleResponse>(`/api/staff/${id}/schedule`, {
    method: 'PUT',
    body: JSON.stringify({ days }),
  });
}

export interface StaffAssignedCreator {
  id: string;
  displayName: string;
  username: string | null;
  platform: 'maloum' | '4based';
  connectionStatus: 'connected' | 'error' | 'pending';
  avatarUrl: string | null;
  avatarSource: 'maloum' | 'manual' | null;
  assignedAt: string;
}

export async function getStaffCreators(
  staffId: string
): Promise<{ creators: StaffAssignedCreator[] }> {
  return request<{ creators: StaffAssignedCreator[] }>(
    `/api/staff/${staffId}/creators`
  );
}

export async function setStaffCreators(
  staffId: string,
  creatorIds: string[]
): Promise<{ creators: StaffAssignedCreator[] }> {
  return request<{ creators: StaffAssignedCreator[] }>(
    `/api/staff/${staffId}/creators`,
    {
      method: 'PUT',
      body: JSON.stringify({ creatorIds }),
    }
  );
}

export async function changePassword(
  newPassword: string,
  confirmPassword: string
): Promise<MeResponse> {
  return request<MeResponse>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ newPassword, confirmPassword }),
  });
}

export async function getRoles(): Promise<RolesResponse> {
  return request<RolesResponse>('/api/roles');
}

export async function getPermissions(): Promise<PermissionsResponse> {
  return request<PermissionsResponse>('/api/roles/permissions');
}

export async function updateRolePermissions(
  slug: string,
  permissionSlugs: string[]
): Promise<{ slug: string; permissions: string[] }> {
  return request<{ slug: string; permissions: string[] }>(
    `/api/roles/${slug}/permissions`,
    {
      method: 'PUT',
      body: JSON.stringify({ permissionSlugs }),
    }
  );
}

export async function getCreators(): Promise<CreatorsResponse> {
  return request<CreatorsResponse>('/api/creators');
}

export interface BrowserProfileLock {
  creatorId: string;
  displayName: string;
  platform: string;
  avatarUrl: string | null;
  locked: boolean;
  lockedBySelf: boolean;
  lockedByName: string | null;
  hasArchive: boolean;
  hasProxy: boolean;
}

export interface BrowserProfileOpen {
  mode: 'local' | 'remote';
  alreadyOpen: boolean;
  creatorId: string;
  displayName: string;
  viewToken?: string;
  generation?: number;
  fingerprintSeed?: string;
  fingerprintPlatform?: string;
  encryptionKey?: string;
  proxyUrl?: string | null;
  timezone?: string | null;
  acceptLanguage?: string | null;
  hasArchive?: boolean;
  viewUrl?: string;
}

export async function listBrowserProfiles(): Promise<{ profiles: BrowserProfileLock[] }> {
  return request<{ profiles: BrowserProfileLock[] }>('/api/browser-profiles');
}

export async function openBrowserProfile(
  creatorId: string,
  platform: string
): Promise<BrowserProfileOpen> {
  return request<BrowserProfileOpen>(`/api/browser-profiles/${creatorId}/open`, {
    method: 'POST',
    body: JSON.stringify({ platform }),
  });
}

export async function getBrowserProfileProxy(creatorId: string): Promise<{
  hasProxy: boolean;
  proxyHost: string | null;
  proxyUsername: string | null;
}> {
  return request(`/api/browser-profiles/${creatorId}/proxy`);
}

export async function updateBrowserProfileProxy(
  creatorId: string,
  input: { proxyHost: string; proxyUsername: string; proxyPassword: string }
): Promise<{ ok: boolean; hasProxy: boolean }> {
  return request(`/api/browser-profiles/${creatorId}/proxy`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function getCreatorStaff(
  creatorId: string
): Promise<CreatorStaffResponse> {
  return request<CreatorStaffResponse>(`/api/creators/${creatorId}/staff`);
}

export async function assignCreatorStaff(
  creatorId: string,
  userId: string
): Promise<{ message: string }> {
  return request<{ message: string }>(`/api/creators/${creatorId}/staff`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export async function unassignCreatorStaff(
  creatorId: string,
  userId: string
): Promise<{ message: string }> {
  return request<{ message: string }>(
    `/api/creators/${creatorId}/staff/${userId}`,
    { method: 'DELETE' }
  );
}

export async function connectCreatorAccount(
  input: ConnectCreatorInput
): Promise<ConnectCreatorResponse> {
  return request<ConnectCreatorResponse>('/api/creators/connect', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function reconnectCreatorSession(
  creatorId: string,
  input: ReconnectCreatorSessionInput
): Promise<{
  creator: Creator;
  accountId: string;
  partitionId: string;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
  sessionUpdatedAt: string | null;
}> {
  return request(`/api/creators/${creatorId}/session`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function discardCreatorConnect(
  accountId: string
): Promise<{ message: string; partitionId: string; accountId: string }> {
  return request(`/api/creators/connect/${accountId}`, {
    method: 'DELETE',
  });
}

export async function createCreator(
  input: CreateCreatorInput
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>('/api/creators', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteCreator(id: string): Promise<DeleteCreatorResponse> {
  return request<DeleteCreatorResponse>(`/api/creators/${id}`, {
    method: 'DELETE',
  });
}

export async function renameCreator(
  creatorId: string,
  displayName: string
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}`, {
    method: 'PATCH',
    body: JSON.stringify({ displayName }),
  });
}

export async function setCreatorMarketing(
  creatorId: string,
  enabled: boolean
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}/marketing`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export async function setCreatorAi(
  creatorId: string,
  enabled: boolean
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}/ai`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export async function setCreatorAiInfoSheet(
  creatorId: string,
  infoSheet: string
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}/ai-info-sheet`, {
    method: 'PATCH',
    body: JSON.stringify({ infoSheet }),
  });
}

export interface AiWarmupConversation {
  id: string;
  creatorId: string;
  platform: string;
  chatId: string;
  fanId: string;
  fanLabel: string;
  paused: boolean;
  pauseReason: string | null;
  presetSent: boolean;
  horniness: number | null;
  readiness: number | null;
  scoresUpdatedAt: string | null;
}

export interface AiWarmupEscalation {
  id: string;
  conversationId: string;
  creatorId: string;
  platform: string;
  chatId: string;
  fanId: string;
  fanLabel: string;
  creatorName: string;
  reason: string;
  fanMessage: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export async function getAiWarmupConversation(
  creatorId: string,
  platform: string,
  chatId: string
): Promise<{ conversation: AiWarmupConversation | null; aiEnabled: boolean }> {
  const params = new URLSearchParams({ creatorId, platform, chatId });
  return request(`/api/ai-warmup/conversation?${params.toString()}`);
}

export async function resumeAiWarmupConversation(
  creatorId: string,
  platform: string,
  chatId: string
): Promise<{ conversation: AiWarmupConversation }> {
  return request('/api/ai-warmup/resume', {
    method: 'POST',
    body: JSON.stringify({ creatorId, platform, chatId }),
  });
}

export async function listOpenAiWarmupEscalations(): Promise<{
  escalations: AiWarmupEscalation[];
}> {
  return request('/api/ai-warmup/escalations');
}

export async function resolveAiWarmupEscalation(
  escalationId: string
): Promise<{ ok: boolean }> {
  return request(`/api/ai-warmup/escalations/${encodeURIComponent(escalationId)}/resolve`, {
    method: 'POST',
  });
}

export interface CreatorProxyResponse {
  hasCustomProxy: boolean;
  proxyHost: string | null;
  proxyUsername: string | null;
  envLabel: string;
}

export async function getCreatorProxy(
  creatorId: string
): Promise<CreatorProxyResponse> {
  return request<CreatorProxyResponse>(`/api/creators/${creatorId}/proxy`);
}

export async function updateCreatorProxy(
  creatorId: string,
  input: {
    proxyHost: string;
    proxyUsername?: string;
    proxyPassword?: string;
  }
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}/proxy`, {
    method: 'PUT',
    body: JSON.stringify({
      proxyHost: input.proxyHost,
      proxyUsername: input.proxyUsername || '',
      proxyPassword: input.proxyPassword || '',
    }),
  });
}

export async function getCreatorSession(
  creatorId: string
): Promise<CreatorSessionResponse> {
  return request<CreatorSessionResponse>(`/api/creators/${creatorId}/session`);
}

export async function refreshCreatorSession(
  creatorId: string,
  input: {
    cookies: ConnectCreatorResponse['cookies'];
    origins?: ConnectCreatorResponse['origins'];
  }
): Promise<{
  creator: Creator;
  accountId: string;
  sessionUpdatedAt: string | null;
}> {
  return request(`/api/creators/${creatorId}/session/refresh`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function getCreatorCredentials(
  creatorId: string
): Promise<CreatorCredentialsResponse> {
  return request<CreatorCredentialsResponse>(`/api/creators/${creatorId}/credentials`);
}

export async function updateCreatorSessionValidation(
  creatorId: string,
  valid: boolean
): Promise<{ creator: Creator }> {
  return request<{ creator: Creator }>(`/api/creators/${creatorId}/session-validation`, {
    method: 'PATCH',
    body: JSON.stringify({ valid }),
  });
}

export async function refreshMaloumAvatar(
  creatorId: string
): Promise<{ creator: Creator; skipped?: boolean; reason?: string }> {
  return request<{ creator: Creator; skipped?: boolean; reason?: string }>(
    `/api/creators/${creatorId}/maloum/refresh-avatar`,
    { method: 'POST' }
  );
}

/** Validate Maloum Bearer session via CF bypass; updates lastValidatedAt. */
export async function verifyMaloumSession(
  creatorId: string
): Promise<{ ok: boolean; creator: Creator }> {
  return request<{ ok: boolean; creator: Creator }>(
    `/api/creators/${creatorId}/maloum/verify-session`,
    { method: 'POST' }
  );
}

export async function upsertMaloumSentMessage(
  record: MaloumSentMessageRecord
): Promise<UpsertMaloumSentMessageResponse> {
  return request<UpsertMaloumSentMessageResponse>('/api/maloum-sent-messages', {
    method: 'POST',
    body: JSON.stringify(record),
  });
}

export async function getMaloumSentMessages(filters: {
  creatorId?: string;
  chatId?: string;
  limit?: number;
} = {}): Promise<MaloumSentMessagesResponse> {
  const params = new URLSearchParams();

  if (filters.creatorId) {
    params.set('creatorId', filters.creatorId);
  }

  if (filters.chatId) {
    params.set('chatId', filters.chatId);
  }

  if (filters.limit) {
    params.set('limit', String(filters.limit));
  }

  const query = params.toString();
  const path = query ? `/api/maloum-sent-messages?${query}` : '/api/maloum-sent-messages';

  return request<MaloumSentMessagesResponse>(path);
}

export interface CurrencyAmount {
  currency: string;
  amount: number;
}

export interface OverviewChatterStats {
  chatterId: string | null;
  chatterName: string;
  avgResponseTimeSeconds: number | null;
  dailySales?: CurrencyAmount[];
  totalSales: CurrencyAmount[];
  monthlyRevenue?: CurrencyAmount[];
  messagesSent?: number;
  ppvsSent?: number;
  ppvsUnlocked?: number;
  goldenRatio?: number;
  ppvConversionRate?: number;
  activeSecondsTotal?: number;
  idleSecondsTotal?: number;
  idlePercent?: number;
  revenuePerHour?: CurrencyAmount[];
  messagesPerHour?: number;
  weeklyRevenuePerHour?: CurrencyAmount[];
  weeklyMessagesPerHour?: number;
  totalRevenuePerHour?: CurrencyAmount[];
  totalMessagesPerHour?: number;
  totalActiveSeconds?: number;
  totalIdleSeconds?: number;
  weeklySales?: CurrencyAmount[];
  weeklyMessagesSent?: number;
  tipSales?: CurrencyAmount[];
  ppvSales?: CurrencyAmount[];
  periodSales?: CurrencyAmount[];
  salesPerMessage?: CurrencyAmount[];
  uniqueFansMessaged?: number;
  fansWhoUnlocked?: number;
  pendingPpvs?: number;
  p50ResponseSeconds?: number | null;
  p90ResponseSeconds?: number | null;
  avgPpvPrice?: number | null;
  medianPpvPrice?: number | null;
  scheduleApplied?: boolean;
  shiftLabel?: string | null;
}

export interface OverviewPriceBand {
  band: string;
  label: string;
  sent: number;
  unlocked: number;
  unlockRate: number;
}

export interface OverviewHourOfDay {
  hour: number;
  messagesSent: number;
  salesCount: number;
  salesAmount: number;
}

export interface OverviewCreatorStats {
  creatorId: string | null;
  creatorName: string;
  creatorUsername?: string | null;
  creatorAvatarUrl?: string | null;
  platform?: 'maloum' | '4based' | 'telegram' | null;
  messagesSent: number;
  ppvsSent: number;
  ppvsUnlocked: number;
  pendingPpvs?: number;
  uniqueFansMessaged?: number;
  fansWhoUnlocked?: number;
  goldenRatio?: number;
  ppvConversionRate?: number;
  totalSales: CurrencyAmount[];
  tipSales?: CurrencyAmount[];
  ppvSales?: CurrencyAmount[];
  pendingSales?: CurrencyAmount[];
  revenuePerFan?: CurrencyAmount[];
  salesPerMessage?: CurrencyAmount[];
  avgPpvPrice?: number | null;
  medianPpvPrice?: number | null;
}

export interface OverviewDailySalesDay {
  date: string;
  amounts: CurrencyAmount[];
}

export interface OverviewAnalyticsResponse {
  scope?: 'team' | 'self';
  chartDays?: number;
  period?: { startDate: string; endDate: string };
  timeZone?: string;
  dailySales?: CurrencyAmount[];
  totalSales: CurrencyAmount[];
  totalRevenue?: CurrencyAmount[];
  monthlyRevenue?: CurrencyAmount[];
  monthlySalesByPlatform?: { platform: string; amounts: CurrencyAmount[] }[];
  allTimeSales?: CurrencyAmount[];
  tipSales?: CurrencyAmount[];
  ppvSales?: CurrencyAmount[];
  totalMessagesSent?: number;
  ppvsSent?: number;
  ppvsUnlocked?: number;
  pendingPpvs?: number;
  freeMediaSent?: number;
  photoPpvs?: number;
  videoPpvs?: number;
  uniqueFansMessaged?: number;
  fansWhoUnlocked?: number;
  goldenRatio?: number;
  ppvConversionRate?: number;
  avgPpvPrice?: number | null;
  medianPpvPrice?: number | null;
  revenuePerFan?: CurrencyAmount[];
  salesPerMessage?: CurrencyAmount[];
  p50ResponseSeconds?: number | null;
  p90ResponseSeconds?: number | null;
  keystrokesTotal?: number;
  activeSecondsTotal?: number;
  idleSecondsTotal?: number;
  idlePercent?: number;
  revenuePerHour?: CurrencyAmount[];
  messagesPerHour?: number;
  unlockRateByPriceBand?: OverviewPriceBand[];
  hourOfDay?: OverviewHourOfDay[];
  salesByPlatform?: { platform: string; amounts: CurrencyAmount[] }[];
  creators?: OverviewCreatorStats[];
  activityMetricsCutover?: string;
  avgResponseTimeSeconds: number | null;
  dailySalesByDay: OverviewDailySalesDay[];
  chatters: OverviewChatterStats[];
  responseWindow: { startDate: string; endDate: string };
  lastUpdated: string;
}

export type PresenceStatus = 'online' | 'idle' | 'away';

export interface PresenceChatter {
  userId: string;
  userName: string;
  role?: string;
  status: PresenceStatus;
  lastInputAt: string | null;
  lastHeartbeatAt: string | null;
  activeSecondsToday: number;
  idleSecondsToday?: number;
  keystrokesToday?: number;
}

export interface ActivityPresenceResponse {
  scope?: 'team' | 'self';
  chatters: PresenceChatter[];
  onlineCount: number;
  idleCount: number;
  awayCount: number;
  lastUpdated: string;
}

export interface ActivityHeartbeatResponse {
  ok: boolean;
  status: PresenceStatus;
  lastInputAt: string | null;
  lastHeartbeatAt: string;
  activeSecondsToday: number;
  idleSecondsToday?: number;
  keystrokesToday?: number;
}

export async function getOverviewAnalytics(filters: {
  startDate?: string;
  endDate?: string;
  days?: number;
} = {}): Promise<OverviewAnalyticsResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.days != null) params.set('days', String(filters.days));
  const query = params.toString();
  const path = query
    ? `/api/messaging-dashboard/overview?${query}`
    : '/api/messaging-dashboard/overview';
  return request<OverviewAnalyticsResponse>(path);
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  maskedValue: string;
}

export interface LeaderboardViewerRank {
  rank: number;
  maskedValue: string;
}

export interface LeaderboardResponse {
  topResponseTime: LeaderboardEntry[];
  topSales: LeaderboardEntry[];
  topPpvsUnlocked: LeaderboardEntry[];
  topGoldenRatio: LeaderboardEntry[];
  viewerRank: {
    responseTime: LeaderboardViewerRank | null;
    sales: LeaderboardViewerRank | null;
    ppvsUnlocked: LeaderboardViewerRank | null;
    goldenRatio: LeaderboardViewerRank | null;
  };
  /** True when owner/manager sees unmasked peer values. */
  valuesRevealed?: boolean;
  period?: {
    startDate?: string;
    endDate?: string;
    timeZone?: string;
    usesScheduledHours?: boolean;
    window?: 'calendar_month' | 'staff_calendar_month' | string;
  };
  responseWindow?: { startDate: string; endDate: string };
  lastUpdated: string;
}

export async function getLeaderboard(): Promise<LeaderboardResponse> {
  return request<LeaderboardResponse>('/api/messaging-dashboard/leaderboard');
}

export async function postActivityHeartbeat(body: {
  lastInputAt: string | null;
  keystrokeDelta?: number;
}): Promise<ActivityHeartbeatResponse> {
  return request<ActivityHeartbeatResponse>('/api/activity/heartbeat', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function getActivityPresence(): Promise<ActivityPresenceResponse> {
  return request<ActivityPresenceResponse>('/api/activity/presence');
}

export interface ActivityHistoryDay {
  date: string;
  activeSeconds: number;
  idleSeconds?: number;
  keystrokes?: number;
}

export interface ActivityHistoryChatter {
  userId: string;
  userName: string;
  days: ActivityHistoryDay[];
  activeSecondsPeriod: number;
  idleSecondsPeriod?: number;
  keystrokesPeriod?: number;
}

export interface ActivityHistoryResponse {
  days: number;
  startDate: string;
  endDate: string;
  timeZone?: string;
  scope?: 'team' | 'self';
  teamByDay: ActivityHistoryDay[];
  chatters: ActivityHistoryChatter[];
  lastUpdated: string;
}

export async function getActivityHistory(
  daysOrOptions: number | { days?: number; startDate?: string; endDate?: string } = 14
): Promise<ActivityHistoryResponse> {
  const params = new URLSearchParams();
  if (typeof daysOrOptions === 'number') {
    params.set('days', String(daysOrOptions));
  } else {
    if (daysOrOptions.startDate) params.set('startDate', daysOrOptions.startDate);
    if (daysOrOptions.endDate) params.set('endDate', daysOrOptions.endDate);
    if (daysOrOptions.days != null && !daysOrOptions.startDate) {
      params.set('days', String(daysOrOptions.days));
    }
  }
  return request<ActivityHistoryResponse>(`/api/activity/history?${params.toString()}`);
}

export interface AnalyticsSeriesDay {
  date: string;
  messagesSent: number;
  ppvsSent: number;
  ppvsUnlocked: number;
  pendingPpvs?: number;
  freeMediaSent?: number;
  uniqueFansMessaged?: number;
  goldenRatio: number;
  ppvConversionRate: number;
  revenue: CurrencyAmount[];
  tipRevenue?: CurrencyAmount[];
  ppvRevenue?: CurrencyAmount[];
  salesPerMessage?: CurrencyAmount[];
  salesPerMessageValue?: number;
  activeSeconds: number;
  idleSeconds: number;
  idlePercent?: number;
  keystrokes: number;
}

export interface AnalyticsSeriesStaff {
  chatterId: string;
  chatterName: string;
  series: AnalyticsSeriesDay[];
}

export interface AnalyticsSeriesResponse {
  scope: 'team' | 'self';
  days: number;
  startDate: string;
  endDate: string;
  timeZone?: string;
  series: AnalyticsSeriesDay[];
  byStaff?: AnalyticsSeriesStaff[];
  lastUpdated: string;
}

export async function getAnalyticsSeries(
  daysOrOptions: number | { days?: number; startDate?: string; endDate?: string } = 7
): Promise<AnalyticsSeriesResponse> {
  const params = new URLSearchParams();
  if (typeof daysOrOptions === 'number') {
    params.set('days', String(daysOrOptions));
  } else {
    if (daysOrOptions.startDate) params.set('startDate', daysOrOptions.startDate);
    if (daysOrOptions.endDate) params.set('endDate', daysOrOptions.endDate);
    if (daysOrOptions.days != null && !daysOrOptions.startDate) {
      params.set('days', String(daysOrOptions.days));
    }
  }
  return request<AnalyticsSeriesResponse>(
    `/api/messaging-dashboard/series?${params.toString()}`
  );
}

export interface CreatorSalesByChatter {
  chatterId: string | null;
  chatterName: string;
  amounts: CurrencyAmount[];
}

export interface CreatorOverviewSummary {
  messagesSent: number;
  ppvsSent: number;
  ppvsUnlocked: number;
  pendingPpvs: number;
  freeMediaSent: number;
  photoPpvs: number;
  videoPpvs: number;
  uniqueFansMessaged: number;
  fansWhoUnlocked: number;
  goldenRatio: number;
  ppvConversionRate: number;
  avgPpvPrice: number | null;
  medianPpvPrice: number | null;
  p50ResponseSeconds: number | null;
  p90ResponseSeconds: number | null;
  totalSales: CurrencyAmount[];
  reflectedTotalSales?: CurrencyAmount[];
  reflectedTotalSalesError?: string | null;
  tipSales: CurrencyAmount[];
  ppvSales: CurrencyAmount[];
  pendingSales?: CurrencyAmount[];
  revenuePerFan: CurrencyAmount[];
  salesPerMessage: CurrencyAmount[];
  unlockRateByPriceBand: OverviewPriceBand[];
  hourOfDay: OverviewHourOfDay[];
  dailySalesByDay: OverviewDailySalesDay[];
  topFans: { fanId: string; fanUsername: string | null; amounts: CurrencyAmount[] }[];
  salesByChatter: CreatorSalesByChatter[];
  salesByPlatform: { platform: string; amounts: CurrencyAmount[] }[];
}

export interface CreatorOverviewCreator extends OverviewCreatorStats {
  salesByChatter?: CreatorSalesByChatter[];
  salesByPlatform?: { platform: string; amounts: CurrencyAmount[] }[];
}

export interface CreatorOverviewResponse {
  scope: 'team' | 'self';
  period: { startDate: string; endDate: string };
  timeZone?: string;
  chartDays: number;
  creatorId: string | null;
  summary: CreatorOverviewSummary;
  creators: CreatorOverviewCreator[];
  selected: CreatorOverviewCreator | null;
  lastUpdated: string;
}

export async function getCreatorOverview(filters: {
  startDate?: string;
  endDate?: string;
  days?: number;
  creatorId?: string;
} = {}): Promise<CreatorOverviewResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.days != null) params.set('days', String(filters.days));
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  const query = params.toString();
  return request<CreatorOverviewResponse>(
    query
      ? `/api/messaging-dashboard/creator-overview?${query}`
      : '/api/messaging-dashboard/creator-overview'
  );
}

export interface CreatorSeriesDay {
  date: string;
  messagesSent: number;
  ppvsSent: number;
  ppvsUnlocked: number;
  pendingPpvs: number;
  freeMediaSent: number;
  uniqueFansMessaged: number;
  goldenRatio: number;
  ppvConversionRate: number;
  revenue: CurrencyAmount[];
  tipRevenue: CurrencyAmount[];
  ppvRevenue: CurrencyAmount[];
}

export interface CreatorSeriesResponse {
  scope: 'team' | 'self';
  days: number;
  startDate: string;
  endDate: string;
  creatorId: string | null;
  series: CreatorSeriesDay[];
  lastUpdated: string;
}

export async function getCreatorSeries(filters: {
  startDate?: string;
  endDate?: string;
  days?: number;
  creatorId?: string;
} = {}): Promise<CreatorSeriesResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.days != null && !filters.startDate) {
    params.set('days', String(filters.days));
  }
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  return request<CreatorSeriesResponse>(
    `/api/messaging-dashboard/creator-series?${params.toString()}`
  );
}

export async function getMessagingDashboard(filters: {
  startDate?: string;
  endDate?: string;
  chatterId?: string;
  creatorId?: string;
  platform?: 'maloum' | '4based' | 'telegram' | 'fansly' | 'alternative';
  purchased?: boolean;
  contentType?: 'chat_product' | 'tip' | 'alternative_payment';
  salesOnly?: boolean;
  page?: number;
  limit?: number;
} = {}): Promise<MessagingDashboardResponse> {
  const params = new URLSearchParams();

  if (filters.startDate) {
    params.set('startDate', filters.startDate);
  }

  if (filters.endDate) {
    params.set('endDate', filters.endDate);
  }

  if (filters.chatterId) {
    params.set('chatterId', filters.chatterId);
  }

  if (filters.creatorId) {
    params.set('creatorId', filters.creatorId);
  }

  if (filters.platform) {
    params.set('platform', filters.platform);
  }

  if (typeof filters.purchased === 'boolean') {
    params.set('purchased', String(filters.purchased));
  }

  if (filters.contentType) {
    params.set('contentType', filters.contentType);
  }

  if (filters.salesOnly) {
    params.set('salesOnly', 'true');
  }

  if (filters.page) {
    params.set('page', String(filters.page));
  }

  if (filters.limit) {
    params.set('limit', String(filters.limit));
  }

  const query = params.toString();
  const path = query ? `/api/messaging-dashboard?${query}` : '/api/messaging-dashboard';

  return request<MessagingDashboardResponse>(path);
}

export async function reconcileFanslySales(creatorId?: string): Promise<{
  creators: number;
  synced: number;
}> {
  return request('/api/messaging-dashboard/reconcile-fansly', {
    method: 'POST',
    body: JSON.stringify(creatorId ? { creatorId } : {}),
  });
}

export type AlternativePaymentMethod = 'revolut' | 'amazon' | 'paypal' | 'crypto';

export type AlternativePaymentStatus = 'pending' | 'approved';

export interface AlternativePayment {
  id: string;
  saleCode: string;
  saleDate: string;
  fanName: string | null;
  creatorId: string | null;
  creatorName: string | null;
  creatorUsername: string | null;
  creatorAvatarUrl: string | null;
  creatorPlatform: string | null;
  chatterId: string | null;
  chatterName: string | null;
  paymentMethod: AlternativePaymentMethod;
  amount: number;
  currency: 'EUR' | 'USD';
  notes: string | null;
  status: AlternativePaymentStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AlternativePaymentInput {
  saleDate?: string;
  fanName?: string | null;
  creatorId?: string | null;
  chatterId?: string | null;
  paymentMethod?: AlternativePaymentMethod;
  amount?: number;
  currency?: 'EUR' | 'USD';
  notes?: string | null;
}

export interface AlternativePaymentsResponse {
  data: AlternativePayment[];
  totals: CurrencyAmount[];
  pendingTotals: CurrencyAmount[];
  pagination: MessagingDashboardPagination;
}

export async function getAlternativePayments(filters: {
  startDate?: string;
  endDate?: string;
  paymentMethod?: AlternativePaymentMethod | '';
  chatterId?: string;
  creatorId?: string;
  status?: AlternativePaymentStatus | '';
  page?: number;
  limit?: number;
} = {}): Promise<AlternativePaymentsResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.paymentMethod) params.set('paymentMethod', filters.paymentMethod);
  if (filters.chatterId) params.set('chatterId', filters.chatterId);
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  if (filters.status) params.set('status', filters.status);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const query = params.toString();
  const path = query ? `/api/alternative-payments?${query}` : '/api/alternative-payments';
  return request<AlternativePaymentsResponse>(path);
}

export async function createAlternativePayment(
  input: AlternativePaymentInput
): Promise<{ payment: AlternativePayment }> {
  return request<{ payment: AlternativePayment }>('/api/alternative-payments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAlternativePayment(
  id: string,
  input: AlternativePaymentInput
): Promise<{ payment: AlternativePayment }> {
  return request<{ payment: AlternativePayment }>(`/api/alternative-payments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteAlternativePayment(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/alternative-payments/${id}`, {
    method: 'DELETE',
  });
}

export async function approveAlternativePayment(
  id: string
): Promise<{ payment: AlternativePayment }> {
  return request<{ payment: AlternativePayment }>(`/api/alternative-payments/${id}/approve`, {
    method: 'POST',
  });
}

export async function transferAlternativePayment(
  id: string,
  userId: string
): Promise<{ payment: AlternativePayment }> {
  return request<{ payment: AlternativePayment }>(`/api/alternative-payments/${id}/transfer`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export async function createMessagingDashboardEntry(
  entry: CreateMessagingDashboardEntryInput
): Promise<CreateMessagingDashboardEntryResponse> {
  return request<CreateMessagingDashboardEntryResponse>('/api/messaging-dashboard', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export type FanCrmActivityAction =
  | 'rename'
  | 'note_add'
  | 'note_remove'
  | 'note_edit'
  | 'list_add'
  | 'list_remove'
  | 'list_bulk_add';

export interface FanCrmActivityEvent {
  id: string;
  createdAt: string;
  chatterId: string | null;
  chatterName: string;
  creatorId: string | null;
  creatorName: string;
  creatorUsername: string | null;
  creatorAvatarUrl: string | null;
  platform: 'maloum' | '4based' | 'telegram';
  fanId: string;
  fanLabel: string;
  chatId: string | null;
  action: FanCrmActivityAction;
  previousValue: string;
  nextValue: string;
  listId: string | null;
  listName: string;
}

export interface FanCrmActivitySummary {
  rename: number;
  noteAdd: number;
  noteRemove: number;
  noteEdit: number;
  listAdd: number;
  listRemove: number;
  listBulkAdd: number;
}

export interface FanCrmActivityResponse {
  data: FanCrmActivityEvent[];
  summary: FanCrmActivitySummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    from: number;
    to: number;
  };
  lastUpdated: string;
}

export async function getFanCrmActivity(filters: {
  startDate?: string;
  endDate?: string;
  chatterId?: string;
  creatorId?: string;
  platform?: 'maloum' | '4based' | 'telegram';
  action?: FanCrmActivityAction;
  page?: number;
  limit?: number;
} = {}): Promise<FanCrmActivityResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.chatterId) params.set('chatterId', filters.chatterId);
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  if (filters.platform) params.set('platform', filters.platform);
  if (filters.action) params.set('action', filters.action);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const query = params.toString();
  const path = query ? `/api/fan-crm-activity?${query}` : '/api/fan-crm-activity';
  return request<FanCrmActivityResponse>(path);
}

export type ChatArchivePlatform = 'maloum' | '4based' | 'telegram' | 'fansly';

export interface ChatArchiveHit {
  id: string;
  conversationId: string;
  sentAt: string | null;
  direction: 'inbound' | 'outbound';
  senderRole: 'fan' | 'creator' | 'system';
  chatterName: string | null;
  kind: 'dm' | 'ppv' | 'mass' | 'system';
  textEn: string | null;
  textDe: string | null;
  textSent: string;
  snippet: string;
  isPpv: boolean;
  priceNet: number | null;
  currency: string | null;
  deleted: boolean;
  platform: ChatArchivePlatform;
  fanLabel: string;
  creatorId: string | null;
  creatorName: string;
}

export interface ChatArchiveSearchResponse {
  data: ChatArchiveHit[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    from: number;
    to: number;
  };
}

export interface ChatArchiveMessage {
  id: string;
  platformMessageId: string;
  direction: 'inbound' | 'outbound';
  senderRole: 'fan' | 'creator' | 'system';
  chatterName: string | null;
  kind: 'dm' | 'ppv' | 'mass' | 'system';
  textEn: string | null;
  textDe: string | null;
  textSent: string;
  hasMedia: boolean;
  isPpv: boolean;
  priceNet: number | null;
  currency: string | null;
  sentAt: string | null;
  deleted: boolean;
}

export interface ChatArchiveThread {
  conversation: {
    id: string;
    platform: ChatArchivePlatform;
    creatorId: string | null;
    creatorName: string;
    creatorUsername: string | null;
    fanLabel: string;
    fanUsername: string | null;
    messageCount: number;
    capturedFrom: string | null;
    capturedTo: string | null;
    truncated: boolean;
  };
  messages: ChatArchiveMessage[];
}

export interface ChatArchiveFilters {
  q?: string;
  startDate?: string;
  endDate?: string;
  chatterId?: string;
  creatorId?: string;
  platform?: ChatArchivePlatform;
  direction?: 'inbound' | 'outbound';
  includeMass?: boolean;
  page?: number;
  limit?: number;
  conversationId?: string;
}

function chatArchiveQuery(filters: ChatArchiveFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.chatterId) params.set('chatterId', filters.chatterId);
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  if (filters.platform) params.set('platform', filters.platform);
  if (filters.direction) params.set('direction', filters.direction);
  if (filters.includeMass) params.set('includeMass', '1');
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.conversationId) params.set('conversationId', filters.conversationId);
  return params.toString();
}

export async function searchChatArchive(
  filters: ChatArchiveFilters
): Promise<ChatArchiveSearchResponse> {
  const query = chatArchiveQuery(filters);
  return request<ChatArchiveSearchResponse>(`/api/chat-archive/search?${query}`);
}

export async function getChatArchiveThread(
  conversationId: string,
  includeMass = false
): Promise<ChatArchiveThread> {
  const query = includeMass ? '?includeMass=1' : '';
  return request<ChatArchiveThread>(`/api/chat-archive/conversations/${conversationId}/messages${query}`);
}

export async function downloadChatArchiveExport(filters: ChatArchiveFilters): Promise<void> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }
  const query = chatArchiveQuery(filters);
  const response = await fetch(`${API_URL}/api/chat-archive/export?${query}`, { headers });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (isDomxAuthFailure(response.status, data.error) && token) {
      clearToken();
      window.dispatchEvent(new CustomEvent('domx:session-expired'));
    }
    throw new ApiError(data.error || 'Export failed', { status: response.status });
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || 'chat-archive.json';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export type LoginActivityChange = 'ip' | 'device' | 'either';

export interface LoginActivityEvent {
  id: string;
  createdAt: string;
  userId: string | null;
  userName: string;
  userEmail: string;
  ipAddress: string;
  previousIp: string;
  ipChanged: boolean;
  deviceId: string;
  previousDeviceId: string;
  deviceChanged: boolean;
  deviceLabel: string;
  previousDeviceLabel: string;
}

export interface LoginActivitySummary {
  logins: number;
  ipChanged: number;
  deviceChanged: number;
  eitherChanged: number;
}

export interface LoginShareUser {
  userId: string | null;
  userName: string;
  userEmail: string;
  lastSeenAt: string;
}

export interface SharedDeviceGroup {
  deviceId: string;
  deviceLabel: string;
  users: LoginShareUser[];
}

export interface SharedIpGroup {
  ipAddress: string;
  users: LoginShareUser[];
}

export interface LoginActivityResponse {
  data: LoginActivityEvent[];
  sharedDevices: SharedDeviceGroup[];
  sharedIps: SharedIpGroup[];
  summary: LoginActivitySummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    from: number;
    to: number;
  };
  lastUpdated: string;
}

export interface OpsHeartbeat {
  source: string;
  time: string;
}

export interface OpsSummary {
  errorsLastHour: number;
  slowRequestsLastHour: number;
  heartbeats: OpsHeartbeat[];
}

export interface OpsEvent {
  time: string;
  kind: 'error' | 'slow_request' | 'heartbeat';
  message: string | null;
  path: string | null;
  status: number | null;
  durationMs: number | null;
}

export async function getOpsSummary(): Promise<OpsSummary> {
  return request<OpsSummary>('/api/ops/summary');
}

export async function getOpsEvents(): Promise<{ events: OpsEvent[] }> {
  return request<{ events: OpsEvent[] }>('/api/ops/events?limit=100');
}

export async function getLoginActivity(filters: {
  startDate?: string;
  endDate?: string;
  userId?: string;
  change?: LoginActivityChange;
  page?: number;
  limit?: number;
} = {}): Promise<LoginActivityResponse> {
  const params = new URLSearchParams();
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.userId) params.set('userId', filters.userId);
  if (filters.change) params.set('change', filters.change);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const query = params.toString();
  const path = query ? `/api/login-activity?${query}` : '/api/login-activity';
  return request<LoginActivityResponse>(path);
}

export async function getMessagingDashboardSenders(filters: {
  creatorId: string;
  chatId: string;
  limit?: number;
}): Promise<{
  senders: Record<string, string>;
  unlockMeta?: Record<string, { purchased: boolean; unlockedAt: string | null }>;
}> {
  const params = new URLSearchParams();
  params.set('creatorId', filters.creatorId);
  params.set('chatId', filters.chatId);
  if (filters.limit != null) {
    params.set('limit', String(filters.limit));
  }
  return request<{
    senders: Record<string, string>;
    unlockMeta?: Record<string, { purchased: boolean; unlockedAt: string | null }>;
  }>(`/api/messaging-dashboard/senders?${params.toString()}`);
}

export interface SaleReconciliationEvent {
  id: string;
  creatorId: string | null;
  creatorName: string | null;
  platform: 'maloum' | '4based';
  eventType: string;
  status: string;
  messagingEntryId: string | null;
  maloumMessageId: string | null;
  payoutTxnId: string | null;
  fanId: string | null;
  fanUsername: string | null;
  chatId: string | null;
  amount: number | null;
  currency: string | null;
  unlockedAt: string | null;
  reason: string | null;
  detailJson: unknown;
  recoveredMessageText: string | null;
  recoveredMediaJson: unknown;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolution: string | null;
  createdAt: string;
}

export async function getSaleReconciliation(filters: {
  yearMonth?: string;
  status?: string;
  platform?: 'maloum' | '4based' | '';
  creatorId?: string;
  tab?: 'needs_review' | 'cleared' | 'deleted_imports' | '';
  page?: number;
  limit?: number;
} = {}): Promise<{
  yearMonth: string;
  data: SaleReconciliationEvent[];
  pagination: { page: number; limit: number; total: number };
}> {
  const params = new URLSearchParams();
  if (filters.yearMonth) params.set('yearMonth', filters.yearMonth);
  if (filters.status) params.set('status', filters.status);
  if (filters.platform) params.set('platform', filters.platform);
  if (filters.creatorId) params.set('creatorId', filters.creatorId);
  if (filters.tab) params.set('tab', filters.tab);
  if (filters.page != null) params.set('page', String(filters.page));
  if (filters.limit != null) params.set('limit', String(filters.limit));
  const q = params.toString();
  return request(`/api/sale-reconciliation${q ? `?${q}` : ''}`);
}

export async function resolveSaleReconciliation(
  id: string,
  body: {
    action: 'confirm_false' | 'restore_sale' | 'dismiss' | 'reassign';
    chatterId?: string;
  }
): Promise<{ event: SaleReconciliationEvent }> {
  return request(`/api/sale-reconciliation/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export interface ReconcileAllJob {
  status: 'running' | 'done' | 'error';
  yearMonth: string;
  total: number;
  done: number;
  currentName: string | null;
  startedAt: string;
  finishedAt: string | null;
  etaSeconds: number | null;
  verified: number;
  recovered?: number;
  exceptions: number;
  errors: { creatorId: string | null; name: string | null; message: string }[];
}

export async function getReconcileAllStatus(): Promise<{ job: ReconcileAllJob | null }> {
  return request('/api/sale-reconciliation/reconcile-all');
}

export async function startReconcileAll(
  yearMonth?: string
): Promise<{ job: ReconcileAllJob }> {
  return request('/api/sale-reconciliation/reconcile-all', {
    method: 'POST',
    body: JSON.stringify({ yearMonth }),
  });
}

export async function reconcileCreatorPayouts(
  creatorId: string,
  yearMonth?: string
): Promise<Record<string, unknown>> {
  return request(`/api/creators/${encodeURIComponent(creatorId)}/reconcile-payouts`, {
    method: 'POST',
    body: JSON.stringify({ yearMonth }),
  });
}

export interface MessageUnsendRecord {
  originalText: string;
  unsentByUserName: string;
  unsentAt: string | null;
  messageSentAt: string | null;
}

export async function getMessageUnsends(filters: {
  creatorId: string;
  chatId: string;
  platform: 'maloum' | '4based' | 'telegram';
  limit?: number;
}): Promise<{ unsends: Record<string, MessageUnsendRecord> }> {
  const params = new URLSearchParams();
  params.set('creatorId', filters.creatorId);
  params.set('chatId', filters.chatId);
  params.set('platform', filters.platform);
  if (filters.limit != null) {
    params.set('limit', String(filters.limit));
  }
  return request<{ unsends: Record<string, MessageUnsendRecord> }>(
    `/api/messaging-dashboard/unsends?${params.toString()}`
  );
}

export interface MaloumFanPpvEntry {
  id: string;
  maloumMessageId: string | null;
  priceNet: number | null;
  currency: string;
  purchased: boolean;
  mediaCount: number;
  pictureCount: number;
  videoCount: number;
  mediaJson: unknown;
  sentAt: string;
}

export interface MaloumFanTipEntry {
  id: string;
  maloumMessageId: string | null;
  priceNet: number | null;
  currency: string;
  sentAt: string;
  fanId: string | null;
  fanUsername: string | null;
}

export interface MaloumFanStats {
  ppv: {
    sent: number;
    unlocked: number;
    ratePercent: number;
    highestPrice: number | null;
    lowestPrice: number | null;
  };
  ppvEntries: MaloumFanPpvEntry[];
  tips: MaloumFanTipEntry[];
}

export async function getMaloumFanStats(filters: {
  creatorId: string;
  chatId?: string;
  fanId?: string;
}): Promise<MaloumFanStats> {
  const params = new URLSearchParams();
  params.set('creatorId', filters.creatorId);
  if (filters.chatId) params.set('chatId', filters.chatId);
  if (filters.fanId) params.set('fanId', filters.fanId);
  return request<MaloumFanStats>(
    `/api/messaging-dashboard/fan-stats?${params.toString()}`
  );
}

export async function updateMessagingDashboardPurchased(
  maloumMessageId: string,
  purchased: boolean,
  priceNet?: number | null
): Promise<CreateMessagingDashboardEntryResponse> {
  return request<CreateMessagingDashboardEntryResponse>(
    `/api/messaging-dashboard/${encodeURIComponent(maloumMessageId)}/purchased`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        purchased,
        ...(priceNet != null ? { priceNet } : {}),
      }),
    }
  );
}

// --- Maloum API connect ---

export interface ConnectMaloumInput {
  accountId: string;
  email: string;
  password: string;
  /** Optional override; backend uses MALOUM_PROXY_URL when omitted. */
  proxyUrl?: string;
  displayName?: string;
  username?: string;
}

export interface ConnectMaloumResponse {
  accountToken: string;
  accountId: string;
  partitionId: string;
  displayName: string;
  username: string | null;
  postLoginUrl: string;
  avatarUrl: string | null;
  providerUserId: string | null;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
}

export async function connectMaloumAccount(
  input: ConnectMaloumInput
): Promise<ConnectMaloumResponse> {
  return request<ConnectMaloumResponse>('/api/creators/connect', {
    method: 'POST',
    body: JSON.stringify({
      accountId: input.accountId,
      platform: 'maloum',
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
      ...(input.displayName ? { displayName: input.displayName } : {}),
      ...(input.username ? { username: input.username } : {}),
    }),
  });
}

export async function reconnectMaloumAccount(
  creatorId: string,
  input: { email: string; password: string; proxyUrl?: string }
): Promise<{
  creator: Creator;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
  sessionUpdatedAt: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/reconnect`, {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
    }),
  });
}

export async function reconnectMaloumAccountSaved(creatorId: string): Promise<{
  creator: Creator;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
  sessionUpdatedAt: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/reconnect-saved`, {
    method: 'POST',
  });
}

// --- 4based ---

export interface ConnectFourBasedInput {
  accountId: string;
  email: string;
  password: string;
  /** Optional override; backend uses FOURBASED_PROXY_URL when omitted. */
  proxyUrl?: string;
  displayName?: string;
  username?: string;
}

export interface ConnectFourBasedResponse {
  accountToken: string;
  accountId: string;
  partitionId: string;
  displayName: string;
  username: string | null;
  postLoginUrl: string;
  avatarUrl: string | null;
  providerUserId: string;
  cookies: ConnectCreatorResponse['cookies'];
  origins: ConnectCreatorResponse['origins'];
}

export interface FourBasedChatUser {
  _id: string;
  name?: string;
  avatar?: {
    preview?: Record<string, string>;
  };
  is_online?: boolean;
  verified?: boolean;
  trusted_user?: boolean;
  creator?: boolean;
  [key: string]: unknown;
}

export interface FourBasedLastMessage {
  _id?: string;
  message?: string;
  user_id?: string;
  created_at?: string;
  file_stack?: FourBasedFileStack | null;
  deleted_user_ids?: string[];
  [key: string]: unknown;
}

export interface FourBasedChat {
  _id: string;
  user_ids?: string[];
  users?: FourBasedChatUser[];
  last_message?: FourBasedLastMessage | null;
  last_real_message_updated_at?: string;
  unread_message_count?: number;
  updated_at?: string;
  sales_volume?: number;
  is_pinned?: boolean;
  [key: string]: unknown;
}

export interface FourBasedFileStack {
  _id: string;
  type?: string;
  fileStackType?: string;
  extension?: string;
  duration?: number;
  price?: number;
  description?: string;
  destination?: string;
  video_thumbnail_source?: string;
  vault_file_stack_id?: string;
  width?: number;
  height?: number;
  preview?: Record<string, string>;
  /** Playback URLs, e.g. .../video/{code}.mp4 (often media-public). */
  source?: string[];
  /** Fan user ids who purchased this PPV stack. */
  user_paid?: string[];
  /** Parent stack id when this item is a collection child. */
  collection_id?: string;
  /** Extra media in a multi-item PPV; each child often repeats the full price. */
  collection?: FourBasedFileStack[];
  [key: string]: unknown;
}

export interface FourBasedFeedPost extends FourBasedFileStack {
  description?: string;
  tag?: string[];
  created_at?: string;
  likes_count?: number;
  comment_count?: number;
  comments_count?: number;
  private?: boolean;
  categories?: string[];
}

export interface FourBasedMessage {
  _id: string;
  chat_id?: string;
  user_id?: string;
  receiver_user_id?: string;
  message?: string;
  local_id?: string;
  sender_status?: string;
  created_at?: string;
  updated_at?: string;
  file_stack_id?: string | null;
  file_stack?: FourBasedFileStack | null;
  tip?: unknown;
  deleted_user_ids?: string[];
  [key: string]: unknown;
}

export interface FourBasedVaultItem {
  _id?: string;
  id?: string;
  guid?: string;
  fileStackType?: string;
  type?: string;
  duration?: number;
  width?: number;
  height?: number;
  price?: number;
  description?: string;
  destination?: string;
  video_thumbnail_source?: string;
  vault_file_stack_id?: string;
  status?: string;
  name?: string;
  tag?: string[] | string;
  belongs_to_folders?: string[];
  preview?: Record<string, string>;
  source?: string[];
  collection?: unknown[];
  [key: string]: unknown;
}

export interface FourBasedCoinPackage {
  _id?: string;
  coins?: number;
  price?: number;
  currency?: string;
  [key: string]: unknown;
}

export interface FourBasedUserProfile {
  _id: string;
  name?: string;
  is_online?: boolean;
  last_activity_date?: string;
  last_seen_at?: string;
  last_login?: string;
  verified?: boolean;
  trusted_user?: boolean;
  creator?: boolean;
  folders?: string[];
  avatar?: {
    preview?: Record<string, string>;
  };
  [key: string]: unknown;
}

export async function connectFourBasedAccount(
  input: ConnectFourBasedInput
): Promise<ConnectFourBasedResponse> {
  return request<ConnectFourBasedResponse>('/api/creators/connect', {
    method: 'POST',
    body: JSON.stringify({
      accountId: input.accountId,
      platform: '4based',
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
      ...(input.displayName ? { displayName: input.displayName } : {}),
      ...(input.username ? { username: input.username } : {}),
    }),
  });
}

export interface FanslyTwofaRequired {
  status: 'twofa_required';
  twofaToken: string;
  deviceId: string;
  twofaType?: number;
  email?: string;
}

export function isFanslyTwofaRequired(value: unknown): value is FanslyTwofaRequired {
  if (!value || typeof value !== 'object') return false;
  const challenge = value as FanslyTwofaRequired;
  return (
    challenge.status === 'twofa_required' &&
    typeof challenge.twofaToken === 'string' &&
    typeof challenge.deviceId === 'string'
  );
}

export interface ConnectFanslyInput {
  accountId: string;
  email: string;
  password: string;
  proxyUrl?: string;
  twofaToken?: string;
  twofaCode?: string;
  deviceId?: string;
}

export async function connectFanslyAccount(
  input: ConnectFanslyInput
): Promise<ConnectFourBasedResponse | FanslyTwofaRequired> {
  return request<ConnectFourBasedResponse | FanslyTwofaRequired>('/api/creators/connect', {
    method: 'POST',
    body: JSON.stringify({
      accountId: input.accountId,
      platform: 'fansly',
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
      ...(input.twofaToken ? { twofaToken: input.twofaToken } : {}),
      ...(input.twofaCode ? { twofaCode: input.twofaCode } : {}),
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
    }),
  });
}

export async function reconnectFanslyAccount(
  creatorId: string,
  input: {
    email: string;
    password: string;
    proxyUrl?: string;
    twofaToken?: string;
    twofaCode?: string;
    deviceId?: string;
  }
): Promise<{ creator: Creator } | FanslyTwofaRequired> {
  return request(`/api/creators/${creatorId}/fansly/reconnect`, {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
      ...(input.twofaToken ? { twofaToken: input.twofaToken } : {}),
      ...(input.twofaCode ? { twofaCode: input.twofaCode } : {}),
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
    }),
  });
}

export async function reconnectFanslyAccountSaved(
  creatorId: string,
  input?: { twofaToken?: string; twofaCode?: string; deviceId?: string }
): Promise<{ creator: Creator } | FanslyTwofaRequired> {
  return request(`/api/creators/${creatorId}/fansly/reconnect-saved`, {
    method: 'POST',
    body: JSON.stringify({
      ...(input?.twofaToken ? { twofaToken: input.twofaToken } : {}),
      ...(input?.twofaCode ? { twofaCode: input.twofaCode } : {}),
      ...(input?.deviceId ? { deviceId: input.deviceId } : {}),
    }),
  });
}

export interface FanslyChat {
  groupId: string;
  partnerAccountId: string | null;
  partnerUsername: string;
  partnerAvatarUrl?: string | null;
  unreadCount: number;
  lastMessageId: string | null;
  lastUnreadMessageId?: string | null;
  lastMessage: FanslyMessage | null;
  lifetimeGrossMills?: number | null;
}

export type FanslyMediaKind = 'image' | 'video' | 'audio';

export function fanslyMediaKind(item: {
  kind?: string | null;
  mediaType?: number | null;
}): FanslyMediaKind {
  if (item.kind === 'video' || item.kind === 'audio' || item.kind === 'image') return item.kind;
  if (item.mediaType === 2) return 'video';
  if (item.mediaType === 100) return 'audio';
  return 'image';
}

export interface FanslyAttachmentMedia {
  mediaId: string;
  kind: FanslyMediaKind;
  previewUrl: string | null;
  previewLocked?: boolean;
  fullUrl: string | null;
  fullLocked?: boolean;
  playlistUrl: string | null;
  playlistLocked?: boolean;
  duration?: number | null;
  price: number | null;
  purchased?: boolean;
  access?: boolean;
}

export interface FanslyLockedText {
  id: string;
  content: string;
  price: number | null;
  purchased?: boolean;
  access?: boolean;
}

export interface FanslyMessage {
  id: string;
  type?: number;
  content: string;
  groupId: string | null;
  senderId: string | null;
  createdAt: number | null;
  deletedAt?: number | null;
  attachments: unknown[];
  media?: FanslyAttachmentMedia[];
  lockedText?: FanslyLockedText[];
  totalTipAmount: number;
}

export interface FanslyFanList {
  id: string;
  label: string;
}

export interface FanslyVaultAlbum {
  id: string;
  title: string;
  type: number | null;
  itemCount: number;
}

export interface FanslyVaultMedia {
  id: string;
  mediaId: string;
  mediaType: number;
  filename: string;
  kind?: FanslyMediaKind;
  previewUrl: string | null;
  previewLocked?: boolean;
  fullUrl?: string | null;
  fullLocked?: boolean;
  playlistUrl?: string | null;
  playlistLocked?: boolean;
  duration?: number | null;
}

export interface FanslySubscriptionTier {
  id: string;
  name: string;
}

export interface FanslyMediaPermissions {
  requirePurchase: boolean;
  price?: number;
  requireSubscription: boolean;
  subscriptionTierId?: string | null;
  requireFollow: boolean;
}

export interface FanslyFeedMedia {
  mediaId: string;
  kind: FanslyMediaKind;
  previewUrl: string | null;
  previewLocked?: boolean;
  fullUrl: string | null;
  fullLocked?: boolean;
  playlistUrl: string | null;
  playlistLocked?: boolean;
  duration?: number | null;
  price: number | null;
}

export interface FanslyFeedPost {
  id: string;
  content: string;
  createdAt: number | null;
  accessLabel: string | null;
  media: FanslyFeedMedia | null;
}

export interface FanslyNotification {
  id: string;
  accountId: string;
  type: number;
  correlationId: string | null;
  correlationGroupId: string | null;
  createdAt: number;
  acknowledgedAt: number | null;
  metadata: string | null;
}

export interface FanslyAccount {
  id: string;
  username?: string | null;
  displayName?: string | null;
}

export interface FanslyTip {
  id: string;
  senderId: string;
  amount: number;
  message?: string | null;
  createdAt?: number;
}

export interface FanslyNotificationFilter {
  id: string;
  label: string;
  types: string;
}

export interface FanslyNotificationsResponse {
  filters: FanslyNotificationFilter[];
  notifications: FanslyNotification[];
  accounts?: FanslyAccount[];
  messages?: FanslyMessage[];
  tips?: FanslyTip[];
}

export async function listFanslyChats(
  creatorId: string,
  options: {
    flags?: 0 | 2 | 4 | 32;
    sortOrder?: 1 | 2 | 3;
    search?: string;
    subscriptionTierId?: string;
    listIds?: string;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ chats: FanslyChat[]; providerUserId: string }> {
  const params = new URLSearchParams();
  if (options.flags) params.set('flags', String(options.flags));
  if (options.sortOrder) params.set('sortOrder', String(options.sortOrder));
  if (options.search) params.set('search', options.search);
  if (options.subscriptionTierId) params.set('subscriptionTierId', options.subscriptionTierId);
  if (options.listIds) params.set('listIds', options.listIds);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/fansly/chats${query ? `?${query}` : ''}`
  );
}

export async function listFanslyLists(
  creatorId: string
): Promise<{ lists: FanslyFanList[] }> {
  return request(`/api/creators/${creatorId}/fansly/lists`);
}

export async function getFanslyFanLists(
  creatorId: string,
  fanId: string
): Promise<{ lists: FanslyFanList[] }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/lists`
  );
}

export async function addFanslyFanToList(
  creatorId: string,
  fanId: string,
  listId: string
): Promise<{ lists: FanslyFanList[] }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/lists`,
    {
      method: 'POST',
      body: JSON.stringify({ listId }),
    }
  );
}

export async function removeFanslyFanFromList(
  creatorId: string,
  fanId: string,
  listId: string
): Promise<{ lists: FanslyFanList[] }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/lists/${encodeURIComponent(listId)}`,
    { method: 'DELETE' }
  );
}

export async function listFanslyMessages(
  creatorId: string,
  groupId: string,
  options?: { lastUnreadMessageId?: string | null; before?: string | null }
): Promise<{ messages: FanslyMessage[]; providerUserId: string }> {
  const params = new URLSearchParams();
  const lastUnreadMessageId = options?.lastUnreadMessageId;
  const before = options?.before;
  if (lastUnreadMessageId && /^\d+$/.test(lastUnreadMessageId)) {
    params.set('lastUnreadMessageId', lastUnreadMessageId);
  }
  if (before && /^\d+$/.test(before)) params.set('before', before);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/fansly/chats/${encodeURIComponent(groupId)}/messages${query ? `?${query}` : ''}`
  );
}

export interface FanslyThreadMedia {
  mediaId: string;
  kind: FanslyMediaKind;
  previewUrl: string | null;
  previewLocked?: boolean;
  fullUrl?: string | null;
  fullLocked?: boolean;
  playlistUrl?: string | null;
  playlistLocked?: boolean;
  duration?: number | null;
  price?: number | null;
  purchased?: boolean;
  access?: boolean;
}

export async function listFanslyThreadGallery(
  creatorId: string,
  groupId: string,
  options: { accountId: string; offset?: number }
): Promise<{ items: FanslyThreadMedia[]; hasMore: boolean }> {
  const params = new URLSearchParams({ accountId: options.accountId });
  if (options.offset && options.offset > 0) params.set('offset', String(options.offset));
  return request(
    `/api/creators/${creatorId}/fansly/chats/${encodeURIComponent(groupId)}/gallery?${params.toString()}`
  );
}

export async function sendFanslyMessage(
  creatorId: string,
  groupId: string,
  content: string,
  options?: {
    media?: { mediaId: string; mediaType: number }[];
    permissions?: FanslyMediaPermissions;
    lockedText?: {
      content: string;
      permissionSets: FanslyMediaPermissions[];
    };
  }
): Promise<{ message: FanslyMessage }> {
  const media = options?.media?.filter((item) => item.mediaId) || [];
  const lockedText = options?.lockedText?.content.trim()
    ? {
        content: options.lockedText.content.trim(),
        permissionSets: options.lockedText.permissionSets,
      }
    : null;
  return request(
    `/api/creators/${creatorId}/fansly/chats/${encodeURIComponent(groupId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        content: lockedText ? '' : content,
        ...(lockedText ? { lockedText } : {}),
        ...(media.length && !lockedText
          ? { media, permissions: options?.permissions }
          : {}),
      }),
    }
  );
}

export interface FanslyFanPurchase {
  id: string;
  type: number;
  grossMills: number;
  netMills: number;
  status: number;
  createdAt: number | null;
}

export interface FanslyFanProfile {
  fanId: string;
  username: string | null;
  displayName: string | null;
  nickname: string;
  noteId: string | null;
  lifetimeGrossMills: number;
  purchases: FanslyFanPurchase[];
  hasMorePurchases: boolean;
  notes: string;
}

export async function getFanslyGroup(
  creatorId: string,
  groupId: string
): Promise<{ group: { users?: { userId?: string }[] }; providerUserId: string }> {
  return request(
    `/api/creators/${creatorId}/fansly/chats/${encodeURIComponent(groupId)}`
  );
}

export async function getFanslyFan(
  creatorId: string,
  fanId: string
): Promise<FanslyFanProfile> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}`
  );
}

export async function listFanslyPurchasedMedia(
  creatorId: string,
  fanId: string
): Promise<{ mediaIds: string[] }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/purchased-media`
  );
}

export async function saveFanslyNickname(
  creatorId: string,
  fanId: string,
  input: { nickname: string; noteId?: string | null }
): Promise<{ nickname: string; noteId: string | null }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/nickname`,
    {
      method: 'PUT',
      body: JSON.stringify({
        nickname: input.nickname,
        noteId: input.noteId || null,
      }),
    }
  );
}

export async function saveFanslyFanNotes(
  creatorId: string,
  fanId: string,
  notes: string
): Promise<{ notes: string }> {
  return request(
    `/api/creators/${creatorId}/fansly/fans/${encodeURIComponent(fanId)}/notes`,
    {
      method: 'PUT',
      body: JSON.stringify({ notes }),
    }
  );
}

export async function deleteFanslyMessage(
  creatorId: string,
  groupId: string,
  messageId: string
): Promise<{ message: FanslyMessage | null }> {
  return request(
    `/api/creators/${creatorId}/fansly/chats/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}/delete`,
    { method: 'POST' }
  );
}

export async function listFanslyVaultAlbums(
  creatorId: string
): Promise<{ albums: FanslyVaultAlbum[] }> {
  return request(`/api/creators/${creatorId}/fansly/vault/albums`);
}

export async function listFanslyVaultMedia(
  creatorId: string,
  albumId: string,
  options: { before?: string | null } = {}
): Promise<{ media: FanslyVaultMedia[]; hasMore?: boolean }> {
  const params = new URLSearchParams({ albumId });
  if (options.before && /^\d+$/.test(options.before)) params.set('before', options.before);
  return request(`/api/creators/${creatorId}/fansly/vault/media?${params.toString()}`);
}

export function fanslyMediaUrl(creatorId: string, mediaId: string, url: string): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    mediaId,
    url,
  });
  return `${API_URL}/api/creators/${creatorId}/fansly/media?${params.toString()}`;
}

export function fanslyVaultPreviewSrc(
  creatorId: string,
  item: Pick<FanslyVaultMedia, 'mediaId' | 'previewUrl' | 'previewLocked'>
): string | null {
  if (item.previewLocked && item.previewUrl && item.mediaId) {
    return fanslyMediaUrl(creatorId, item.mediaId, item.previewUrl);
  }
  return item.previewUrl;
}

export function fanslyOpenSrc(
  creatorId: string,
  item: {
    mediaId: string;
    kind?: FanslyMediaKind;
    mediaType?: number;
    previewUrl?: string | null;
    previewLocked?: boolean;
    fullUrl?: string | null;
    fullLocked?: boolean;
    playlistUrl?: string | null;
    playlistLocked?: boolean;
  }
): { url: string; kind: 'picture' | 'video'; poster: string | null; fallbackUrl?: string | null } | null {
  const poster = fanslyVaultPreviewSrc(creatorId, {
    mediaId: item.mediaId,
    previewUrl: item.previewUrl ?? null,
    previewLocked: item.previewLocked,
  });
  const video = item.kind === 'video' || item.mediaType === 2;
  if (video && item.playlistUrl && item.mediaId) {
    return {
      url: fanslyMediaUrl(creatorId, item.mediaId, item.playlistUrl),
      kind: 'video',
      poster,
    };
  }
  if (item.fullUrl && item.mediaId) {
    return {
      url: item.fullLocked ? fanslyMediaUrl(creatorId, item.mediaId, item.fullUrl) : item.fullUrl,
      kind: 'picture',
      poster,
    };
  }
  if (!video && poster) return { url: poster, kind: 'picture', poster };
  return null;
}

export async function listFanslySubscriptionTiers(
  creatorId: string
): Promise<{ tiers: FanslySubscriptionTier[] }> {
  return request(`/api/creators/${creatorId}/fansly/subscription-tiers`);
}

export async function listFanslyFeedPosts(
  creatorId: string,
  options: { before?: string } = {}
): Promise<{
  posts: FanslyFeedPost[];
  before: string | null;
  hasMore: boolean;
  wallId: string;
  providerUserId: string;
}> {
  const params = new URLSearchParams();
  if (options.before) params.set('before', options.before);
  const query = params.toString();
  return request(`/api/creators/${creatorId}/fansly/feed${query ? `?${query}` : ''}`);
}

export async function createFanslyFeedPost(
  creatorId: string,
  payload: {
    content?: string;
    mediaId: string;
    permissions: FanslyMediaPermissions;
  }
): Promise<{ post: FanslyFeedPost; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/fansly/feed`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteFanslyFeedPost(
  creatorId: string,
  postId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/fansly/feed/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  );
}

export interface FanslyMassMessageMedia {
  mediaId: string;
  kind: FanslyMediaKind;
  previewUrl: string | null;
  previewLocked?: boolean;
  fullUrl: string | null;
  fullLocked?: boolean;
  playlistUrl: string | null;
  playlistLocked?: boolean;
  duration?: number | null;
  price: number | null;
}

export interface FanslyMassMessage {
  id: string;
  content: string;
  createdAt: number | null;
  deletedAt: number | null;
  stats: { total: number; delivered: number; read: number };
  media: FanslyMassMessageMedia[];
}

export interface FanslyMassMessageAudience {
  followers?: boolean;
  subscribers?: boolean;
  expiredSubscribers?: boolean;
  excludeCreators?: boolean;
  excludeOffline?: boolean;
  includeListIds?: string[];
  excludeListIds?: string[];
}

export type FanslyMassMessageTab = 'sent' | 'deleted';

export async function listFanslyMassMessages(
  creatorId: string,
  options: { tab?: FanslyMassMessageTab; before?: string } = {}
): Promise<{
  messages: FanslyMassMessage[];
  before: string | null;
  hasMore: boolean;
  providerUserId: string;
}> {
  const params = new URLSearchParams();
  if (options.tab) params.set('tab', options.tab);
  if (options.before) params.set('before', options.before);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/fansly/mass-messages${query ? `?${query}` : ''}`
  );
}

export async function sendFanslyMassMessage(
  creatorId: string,
  payload: {
    content?: string;
    mediaIds?: string[];
    audience: FanslyMassMessageAudience;
  }
): Promise<{ ok: boolean; groupId: string; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/fansly/mass-messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadFanslyMassMessage(
  creatorId: string,
  formData: FormData
): Promise<{ ok: boolean; groupId: string; providerUserId: string }> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(
    `${API_URL}/api/creators/${creatorId}/fansly/mass-messages/uploads`,
    {
      method: 'POST',
      headers,
      body: formData,
    }
  );
  const data = await response.json().catch(() => ({}));
  if (isDomxAuthFailure(response.status, (data as { error?: string }).error) && token) {
    clearToken();
    window.dispatchEvent(new CustomEvent('domx:session-expired'));
  }
  if (!response.ok) {
    throw new ApiError((data as { error?: string }).error || 'Upload failed', {
      status: response.status,
    });
  }
  return data as { ok: boolean; groupId: string; providerUserId: string };
}

export async function deleteFanslyMassMessage(
  creatorId: string,
  messageId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/fansly/mass-messages/${encodeURIComponent(messageId)}`,
    { method: 'DELETE' }
  );
}

export async function uploadFanslyFeedMedia(
  creatorId: string,
  formData: FormData
): Promise<{ post: FanslyFeedPost; providerUserId: string }> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${API_URL}/api/creators/${creatorId}/fansly/feed/uploads`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (isDomxAuthFailure(response.status, (data as { error?: string }).error) && token) {
    clearToken();
    window.dispatchEvent(new CustomEvent('domx:session-expired'));
  }
  if (!response.ok) {
    throw new ApiError((data as { error?: string }).error || 'Upload failed', {
      status: response.status,
    });
  }
  return data as { post: FanslyFeedPost; providerUserId: string };
}

export async function listFanslyNotifications(
  creatorId: string,
  options: { before?: string; type?: string } = {}
): Promise<FanslyNotificationsResponse> {
  const params = new URLSearchParams();
  if (options.before) params.set('before', options.before);
  if (options.type) params.set('type', options.type);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/fansly/notifications${query ? `?${query}` : ''}`
  );
}

export async function ackFanslyNotifications(
  creatorId: string,
  input: { beforeAnd: string; type?: string }
): Promise<{ ok: true }> {
  return request(`/api/creators/${creatorId}/fansly/notifications/ack`, {
    method: 'POST',
    body: JSON.stringify({
      beforeAnd: input.beforeAnd,
      type: input.type ?? '',
    }),
  });
}

export async function getFanslyUnread(
  creatorId: string
): Promise<{ messages: number; notifications: number }> {
  return request(`/api/creators/${creatorId}/fansly/unread`);
}

export async function openFanslyChat(
  creatorId: string,
  fanAccountId: string
): Promise<{ groupId: string; partnerAccountId: string; partnerUsername: string }> {
  return request(`/api/creators/${creatorId}/fansly/chats/open`, {
    method: 'POST',
    body: JSON.stringify({ fanAccountId }),
  });
}

export async function reconnectFourBasedAccount(
  creatorId: string,
  input: { email: string; password: string; proxyUrl?: string }
): Promise<{ creator: Creator }> {
  return request(`/api/creators/${creatorId}/4based/reconnect`, {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      ...(input.proxyUrl ? { proxyUrl: input.proxyUrl } : {}),
    }),
  });
}

export async function reconnectFourBasedAccountSaved(
  creatorId: string
): Promise<{ creator: Creator }> {
  return request(`/api/creators/${creatorId}/4based/reconnect-saved`, {
    method: 'POST',
  });
}

export type FourBasedChatFilter =
  | 'online'
  | 'unread'
  | 'read'
  | 'follower'
  | 'subscribers';

export interface FourBasedUserList {
  _id: string;
  name?: string;
  position?: number;
  user_id?: string;
  [key: string]: unknown;
}

export interface FourBasedPivot {
  _id?: string;
  alias?: string;
  note?: string;
  action_user_id?: string;
  chat_id?: string;
  [key: string]: unknown;
}

export async function listFourBasedChats(
  creatorId: string,
  options: {
    limit?: number;
    offset?: number;
    filter?: FourBasedChatFilter | null;
    listId?: string | null;
    search?: string | null;
  } = {}
): Promise<{ chats: FourBasedChat[]; providerUserId: string }> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  if (options.filter) params.set('filter', options.filter);
  if (options.listId) params.set('listId', options.listId);
  if (options.search && options.search.trim().length >= 3) {
    params.set('search', options.search.trim());
  }
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/chats${query ? `?${query}` : ''}`
  );
}

export async function pinFourBasedChat(
  creatorId: string,
  chatId: string,
  isPinned: boolean
): Promise<{ ok: boolean; isPinned: boolean }> {
  return request(
    `/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}/pin`,
    {
      method: 'POST',
      body: JSON.stringify({ isPinned }),
    }
  );
}

export async function listFourBasedUserLists(
  creatorId: string,
  options: { limit?: number; offset?: number } = {}
): Promise<{ lists: FourBasedUserList[] }> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/user-lists${query ? `?${query}` : ''}`
  );
}

export async function getFourBasedFanLists(
  creatorId: string,
  fanId: string
): Promise<{ userId: string; userListIds: string[] }> {
  return request(
    `/api/creators/${creatorId}/4based/user-lists/contains/${encodeURIComponent(fanId)}`
  );
}

export async function addFourBasedFanToList(
  creatorId: string,
  listId: string,
  fanId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/4based/user-lists/${encodeURIComponent(listId)}/add`,
    {
      method: 'POST',
      body: JSON.stringify({ fanId }),
    }
  );
}

export async function removeFourBasedFanFromList(
  creatorId: string,
  listId: string,
  fanId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/4based/user-lists/${encodeURIComponent(listId)}/remove`,
    {
      method: 'POST',
      body: JSON.stringify({ fanId }),
    }
  );
}

export async function getFourBasedPivot(
  creatorId: string,
  fanId: string
): Promise<{ pivot: FourBasedPivot | null; alias: string; note: string }> {
  return request(
    `/api/creators/${creatorId}/4based/pivot/${encodeURIComponent(fanId)}`
  );
}

export async function updateFourBasedPivot(
  creatorId: string,
  fanId: string,
  patch: { alias?: string; note?: string }
): Promise<{ pivot: FourBasedPivot | null; alias: string; note: string }> {
  return request(
    `/api/creators/${creatorId}/4based/pivot/${encodeURIComponent(fanId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
}

export async function deleteFourBasedPivotField(
  creatorId: string,
  fanId: string,
  field: 'alias' | 'note'
): Promise<{ ok: boolean; pivot: FourBasedPivot | null; alias: string; note: string }> {
  return request(
    `/api/creators/${creatorId}/4based/pivot/${encodeURIComponent(fanId)}/${field}`,
    { method: 'DELETE' }
  );
}

/** Alias for the shared fan-stats endpoint (4based + maloum). */
export async function getFourBasedFanStats(filters: {
  creatorId: string;
  chatId?: string;
  fanId?: string;
}): Promise<MaloumFanStats> {
  return getMaloumFanStats(filters);
}

export async function getFourBasedChat(
  creatorId: string,
  chatId: string
): Promise<{ chat: FourBasedChat; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}`);
}

export async function getFourBasedChatByUser(
  creatorId: string,
  fanId: string
): Promise<{ chat: FourBasedChat; providerUserId: string }> {
  return request(
    `/api/creators/${creatorId}/4based/chats/user/${encodeURIComponent(fanId)}`
  );
}

export async function getFourBasedMessages(
  creatorId: string,
  chatId: string,
  options: { limit?: number; offset?: number } = {}
): Promise<{ messages: FourBasedMessage[]; providerUserId: string }> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}/messages${
      query ? `?${query}` : ''
    }`
  );
}

export async function sendFourBasedMessage(
  creatorId: string,
  chatId: string,
  payload: {
    message: string;
    fileStackId?: string | null;
    localId?: string;
    fanId?: string | null;
    fanUsername?: string | null;
    englishText?: string | null;
  }
): Promise<{ message: FourBasedMessage; localId: string }> {
  return request(
    `/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteFourBasedMessage(
  creatorId: string,
  chatId: string,
  messageId: string,
  options: {
    originalText?: string;
    messageSentAt?: string | null;
    mediaIds?: string[];
  } = {}
): Promise<{
  ok: boolean;
  message?: FourBasedMessage;
  unsend?: MessageUnsendRecord & { platformMessageId: string };
}> {
  return request(
    `/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({
        originalText: options.originalText || '',
        messageSentAt: options.messageSentAt || null,
        mediaIds: options.mediaIds || [],
      }),
    }
  );
}

export async function sendFourBasedPpv(
  creatorId: string,
  chatId: string,
  payload: {
    message: string;
    vaultId?: string;
    vaultGuid?: string;
    vaults?: Array<{
      id: string;
      guid?: string;
      position?: number;
      is_teaser?: boolean;
    }>;
    priceCoins: number;
    localId?: string;
    fanId?: string | null;
    fanUsername?: string | null;
    englishText?: string | null;
  }
): Promise<{
  message: FourBasedMessage;
  fileStack: FourBasedFileStack;
  localId: string;
}> {
  return request(
    `/api/creators/${creatorId}/4based/chats/${encodeURIComponent(chatId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function listFourBasedVault(
  creatorId: string,
  fanId?: string | null,
  options: {
    limit?: number;
    offset?: number;
    folder?: string;
    fileType?: 'image' | 'video';
    sold?: boolean;
    sent?: boolean;
    lastPublished?: boolean;
  } = {}
): Promise<{ items: FourBasedVaultItem[]; providerUserId: string }> {
  const params = new URLSearchParams();
  if (fanId) params.set('fanId', fanId);
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  if (options.folder) params.set('folder', options.folder);
  if (options.fileType) params.set('fileType', options.fileType);
  if (options.sold != null) params.set('sold', options.sold ? 'true' : 'false');
  if (options.sent != null) params.set('sent', options.sent ? 'true' : 'false');
  if (options.lastPublished != null) {
    params.set('lastPublished', options.lastPublished ? 'true' : 'false');
  }
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/vault${query ? `?${query}` : ''}`
  );
}

export type VaultNotePlatform = 'maloum' | '4based' | 'telegram';

export interface VaultMediaNote {
  mediaKey: string;
  note: string;
  updatedAt: string | null;
}

export async function listVaultMediaNotes(
  creatorId: string,
  platform: VaultNotePlatform,
  keys: string[]
): Promise<{ notes: Record<string, string> }> {
  const unique = [...new Set(keys.map((k) => k.trim()).filter(Boolean))].slice(0, 200);
  if (unique.length === 0) return { notes: {} };
  const params = new URLSearchParams();
  params.set('platform', platform);
  params.set('keys', unique.join(','));
  return request(`/api/creators/${creatorId}/vault-notes?${params.toString()}`);
}

export async function getVaultMediaNote(
  creatorId: string,
  platform: VaultNotePlatform,
  mediaKey: string
): Promise<VaultMediaNote> {
  return request(
    `/api/creators/${creatorId}/vault-notes/${platform}/${encodeURIComponent(mediaKey)}`
  );
}

export async function upsertVaultMediaNote(
  creatorId: string,
  platform: VaultNotePlatform,
  mediaKey: string,
  note: string
): Promise<VaultMediaNote> {
  return request(
    `/api/creators/${creatorId}/vault-notes/${platform}/${encodeURIComponent(mediaKey)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ note }),
    }
  );
}

export type ScriptPlatform = 'maloum' | '4based' | 'telegram';

export interface CreatorScriptMediaItem {
  mediaKey: string;
  type?: string;
  previewUrl?: string;
  width?: number;
  height?: number;
  guid?: string;
}

export interface CreatorScriptFolder {
  id: string;
  creatorId: string;
  platform: ScriptPlatform;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorScript {
  id: string;
  creatorId: string;
  platform: ScriptPlatform;
  folderId: string | null;
  title: string;
  shortcutCode: string | null;
  messageText: string;
  price: number;
  media: CreatorScriptMediaItem[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  sentToFan?: boolean;
}

export interface CreatorScriptsListResponse {
  folders: CreatorScriptFolder[];
  scripts: CreatorScript[];
}

export async function listCreatorScripts(
  creatorId: string,
  platform: ScriptPlatform,
  fanId?: string | null
): Promise<CreatorScriptsListResponse> {
  const params = new URLSearchParams();
  params.set('platform', platform);
  if (fanId?.trim()) params.set('fanId', fanId.trim());
  return request(`/api/creators/${creatorId}/scripts?${params.toString()}`);
}

export async function createScriptFolder(
  creatorId: string,
  body: { platform: ScriptPlatform; name: string; sortOrder?: number }
): Promise<CreatorScriptFolder> {
  return request(`/api/creators/${creatorId}/script-folders`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateScriptFolder(
  creatorId: string,
  folderId: string,
  body: { name?: string; sortOrder?: number }
): Promise<CreatorScriptFolder> {
  return request(`/api/creators/${creatorId}/script-folders/${folderId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function deleteScriptFolder(
  creatorId: string,
  folderId: string
): Promise<{ ok: boolean; id: string }> {
  return request(`/api/creators/${creatorId}/script-folders/${folderId}`, {
    method: 'DELETE',
  });
}

export interface CreatorScriptInput {
  platform: ScriptPlatform;
  title: string;
  shortcutCode?: string | null;
  messageText?: string;
  price?: number;
  media?: CreatorScriptMediaItem[];
  folderId?: string | null;
  sortOrder?: number;
}

export async function createCreatorScript(
  creatorId: string,
  body: CreatorScriptInput
): Promise<CreatorScript> {
  return request(`/api/creators/${creatorId}/scripts`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateCreatorScript(
  creatorId: string,
  scriptId: string,
  body: Partial<Omit<CreatorScriptInput, 'platform'>>
): Promise<CreatorScript> {
  return request(`/api/creators/${creatorId}/scripts/${scriptId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function deleteCreatorScript(
  creatorId: string,
  scriptId: string
): Promise<{ ok: boolean; id: string }> {
  return request(`/api/creators/${creatorId}/scripts/${scriptId}`, {
    method: 'DELETE',
  });
}

export async function markScriptSent(
  creatorId: string,
  scriptId: string,
  body: { fanId: string; chatId?: string | null }
): Promise<{
  id: string;
  scriptId: string;
  fanId: string;
  chatId: string | null;
  sentAt: string;
}> {
  return request(`/api/creators/${creatorId}/scripts/${scriptId}/sent`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export interface FourBasedMassMessageFileStack {
  _id?: string;
  type?: string;
  fileStackType?: string;
  preview?: Record<string, string>;
  source?: string[] | string;
  duration?: number;
  width?: number;
  height?: number;
  price?: number;
  vault_file_stack_id?: string;
  [key: string]: unknown;
}

export interface FourBasedMassMessage {
  _id: string;
  id?: string;
  user_id?: string;
  message?: string;
  status?: string;
  target_group?: string;
  filter?: string[];
  include_user_list?: string[];
  exclude_user_list?: string[];
  exclude_filter?: string[];
  user_list_id?: string | null;
  file_stack_id?: string | null;
  to_be_posted_at?: string | null;
  recipient_count?: number;
  viewed_count?: number;
  processing_finished_at?: string | null;
  created_at?: string;
  updated_at?: string;
  message_data?: {
    message?: string;
    type?: string;
    sender_status?: string;
    file_stack_id?: string;
    [key: string]: unknown;
  };
  file_stack?: FourBasedMassMessageFileStack | null;
  [key: string]: unknown;
}

export type FourBasedMassMessageTab = 'sent' | 'unsent';

export async function listFourBasedMassMessages(
  creatorId: string,
  options: {
    tab?: FourBasedMassMessageTab;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ messages: FourBasedMassMessage[]; providerUserId: string }> {
  const params = new URLSearchParams();
  if (options.tab) params.set('tab', options.tab);
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/mass-messages${query ? `?${query}` : ''}`
  );
}

export async function deleteFourBasedMassMessage(
  creatorId: string,
  massMessageId: string
): Promise<{ ok: boolean; id: string }> {
  return request(
    `/api/creators/${creatorId}/4based/mass-messages/${encodeURIComponent(massMessageId)}`,
    { method: 'DELETE' }
  );
}

export interface MassMessageLock {
  id: string;
  creatorId: string;
  platform: 'maloum' | '4based' | 'telegram';
  platformMessageId: string;
  bodyText: string;
  mediaIds: string[];
  lockedByUserId: string | null;
  createdAt: string;
  telegramMessageIds?: string[];
}

export async function listMassMessageLocks(
  creatorId: string,
  platform?: 'maloum' | '4based' | 'telegram'
): Promise<{ locks: MassMessageLock[] }> {
  const params = new URLSearchParams();
  if (platform) params.set('platform', platform);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/mass-message-locks${query ? `?${query}` : ''}`
  );
}

export async function lockMassMessage(
  creatorId: string,
  payload: {
    platform: 'maloum' | '4based' | 'telegram';
    platformMessageId: string;
    bodyText?: string;
    mediaIds?: string[];
  }
): Promise<{ lock: MassMessageLock }> {
  return request(`/api/creators/${creatorId}/mass-message-locks`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function unlockMassMessage(
  creatorId: string,
  payload: {
    platform: 'maloum' | '4based' | 'telegram';
    platformMessageId: string;
  }
): Promise<{ ok: boolean }> {
  return request(`/api/creators/${creatorId}/mass-message-locks`, {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

export async function countFourBasedMassMessageReceivers(
  creatorId: string,
  payload: {
    includeUserList?: string[];
    excludeUserList?: string[];
    excludeFilter?: string[];
    filter?: string[];
  } = {}
): Promise<{ count: number }> {
  return request(`/api/creators/${creatorId}/4based/mass-messages/receivers/count`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function sendFourBasedMassMessage(
  creatorId: string,
  payload: {
    message?: string;
    text?: string;
    includeUserList?: string[];
    excludeUserList?: string[];
    excludeFilter?: string[];
    filter?: string[];
    vaults?: Array<{
      id: string;
      guid?: string;
      position?: number;
      is_teaser?: boolean;
    }>;
    vaultId?: string;
    vaultGuid?: string;
    priceCoins?: number;
    price?: number;
    fileStackId?: string;
  }
): Promise<{ message: FourBasedMassMessage; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/4based/mass-messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getFourBasedProfile(
  creatorId: string
): Promise<{ profile: FourBasedUserProfile; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/4based/profile`);
}

export async function listFourBasedFeedPosts(
  creatorId: string,
  options: { offset?: number; limit?: number } = {}
): Promise<{
  posts: FourBasedFeedPost[];
  hasMore: boolean;
  offset: number;
  limit: number;
  providerUserId: string;
}> {
  const params = new URLSearchParams();
  if (options.offset != null) params.set('offset', String(options.offset));
  if (options.limit != null) params.set('limit', String(options.limit));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/feed${query ? `?${query}` : ''}`
  );
}

export async function createFourBasedFeedPost(
  creatorId: string,
  payload: {
    vaultId: string;
    vaultGuid?: string;
    description?: string;
  }
): Promise<{ post: FourBasedFeedPost; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/4based/feed`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteFourBasedFeedPost(
  creatorId: string,
  postId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/4based/feed/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  );
}

export async function uploadFourBasedFeedPhoto(
  creatorId: string,
  formData: FormData
): Promise<{
  post: FourBasedFeedPost;
  width: number;
  height: number;
  providerUserId: string;
}> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(
    `${API_URL}/api/creators/${creatorId}/4based/feed/uploads/photo`,
    {
      method: 'POST',
      headers,
      body: formData,
    }
  );
  const data = await response.json().catch(() => ({}));
  if (isDomxAuthFailure(response.status, (data as { error?: string }).error) && token) {
    clearToken();
    window.dispatchEvent(new CustomEvent('domx:session-expired'));
  }
  if (!response.ok) {
    throw new ApiError((data as { error?: string }).error || 'Upload failed', {
      status: response.status,
    });
  }
  return data as {
    post: FourBasedFeedPost;
    width: number;
    height: number;
    providerUserId: string;
  };
}

export async function getFourBasedUser(
  creatorId: string,
  userId: string
): Promise<{ user: FourBasedUserProfile; providerUserId: string }> {
  return request(`/api/creators/${creatorId}/4based/users/${encodeURIComponent(userId)}`);
}

export async function getFourBasedCoinPackages(
  creatorId: string
): Promise<{ packages: FourBasedCoinPackage[] }> {
  return request(`/api/creators/${creatorId}/4based/coin-packages`);
}

export async function getFourBasedUnread(
  creatorId: string
): Promise<{ unread: unknown }> {
  return request(`/api/creators/${creatorId}/4based/unread`);
}

export async function getFourBasedBadges(
  creatorId: string
): Promise<{ messages: number; notifications: number }> {
  return request(`/api/creators/${creatorId}/4based/badges`);
}

export interface TelegramFan {
  telegramUserId: string;
  kind?: 'dm' | 'group' | 'channel';
  displayName: string;
  nickname?: string;
  notes?: string;
  username?: string | null;
  hasUsername?: boolean;
  avatarUrl?: string | null;
  countryCode?: string | null;
  countryName?: string | null;
}

export interface TelegramGroupMember {
  telegramUserId: string;
  displayName: string;
  username?: string | null;
  hasUsername?: boolean;
  isBot?: boolean;
  isSelf?: boolean;
  status?: 'creator' | 'admin' | 'member';
  title?: string | null;
  avatarUrl?: string | null;
}

export interface TelegramMessageReaction {
  emoji: string;
  count: number;
  chosen?: boolean;
}

export interface TelegramReplyTo {
  messageId: string | null;
  origin: 'same_chat' | 'other_chat' | 'private';
  isQuote: boolean;
  quoteText: string;
  senderId?: string | null;
  senderName?: string | null;
  kind?: string | null;
  placeholder?: string | null;
}

export interface TelegramMessage {
  id: string;
  peerId: string;
  isOutgoing: boolean;
  date: string | null;
  text: string;
  kind: string;
  placeholder: string | null;
  hasMedia?: boolean;
  duration?: number | null;
  fileName?: string | null;
  stickerSource?: 'static' | 'animated' | 'video' | null;
  stickerEmoji?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  senderUsername?: string | null;
  senderAvatarUrl?: string | null;
  deleted?: boolean;
  selfDestruct?: boolean;
  selfDestructExpired?: boolean;
  ttlSeconds?: number | null;
  signature?: string | null;
  reactions?: TelegramMessageReaction[];
  replyTo?: TelegramReplyTo | null;
}

export interface TelegramVaultFolder {
  id: string;
  name: string;
  sortOrder: number;
  coverItemId?: string | null;
  coverKind?: 'photo' | 'video' | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface TelegramVaultItem {
  id: string;
  folderId: string | null;
  savedMessageId: string | null;
  fileUniqueId?: string | null;
  kind: 'photo' | 'video' | 'voice';
  fileName?: string | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  uploadedBy?: string | null;
  createdAt?: string | null;
  sent?: boolean;
}

export interface TelegramDialog {
  peerId: string;
  kind?: 'dm' | 'group' | 'channel';
  title?: string;
  unreadCount: number;
  lastMessage: TelegramMessage | null;
  nickname?: string;
  notes?: string;
  displayName: string;
  fan: TelegramFan;
  canPost?: boolean;
}

export interface TelegramChannel {
  peerId: string;
  kind: 'channel';
  title: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  canPost: boolean;
}

export async function startTelegramConnect(input: {
  accountId: string;
  phone: string;
}): Promise<{ status: 'waiting_code' | 'waiting_2fa' }> {
  return request('/api/creators/connect/telegram/start', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function completeTelegramConnect(input: {
  accountId: string;
  code?: string;
  password?: string;
}): Promise<{
  status: 'waiting_code' | 'waiting_2fa' | 'ready';
  accountToken?: string;
  accountId?: string;
  partitionId?: string;
  displayName?: string;
  username?: string | null;
  postLoginUrl?: string;
  avatarUrl?: string | null;
  providerUserId?: string | null;
}> {
  return request('/api/creators/connect/telegram/complete', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function abortTelegramConnect(accountId: string): Promise<{ ok: boolean }> {
  return request('/api/creators/connect/telegram/abort', {
    method: 'POST',
    body: JSON.stringify({ accountId }),
  });
}

export async function startTelegramReconnect(
  creatorId: string,
  phone: string
): Promise<{ status: 'waiting_code' | 'waiting_2fa' }> {
  return request(`/api/creators/${creatorId}/telegram/reconnect/start`, {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export async function completeTelegramReconnect(
  creatorId: string,
  input: { code?: string; password?: string }
): Promise<{
  status: 'waiting_code' | 'waiting_2fa' | 'ready';
  creator?: Creator;
}> {
  return request(`/api/creators/${creatorId}/telegram/reconnect/complete`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getTelegramDialogs(
  creatorId: string
): Promise<{ dialogs: TelegramDialog[] }> {
  return request(`/api/creators/${creatorId}/telegram/dialogs`);
}

export async function listTelegramChannels(
  creatorId: string
): Promise<{ channels: TelegramChannel[] }> {
  return request(`/api/creators/${creatorId}/telegram/channels`);
}

export async function getTelegramMessages(
  creatorId: string,
  peerId: string,
  options: { limit?: number; offsetId?: string; offsetDate?: number } = {}
): Promise<{
  peerId: string;
  kind?: 'dm' | 'group' | 'channel';
  canPost?: boolean;
  fan: TelegramFan;
  messages: TelegramMessage[];
  next: { id: string; date: number } | null;
  hasMore?: boolean;
  readOutboxMaxId?: number;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offsetId) params.set('offsetId', options.offsetId);
  if (options.offsetDate != null) params.set('offsetDate', String(options.offsetDate));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages${
      query ? `?${query}` : ''
    }`
  );
}

export async function searchTelegramMessages(
  creatorId: string,
  peerId: string,
  options: { query: string; offset?: number; limit?: number }
): Promise<{
  peerId: string;
  kind?: 'dm' | 'group' | 'channel';
  messages: TelegramMessage[];
  nextOffset: number | null;
  hasMore: boolean;
}> {
  const params = new URLSearchParams({ q: options.query });
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages/search?${params.toString()}`
  );
}

export async function getTelegramGroupMembers(
  creatorId: string,
  peerId: string
): Promise<{
  peerId: string;
  memberCount: number | null;
  members: TelegramGroupMember[];
}> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/members`
  );
}

export async function sendTelegramMessage(
  creatorId: string,
  peerId: string,
  text: string,
  englishText?: string | null,
  options: { vaultIds?: string[]; replyToMessageId?: string } = {}
): Promise<{
  message: TelegramMessage | null;
  messages?: TelegramMessage[];
  vaultIds?: string[];
}> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        text,
        ...(englishText ? { englishText } : {}),
        ...(options.vaultIds?.length ? { vaultIds: options.vaultIds } : {}),
        ...(options.replyToMessageId ? { replyToMessageId: options.replyToMessageId } : {}),
      }),
    }
  );
}

export async function sendTelegramTyping(
  creatorId: string,
  peerId: string,
  active = true
): Promise<void> {
  await request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/typing`,
    {
      method: 'POST',
      body: JSON.stringify({ active }),
    }
  );
}

export type TelegramStickerSource = 'static' | 'animated' | 'video';

export interface TelegramStickerSet {
  id: string;
  shortName: string;
  title: string;
  count: number;
}

export interface TelegramPackSticker {
  uniqueId: string;
  fileId: string;
  emoji: string;
  sourceType: TelegramStickerSource;
  width?: number;
  height?: number;
}

export async function listTelegramStickerSets(
  creatorId: string
): Promise<{ sets: TelegramStickerSet[] }> {
  return request(`/api/creators/${creatorId}/telegram/stickers/sets`);
}

export async function listTelegramStickerSet(
  creatorId: string,
  shortName: string
): Promise<{
  shortName: string;
  title: string;
  count: number;
  stickers: TelegramPackSticker[];
}> {
  return request(
    `/api/creators/${creatorId}/telegram/stickers/sets/${encodeURIComponent(shortName)}`
  );
}

export async function sendTelegramSticker(
  creatorId: string,
  peerId: string,
  fileId: string,
  options: { replyToMessageId?: string } = {}
): Promise<{ message: TelegramMessage | null }> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/stickers`,
    {
      method: 'POST',
      body: JSON.stringify({
        fileId,
        ...(options.replyToMessageId ? { replyToMessageId: options.replyToMessageId } : {}),
      }),
    }
  );
}

export function telegramStickerMediaUrl(
  creatorId: string,
  uniqueId: string,
  variant: 'thumb' | 'full' = 'thumb'
): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    variant,
  });
  return `${API_URL}/api/creators/${creatorId}/telegram/stickers/${encodeURIComponent(uniqueId)}/media?${params.toString()}`;
}

export interface TelegramGifItem {
  uniqueId: string;
  fileId?: string;
  resultId?: string;
  queryId?: string;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
}

export async function listTelegramSavedGifs(
  creatorId: string
): Promise<{ gifs: TelegramGifItem[] }> {
  return request(`/api/creators/${creatorId}/telegram/gifs`);
}

export async function searchTelegramGifs(
  creatorId: string,
  query: string,
  offset?: string
): Promise<{
  queryId: string;
  nextOffset: string;
  gifs: TelegramGifItem[];
}> {
  const params = new URLSearchParams({ q: query });
  if (offset) params.set('offset', offset);
  return request(`/api/creators/${creatorId}/telegram/gifs/search?${params.toString()}`);
}

export async function sendTelegramGif(
  creatorId: string,
  peerId: string,
  payload: {
    fileId?: string;
    queryId?: string;
    resultId?: string;
    replyToMessageId?: string;
  }
): Promise<{ message: TelegramMessage | null }> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/gifs`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function telegramGifMediaUrl(
  creatorId: string,
  uniqueId: string,
  variant: 'thumb' | 'full' = 'thumb'
): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    variant,
  });
  return `${API_URL}/api/creators/${creatorId}/telegram/gifs/${encodeURIComponent(uniqueId)}/media?${params.toString()}`;
}

export function telegramChatMediaUrl(
  creatorId: string,
  peerId: string,
  messageId: string,
  variant: 'thumb' | 'full' = 'thumb'
): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    variant,
  });
  return `${API_URL}/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages/${encodeURIComponent(messageId)}/media?${params.toString()}`;
}

export function telegramVaultMediaUrl(
  creatorId: string,
  itemId: string,
  variant: 'thumb' | 'full' = 'thumb'
): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    variant,
  });
  return `${API_URL}/api/creators/${creatorId}/telegram/vault/${encodeURIComponent(itemId)}/media?${params.toString()}`;
}

export async function listTelegramVaultFolders(
  creatorId: string
): Promise<{ folders: TelegramVaultFolder[] }> {
  return request(`/api/creators/${creatorId}/telegram/vault/folders`);
}

export async function createTelegramVaultFolder(
  creatorId: string,
  name: string
): Promise<{ folder: TelegramVaultFolder }> {
  return request(`/api/creators/${creatorId}/telegram/vault/folders`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function reorderTelegramVaultFolders(
  creatorId: string,
  ids: string[]
): Promise<{ folders: TelegramVaultFolder[] }> {
  return request(`/api/creators/${creatorId}/telegram/vault/folders/order`, {
    method: 'PUT',
    body: JSON.stringify({ ids }),
  });
}

export async function renameTelegramVaultFolder(
  creatorId: string,
  folderId: string,
  name: string
): Promise<{ folder: TelegramVaultFolder }> {
  return request(
    `/api/creators/${creatorId}/telegram/vault/folders/${encodeURIComponent(folderId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }
  );
}

export async function deleteTelegramVaultFolder(
  creatorId: string,
  folderId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/telegram/vault/folders/${encodeURIComponent(folderId)}`,
    { method: 'DELETE' }
  );
}

export async function listTelegramVault(
  creatorId: string,
  options: {
    folderId?: string | null;
    kind?: 'photo' | 'video' | 'voice';
    fanId?: string | null;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ items: TelegramVaultItem[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (options.folderId) params.set('folderId', options.folderId);
  if (options.kind) params.set('kind', options.kind);
  if (options.fanId) params.set('fanId', options.fanId);
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.offset != null) params.set('offset', String(options.offset));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/telegram/vault${query ? `?${query}` : ''}`
  );
}

export interface TelegramVaultUploadTarget {
  url: string;
  contentType: string;
}

export interface TelegramVaultUploadSession {
  itemId: string;
  kind: TelegramVaultItem['kind'];
  original: TelegramVaultUploadTarget;
  thumb: TelegramVaultUploadTarget | null;
}

export class VaultUploadAbortedError extends Error {
  constructor() {
    super('Upload aborted');
    this.name = 'VaultUploadAbortedError';
  }
}

export function isVaultUploadAborted(err: unknown): boolean {
  return (
    err instanceof VaultUploadAbortedError ||
    (err instanceof DOMException && err.name === 'AbortError')
  );
}

function putPresignedVaultFile(
  url: string,
  body: Blob,
  contentType: string,
  onProgress: (loaded: number) => void,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new VaultUploadAbortedError());
      return;
    }
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => {
      finish(new VaultUploadAbortedError());
      xhr.abort();
    };
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => {
      onProgress(event.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        finish();
        return;
      }
      finish(
        new ApiError(xhr.status ? `Upload failed (${xhr.status})` : 'Upload failed', {
          status: xhr.status || 0,
        })
      );
    };
    xhr.onerror = () => {
      if (signal?.aborted) {
        finish(new VaultUploadAbortedError());
        return;
      }
      finish(
        new ApiError(
          'Upload failed. Check that the Backblaze bucket allows browser uploads.',
          { status: xhr.status || 0 }
        )
      );
    };
    xhr.onabort = () => finish(new VaultUploadAbortedError());
    signal?.addEventListener('abort', onAbort);
    xhr.send(body);
  });
}

export async function uploadTelegramVaultFile(
  creatorId: string,
  input: {
    folderId: string;
    file: File;
    thumb?: Blob | null;
    width?: number | null;
    height?: number | null;
    duration?: number | null;
    signal?: AbortSignal;
    onProgress?: (percent: number) => void;
  }
): Promise<{ item: TelegramVaultItem }> {
  const signal = input.signal;
  if (signal?.aborted) throw new VaultUploadAbortedError();
  let itemId: string | null = null;
  try {
    const session = await request<TelegramVaultUploadSession>(
      `/api/creators/${creatorId}/telegram/vault/upload-session`,
      {
        method: 'POST',
        body: JSON.stringify({
          folderId: input.folderId,
          fileName: input.file.name,
          mimeType: input.file.type || '',
          byteSize: input.file.size,
        }),
        signal,
      }
    );
    itemId = session.itemId;
    if (signal?.aborted) throw new VaultUploadAbortedError();
    const thumb = input.thumb && session.thumb ? input.thumb : null;
    const total = Math.max(input.file.size + (thumb?.size || 0), 1);
    const report = (loaded: number) => {
      input.onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
    };
    await putPresignedVaultFile(
      session.original.url,
      input.file,
      session.original.contentType,
      report,
      signal
    );
    if (thumb && session.thumb) {
      await putPresignedVaultFile(
        session.thumb.url,
        thumb,
        session.thumb.contentType,
        (loaded) => report(input.file.size + loaded),
        signal
      );
    }
    if (signal?.aborted) throw new VaultUploadAbortedError();
    const completed = await request<{ item: TelegramVaultItem }>(
      `/api/creators/${creatorId}/telegram/vault/complete`,
      {
        method: 'POST',
        body: JSON.stringify({
          itemId: session.itemId,
          folderId: input.folderId,
          fileName: input.file.name,
          mimeType: input.file.type || '',
          byteSize: input.file.size,
          width: input.width ?? null,
          height: input.height ?? null,
          duration: input.duration ?? null,
          hasThumb: Boolean(thumb),
        }),
      }
    );
    input.onProgress?.(100);
    return completed;
  } catch (err) {
    if (itemId) {
      void request(`/api/creators/${creatorId}/telegram/vault/upload-abort`, {
        method: 'POST',
        body: JSON.stringify({ itemId }),
      }).catch(() => undefined);
    }
    if (isVaultUploadAborted(err) || signal?.aborted) {
      throw new VaultUploadAbortedError();
    }
    throw err;
  }
}

export async function saveTelegramVaultDuration(
  creatorId: string,
  itemId: string,
  duration: number
): Promise<{ item: TelegramVaultItem }> {
  return request(
    `/api/creators/${creatorId}/telegram/vault/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ duration }),
    }
  );
}

export async function deleteTelegramVaultItem(
  creatorId: string,
  itemId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/telegram/vault/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  );
}

export async function moveTelegramVaultItems(
  creatorId: string,
  itemIds: string[],
  folderId: string
): Promise<{ ok: boolean; moved: number }> {
  return request(`/api/creators/${creatorId}/telegram/vault/move`, {
    method: 'POST',
    body: JSON.stringify({ itemIds, folderId }),
  });
}

export async function deleteTelegramVaultItems(
  creatorId: string,
  itemIds: string[]
): Promise<{ ok: boolean; deleted: number }> {
  return request(`/api/creators/${creatorId}/telegram/vault/bulk-delete`, {
    method: 'POST',
    body: JSON.stringify({ itemIds }),
  });
}

export async function listTelegramVaultSent(
  creatorId: string,
  fanId: string
): Promise<{ itemIds: string[] }> {
  const params = new URLSearchParams({ fanId });
  return request(`/api/creators/${creatorId}/telegram/vault-sent?${params.toString()}`);
}

export async function deleteTelegramMessage(
  creatorId: string,
  peerId: string,
  messageId: string,
  options: {
    originalText?: string;
    messageSentAt?: string | null;
    mediaIds?: string[];
  } = {}
): Promise<{
  ok: boolean;
  unsend?: MessageUnsendRecord & { platformMessageId: string };
}> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({
        originalText: options.originalText || '',
        messageSentAt: options.messageSentAt || null,
      }),
    }
  );
}

export async function setTelegramMessageReaction(
  creatorId: string,
  peerId: string,
  messageId: string,
  emoji: string | null
): Promise<{ message: TelegramMessage }> {
  return request(
    `/api/creators/${creatorId}/telegram/dialogs/${encodeURIComponent(peerId)}/messages/${encodeURIComponent(messageId)}/reaction`,
    {
      method: 'PUT',
      body: JSON.stringify({ emoji }),
    }
  );
}

export async function patchTelegramFan(
  creatorId: string,
  telegramUserId: string,
  input: { nickname?: string; notes?: string }
): Promise<{ fan: TelegramFan }> {
  return request(
    `/api/creators/${creatorId}/telegram/fans/${encodeURIComponent(telegramUserId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
}

export async function resolveTelegramUsername(
  creatorId: string,
  username: string
): Promise<{ peerId: string; fan: TelegramFan }> {
  return request(`/api/creators/${creatorId}/telegram/resolve-username`, {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export async function getTelegramBadges(
  creatorId: string
): Promise<{ messages: number; notifications: number }> {
  return request(`/api/creators/${creatorId}/telegram/badges`);
}

export type ThroneEventType =
  | 'gift_purchased'
  | 'contribution_purchased'
  | 'gift_crowdfunded'
  | string;

export interface ThroneNotification {
  id: string;
  eventId: string;
  eventType: ThroneEventType;
  throneCreatorId: string | null;
  throneCreatorUsername: string | null;
  gifterUsername: string | null;
  message: string | null;
  itemName: string | null;
  itemThumbnailUrl: string | null;
  amount: number | null;
  currency: string | null;
  isSurpriseGift: boolean;
  isRead: boolean;
  claimedByUserId: string | null;
  claimedByUserName: string | null;
  claimedAt: string | null;
  createdAt: string;
}

export async function getThroneNotifications(options: {
  limit?: number;
  before?: string;
} = {}): Promise<{
  notifications: ThroneNotification[];
  next: string | null;
  webhookUrl?: string;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.before) params.set('before', options.before);
  const query = params.toString();
  return request(`/api/throne/notifications${query ? `?${query}` : ''}`);
}

export async function getThroneUnreadCount(): Promise<{
  unreadCount: number;
  webhookUrl?: string;
}> {
  return request('/api/throne/notifications/unread-count');
}

export async function markThroneNotificationsReadAll(): Promise<{ ok: boolean }> {
  return request('/api/throne/notifications/read-all', { method: 'POST' });
}

export async function claimThroneNotification(
  id: string
): Promise<{ notification: ThroneNotification }> {
  return request(`/api/throne/notifications/${encodeURIComponent(id)}/claim`, {
    method: 'POST',
  });
}

export async function transferThroneNotification(
  id: string,
  userId: string
): Promise<{ notification: ThroneNotification }> {
  return request(`/api/throne/notifications/${encodeURIComponent(id)}/transfer`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export interface TelegramList {
  id: string;
  _id?: string;
  creatorId?: string;
  name: string;
  memberCount: number;
  totalMemberCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TelegramListMember {
  telegramUserId: string;
  displayName: string;
  nickname?: string;
  username?: string | null;
}

export async function listTelegramLists(
  creatorId: string
): Promise<{ lists: TelegramList[] }> {
  return request(`/api/creators/${creatorId}/telegram/lists`);
}

export async function createTelegramList(
  creatorId: string,
  name: string
): Promise<{ list: TelegramList }> {
  return request(`/api/creators/${creatorId}/telegram/lists`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function deleteTelegramList(
  creatorId: string,
  listId: string
): Promise<{ ok: boolean; id: string }> {
  return request(
    `/api/creators/${creatorId}/telegram/lists/${encodeURIComponent(listId)}`,
    { method: 'DELETE' }
  );
}

export async function fillTelegramListFromDms(
  creatorId: string,
  listId: string
): Promise<{ list: TelegramList; added: number; totalDms: number }> {
  return request(
    `/api/creators/${creatorId}/telegram/lists/${encodeURIComponent(listId)}/members/from-dms`,
    { method: 'POST' }
  );
}

export async function getTelegramFanLists(
  creatorId: string,
  fanId: string
): Promise<{ lists: TelegramList[] }> {
  return request(
    `/api/creators/${creatorId}/telegram/fans/${encodeURIComponent(fanId)}/lists`
  );
}

export async function setTelegramFanLists(
  creatorId: string,
  fanId: string,
  listIds: string[]
): Promise<{ lists: TelegramList[] }> {
  return request(
    `/api/creators/${creatorId}/telegram/fans/${encodeURIComponent(fanId)}/lists`,
    {
      method: 'PUT',
      body: JSON.stringify({ listIds }),
    }
  );
}

export type TelegramMmCampaignStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'done'
  | 'failed'
  | 'unsending'
  | 'unsent';

export interface TelegramMmProgress {
  status: string;
  kind?: string | null;
  done: number;
  failed: number;
  skipped: number;
  total: number;
  currentPeerId: string | null;
  lastError: string | null;
  campaignId?: string | null;
  startedAt?: number;
}

export interface TelegramMmRecipient {
  id: string;
  campaignId: string;
  peerId: string;
  displayName?: string;
  status: string;
  telegramMessageIds: string[];
  bodyText: string;
  error: string | null;
  sentAt: string | null;
}

export interface TelegramMmCampaign {
  id: string;
  creatorId: string;
  bodyText: string;
  mode?: 'broadcast' | 'bump';
  vaultIds: string[];
  includeListIds: string[];
  excludeListIds: string[];
  status: TelegramMmCampaignStatus;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  unsent: number;
  unsendFailed: number;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress?: TelegramMmProgress;
}

export async function listTelegramMassMessages(
  creatorId: string
): Promise<{ campaigns: TelegramMmCampaign[]; progress: TelegramMmProgress }> {
  return request(`/api/creators/${creatorId}/telegram/mass-messages`);
}

export async function getTelegramMassCampaign(
  creatorId: string,
  campaignId: string
): Promise<{ campaign: TelegramMmCampaign; recipients: TelegramMmRecipient[] }> {
  return request(
    `/api/creators/${creatorId}/telegram/mass-messages/${encodeURIComponent(campaignId)}`
  );
}

export async function countTelegramMassRecipients(
  creatorId: string,
  includeListIds: string[],
  excludeListIds: string[] = []
): Promise<{ count: number }> {
  return request(`/api/creators/${creatorId}/telegram/mass-messages/recipients/count`, {
    method: 'POST',
    body: JSON.stringify({ includeListIds, excludeListIds }),
  });
}

export async function sendTelegramBump(
  creatorId: string,
  input: { includeListIds: string[]; excludeListIds?: string[] }
): Promise<{ campaign: TelegramMmCampaign; progress: TelegramMmProgress }> {
  return request(`/api/creators/${creatorId}/telegram/mass-messages`, {
    method: 'POST',
    body: JSON.stringify({ mode: 'bump', ...input }),
  });
}

export async function deleteTelegramBumpMessage(
  creatorId: string,
  campaignId: string,
  recipientId: string
): Promise<{ campaign: TelegramMmCampaign; recipient: TelegramMmRecipient | null }> {
  return request(
    `/api/creators/${creatorId}/telegram/mass-messages/${encodeURIComponent(campaignId)}/recipients/${encodeURIComponent(recipientId)}/unsend`,
    { method: 'POST' }
  );
}

export async function sendTelegramMassMessage(
  creatorId: string,
  input: {
    text?: string;
    englishText?: string;
    vaultIds?: string[];
    includeListIds: string[];
    excludeListIds?: string[];
  }
): Promise<{ campaign: TelegramMmCampaign; progress: TelegramMmProgress }> {
  return request(`/api/creators/${creatorId}/telegram/mass-messages`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function stopTelegramMassMessage(
  creatorId: string,
  campaignId?: string
): Promise<{ progress: TelegramMmProgress }> {
  const path = campaignId
    ? `/api/creators/${creatorId}/telegram/mass-messages/${encodeURIComponent(campaignId)}/stop`
    : `/api/creators/${creatorId}/telegram/mass-messages/stop`;
  return request(path, { method: 'POST' });
}

export async function unsendTelegramMassCampaign(
  creatorId: string,
  campaignId: string
): Promise<{ campaign: TelegramMmCampaign; progress: TelegramMmProgress }> {
  return request(
    `/api/creators/${creatorId}/telegram/mass-messages/${encodeURIComponent(campaignId)}/unsend`,
    { method: 'POST' }
  );
}

export async function unsendLastTelegramMassMessages(
  creatorId: string,
  cap = 30
): Promise<{ progress: TelegramMmProgress }> {
  return request(`/api/creators/${creatorId}/telegram/mass-messages/unsend-last`, {
    method: 'POST',
    body: JSON.stringify({ cap }),
  });
}

export type TelegramSextingIntensity = 'soft' | 'medium' | 'extreme';
export type TelegramSextingOrgasmRule = 'denied' | 'ruined' | 'full' | 'multiple';
export type TelegramSextingGoal = 'training' | 'punishment' | 'reward' | 'edge-only';

export interface TelegramSextingSessionBlock {
  id: string;
  sessionId: string;
  blockIndex: number;
  creatorId: string;
  speakerName: string;
  creatorName: string;
  creatorAvatarUrl: string | null;
  englishText: string;
  vaultIds: string[];
  status: 'pending' | 'sent';
  sentAt: string | null;
  sentBy: string | null;
  telegramMessageId: string | null;
}

export interface TelegramSextingSession {
  id: string;
  fanName: string;
  slaveName: string;
  groupPeerId: string;
  creatorIds: string[];
  numberOfBlocks: number;
  toys: string;
  intensity: TelegramSextingIntensity;
  orgasmRule: TelegramSextingOrgasmRule;
  themes: string;
  goal: TelegramSextingGoal;
  scenario: string;
  extraInstructions: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  pendingCount: number;
  sentCount: number;
  blocks?: TelegramSextingSessionBlock[];
}

export interface CreateTelegramSextingSessionInput {
  fanName: string;
  slaveName: string;
  groupPeerId: string;
  creatorIds: string[];
  numberOfBlocks?: number;
  toys: string;
  intensity: TelegramSextingIntensity;
  orgasmRule: TelegramSextingOrgasmRule;
  themes: string;
  goal: TelegramSextingGoal;
  scenario?: string;
  extraInstructions?: string;
}

export async function listTelegramSextingSessions(): Promise<{
  sessions: TelegramSextingSession[];
}> {
  return request('/api/telegram-sexting-sessions');
}

export async function getTelegramSextingSession(
  sessionId: string
): Promise<{ session: TelegramSextingSession }> {
  return request(`/api/telegram-sexting-sessions/${sessionId}`);
}

export async function createTelegramSextingSession(
  input: CreateTelegramSextingSessionInput
): Promise<{ session: TelegramSextingSession }> {
  return request('/api/telegram-sexting-sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteTelegramSextingSession(
  sessionId: string
): Promise<{ ok: boolean }> {
  return request(`/api/telegram-sexting-sessions/${sessionId}`, {
    method: 'DELETE',
  });
}

export async function updateTelegramSextingSessionBlock(
  sessionId: string,
  blockId: string,
  input: { englishText?: string; vaultIds?: string[] }
): Promise<{ session: TelegramSextingSession }> {
  return request(
    `/api/telegram-sexting-sessions/${sessionId}/blocks/${blockId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
}

export async function sendTelegramSextingSessionBlock(
  sessionId: string,
  blockId: string,
  input: { text?: string; englishText?: string; vaultIds?: string[] } = {}
): Promise<{
  session: TelegramSextingSession;
  telegramMessageId: string | null;
  telegramMessageIds?: string[];
}> {
  return request(
    `/api/telegram-sexting-sessions/${sessionId}/blocks/${blockId}/send`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
}

export interface FourBasedActivityUser {
  _id?: string;
  name?: string;
  is_online?: boolean;
  avatar?: {
    preview?: Record<string, string>;
  };
  [key: string]: unknown;
}

export interface FourBasedActivity {
  _id: string;
  type?: string;
  status?: string;
  for_user_id?: string;
  user_id?: string;
  created_at?: string;
  updated_at?: string;
  file_stack_id?: string | null;
  file_stack?: FourBasedFileStack | null;
  user?: FourBasedActivityUser | null;
  process?: { amount?: number; value?: number; [key: string]: unknown } | null;
  [key: string]: unknown;
}

export async function getFourBasedActivities(
  creatorId: string,
  options: { offset?: number; limit?: number; types?: string } = {}
): Promise<{
  activities: FourBasedActivity[];
  offset: number;
  limit: number;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.offset != null) params.set('offset', String(options.offset));
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.types) params.set('types', options.types);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/4based/activities${query ? `?${query}` : ''}`
  );
}

export async function resetFourBasedActivities(
  creatorId: string
): Promise<{ ok: boolean }> {
  return request(`/api/creators/${creatorId}/4based/activities/reset`, {
    method: 'POST',
  });
}

function isFourBasedPublicPreviewUrl(url?: string | null): url is string {
  return Boolean(
    url &&
      /^https:\/\/media-public\.4based\.com\//i.test(url)
  );
}

export function isFourBasedPublicMediaUrl(url?: string | null): url is string {
  return isFourBasedPublicPreviewUrl(url);
}

/**
 * Strip a 4based media URL down to a proxy path (`protected/...` or `public/...`).
 * Returns null for media-public URLs that should be used directly as src.
 */
export function fourBasedMediaPathFromUrl(
  url: string | null | undefined
): string | null {
  if (!url || typeof url !== 'string') return null;
  if (isFourBasedPublicMediaUrl(url)) return null;
  const idxProtected = url.indexOf('/protected/');
  if (idxProtected >= 0) return url.slice(idxProtected + 1);
  const idxPublic = url.indexOf('/public/');
  if (idxPublic >= 0) return url.slice(idxPublic + 1);
  if (url.startsWith('https://media.4based.com/')) {
    return url.slice('https://media.4based.com/'.length);
  }
  if (url.startsWith('protected/') || url.startsWith('public/')) return url;
  return null;
}

/**
 * Resolve a 4based media URL for <img>/<video src>:
 * - media-public HTTPS â†’ use directly (no DomX proxy)
 * - protected/public path or media.4based.com URL â†’ DomX proxy + disk cache
 */
export function resolveFourBasedMediaSrc(
  creatorId: string,
  urlOrPath: string | null | undefined
): string | null {
  if (!urlOrPath || typeof urlOrPath !== 'string') return null;
  if (isFourBasedPublicMediaUrl(urlOrPath)) return urlOrPath;
  const path = fourBasedMediaPathFromUrl(urlOrPath) || (
    urlOrPath.startsWith('protected/') || urlOrPath.startsWith('public/')
      ? urlOrPath
      : null
  );
  if (!path) return null;
  return fourBasedMediaUrl(creatorId, path);
}

/** Pick a preview URL from a preview map, preferring listed sizes. */
export function pickFourBasedPreviewUrl(
  preview: Record<string, string> | null | undefined,
  preferredSizes: string[] = ['500x500', '400x400', '200x200', '900xxx']
): string | null {
  if (!preview || typeof preview !== 'object') return null;
  for (const size of preferredSizes) {
    const withExt = preview[`${size}.jpg`] || preview[size];
    if (typeof withExt === 'string' && withExt) return withExt;
  }
  for (const value of Object.values(preview)) {
    if (typeof value === 'string' && value) return value;
  }
  return null;
}

/** First usable source URL from file_stack.source / vault source[]. */
export function pickFourBasedSourceUrl(
  source: unknown
): string | null {
  if (typeof source === 'string' && source) return source;
  if (Array.isArray(source)) {
    for (const entry of source) {
      if (typeof entry === 'string' && entry) return entry;
    }
  }
  return null;
}

/** Pick a public CDN preview URL from activity/file_stack.preview â€” never the DomX media proxy. */
export function fourBasedPublicPreviewUrl(
  fileStack:
    | FourBasedFileStack
    | { preview?: Record<string, string> | null }
    | null
    | undefined,
  preferredSizes: string[] = ['100x100', '200x200', '80x80', '50x50', '500x500']
): string | null {
  const preview = fileStack?.preview;
  if (!preview || typeof preview !== 'object') return null;

  for (const size of preferredSizes) {
    const withExt = preview[`${size}.jpg`] || preview[size];
    if (isFourBasedPublicPreviewUrl(withExt)) return withExt;
  }

  for (const value of Object.values(preview)) {
    if (isFourBasedPublicPreviewUrl(value)) return value;
  }
  return null;
}

/** Build a media-proxy URL for use in <img>/<video src>. Includes DomX access token. */
export function fourBasedMediaUrl(creatorId: string, path: string): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    path,
    access_token: token,
  });
  return `${API_URL}/api/creators/${creatorId}/4based/media?${params.toString()}`;
}

export function fourBasedPreviewPath(
  providerUserId: string,
  fileStackId: string,
  size: string = '500x500.jpg'
): string {
  return `protected/${providerUserId}/${fileStackId}/preview/${size}`;
}

/* â”€â”€â”€ Maloum chat / vault API â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

export interface MaloumMediaAsset {
  uploadId?: string;
  mediaId?: string;
  uploadStatus?: string;
  type?: string;
  url?: string;
  width?: number;
  height?: number;
  length?: number;
  [key: string]: unknown;
}

export interface MaloumChatPartner {
  _id?: string;
  username?: string;
  nickname?: string;
  notes?: string;
  isCreator?: boolean;
  isTrusted?: boolean;
  totalSpendForCreator?: number;
  chatAccessSettings?: unknown;
  profilePicture?: MaloumMediaAsset;
  profilePictureThumbnail?: MaloumMediaAsset;
  [key: string]: unknown;
}

export interface MaloumLastMessage {
  _id?: string;
  sentAt?: string;
  type?: string;
  text?: string;
  priceCurrency?: string;
  senderId?: string;
  [key: string]: unknown;
}

export interface MaloumChat {
  _id: string;
  createdAt?: string;
  unreadMessages?: boolean;
  inbox?: string;
  chatPartner?: MaloumChatPartner;
  lastRelevantMessage?: MaloumLastMessage;
  taggedLists?: unknown[];
  unlocked?: boolean;
  hasMediaGallery?: boolean;
  chatPartnerBlockedByCurrentUser?: boolean;
  currentUserBlockedByChatPartner?: boolean;
  [key: string]: unknown;
}

export interface MaloumMessageContent {
  type?: string;
  text?: string;
  media?: MaloumMediaAsset[];
  thumbnails?: MaloumMediaAsset[];
  /** Present on fetched chat_product messages from Maloum API */
  price?: { gross?: number; net?: number; currency?: string };
  /** Used on optimistic / outbound send payloads */
  priceNet?: number;
  [key: string]: unknown;
}

export interface MaloumMessage {
  _id: string;
  chat?: string;
  readAt?: string | null;
  senderId?: string;
  sentAt?: string;
  isBroadcasted?: boolean;
  content?: MaloumMessageContent;
  isBought?: boolean;
  [key: string]: unknown;
}

export interface MaloumVaultFolder {
  _id: string;
  createdAt?: string;
  name?: string;
  isManaged?: boolean;
  pictureCount?: number;
  videoCount?: number;
  mostRecentMediaThumbnails?: MaloumMediaAsset[];
  [key: string]: unknown;
}

export interface MaloumVaultMediaItem {
  media?: MaloumMediaAsset;
  thumbnail?: MaloumMediaAsset;
  [key: string]: unknown;
}

export async function listMaloumChats(
  creatorId: string,
  options: {
    limit?: number;
    next?: string;
    filter?: 'unread' | null;
    lastMessageSender?: 'sentByMe' | 'sentByOther' | null;
    listIds?: string | null;
  } = {}
): Promise<{ chats: MaloumChat[]; next: string | null; providerUserId: string | null }> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  if (options.listIds) {
    params.set('listIds', options.listIds);
  } else {
    if (options.filter) params.set('filter', options.filter);
    if (options.lastMessageSender) {
      params.set('lastMessageSender', options.lastMessageSender);
    }
  }
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/chats${query ? `?${query}` : ''}`
  );
}

export async function getMaloumUnreadCount(
  creatorId: string
): Promise<{ unread: number }> {
  return request(`/api/creators/${creatorId}/maloum/chats/unread-count`);
}

export async function getMaloumBadges(
  creatorId: string
): Promise<{ messages: number; notifications: number }> {
  return request(`/api/creators/${creatorId}/maloum/badges`);
}

export interface MaloumNotification {
  _id: string;
  forUserId?: string;
  type?: string;
  isRead?: boolean;
  createdAt?: string;
  fanId?: string;
  fanUsername?: string | null;
  fanNickname?: string | null;
  net?: number;
  messageId?: string;
  [key: string]: unknown;
}

export async function getMaloumNotifications(
  creatorId: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  notifications: MaloumNotification[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/notifications${query ? `?${query}` : ''}`
  );
}

export async function markMaloumNotificationsReadAll(
  creatorId: string
): Promise<{ ok: boolean }> {
  return request(`/api/creators/${creatorId}/maloum/notifications/read-all`, {
    method: 'POST',
  });
}

export async function getMaloumChat(
  creatorId: string,
  chatId: string
): Promise<{ chat: MaloumChat; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}`);
}

export async function getMaloumMessages(
  creatorId: string,
  chatId: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  messages: MaloumMessage[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}/messages${
      query ? `?${query}` : ''
    }`
  );
}

export async function sendMaloumMessage(
  creatorId: string,
  chatId: string,
  payload: {
    message?: string;
    text?: string;
    media?: Array<{
      mediaId: string;
      type?: string;
      width?: number;
      height?: number;
    }>;
    priceNet?: number;
    optimisticMessageId?: string;
    fanId?: string | null;
    fanUsername?: string | null;
    englishText?: string | null;
  }
): Promise<{
  messageId: string;
  message: { _id: string };
  optimisticMessageId: string;
}> {
  return request(
    `/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteMaloumMessage(
  creatorId: string,
  chatId: string,
  messageId: string,
  options: {
    deleteTextOnly?: boolean;
    originalText?: string;
    messageSentAt?: string | null;
    mediaIds?: string[];
  } = {}
): Promise<{
  ok: boolean;
  unsend?: MessageUnsendRecord & { platformMessageId: string };
}> {
  return request(
    `/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'POST',
      body: JSON.stringify({
        deleteTextOnly: Boolean(options.deleteTextOnly),
        originalText: options.originalText || '',
        messageSentAt: options.messageSentAt || null,
        mediaIds: options.mediaIds || [],
      }),
    }
  );
}

export async function sendMaloumPpv(
  creatorId: string,
  chatId: string,
  payload: {
    text?: string;
    message?: string;
    media: Array<{
      mediaId: string;
      type?: string;
      width?: number;
      height?: number;
    }>;
    priceNet: number;
    optimisticMessageId?: string;
  }
): Promise<{
  messageId: string;
  message: { _id: string };
  optimisticMessageId: string;
}> {
  return sendMaloumMessage(creatorId, chatId, payload);
}

export interface MaloumChatListItem {
  _id: string;
  name?: string;
  tag?: string;
  isManaged?: boolean;
  totalMemberCount?: number;
  [key: string]: unknown;
}

export interface MaloumBroadcastMedia {
  _id?: string;
  type?: string;
  url?: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  [key: string]: unknown;
}

export interface MaloumBroadcastContent {
  text?: string;
  media?: MaloumBroadcastMedia[];
  price?: number;
  [key: string]: unknown;
}

export interface MaloumBroadcast {
  _id: string;
  processedAt?: string;
  content?: MaloumBroadcastContent;
  recipientCount?: number;
  viewerCount?: number;
  buyerCount?: number;
  isRevoked?: boolean;
  isSending?: boolean;
  includeFromLists?: MaloumChatListItem[];
  excludeFromLists?: MaloumChatListItem[];
  [key: string]: unknown;
}

export async function listMaloumBroadcasts(
  creatorId: string,
  options: { limit?: number; next?: string; filter?: string } = {}
): Promise<{
  broadcasts: MaloumBroadcast[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  if (options.filter) params.set('filter', options.filter);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/broadcasts${query ? `?${query}` : ''}`
  );
}

export async function sendMaloumBroadcast(
  creatorId: string,
  payload: {
    includeFromLists: string[];
    excludeFromLists?: string[];
    text?: string;
    message?: string;
    media?: Array<{
      mediaId: string;
      type?: string;
      width?: number;
      height?: number;
    }>;
    priceNet?: number;
    price?: number;
  }
): Promise<{ ok: boolean }> {
  return request(`/api/creators/${creatorId}/maloum/broadcasts`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function revokeMaloumBroadcast(
  creatorId: string,
  broadcastId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/maloum/broadcasts/${encodeURIComponent(broadcastId)}/revoke`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export async function listMaloumChatLists(
  creatorId: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  lists: MaloumChatListItem[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/chat-lists${query ? `?${query}` : ''}`
  );
}

export async function createMaloumChatList(
  creatorId: string,
  name: string,
  options?: { tag?: string }
): Promise<{ list: MaloumChatListItem; providerUserId: string | null }> {
  const tag = options?.tag?.trim();
  return request(`/api/creators/${creatorId}/maloum/chat-lists`, {
    method: 'POST',
    body: JSON.stringify(tag ? { name, tag } : { name }),
  });
}

export async function deleteMaloumChatList(
  creatorId: string,
  listId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/maloum/chat-lists/${encodeURIComponent(listId)}`,
    { method: 'DELETE' }
  );
}

export interface MaloumTopCreatorItem {
  rank?: number;
  user?: {
    _id?: string;
    username?: string;
    isCreator?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export async function listMaloumTopCreators(
  creatorId: string,
  options: { limit?: number; next?: number } = {}
): Promise<{
  creators: MaloumTopCreatorItem[];
  next: number | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next != null) params.set('next', String(options.next));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/top-creators${query ? `?${query}` : ''}`
  );
}

export interface MaloumUserProfile {
  _id?: string;
  username?: string;
  isCreator?: boolean;
  [key: string]: unknown;
}

export async function getMaloumUserProfile(
  creatorId: string,
  username: string
): Promise<{ profile: MaloumUserProfile; providerUserId: string | null }> {
  return request(
    `/api/creators/${creatorId}/maloum/users/${encodeURIComponent(username)}/profile`
  );
}

export interface MaloumFeedPost {
  _id: string;
  publishedAt?: string;
  createdAt?: string;
  caption?: string;
  commentCount?: number;
  likeCount?: number;
  public?: boolean;
  categories?: Array<{ _id?: string; name?: string; type?: string }>;
  media?: MaloumMediaAsset[];
  thumbnail?: MaloumMediaAsset;
  [key: string]: unknown;
}

export interface MaloumCategory {
  _id: string;
  name: string;
  type?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export async function listMaloumUserPosts(
  creatorId: string,
  username: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  posts: MaloumFeedPost[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/posts/user/${encodeURIComponent(username)}${
      query ? `?${query}` : ''
    }`
  );
}

export async function listMaloumMyPosts(
  creatorId: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  posts: MaloumFeedPost[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/posts/me${query ? `?${query}` : ''}`
  );
}

export async function listMaloumCategories(
  creatorId: string
): Promise<{
  categories: MaloumCategory[];
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/categories`);
}

export async function createMaloumPost(
  creatorId: string,
  payload: {
    caption?: string;
    categories: string[];
    public?: boolean;
    mediaIds: string[];
  }
): Promise<{ post: MaloumFeedPost; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/posts`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteMaloumPost(
  creatorId: string,
  postId: string
): Promise<{ ok: boolean }> {
  return request(
    `/api/creators/${creatorId}/maloum/posts/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  );
}

export interface MaloumFeedLockStatus {
  running: boolean;
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  error: string | null;
}

export async function startMaloumFeedLock(creatorId: string): Promise<{
  started: boolean;
  alreadyRunning: boolean;
  status: MaloumFeedLockStatus;
}> {
  return request(`/api/creators/${creatorId}/maloum/posts/lock-older`, {
    method: 'POST',
  });
}

export async function getMaloumFeedLockStatus(
  creatorId: string
): Promise<{ status: MaloumFeedLockStatus }> {
  return request(`/api/creators/${creatorId}/maloum/posts/lock-older`);
}

export async function uploadMaloumFeedPhoto(
  creatorId: string,
  formData: FormData
): Promise<{
  uploadId: string;
  width: number;
  height: number;
  providerUserId: string | null;
}> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(
    `${API_URL}/api/creators/${creatorId}/maloum/uploads/photo`,
    {
      method: 'POST',
      headers,
      body: formData,
    }
  );
  const data = await response.json().catch(() => ({}));
  if (isDomxAuthFailure(response.status, (data as { error?: string }).error) && token) {
    clearToken();
    window.dispatchEvent(new CustomEvent('domx:session-expired'));
  }
  if (!response.ok) {
    throw new ApiError((data as { error?: string }).error || 'Upload failed', {
      status: response.status,
    });
  }
  return data as {
    uploadId: string;
    width: number;
    height: number;
    providerUserId: string | null;
  };
}

export interface MaloumPostComment {
  _id?: string;
  text?: string;
  createdAt?: string;
  isAuthorBlockedByCurrentUser?: boolean;
  user?: {
    _id?: string;
    username?: string;
    isCreator?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export async function listMaloumPostComments(
  creatorId: string,
  postId: string,
  options: { limit?: number; next?: string } = {}
): Promise<{
  comments: MaloumPostComment[];
  next: string | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next) params.set('next', options.next);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/posts/${encodeURIComponent(postId)}/comments${
      query ? `?${query}` : ''
    }`
  );
}

export interface MaloumCommentGuardSettings {
  creatorId: string;
  enabled: boolean;
  lastScanAt: string | null;
  lastError: string | null;
  scanning: boolean;
}

export interface MaloumCommentGuardEvent {
  id: string;
  creatorId: string;
  postId: string | null;
  commentId: string | null;
  memberId: string;
  username: string | null;
  commentText: string | null;
  matchedTerm: string | null;
  status: 'blocked' | 'failed';
  error: string | null;
  createdAt: string;
}

export async function getMaloumCommentGuard(
  creatorId: string
): Promise<{ settings: MaloumCommentGuardSettings }> {
  return request(`/api/creators/${creatorId}/maloum/comment-guard`);
}

export async function updateMaloumCommentGuard(
  creatorId: string,
  enabled: boolean
): Promise<{ settings: MaloumCommentGuardSettings }> {
  return request(`/api/creators/${creatorId}/maloum/comment-guard`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export async function listMaloumCommentGuardEvents(
  creatorId: string,
  limit = 30
): Promise<{ events: MaloumCommentGuardEvent[] }> {
  return request(
    `/api/creators/${creatorId}/maloum/comment-guard/events?limit=${limit}`
  );
}

export async function runMaloumCommentGuard(creatorId: string): Promise<{
  settings: MaloumCommentGuardSettings;
  summary: {
    ok: boolean;
    scannedPosts: number;
    matched: number;
    blocked: number;
    failed: number;
    error?: string;
  };
}> {
  return request(`/api/creators/${creatorId}/maloum/comment-guard/run`, {
    method: 'POST',
  });
}

export async function blockMaloumCommentAuthor(
  creatorId: string,
  payload: {
    memberId: string;
    postId?: string;
    commentId?: string;
    username?: string;
    commentText?: string;
    matchedTerm?: string | null;
  }
): Promise<{
  ok: boolean;
  alreadyBlocked: boolean;
  event: MaloumCommentGuardEvent | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/comment-guard/block`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createMaloumChat(
  creatorId: string,
  member2: string
): Promise<{ chat: MaloumChat; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/chats`, {
    method: 'POST',
    body: JSON.stringify({ member2 }),
  });
}

export type MaloumFanScrapeSourceMode =
  | 'top_creators'
  | 'custom_usernames'
  | 'import_ids';
export type MaloumFanScrapeJobStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'failed';

export interface FanScrapeLogEntry {
  at?: number;
  text: string;
}

export interface MaloumFanScrapeCheckpoint {
  sourceCreators: string[];
  creatorIndex: number;
  postIndex: number;
  posts: string[];
  commentNext: string | null;
  processedFans: number;
  skippedFans: number;
  failedFans: number;
  skippedPosts?: number;
  distributedFans?: number;
  distributeFailed?: number;
  importFanIndex?: number;
  importCreatorIndex?: number;
  invalidUsernames: string[];
  lastError: string | null;
  currentCreatorUsername: string | null;
  currentPostId: string | null;
  statusMessage?: string | null;
  recentLogs?: FanScrapeLogEntry[];
}

export interface MaloumIntroMediaItem {
  mediaId: string;
  type?: string;
  width?: number;
  height?: number;
}

export interface MaloumFanScrapeJob {
  id: string;
  motherCreatorId: string;
  targetListId: string | null;
  targetListName: string | null;
  status: MaloumFanScrapeJobStatus;
  sourceMode: MaloumFanScrapeSourceMode;
  topCreatorsLimit: number;
  postsPerCreator: number;
  customUsernames: string[];
  distributeToAllCreators?: boolean;
  distributeListName?: string;
  importFanIds?: string[];
  messageText?: string;
  introEnabled?: boolean;
  introMedia?: MaloumIntroMediaItem[];
  priceNet?: number;
  targetCreatorIds?: string[];
  targetCreatorListIds?: Record<string, string>;
  checkpoint: MaloumFanScrapeCheckpoint;
  startedAt: string | null;
  updatedAt: string;
  createdAt: string;
  createdByUserId: string | null;
}

export async function getMaloumFanScrapeJob(creatorId: string): Promise<{
  job: MaloumFanScrapeJob;
  scrapedFanCount: number;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/job`);
}

export async function updateMaloumFanScrapeJob(
  creatorId: string,
  payload: {
    targetListId?: string | null;
    targetListName?: string | null;
    sourceMode?: MaloumFanScrapeSourceMode;
    topCreatorsLimit?: number;
    postsPerCreator?: number;
    customUsernames?: string[] | string;
    distributeToAllCreators?: boolean;
    distributeListName?: string;
    importFanIds?: string[] | string;
    messageText?: string;
    introEnabled?: boolean;
    introMedia?: MaloumIntroMediaItem[];
    priceNet?: number;
    targetCreatorIds?: string[];
    targetCreatorListIds?: Record<string, string>;
    resetCheckpoint?: boolean;
  }
): Promise<{ job: MaloumFanScrapeJob; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/job`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function startMaloumFanScrapeJob(creatorId: string): Promise<{
  job: MaloumFanScrapeJob;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/job/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function stopMaloumFanScrapeJob(creatorId: string): Promise<{
  job: MaloumFanScrapeJob;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/job/stop`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function checkpointMaloumFanScrapeJob(
  creatorId: string,
  payload: {
    checkpoint?: Partial<MaloumFanScrapeCheckpoint>;
    status?: MaloumFanScrapeJobStatus;
  }
): Promise<{ job: MaloumFanScrapeJob; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/job/checkpoint`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function maloumFanScrapeFansExist(
  creatorId: string,
  fanIds: string[]
): Promise<{ existing: string[]; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/fans/exists`, {
    method: 'POST',
    body: JSON.stringify({ fanIds }),
  });
}

export async function upsertMaloumFanScrapeFan(
  creatorId: string,
  payload: {
    fanId: string;
    chatId?: string | null;
    username?: string | null;
    sourceCreatorUsername?: string | null;
    sourcePostId?: string | null;
    listId?: string | null;
  }
): Promise<{ fan: Record<string, unknown>; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/maloum/fan-scrape/fans`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export type FourBasedFanScrapeJobStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'failed';

export type FourBasedFanScrapeSourceMode = 'trending' | 'import_ids';

export interface FourBasedFanScrapeCheckpoint {
  trendingOffset: number;
  currentPagePostIds: string[];
  postIndex: number;
  commentOffset: number;
  processedFans: number;
  skippedFans: number;
  failedFans: number;
  skippedPosts?: number;
  importFanIndex?: number;
  importCreatorIndex?: number;
  lastError: string | null;
  currentPostId: string | null;
  statusMessage?: string | null;
  trendingExhausted?: boolean;
  recentLogs?: FanScrapeLogEntry[];
}

export interface FourBasedFanScrapeJob {
  id: string;
  motherCreatorId: string;
  status: FourBasedFanScrapeJobStatus;
  sourceMode?: FourBasedFanScrapeSourceMode;
  messageText: string;
  vaultIds: string[];
  priceCoins: number;
  importFans?: Record<string, string | null>;
  targetCreatorIds?: string[];
  checkpoint: FourBasedFanScrapeCheckpoint;
  startedAt: string | null;
  updatedAt: string;
  createdAt: string;
  createdByUserId: string | null;
}

export async function getFourBasedFanScrapeJob(creatorId: string): Promise<{
  job: FourBasedFanScrapeJob;
  scrapedFanCount: number;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/4based/fan-scrape/job`);
}

export async function updateFourBasedFanScrapeJob(
  creatorId: string,
  payload: {
    messageText?: string;
    vaultIds?: string[];
    priceCoins?: number;
    sourceMode?: FourBasedFanScrapeSourceMode;
    importFans?: Record<string, string | null> | string[] | string;
    targetCreatorIds?: string[];
    resetCheckpoint?: boolean;
  }
): Promise<{ job: FourBasedFanScrapeJob; providerUserId: string | null }> {
  return request(`/api/creators/${creatorId}/4based/fan-scrape/job`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function startFourBasedFanScrapeJob(creatorId: string): Promise<{
  job: FourBasedFanScrapeJob;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/4based/fan-scrape/job/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function stopFourBasedFanScrapeJob(creatorId: string): Promise<{
  job: FourBasedFanScrapeJob;
  serverRunning?: boolean;
  providerUserId: string | null;
}> {
  return request(`/api/creators/${creatorId}/4based/fan-scrape/job/stop`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function getMaloumFanAssignedLists(
  creatorId: string,
  memberId: string
): Promise<{ lists: MaloumChatListItem[]; providerUserId: string | null }> {
  return request(
    `/api/creators/${creatorId}/maloum/chat-lists/members/${encodeURIComponent(memberId)}/assigned`
  );
}

export async function setMaloumFanAssignedLists(
  creatorId: string,
  memberId: string,
  chatListIds: string[]
): Promise<{
  ok: boolean;
  lists: MaloumChatListItem[];
  providerUserId: string | null;
}> {
  return request(
    `/api/creators/${creatorId}/maloum/chat-lists/members/${encodeURIComponent(memberId)}/assigned`,
    {
      method: 'POST',
      body: JSON.stringify({ chatListIds }),
    }
  );
}

export async function updateMaloumFanNickname(
  creatorId: string,
  chatId: string,
  nickname: string
): Promise<{ ok: boolean; chat: MaloumChat; providerUserId: string | null }> {
  return request(
    `/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}/faninfo/nickname`,
    {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    }
  );
}

export async function updateMaloumFanNotes(
  creatorId: string,
  chatId: string,
  notes: string
): Promise<{ ok: boolean; chat: MaloumChat; providerUserId: string | null }> {
  return request(
    `/api/creators/${creatorId}/maloum/chats/${encodeURIComponent(chatId)}/faninfo/notes`,
    {
      method: 'PATCH',
      body: JSON.stringify({ notes }),
    }
  );
}

export async function listMaloumVaultFolders(
  creatorId: string,
  options: { query?: string; limit?: number; next?: number } = {}
): Promise<{
  folders: MaloumVaultFolder[];
  next: number | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next != null) params.set('next', String(options.next));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/vault/folders${query ? `?${query}` : ''}`
  );
}

export async function listAllMaloumVaultFolders(
  creatorId: string,
  options: { query?: string; pageSize?: number } = {}
): Promise<{
  folders: MaloumVaultFolder[];
  providerUserId: string | null;
}> {
  const pageSize = options.pageSize ?? 50;
  const byId = new Map<string, MaloumVaultFolder>();
  let next: number | undefined;
  let providerUserId: string | null = null;

  for (;;) {
    const result = await listMaloumVaultFolders(creatorId, {
      query: options.query,
      limit: pageSize,
      next,
    });
    if (result.providerUserId != null) providerUserId = result.providerUserId;
    for (const folder of result.folders || []) {
      if (folder._id) byId.set(folder._id, folder);
    }
    if (result.next == null || !Number.isFinite(result.next)) break;
    next = result.next;
  }

  return { folders: [...byId.values()], providerUserId };
}

export async function listMaloumVaultMedia(
  creatorId: string,
  folderId: string,
  options: { fanId?: string; limit?: number; next?: number } = {}
): Promise<{
  items: MaloumVaultMediaItem[];
  next: number | null;
  providerUserId: string | null;
}> {
  const params = new URLSearchParams();
  if (options.fanId) params.set('fanId', options.fanId);
  if (options.limit != null) params.set('limit', String(options.limit));
  if (options.next != null) params.set('next', String(options.next));
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/vault/folders/${encodeURIComponent(folderId)}/media${
      query ? `?${query}` : ''
    }`
  );
}

export async function listMaloumVaultSent(
  creatorId: string,
  options: { fanId?: string; chatId?: string } = {}
): Promise<{ uploadIds: string[] }> {
  const params = new URLSearchParams();
  if (options.fanId) params.set('fanId', options.fanId);
  if (options.chatId) params.set('chatId', options.chatId);
  const query = params.toString();
  return request(
    `/api/creators/${creatorId}/maloum/vault-sent${query ? `?${query}` : ''}`
  );
}

export async function recordMaloumVaultSent(
  creatorId: string,
  payload: { fanId: string; chatId?: string; uploadIds: string[] }
): Promise<{ ok: boolean; uploadIds: string[] }> {
  return request(`/api/creators/${creatorId}/maloum/vault-sent`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** Build a Maloum media-proxy URL for use in <img src>. Includes DomX access token. */
export function maloumMediaUrl(
  creatorId: string,
  options: {
    uploadId?: string | null;
    variant?: 'thumbnail' | 'full';
    url?: string | null;
  }
): string {
  const token = getToken() || '';
  const params = new URLSearchParams({
    access_token: token,
    variant: options.variant || 'thumbnail',
  });
  if (options.uploadId) params.set('uploadId', options.uploadId);
  if (options.url) params.set('url', options.url);
  return `${API_URL}/api/creators/${creatorId}/maloum/media?${params.toString()}`;
}

export interface TranslateHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface TranslationConfidence {
  context: number | null;
  translation: number | null;
  intentPreservation: number | null;
  pronouns: number | null;
  naturalness: number | null;
  commercialAccuracy: number | null;
}

export interface TranslationMeta {
  translation?: string;
  mode: string;
  classification: string;
  intentChanged: boolean;
  correctionSeverity: string;
  correctionReason: string | null;
  confidence: Partial<TranslationConfidence>;
  validation: Record<string, string>;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  requiresReview: boolean;
  flags: string[];
  validationPassed?: boolean;
  skipped?: boolean;
  processingMs?: number;
  promptVersion?: string;
  significant?: boolean;
}

export interface TranslationResult {
  translatedText: string;
  eventId: string | null;
  meta: TranslationMeta;
}

export interface TranslateProposedInput {
  text: string;
  history?: TranslateHistoryItem[];
  platform?: string;
  mode?: string;
  contextWindow?: number;
  creatorId?: string;
  fanId?: string;
  fanContext?: Record<string, string>;
}

export async function translateProposedMessage(
  input: TranslateProposedInput
): Promise<TranslationResult> {
  const original = input.text.trim();
  if (String(input.platform || '').trim().toLowerCase() === 'fansly') {
    if (!original) throw new Error('Translation returned empty text');
    return {
      translatedText: original,
      eventId: null,
      meta: {
        mode: 'strict',
        classification: 'CORRECT',
        intentChanged: false,
        correctionSeverity: 'NONE',
        correctionReason: null,
        confidence: {},
        validation: {},
        riskLevel: 'LOW',
        requiresReview: false,
        flags: [],
        skipped: true,
        validationPassed: true,
      },
    };
  }
  const result = await request<TranslationResult>('/api/translate-to-german', {
    method: 'POST',
    body: JSON.stringify({
      text: input.text,
      history: input.history || [],
      ...(input.platform ? { platform: input.platform } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.contextWindow ? { contextWindow: input.contextWindow } : {}),
      ...(input.creatorId ? { creatorId: input.creatorId } : {}),
      ...(input.fanId ? { fanId: input.fanId } : {}),
      ...(input.fanContext ? { fanContext: input.fanContext } : {}),
    }),
  });
  const translated = result.translatedText?.trim();
  if (!translated) throw new Error('Translation returned empty text');
  return { ...result, translatedText: translated };
}

export async function translateToGerman(
  text: string,
  history: TranslateHistoryItem[] = [],
  platform?: string
): Promise<string> {
  const result = await translateProposedMessage({ text, history, platform });
  if (result.meta?.requiresReview || result.meta?.validationPassed === false) {
    throw new Error('Translation requires review');
  }
  return result.translatedText;
}

export type SuggestReplyId = 'rapport' | 'upsell';

export interface SuggestReplyOption {
  id: SuggestReplyId;
  label: string;
  text: string;
  translation?: string;
}

export async function suggestReply(payload: {
  creatorId: string;
  platform: 'maloum' | 'fansly' | 'telegram';
  messages: TranslateHistoryItem[];
  fanNotes?: string;
  fanNickname?: string;
}): Promise<{ suggestions: SuggestReplyOption[] }> {
  const result = await request<{ suggestions: SuggestReplyOption[] }>(
    '/api/suggest-reply',
    {
      method: 'POST',
      body: JSON.stringify({
        creatorId: payload.creatorId,
        platform: payload.platform,
        messages: payload.messages,
        fanNotes: payload.fanNotes || '',
        fanNickname: payload.fanNickname || '',
      }),
    }
  );
  if (!Array.isArray(result.suggestions) || result.suggestions.length < 2) {
    throw new Error('Suggest reply returned incomplete suggestions');
  }
  return result;
}

export interface TranslatorSettings {
  defaultMode: 'strict' | 'contextual' | 'protected';
  defaultContextWindow: number;
  temperature: number;
  model: string;
  retentionDays: number;
  promptUsdPerMillion: number;
  completionUsdPerMillion: number;
  requestTimeoutMs: number;
}

export interface TranslationTerm {
  id: string;
  scope: 'global' | 'platform' | 'creator';
  platform: string | null;
  creatorId: string | null;
  sourceTerm: string;
  preferredGerman: string;
  alternatives: string[];
  prohibitedTranslations: string[];
  usageContext: string;
  inflectionNotes: string;
  priority: number;
  enabled: boolean;
}

export interface CreatorTranslationProfile {
  creatorId: string;
  languageStyle: string;
  messageLength: 'short' | 'medium' | 'long';
  formality: number;
  casualness: number;
  playfulness: number;
  dominance: number;
  emojiPreference: number;
  preferredExpressions: string[];
  prohibitedExpressions: string[];
  preferredVocabulary: string[];
  customTerminology: string;
  capitalization: 'normal' | 'lowercase' | 'sentence';
  punctuation: 'light' | 'standard' | 'expressive';
  regionalPreference: 'standard' | 'northern' | 'southern' | 'austrian' | 'swiss';
  additionalInstructions: string;
  modeOverride: 'strict' | 'contextual' | 'protected' | null;
  contextWindowOverride: number | null;
}

export interface TranslationEventRecord {
  id: string;
  chatterId: string | null;
  chatterName: string | null;
  creatorId: string | null;
  creatorName: string | null;
  fanName: string | null;
  contextEnglish: string | null;
  platform: string | null;
  mode: string;
  proposedText: string;
  translatedText: string;
  classification: string;
  correctionSeverity: string;
  riskLevel: string;
  intentChanged: boolean;
  correctionReason: string | null;
  chatterDecision: 'accepted' | 'rejected' | 'edited' | null;
  manuallyEdited: boolean;
  editedText: string | null;
  requiresReview: boolean;
  processingMs: number | null;
  model: string | null;
  estimatedCostUsd: number | null;
  createdAt: string;
}

export interface TranslatorAnalytics {
  total: number;
  contextualCorrectionRate: number;
  majorMisunderstandingRate: number;
  minorMisunderstandingRate: number;
  repeatedQuestionRate: number;
  formalPronounRate: number;
  commercialValidationFailures: number;
  commercialValidationFailureRate: number;
  unsupportedPromiseDetections: number;
  unsupportedPromiseRate: number;
  acceptanceRate: number;
  manualEditingRate: number;
  averageProcessingMs: number | null;
  averageCostUsd: number | null;
  counts: Record<string, number>;
  series: Array<{ bucket: string; total: number }>;
  disclaimer: string;
}

export async function getTranslatorSettings(): Promise<TranslatorSettings> {
  const result = await request<{ settings: TranslatorSettings }>('/api/translator/settings');
  return result.settings;
}

export async function updateTranslatorSettings(
  patch: Partial<TranslatorSettings>
): Promise<TranslatorSettings> {
  const result = await request<{ settings: TranslatorSettings }>('/api/translator/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return result.settings;
}

export async function getTranslationTerms(): Promise<TranslationTerm[]> {
  const result = await request<{ terms: TranslationTerm[] }>('/api/translator/terms');
  return result.terms;
}

export async function createTranslationTerm(
  term: Partial<TranslationTerm>
): Promise<TranslationTerm> {
  const result = await request<{ term: TranslationTerm }>('/api/translator/terms', {
    method: 'POST',
    body: JSON.stringify(term),
  });
  return result.term;
}

export async function updateTranslationTerm(
  id: string,
  term: Partial<TranslationTerm>
): Promise<TranslationTerm> {
  const result = await request<{ term: TranslationTerm }>(`/api/translator/terms/${id}`, {
    method: 'PUT',
    body: JSON.stringify(term),
  });
  return result.term;
}

export async function deleteTranslationTerm(id: string): Promise<void> {
  await request(`/api/translator/terms/${id}`, { method: 'DELETE' });
}

export async function getCreatorTranslationProfile(
  creatorId: string
): Promise<CreatorTranslationProfile> {
  const result = await request<{ profile: CreatorTranslationProfile }>(
    `/api/translator/profiles/${creatorId}`
  );
  return result.profile;
}

export async function saveCreatorTranslationProfile(
  creatorId: string,
  profile: Partial<CreatorTranslationProfile>
): Promise<CreatorTranslationProfile> {
  const result = await request<{ profile: CreatorTranslationProfile }>(
    `/api/translator/profiles/${creatorId}`,
    { method: 'PUT', body: JSON.stringify(profile) }
  );
  return result.profile;
}

export async function getTranslatorAnalytics(
  params: Record<string, string>
): Promise<TranslatorAnalytics> {
  const query = new URLSearchParams(params);
  const result = await request<{ analytics: TranslatorAnalytics }>(
    `/api/translator/analytics?${query.toString()}`
  );
  return result.analytics;
}

export async function getTranslationEvents(
  params: Record<string, string>
): Promise<TranslationEventRecord[]> {
  const query = new URLSearchParams(params);
  const result = await request<{ events: TranslationEventRecord[] }>(
    `/api/translator/events?${query.toString()}`
  );
  return result.events;
}

export async function submitTranslationFeedback(
  eventId: string,
  body: { decision: 'accepted' | 'rejected' | 'edited'; editedText?: string }
): Promise<void> {
  await request(`/api/translator/events/${eventId}/feedback`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function translateToEnglish(text: string, platform?: string): Promise<string> {
  const original = text.trim();
  if (String(platform || '').trim().toLowerCase() === 'fansly') {
    return original;
  }
  const result = await request<{ translatedText: string }>('/api/translate-to-english', {
    method: 'POST',
    body: JSON.stringify({ text: original, ...(platform ? { platform } : {}) }),
  });
  const translated = result.translatedText?.trim();
  if (!translated) {
    throw new Error('Translation returned empty text');
  }
  return translated;
}

// â”€â”€ Content moderation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type ModerationAction =
  | 'block_warn'
  | 'notify_management'
  | 'log_for_review';

export type ModerationMatchMode = 'contains' | 'whole_word';

export type ModerationEventStatus = 'open' | 'reviewed' | 'dismissed';

export type ModerationMatchedStage = 'english' | 'german';

export interface KeywordRule {
  id: string;
  name: string;
  englishKeywords: string[];
  germanKeywords: string[];
  keywords: string[];
  matchMode: ModerationMatchMode;
  caseSensitive: boolean;
  actions: ModerationAction[];
  enabled: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationEvent {
  id: string;
  ruleId: string | null;
  matchedKeyword: string;
  matchedStage: ModerationMatchedStage | null;
  actionsTaken: ModerationAction[];
  userId: string | null;
  chatterName: string | null;
  chatterEmail: string | null;
  creatorId: string | null;
  creatorName: string | null;
  creatorUsername: string | null;
  platform: 'maloum' | '4based';
  chatId: string | null;
  fanId: string | null;
  fanUsername: string | null;
  messageText: string;
  englishMessageText: string;
  blocked: boolean;
  notified: boolean;
  status: ModerationEventStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export async function getKeywordRules(): Promise<{ rules: KeywordRule[] }> {
  return request('/api/moderation/rules');
}

export async function createKeywordRule(input: {
  name?: string;
  englishKeywords?: string[];
  germanKeywords?: string[];
  englishKeywordText?: string;
  germanKeywordText?: string;
  keywords?: string[];
  keywordText?: string;
  actions: ModerationAction[];
  matchMode?: ModerationMatchMode;
  caseSensitive?: boolean;
  enabled?: boolean;
}): Promise<{ rule: KeywordRule }> {
  return request('/api/moderation/rules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateKeywordRule(
  id: string,
  input: {
    name?: string;
    englishKeywords?: string[];
    germanKeywords?: string[];
    englishKeywordText?: string;
    germanKeywordText?: string;
    keywords?: string[];
    keywordText?: string;
    actions?: ModerationAction[];
    matchMode?: ModerationMatchMode;
    caseSensitive?: boolean;
    enabled?: boolean;
  }
): Promise<{ rule: KeywordRule }> {
  return request(`/api/moderation/rules/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteKeywordRule(id: string): Promise<{ ok: boolean }> {
  return request(`/api/moderation/rules/${id}`, { method: 'DELETE' });
}

export async function getModerationEvents(params?: {
  status?: ModerationEventStatus | '';
  platform?: 'maloum' | '4based' | '';
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ events: ModerationEvent[] }> {
  const searchParams = new URLSearchParams();
  if (params?.status) searchParams.set('status', params.status);
  if (params?.platform) searchParams.set('platform', params.platform);
  if (params?.search) searchParams.set('search', params.search);
  if (params?.limit != null) searchParams.set('limit', String(params.limit));
  if (params?.offset != null) searchParams.set('offset', String(params.offset));
  const qs = searchParams.toString();
  return request(`/api/moderation/events${qs ? `?${qs}` : ''}`);
}

export async function updateModerationEvent(
  id: string,
  status: ModerationEventStatus
): Promise<{ event: ModerationEvent }> {
  return request(`/api/moderation/events/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export type ScheduledContentKind = 'mass_message' | 'feed_post' | 'channel_post';
export type ScheduledContentStatus =
  | 'pending'
  | 'running'
  | 'sent'
  | 'failed'
  | 'cancelled';

export interface ScheduledContentJob {
  id: string;
  kind: ScheduledContentKind;
  creatorId: string;
  creatorName: string | null;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly';
  runAt: string;
  status: ScheduledContentStatus;
  bodyText: string;
  translateBody?: boolean;
  imageFileName: string | null;
  hasImage: boolean;
  payload: Record<string, unknown>;
  lastError: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export interface ScheduleNamedRef {
  id: string;
  name: string;
}

export interface CreatorScheduleSettings {
  creatorId: string;
  displayName?: string;
  platform?: 'maloum' | '4based' | 'telegram' | 'fansly';
  audienceFilters: string[];
  includeListIds: string[];
  excludeListIds: string[];
  categoryIds: string[];
  includeLists?: ScheduleNamedRef[];
  excludeLists?: ScheduleNamedRef[];
  categoryLists?: ScheduleNamedRef[];
  telegramChannelPeerId?: string | null;
  telegramChannelTitle?: string | null;
}

export interface MassUnsendAllProgress {
  status: 'idle' | 'running' | 'starting' | 'completed' | 'stopped' | 'failed';
  done: number;
  failed: number;
  totalEstimate: number;
  currentId: string | null;
  lastError: string | null;
  startedAt?: number;
  currentCreatorId?: string | null;
  currentCreatorName?: string | null;
  creatorsDone?: number;
  creatorsTotal?: number;
  creatorsSkipped?: number;
}

export async function listScheduledContent(options: {
  from?: string;
  to?: string;
  status?: string;
  creatorId?: string;
  archived?: boolean;
  kind?: ScheduledContentKind;
} = {}): Promise<{ jobs: ScheduledContentJob[] }> {
  const params = new URLSearchParams();
  if (options.from) params.set('from', options.from);
  if (options.to) params.set('to', options.to);
  if (options.status) params.set('status', options.status);
  if (options.creatorId) params.set('creatorId', options.creatorId);
  if (options.archived) params.set('archived', '1');
  if (options.kind) params.set('kind', options.kind);
  const query = params.toString();
  return request(`/api/scheduled-content${query ? `?${query}` : ''}`);
}

export async function listScheduleSettings(): Promise<{
  settings: CreatorScheduleSettings[];
}> {
  return request('/api/scheduled-content/settings');
}

export async function getUnsendBeforeMassSetting(): Promise<{
  enabled: boolean;
  canEdit: boolean;
}> {
  return request('/api/scheduled-content/unsend-before-mass');
}

export async function updateUnsendBeforeMassSetting(
  enabled: boolean
): Promise<{ enabled: boolean; canEdit: boolean }> {
  return request('/api/scheduled-content/unsend-before-mass', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export async function updateScheduleSettings(
  creatorId: string,
  payload: {
    audienceFilters?: string[];
    includeListIds?: string[];
    excludeListIds?: string[];
    categoryIds?: string[];
    includeLists?: ScheduleNamedRef[];
    excludeLists?: ScheduleNamedRef[];
    categoryLists?: ScheduleNamedRef[];
    telegramChannelPeerId?: string | null;
    telegramChannelTitle?: string | null;
  }
): Promise<{ settings: CreatorScheduleSettings }> {
  return request(`/api/scheduled-content/settings/${creatorId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function createScheduledContent(input: {
  kind: ScheduledContentKind;
  creatorId: string;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly';
  runAt: string;
  bodyText?: string;
  translateBody?: boolean;
  payload?: Record<string, unknown>;
  file?: File | null;
}): Promise<{ job: ScheduledContentJob }> {
  if (input.file) {
    const form = new FormData();
    form.append('kind', input.kind);
    form.append('creatorId', input.creatorId);
    form.append('platform', input.platform);
    form.append('runAt', input.runAt);
    form.append('bodyText', input.bodyText || '');
    if (input.translateBody === false) form.append('translateBody', 'false');
    if (input.payload) form.append('payload', JSON.stringify(input.payload));
    form.append('file', input.file);
    const token = getToken();
    const headers: HeadersInit = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API_URL}/api/scheduled-content`, {
      method: 'POST',
      headers,
      body: form,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiError((data as { error?: string }).error || 'Schedule failed', {
        status: response.status,
      });
    }
    return data as { job: ScheduledContentJob };
  }
  return request('/api/scheduled-content', {
    method: 'POST',
    body: JSON.stringify({
      kind: input.kind,
      creatorId: input.creatorId,
      platform: input.platform,
      runAt: input.runAt,
      bodyText: input.bodyText || '',
      ...(input.translateBody === false ? { translateBody: false } : {}),
      payload: input.payload || {},
    }),
  });
}

export interface ScheduledImportAsset {
  id: string;
  originalFileName: string;
  mimeType: string | null;
  createdAt: string;
}

export interface ScheduledImportPreviewRow {
  index: number;
  included: boolean;
  kind: ScheduledContentKind | null;
  platform: 'maloum' | '4based' | 'telegram' | 'fansly' | null;
  model: string;
  creatorId: string | null;
  creatorName: string | null;
  date: string;
  time: string;
  runAt: string | null;
  bodyText: string;
  translateBody?: boolean;
  imageFileName: string | null;
  assetId: string | null;
  errors: string[];
}

function uploadResponseError(
  response: Response,
  data: { error?: string },
  fallback: string
): ApiError {
  if (response.status === 413) {
    return new ApiError('Images are too large to upload. Try a smaller file.', {
      status: 413,
    });
  }
  const fromBody = typeof data.error === 'string' ? data.error.trim() : '';
  if (fromBody) {
    return new ApiError(fromBody, { status: response.status });
  }
  return new ApiError(`${fallback} (${response.status})`, {
    status: response.status,
  });
}

export async function previewScheduledContentImport(
  jobsJson: string,
  files: File[]
): Promise<{
  rows: ScheduledImportPreviewRow[];
  assets: ScheduledImportAsset[];
  unusedFiles: string[];
  timeZone: string;
}> {
  const form = new FormData();
  form.append('jobs', jobsJson);
  for (const file of files) form.append('files', file);
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}/api/scheduled-content/import`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw uploadResponseError(response, data, 'Import failed');
  }
  return data as {
    rows: ScheduledImportPreviewRow[];
    assets: ScheduledImportAsset[];
    unusedFiles: string[];
    timeZone: string;
  };
}

export async function commitScheduledContentImport(
  rows: Array<{
    included: boolean;
    kind: ScheduledContentKind;
    platform: 'maloum' | '4based' | 'telegram' | 'fansly';
    creatorId: string;
    runAt: string;
    bodyText: string;
    translateBody?: boolean;
    assetId?: string | null;
    payload?: Record<string, unknown>;
  }>
): Promise<{
  jobs: ScheduledContentJob[];
  errors: Array<{ index: number; error: string }>;
}> {
  return request('/api/scheduled-content/import/commit', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
}

export async function uploadScheduledContentAsset(
  file: File
): Promise<{ asset: ScheduledImportAsset }> {
  const form = new FormData();
  form.append('file', file);
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}/api/scheduled-content/assets`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    asset?: ScheduledImportAsset;
  };
  if (!response.ok) {
    throw uploadResponseError(response, data, 'Upload failed');
  }
  return data as { asset: ScheduledImportAsset };
}

export async function updateScheduledContent(
  id: string,
  payload: { runAt?: string; bodyText?: string }
): Promise<{ job: ScheduledContentJob }> {
  return request(`/api/scheduled-content/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function archiveScheduledMassMessages(): Promise<{ archived: number }> {
  return request('/api/scheduled-content/archive', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function cancelScheduledContent(
  id: string
): Promise<{ ok: boolean }> {
  return request(`/api/scheduled-content/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function fetchScheduledContentAsset(id: string): Promise<Blob> {
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }
  const response = await fetch(`${API_URL}/api/scheduled-content/${id}/asset`, {
    headers,
  });
  if (!response.ok) {
    throw new Error('Image not found');
  }
  return response.blob();
}

export async function startMassUnsendAll(
  creatorId: string,
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  const path =
    platform === '4based'
      ? `/api/creators/${creatorId}/4based/mass-messages/unsend-all`
      : `/api/creators/${creatorId}/maloum/broadcasts/unsend-all`;
  return request(path, { method: 'POST', body: JSON.stringify({}) });
}

export async function getMassUnsendAll(
  creatorId: string,
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  const path =
    platform === '4based'
      ? `/api/creators/${creatorId}/4based/mass-messages/unsend-all`
      : `/api/creators/${creatorId}/maloum/broadcasts/unsend-all`;
  return request(path);
}

export async function stopMassUnsendAll(
  creatorId: string,
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  const path =
    platform === '4based'
      ? `/api/creators/${creatorId}/4based/mass-messages/unsend-all/stop`
      : `/api/creators/${creatorId}/maloum/broadcasts/unsend-all/stop`;
  return request(path, { method: 'POST', body: JSON.stringify({}) });
}

export async function startMassUnsendAllPlatform(
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  return request('/api/creators/mass-messages/unsend-all-platform', {
    method: 'POST',
    body: JSON.stringify({ platform }),
  });
}

export async function getMassUnsendAllPlatform(
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  return request(
    `/api/creators/mass-messages/unsend-all-platform?platform=${encodeURIComponent(platform)}`
  );
}

export async function stopMassUnsendAllPlatform(
  platform: 'maloum' | '4based'
): Promise<{ progress: MassUnsendAllProgress }> {
  return request('/api/creators/mass-messages/unsend-all-platform/stop', {
    method: 'POST',
    body: JSON.stringify({ platform }),
  });
}

