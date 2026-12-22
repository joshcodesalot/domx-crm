import { WorkspaceDrawer, WorkspaceDrawerButton } from '@/components/WorkspaceDrawer';
import AppShell from '@/components/AppShell';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Image as ImageIcon,
  Loader2,
  Megaphone,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import CreatorAvatar from '@/components/CreatorAvatar';
import ScheduleDateTimePicker from '@/components/ScheduleDateTimePicker';
import TelegramVaultModal from '@/components/telegram/TelegramVaultModal';
import { useConfirm } from '@/context/ConfirmDialogContext';
import { useCreatorLive } from '@/context/CreatorLiveContext';
import { useToast } from '@/context/ToastContext';
import {
  cancelScheduledContent,
  createScheduledContent,
  listScheduleSettings,
  listScheduledContent,
  listTelegramChannels,
  telegramVaultMediaUrl,
  updateScheduleSettings,
  type ScheduledContentJob,
  type TelegramChannel,
  type TelegramVaultItem,
} from '@/lib/api';
import {
  berlinDateTimeLabel,
  berlinNowParts,
  berlinWallToIso,
  useStaffTimeZone,
} from '@/lib/berlinTime';
import telegramIcon from '@/assets/telegram_icon.svg';

function jobStatusClass(status: ScheduledContentJob['status']): string {
  if (status === 'sent') return 'text-emerald-500';
  if (status === 'pending' || status === 'running') return 'text-amber-500';
  if (status === 'failed' || status === 'cancelled') return 'text-red-400';
  return 'text-gray-400';
}

function vaultIdsFromJob(job: ScheduledContentJob): string[] {
  const payload = job.payload || {};
  if (Array.isArray(payload.vaultIds)) {
    return payload.vaultIds.map((id) => String(id || '')).filter(Boolean);
  }
  if (payload.vaultId) return [String(payload.vaultId)];
  return [];
}

export default function TelegramChannelSchedule() {
  const { toast } = useToast();
  const confirm = useConfirm();
  const timeZone = useStaffTimeZone();
  const berlin = berlinNowParts(timeZone);
  const { creators, creatorsLoading } = useCreatorLive({
    platform: 'telegram',
    wantBadges: false,
  });
  const [selectedCreatorId, setSelectedCreatorId] = useState<string | null>(null);
  const [channels, setChannels] = useState<TelegramChannel[]>([]);
  const [savedPeerId, setSavedPeerId] = useState('');
  const [savedTitle, setSavedTitle] = useState('');
  const [channelsLoading, setChannelsLoading] = useState(false);
  const [savingChannel, setSavingChannel] = useState(false);
  const [jobs, setJobs] = useState<ScheduledContentJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [vaultItems, setVaultItems] = useState<TelegramVaultItem[]>([]);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(berlin.date);
  const [scheduleTime, setScheduleTime] = useState(berlin.time);
  const [scheduling, setScheduling] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [calendarReloadToken, setCalendarReloadToken] = useState(0);

  const selectedCreator = useMemo(
    () => creators.find((c) => c.id === selectedCreatorId) || null,
    [creators, selectedCreatorId]
  );
  const selectedChannel = useMemo(
    () => channels.find((channel) => channel.peerId === savedPeerId) || null,
    [channels, savedPeerId]
  );
  const postableChannels = useMemo(
    () => channels.filter((channel) => channel.canPost),
    [channels]
  );
  const canSchedule = Boolean(
    selectedCreatorId &&
      savedPeerId &&
      selectedChannel?.canPost &&
      (caption.trim() || vaultItems.length > 0) &&
      scheduleDate &&
      scheduleTime &&
      !scheduling
  );

  useEffect(() => {
    setSelectedCreatorId((prev) => {
      if (prev && creators.some((c) => c.id === prev)) return prev;
      return creators[0]?.id || null;
    });
  }, [creators]);

  const loadCreatorState = useCallback(async () => {
    if (!selectedCreatorId) return;
    setChannelsLoading(true);
    setJobsLoading(true);
    setError(null);
    try {
      const [channelRes, settingsRes, jobRes] = await Promise.all([
        listTelegramChannels(selectedCreatorId),
        listScheduleSettings(),
        listScheduledContent({ creatorId: selectedCreatorId, kind: 'channel_post' }),
      ]);
      const nextChannels = channelRes.channels || [];
      setChannels(nextChannels);
      const settings = (settingsRes.settings || []).find(
        (row) => row.creatorId === selectedCreatorId
      );
      const peerId = String(settings?.telegramChannelPeerId || '');
      setSavedPeerId(peerId);
      setSavedTitle(String(settings?.telegramChannelTitle || ''));
      setJobs(jobRes.jobs || []);
      setCalendarReloadToken((n) => n + 1);
    } catch (err) {
      setChannels([]);
      setJobs([]);
      setSavedPeerId('');
      setSavedTitle('');
      setError(err instanceof Error ? err.message : 'Failed to load channel schedule');
    } finally {
      setChannelsLoading(false);
      setJobsLoading(false);
    }
  }, [selectedCreatorId]);

  useEffect(() => {
    setChannels([]);
    setJobs([]);
    setSavedPeerId('');
    setSavedTitle('');
    setCaption('');
    setVaultItems([]);
    setVaultOpen(false);
    setError(null);
    if (!selectedCreatorId) return;
    void loadCreatorState();
  }, [selectedCreatorId, loadCreatorState]);

  const handleChannelChange = useCallback(
    async (peerId: string) => {
      if (!selectedCreatorId || savingChannel) return;
      const channel = channels.find((item) => item.peerId === peerId) || null;
      if (peerId && channel && !channel.canPost) {
        toast.error('This account cannot post to that channel');
        return;
      }
      setSavingChannel(true);
      try {
        const result = await updateScheduleSettings(selectedCreatorId, {
          telegramChannelPeerId: peerId || null,
          telegramChannelTitle: channel?.displayName || channel?.title || null,
        });
        setSavedPeerId(String(result.settings.telegramChannelPeerId || ''));
        setSavedTitle(String(result.settings.telegramChannelTitle || ''));
        toast.success(
          peerId
            ? `Saved channel ${channel?.displayName || channel?.title || ''}`.trim()
            : 'Cleared saved channel'
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to save channel');
      } finally {
        setSavingChannel(false);
      }
    },
    [selectedCreatorId, savingChannel, channels, toast]
  );

  const handleSchedule = useCallback(async () => {
    if (!selectedCreatorId || !canSchedule) return;
    setScheduling(true);
    try {
      await createScheduledContent({
        kind: 'channel_post',
        creatorId: selectedCreatorId,
        platform: 'telegram',
        runAt: berlinWallToIso(scheduleDate, scheduleTime, timeZone),
        bodyText: caption.trim(),
        translateBody: false,
        payload: {
          vaultIds: vaultItems.map((item) => item.id),
        },
      });
      setCaption('');
      setVaultItems([]);
      toast.success(`Channel post scheduled (${timeZone})`);
      await loadCreatorState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to schedule channel post');
    } finally {
      setScheduling(false);
    }
  }, [
    selectedCreatorId,
    canSchedule,
    scheduleDate,
    scheduleTime,
    timeZone,
    caption,
    vaultItems,
    toast,
    loadCreatorState,
  ]);

  const handleCancel = useCallback(
    async (job: ScheduledContentJob) => {
      if (cancellingId) return;
      const ok = await confirm({
        title: 'Cancel scheduled post?',
        message: 'This channel post will not be sent.',
        confirmLabel: 'Cancel post',
        variant: 'danger',
      });
      if (!ok) return;
      setCancellingId(job.id);
      try {
        await cancelScheduledContent(job.id);
        toast.success('Scheduled post cancelled');
        await loadCreatorState();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to cancel post');
      } finally {
        setCancellingId(null);
      }
    },
    [cancellingId, confirm, toast, loadCreatorState]
  );

  const upcoming = jobs
    .filter((job) => job.status === 'pending' || job.status === 'running')
    .slice()
    .sort((a, b) => new Date(a.runAt).getTime() - new Date(b.runAt).getTime());
  const history = jobs
    .filter((job) => job.status !== 'pending' && job.status !== 'running')
    .slice()
    .sort((a, b) => new Date(b.runAt).getTime() - new Date(a.runAt).getTime());

  return (
    <AppShell
      title="Channel Schedule"
      activePage="chatter"
      bleed
      headerExtras={
        <>
          <WorkspaceDrawerButton
            id="telegram-channel-accounts"
            size="lg"
            label="Creators"
            className="lg:hidden"
          />
        </>
      }
    >
      <WorkspaceDrawer
        id="telegram-channel-accounts"
        size="lg"
        className="w-64 border-r border-gray-200 dark:border-zinc-800/60 flex flex-col shrink-0 bg-white/50 dark:bg-zinc-950/50"
      >
        <div className="h-16 px-4 border-b border-gray-200 dark:border-zinc-800/60 flex items-center gap-2">
          <img src={telegramIcon} alt="" className="w-5 h-5 rounded-full" />
          <span className="text-sm font-semibold text-gray-900 dark:text-white">
            Channel Schedule
          </span>
        </div>
        <div data-drawer-list className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {creatorsLoading && (
            <p className="text-xs text-gray-500 dark:text-zinc-500 p-3">Loading creators…</p>
          )}
          {!creatorsLoading && creators.length === 0 && (
            <p className="text-xs text-gray-500 dark:text-zinc-500 p-3">
              No Telegram creators yet. Connect one from Manage Creators.
            </p>
          )}
          {creators.map((creator) => {
            const active = selectedCreatorId === creator.id;
            return (
              <button
                key={creator.id}
                type="button"
                onClick={() => setSelectedCreatorId(creator.id)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-all ${
                  active
                    ? 'bg-gray-100 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-700/50'
                    : 'hover:bg-gray-100 dark:hover:bg-zinc-800/30 border border-transparent'
                }`}
              >
                <CreatorAvatar
                  avatarUrl={creator.avatarUrl}
                  displayName={creator.displayName}
                  className="w-10 h-10 rounded-full object-cover shrink-0"
                  initialsClassName="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 bg-gradient-to-br from-sky-400 to-blue-600"
                />
                <span
                  className={`text-sm truncate ${
                    active
                      ? 'font-semibold text-gray-900 dark:text-white'
                      : 'font-medium text-gray-700 dark:text-zinc-300'
                  }`}
                >
                  {creator.displayName}
                </span>
              </button>
            );
          })}
        </div>
      </WorkspaceDrawer>

      <main className="flex-1 min-w-0 min-h-0 flex flex-col">
        {!selectedCreatorId ? (
          <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
            Select a creator
          </div>
        ) : (
          <>
            <div className="h-16 px-4 md:px-6 border-b border-gray-200 dark:border-zinc-800/60 flex items-center justify-between gap-3 shrink-0 bg-white/80 dark:bg-zinc-950/80">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-600/20 flex items-center justify-center border border-sky-500/30">
                  <Megaphone className="w-4 h-4 text-sky-500" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                    {selectedCreator?.displayName || 'Creator'} — Channel Schedule
                  </h1>
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    Save one channel, then schedule captions and vault media
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadCreatorState()}
                className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800"
                title="Refresh"
              >
                <RefreshCw
                  className={`w-4 h-4 ${channelsLoading || jobsLoading ? 'animate-spin' : ''}`}
                />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {error && <p className="text-sm text-red-400">{error}</p>}

              <section className="rounded-2xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-4 space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                  Posting channel
                </h2>
                {channelsLoading && channels.length === 0 ? (
                  <div className="flex justify-center py-6">
                    <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
                  </div>
                ) : channels.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-zinc-500">
                    No channels found for this creator. Open a channel in Telegram Chat first,
                    then refresh.
                  </p>
                ) : (
                  <>
                    <label className="block text-sm space-y-1">
                      <span className="text-xs text-gray-500 dark:text-zinc-500">
                        Default channel
                      </span>
                      <select
                        value={savedPeerId}
                        disabled={savingChannel}
                        onChange={(e) => void handleChannelChange(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm"
                      >
                        <option value="">Select a channel</option>
                        {channels.map((channel) => (
                          <option
                            key={channel.peerId}
                            value={channel.peerId}
                            disabled={!channel.canPost}
                          >
                            {channel.displayName || channel.title}
                            {channel.canPost ? '' : ' (cannot post)'}
                          </option>
                        ))}
                      </select>
                    </label>
                    {savedPeerId && !selectedChannel && (
                      <p className="text-xs text-amber-500">
                        Saved channel {savedTitle || savedPeerId} is no longer in the dialog
                        list. Pick another channel.
                      </p>
                    )}
                    {selectedChannel && !selectedChannel.canPost && (
                      <p className="text-xs text-amber-500">
                        This account can no longer post to {selectedChannel.displayName}.
                      </p>
                    )}
                    {postableChannels.length === 0 && (
                      <p className="text-xs text-amber-500">
                        This account is not an admin with post rights on any listed channel.
                      </p>
                    )}
                  </>
                )}
              </section>

              <section className="rounded-2xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-4 space-y-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                  Schedule post
                </h2>
                <label className="block text-sm space-y-1">
                  <span className="text-xs text-gray-500 dark:text-zinc-500">Caption</span>
                  <textarea
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    rows={4}
                    placeholder="Write the channel post"
                    className="w-full rounded-lg border border-gray-200 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm resize-y min-h-[96px]"
                  />
                </label>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-gray-500 dark:text-zinc-500">Vault media</span>
                    <button
                      type="button"
                      onClick={() => setVaultOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-gray-200 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      {vaultItems.length ? 'Change vault media' : 'Attach from vault'}
                    </button>
                  </div>
                  {vaultItems.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-500">
                      Optional. Attach photos, videos, or voice from this creator’s vault.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {vaultItems.map((item) => (
                        <div
                          key={item.id}
                          className="relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-700 bg-gray-100 dark:bg-zinc-900"
                        >
                          <img
                            src={telegramVaultMediaUrl(selectedCreatorId, item.id, 'thumb')}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setVaultItems((prev) => prev.filter((row) => row.id !== item.id))
                            }
                            className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/60 text-white"
                            title="Remove"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <ScheduleDateTimePicker
                  date={scheduleDate}
                  time={scheduleTime}
                  onDateChange={setScheduleDate}
                  onTimeChange={setScheduleTime}
                  platformFilter="telegram"
                  kindFilter="channel_post"
                  reloadToken={calendarReloadToken}
                />

                <button
                  type="button"
                  disabled={!canSchedule}
                  onClick={() => void handleSchedule()}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-domx-600 text-white font-semibold text-sm hover:bg-domx-500 shadow-lg shadow-domx-600/20 disabled:opacity-40"
                >
                  {scheduling ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CalendarDays className="w-4 h-4" />
                  )}
                  Schedule post
                </button>
                {!savedPeerId && (
                  <p className="text-xs text-gray-500 dark:text-zinc-500 text-center">
                    Select a channel before scheduling.
                  </p>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                  Upcoming
                </h2>
                {jobsLoading && upcoming.length === 0 ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
                  </div>
                ) : upcoming.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-zinc-500">
                    No upcoming channel posts.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {upcoming.map((job) => (
                      <article
                        key={job.id}
                        className="p-3 bg-white dark:bg-zinc-900/40 border border-gray-200 dark:border-zinc-800 rounded-md flex justify-between items-center gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                            {String(job.payload?.channelTitle || savedTitle || 'Channel')} ·{' '}
                            <span className={jobStatusClass(job.status)}>{job.status}</span>
                          </p>
                          <p className="text-xs text-gray-500 mt-1">
                            {berlinDateTimeLabel(job.runAt, timeZone)}
                            {vaultIdsFromJob(job).length
                              ? ` · ${vaultIdsFromJob(job).length} vault item${
                                  vaultIdsFromJob(job).length === 1 ? '' : 's'
                                }`
                              : ''}
                          </p>
                          {job.bodyText && (
                            <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1 line-clamp-2">
                              {job.bodyText}
                            </p>
                          )}
                        </div>
                        {job.status === 'pending' && (
                          <button
                            type="button"
                            disabled={Boolean(cancellingId)}
                            onClick={() => void handleCancel(job)}
                            className="p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
                            title="Cancel"
                          >
                            {cancellingId === job.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {history.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                    History
                  </h2>
                  <div className="space-y-2">
                    {history.map((job) => (
                      <article
                        key={job.id}
                        className="p-3 bg-white dark:bg-zinc-900/40 border border-gray-200 dark:border-zinc-800 rounded-md"
                      >
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                          {String(job.payload?.channelTitle || savedTitle || 'Channel')} ·{' '}
                          <span className={jobStatusClass(job.status)}>{job.status}</span>
                        </p>
                        <p className="text-xs text-gray-500 mt-1">
                          {berlinDateTimeLabel(job.runAt, timeZone)}
                        </p>
                        {job.bodyText && (
                          <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1 line-clamp-2">
                            {job.bodyText}
                          </p>
                        )}
                        {job.lastError && (
                          <p className="text-xs text-red-400 mt-1">{job.lastError}</p>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </main>

      {vaultOpen && selectedCreatorId && (
        <TelegramVaultModal
          creatorId={selectedCreatorId}
          fanId={savedPeerId || null}
          selectedItems={vaultItems}
          onChangeSelected={setVaultItems}
          onClose={() => setVaultOpen(false)}
        />
      )}
    </AppShell>
  );
}
