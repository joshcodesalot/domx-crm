import { useCallback, useEffect, useState } from 'react';
import {
  getAiWarmupConversation,
  resumeAiWarmupConversation,
} from '@/lib/api';

export default function AiWarmupChatBadge({
  creatorId,
  platform,
  chatId,
}: {
  creatorId: string;
  platform: 'maloum' | 'fansly' | 'telegram' | '4based';
  chatId: string | null | undefined;
}) {
  const [aiEnabled, setAiEnabled] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!creatorId || !chatId) {
      setAiEnabled(false);
      setPaused(false);
      setPauseReason(null);
      return;
    }
    try {
      const result = await getAiWarmupConversation(creatorId, platform, chatId);
      setAiEnabled(Boolean(result.aiEnabled));
      setPaused(Boolean(result.conversation?.paused));
      setPauseReason(result.conversation?.pauseReason || null);
    } catch {
      setAiEnabled(false);
    }
  }, [creatorId, platform, chatId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!aiEnabled || !chatId) return null;

  async function handleResume() {
    if (!chatId) return;
    setBusy(true);
    try {
      await resumeAiWarmupConversation(creatorId, platform, chatId);
      setPaused(false);
      setPauseReason(null);
    } finally {
      setBusy(false);
    }
  }

  if (paused) {
    return (
      <button
        type="button"
        onClick={() => void handleResume()}
        disabled={busy}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
        title={pauseReason ? `AI paused: ${pauseReason}` : 'AI paused'}
      >
        AI paused · Resume
      </button>
    );
  }

  return (
    <span className="inline-flex items-center px-2 py-1 rounded-lg text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20">
      AI on
    </span>
  );
}
