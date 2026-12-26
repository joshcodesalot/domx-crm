import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  ImageIcon,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  Globe,
  FileText,
} from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import AddCreatorModal from '@/components/AddCreatorModal';
import AssignCreatorStaffModal from '@/components/AssignCreatorStaffModal';
import CreatorAvatar from '@/components/CreatorAvatar';
import PlatformIcon from '@/components/PlatformIcon';
import EditCreatorProxyModal from '@/components/EditCreatorProxyModal';
import EditCreatorInfoSheetModal from '@/components/EditCreatorInfoSheetModal';
import RemoveCreatorModal from '@/components/RemoveCreatorModal';
import RenameCreatorModal from '@/components/RenameCreatorModal';
import { useAuth } from '@/context/AuthContext';
import {
  deleteCreator,
  getCreators,
  isFanslyTwofaRequired,
  reconnectFanslyAccountSaved,
  reconnectFourBasedAccountSaved,
  reconnectMaloumAccountSaved,
  refreshMaloumAvatar,
  verifyMaloumSession,
  setCreatorMarketing,
  setCreatorAi,
  type Creator,
  type FanslyTwofaRequired,
} from '@/lib/api';
import { formatPlatformLabel } from '@/lib/formatCreator';

function connectionBadgeClass(status: Creator['connectionStatus']): string {
  if (status === 'connected') {
    return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
  }
  if (status === 'error') {
    return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
  }
  return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
}

function connectionLabel(status: Creator['connectionStatus']): string {
  if (status === 'connected') return 'Connected';
  if (status === 'error') return 'Error';
  return 'Pending';
}

function formatValidatedAt(value: string | null): string | null {
  if (!value) return null;
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return null;
  }
}

export default function ManageCreators() {
  const { hasPermission } = useAuth();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [fanslyTwofa, setFanslyTwofa] = useState<FanslyTwofaRequired | null>(null);
  const [reconnectCreator, setReconnectCreator] = useState<Creator | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Creator | null>(null);
  const [staffTarget, setStaffTarget] = useState<Creator | null>(null);
  const [renameTarget, setRenameTarget] = useState<Creator | null>(null);
  const [proxyTarget, setProxyTarget] = useState<Creator | null>(null);
  const [infoSheetTarget, setInfoSheetTarget] = useState<Creator | null>(null);
  const [refreshingIconId, setRefreshingIconId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);
  const [marketingId, setMarketingId] = useState<string | null>(null);
  const [aiId, setAiId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const canManage = hasPermission('creators.manage');
  const columnCount = canManage ? 7 : 5;

  const loadCreators = useCallback(async () => {
    const { creators: list } = await getCreators();
    setCreators(list);
  }, []);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        await loadCreators();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load creators');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [loadCreators]);

  async function handleRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      await loadCreators();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh creators');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleRefreshIconFromMaloum(creator: Creator) {
    setRefreshingIconId(creator.id);
    setError(null);

    try {
      await refreshMaloumAvatar(creator.id);
      await loadCreators();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to refresh icon from Maloum'
      );
    } finally {
      setRefreshingIconId(null);
    }
  }

  async function handleVerifyMaloumSession(creator: Creator) {
    setVerifyingId(creator.id);
    setError(null);
    try {
      await verifyMaloumSession(creator.id);
      await loadCreators();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to verify Maloum session'
      );
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleReconnect(creator: Creator) {
    if (!creator.accountId) return;

    setFanslyTwofa(null);
    if (!creator.hasSavedCredentials) {
      setReconnectCreator(creator);
      setShowAddModal(true);
      return;
    }

    setReconnectingId(creator.id);
    setError(null);
    try {
      if (creator.platform === 'telegram') {
        setReconnectCreator(creator);
        setShowAddModal(true);
        return;
      }
      if (creator.platform === 'fansly') {
        const result = await reconnectFanslyAccountSaved(creator.id);
        if (isFanslyTwofaRequired(result)) {
          setReconnectCreator(creator);
          setFanslyTwofa(result);
          setShowAddModal(true);
          return;
        }
        await loadCreators();
        return;
      }
      if (creator.platform === '4based') {
        await reconnectFourBasedAccountSaved(creator.id);
      } else {
        const result = await reconnectMaloumAccountSaved(creator.id);
        const avatarUrl = result.creator.avatarUrl;
        const needsAvatarRefresh =
          !avatarUrl ||
          (!avatarUrl.startsWith('/uploads/avatars/') &&
            result.creator.avatarSource !== 'manual');
        if (needsAvatarRefresh) {
          try {
            await refreshMaloumAvatar(creator.id);
          } catch {
            // Non-blocking — reconnect already succeeded
          }
        }
      }
      await loadCreators();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to reconnect account';
      if (
        message.toLowerCase().includes('no saved credentials') ||
        message.toLowerCase().includes('password not correct')
      ) {
        setReconnectCreator(creator);
        setShowAddModal(true);
      }
      setError(message);
    } finally {
      setReconnectingId(null);
    }
  }

  async function handleMarketingToggle(creator: Creator) {
    const enabled = !creator.marketingEnabled;
    setMarketingId(creator.id);
    setError(null);
    try {
      const { creator: updated } = await setCreatorMarketing(creator.id, enabled);
      setCreators((current) =>
        current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update marketing');
    } finally {
      setMarketingId(null);
    }
  }

  async function handleAiToggle(creator: Creator) {
    const enabled = !creator.aiEnabled;
    setAiId(creator.id);
    setError(null);
    try {
      const { creator: updated } = await setCreatorAi(creator.id, enabled);
      setCreators((current) =>
        current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update AI');
    } finally {
      setAiId(null);
    }
  }

  async function handleRemoveConfirm() {
    if (!removeTarget) return;

    setRemoving(true);
    setError(null);
    try {
      await deleteCreator(removeTarget.id);
      setRemoveTarget(null);
      await loadCreators();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove creator');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <AppLayout title="Creators" activePage="creators">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <h2 className="text-2xl font-semibold">Manage Creators</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || loading}
              className="p-2 border border-gray-200 dark:border-white/10 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
              title="Refresh"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setReconnectCreator(null);
                  setShowAddModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-brand-600 hover:bg-brand-500 rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                Add Creator
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 rounded-lg">
            {error}
          </div>
        )}

        <p className="text-xs text-gray-400 mb-2 sm:hidden">Swipe horizontally to see every column.</p>
        <div className="table-scroll border border-gray-200 dark:border-white/10 rounded-xl overflow-x-auto surface-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.02]">
                <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                  Creator
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                  Platform
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                  Status
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                  Validated
                </th>
                {canManage && (
                  <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                    Marketing
                  </th>
                )}
                {canManage && (
                  <th className="text-left px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                    AI
                  </th>
                )}
                {canManage && (
                  <th className="text-right px-4 py-3 font-medium text-gray-500 dark:text-gray-400">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={columnCount}
                    className="px-4 py-8 text-center text-gray-400"
                  >
                    Loading…
                  </td>
                </tr>
              ) : creators.length === 0 ? (
                <tr>
                  <td
                    colSpan={columnCount}
                    className="px-4 py-8 text-center text-gray-400"
                  >
                    No creators yet.
                  </td>
                </tr>
              ) : (
                creators.map((creator) => (
                  <tr
                    key={creator.id}
                    className="border-b border-gray-100 dark:border-white/5 last:border-0"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <CreatorAvatar
                          displayName={creator.displayName}
                          avatarUrl={creator.avatarUrl}
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                          initialsClassName="w-9 h-9 rounded-full bg-orange-100 flex items-center justify-center shrink-0 text-orange-600 font-bold text-sm"
                        />
                        <div className="min-w-0">
                          <p className="font-medium truncate inline-flex items-center gap-1.5">
                            <PlatformIcon platform={creator.platform} />
                            <span className="truncate">{creator.displayName}</span>
                          </p>
                          <p className="text-xs text-gray-400 truncate">
                            {creator.username ? `@${creator.username}` : ''}
                            {creator.username ? ' · ' : ''}
                            {creator.platform === 'telegram'
                              ? 'No proxy'
                              : creator.hasCustomProxy
                                ? 'Custom proxy'
                                : '.env proxy'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5">
                        <PlatformIcon platform={creator.platform} />
                        {formatPlatformLabel(creator.platform)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full ${connectionBadgeClass(
                          creator.connectionStatus
                        )}`}
                      >
                        {connectionLabel(creator.connectionStatus)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500 dark:text-gray-400">
                      {formatValidatedAt(creator.lastValidatedAt) || '—'}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(creator.marketingEnabled)}
                          disabled={marketingId === creator.id}
                          title={
                            creator.marketingEnabled
                              ? 'Shown on the Marketing page'
                              : 'Hidden from the Marketing page'
                          }
                          onClick={() => void handleMarketingToggle(creator)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${
                            creator.marketingEnabled
                              ? 'bg-brand-600'
                              : 'bg-gray-200 dark:bg-white/15'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              creator.marketingEnabled ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </td>
                    )}
                    {canManage && (
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(creator.aiEnabled)}
                          disabled={aiId === creator.id}
                          title={
                            creator.aiEnabled
                              ? 'AI warmup is on for this creator'
                              : 'AI warmup is off for this creator'
                          }
                          onClick={() => void handleAiToggle(creator)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${
                            creator.aiEnabled
                              ? 'bg-brand-600'
                              : 'bg-gray-200 dark:bg-white/15'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              creator.aiEnabled ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </td>
                    )}
                    {canManage && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-0.5">
                          {creator.accountId && (
                            <button
                              type="button"
                              className="p-1.5 text-gray-400 hover:text-amber-500 dark:hover:text-amber-400 rounded-md hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title={
                                creator.platform === 'telegram'
                                  ? 'Reconnect Telegram account'
                                  : creator.hasSavedCredentials
                                  ? creator.platform === '4based'
                                    ? 'Reconnect 4based with saved password'
                                    : creator.platform === 'fansly'
                                      ? 'Reconnect Fansly with saved password'
                                      : 'Reconnect Maloum with saved password'
                                  : creator.platform === '4based'
                                    ? 'Reconnect 4based account'
                                    : creator.platform === 'fansly'
                                      ? 'Reconnect Fansly account'
                                      : 'Reconnect Maloum account'
                              }
                              disabled={reconnectingId === creator.id}
                              onClick={() => void handleReconnect(creator)}
                            >
                              <RefreshCw
                                className={`w-4 h-4 ${
                                  reconnectingId === creator.id ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                          )}
                          {creator.platform === 'maloum' && creator.accountId && (
                            <button
                              type="button"
                              className="p-1.5 text-gray-400 hover:text-sky-500 dark:hover:text-sky-400 rounded-md hover:bg-sky-50 dark:hover:bg-sky-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Verify Maloum session (API)"
                              disabled={verifyingId === creator.id}
                              onClick={() => void handleVerifyMaloumSession(creator)}
                            >
                              <ShieldCheck
                                className={`w-4 h-4 ${verifyingId === creator.id ? 'animate-pulse' : ''}`}
                              />
                            </button>
                          )}
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-purple-500 dark:hover:text-purple-400 rounded-md hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Refresh Icon from Maloum"
                            disabled={
                              creator.platform !== 'maloum' ||
                              refreshingIconId === creator.id
                            }
                            onClick={() => void handleRefreshIconFromMaloum(creator)}
                          >
                            <ImageIcon
                              className={`w-4 h-4 ${refreshingIconId === creator.id ? 'animate-pulse' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 rounded-md hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-colors"
                            title="Rename creator"
                            onClick={() => setRenameTarget(creator)}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-violet-500 dark:hover:text-violet-400 rounded-md hover:bg-violet-50 dark:hover:bg-violet-900/20 transition-colors"
                            title="Edit AI info sheet"
                            onClick={() => setInfoSheetTarget(creator)}
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          {creator.platform !== 'telegram' && (
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 rounded-md hover:bg-sky-50 dark:hover:bg-sky-900/20 transition-colors"
                            title={
                              creator.hasCustomProxy
                                ? 'Edit custom proxy'
                                : 'Add proxy (currently using .env)'
                            }
                            onClick={() => setProxyTarget(creator)}
                          >
                            <Globe className="w-4 h-4" />
                          </button>
                          )}
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-emerald-500 dark:hover:text-emerald-400 rounded-md hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
                            title="Manage staff"
                            onClick={() => setStaffTarget(creator)}
                          >
                            <Users className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            className="p-1.5 text-gray-400 hover:text-red-500 dark:hover:text-red-400 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                            title="Remove creator"
                            onClick={() => setRemoveTarget(creator)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal && (
        <AddCreatorModal
          reconnectCreator={reconnectCreator}
          fanslyTwofa={fanslyTwofa}
          onClose={() => {
            setShowAddModal(false);
            setReconnectCreator(null);
            setFanslyTwofa(null);
          }}
          onSaved={loadCreators}
        />
      )}

      {staffTarget && (
        <AssignCreatorStaffModal
          creator={staffTarget}
          onClose={() => setStaffTarget(null)}
          onSaved={loadCreators}
        />
      )}

      {renameTarget && (
        <RenameCreatorModal
          creatorId={renameTarget.id}
          currentDisplayName={renameTarget.displayName}
          onClose={() => setRenameTarget(null)}
          onSaved={loadCreators}
        />
      )}

      {proxyTarget && (
        <EditCreatorProxyModal
          creator={proxyTarget}
          onClose={() => setProxyTarget(null)}
          onSaved={loadCreators}
        />
      )}

      {infoSheetTarget && (
        <EditCreatorInfoSheetModal
          creatorId={infoSheetTarget.id}
          creatorName={infoSheetTarget.displayName}
          currentInfoSheet={infoSheetTarget.aiInfoSheet || ''}
          onClose={() => setInfoSheetTarget(null)}
          onSaved={loadCreators}
        />
      )}

      {removeTarget && (
        <RemoveCreatorModal
          creatorName={removeTarget.displayName}
          removing={removing}
          onClose={() => !removing && setRemoveTarget(null)}
          onConfirm={handleRemoveConfirm}
        />
      )}
    </AppLayout>
  );
}
