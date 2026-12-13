import { useState } from 'react';
import type { TranslationMeta } from '@/lib/api';

const RISK_CLASS: Record<string, string> = {
  LOW: 'text-gray-500 dark:text-zinc-400',
  MEDIUM: 'text-amber-600 dark:text-amber-400',
  HIGH: 'text-orange-600 dark:text-orange-400',
  CRITICAL: 'text-red-600 dark:text-red-400',
};

export default function TranslationReviewStrip({
  original,
  german,
  meta,
  busy = false,
  onAccept,
  onReject,
  onRegenerate,
}: {
  original: string;
  german: string;
  meta: TranslationMeta;
  busy?: boolean;
  onAccept: (german: string, edited: boolean) => void;
  onReject: () => void;
  onRegenerate: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(german);
  const [open, setOpen] = useState(
    meta.requiresReview || meta.riskLevel === 'HIGH' || meta.riskLevel === 'CRITICAL'
  );
  const [copied, setCopied] = useState(false);
  const riskClass = RISK_CLASS[meta.riskLevel] || RISK_CLASS.LOW;
  const scores = Object.entries(meta.confidence || {}).filter(([, value]) => value != null);

  async function copyGerman() {
    const text = editing ? draft : german;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mb-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/5 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className={`font-semibold uppercase tracking-wide ${riskClass}`}>
          {meta.riskLevel} · {meta.mode}
          {meta.requiresReview ? ' · review' : ''}
        </p>
        <button
          type="button"
          className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Hide' : 'Details'}
        </button>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm text-gray-900 dark:text-white">
        {editing ? draft : german}
      </p>
      {open && (
        <div className="mt-2 space-y-1 text-gray-600 dark:text-zinc-400">
          <p>
            <span className="font-medium text-gray-800 dark:text-zinc-200">Original: </span>
            {original}
          </p>
          <p>
            {meta.classification.replace(/_/g, ' ').toLowerCase()}
            {meta.intentChanged ? ' · meaning changed' : ''}
            {meta.correctionReason ? ` · ${meta.correctionReason}` : ''}
          </p>
          {scores.length > 0 && (
            <p>
              Confidence estimates:{' '}
              {scores.map(([key, value]) => `${key} ${value}`).join(' · ')}
            </p>
          )}
          <p>Classifications are estimates for review, not a record of a mistake.</p>
        </div>
      )}
      {editing && (
        <textarea
          aria-label="Edit translation"
          className="mt-2 w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-2 py-1 text-sm"
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy || !(editing ? draft.trim() : german)}
          className="rounded-lg bg-domx-600 px-2 py-1 font-medium text-white disabled:opacity-50"
          onClick={() => onAccept((editing ? draft : german).trim(), editing && draft.trim() !== german)}
        >
          Accept
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg border border-gray-200 dark:border-white/10 px-2 py-1"
          onClick={onReject}
        >
          Reject
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg border border-gray-200 dark:border-white/10 px-2 py-1"
          onClick={() => {
            setEditing((value) => !value);
            setDraft(german);
          }}
        >
          {editing ? 'Cancel edit' : 'Edit'}
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg border border-gray-200 dark:border-white/10 px-2 py-1"
          onClick={onRegenerate}
        >
          Regenerate
        </button>
        <button
          type="button"
          className="rounded-lg border border-gray-200 dark:border-white/10 px-2 py-1"
          onClick={() => void copyGerman()}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
