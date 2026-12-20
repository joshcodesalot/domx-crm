import { useCallback, useEffect, useRef, useState } from 'react';
import { Languages, Loader2, Sparkles } from 'lucide-react';
import {
  suggestReply,
  type SuggestReplyOption,
  type TranslateHistoryItem,
} from '@/lib/api';

export interface SuggestReplyToolbarButtonProps {
  creatorId: string;
  platform: 'maloum' | 'fansly' | 'telegram';
  disabled?: boolean;
  getMessages: () => TranslateHistoryItem[];
  getFanNotes?: () => Promise<string> | string;
  getFanNickname?: () => Promise<string | null> | string | null;
  fanNickname?: string | null;
  onApply: (text: string) => void;
}

export default function SuggestReplyToolbarButton({
  creatorId,
  platform,
  disabled = false,
  getMessages,
  getFanNotes,
  getFanNickname,
  fanNickname = null,
  onApply,
}: SuggestReplyToolbarButtonProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestReplyOption[] | null>(
    null
  );

  const loadSuggestions = useCallback(async () => {
    const messages = getMessages();
    if (messages.length === 0) {
      setError('Open a chat with messages first');
      setSuggestions(null);
      return;
    }

    setLoading(true);
    setError(null);
    setSuggestions(null);
    try {
      let fanNotes = '';
      if (getFanNotes) {
        fanNotes = (await getFanNotes()) || '';
      }
      let nickname = fanNickname || '';
      if (getFanNickname) {
        nickname = (await getFanNickname()) || '';
      }
      const result = await suggestReply({
        creatorId,
        platform,
        messages,
        fanNotes,
        fanNickname: nickname || undefined,
      });
      setSuggestions(result.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to draft replies');
    } finally {
      setLoading(false);
    }
  }, [creatorId, platform, getMessages, getFanNotes, getFanNickname, fanNickname]);

  useEffect(() => {
    if (!open) return;
    void loadSuggestions();
    // Only draft when the popover opens; Refresh reloads explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function handleApply(option: SuggestReplyOption) {
    onApply(option.text);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-40"
        title="Suggest reply"
        aria-label="Suggest reply"
        aria-expanded={open}
      >
        <Sparkles className="w-4 h-4" />
        <span className="text-xs font-medium hidden sm:inline">Suggest</span>
      </button>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#151515] shadow-xl z-[70] overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gray-800 dark:text-zinc-200">
              Suggest reply
            </p>
            <button
              type="button"
              onClick={() => void loadSuggestions()}
              disabled={loading}
              className="text-[11px] text-domx-600 dark:text-domx-400 hover:underline disabled:opacity-40"
            >
              Refresh
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto p-2 space-y-2">
            {loading && (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-500 dark:text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                Drafting replies…
              </div>
            )}

            {!loading && error && (
              <p className="text-xs text-red-400 px-2 py-3">{error}</p>
            )}

            {!loading &&
              !error &&
              suggestions?.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleApply(option)}
                  className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 hover:border-domx-500/40 hover:bg-gray-50 dark:hover:bg-zinc-800/60 px-3 py-2.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-semibold text-gray-900 dark:text-white">
                      {option.label}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-zinc-500">
                      {option.id === 'rapport' ? 'Tame' : 'Bolder'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-900 dark:text-zinc-100 leading-relaxed">
                    {option.text}
                  </p>
                  {option.translation && (
                    <p className="mt-1.5 pt-1.5 border-t border-gray-200 dark:border-zinc-700 text-[11px] italic text-gray-500 dark:text-zinc-400 flex items-start gap-1.5">
                      <Languages className="w-3 h-3 shrink-0 mt-0.5" />
                      <span className="whitespace-pre-wrap break-words">
                        {option.translation}
                      </span>
                    </p>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
