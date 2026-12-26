import { useCallback, useEffect, useState } from 'react';
import {
  getAiWarmupConversation,
  resumeAiWarmupConversation,
} from '@/lib/api';

function scoreLabel(horniness: number | null | undefined, readiness: number | null | undefined) {
  if (horniness == null && readiness == null) return '';
  const parts = [];
  if (horniness != null) parts.push(`H ${horniness}`);
  if (readiness != null) parts.push(`R ${readiness}`);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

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
  const [horniness, setHorniness] = useState<number | null>(null);
  const [readiness, setReadiness] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!creatorId || !chatId) {
      setAiEnabled(false);
      setPaused(false);
      setPauseReason(null);
      setHorniness(null);
      setReadiness(null);
      return;
    }
    try {
      const result = await getAiWarmupConversation(creatorId, platform, chatId);
      setAiEnabled(Boolean(result.aiEnabled));
      setPaused(Boolean(result.conversation?.paused));
      setPauseReason(result.conversation?.pauseReason || null);
      setHorniness(
        result.conversation?.horniness == null ? null : Number(result.conversation.horniness)
      );
      setReadiness(
        result.conversation?.readiness == null ? null : Number(result.conversation.readiness)
      );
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

  const scores = scoreLabel(horniness, readiness);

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
        title={
          pauseReason
            ? `AI paused: ${pauseReason}${scores ? ` · horniness/readiness${scores}` : ''}`
            : 'AI paused'
        }
      >
        AI paused · Resume{scores}
      </button>
    );
  }

  return (
    <span
      className="inline-flex items-center px-2 py-1 rounded-lg text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20"
      title={scores ? `Horniness and readiness${scores}` : 'AI warmup is on'}
    >
      AI on{scores}
    </span>
  );
}
