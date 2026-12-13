import { useEffect, useState } from 'react';
import {
  CONTEXT_WINDOWS,
  readStoredTranslationChoice,
  TRANSLATION_MODES,
  TRANSLATION_SETTINGS_EVENT,
  writeStoredTranslationChoice,
} from '@/lib/translationReview';

const selectClass =
  'rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-xs text-gray-800 dark:text-zinc-200 px-2 py-1';

export default function TranslationModeSelects({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState('');
  const [contextWindow, setContextWindow] = useState('');

  useEffect(() => {
    const sync = () => {
      const stored = readStoredTranslationChoice();
      setMode(stored.mode || '');
      setContextWindow(stored.contextWindow ? String(stored.contextWindow) : '');
    };
    sync();
    window.addEventListener(TRANSLATION_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(TRANSLATION_SETTINGS_EVENT, sync);
  }, []);

  function update(nextMode: string, nextWindow: string) {
    setMode(nextMode);
    setContextWindow(nextWindow);
    writeStoredTranslationChoice(nextMode, nextWindow);
  }

  return (
    <div className={compact ? 'flex items-center gap-2' : 'grid grid-cols-2 gap-2'}>
      <label className={compact ? 'inline-flex items-center gap-1.5' : 'block'}>
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
          Mode
        </span>
        <select
          aria-label="Translation mode"
          className={`${selectClass} ${compact ? '' : 'mt-1 w-full'}`}
          value={mode}
          onChange={(event) => update(event.target.value, contextWindow)}
        >
          {TRANSLATION_MODES.map((option) => (
            <option key={option.value || 'default'} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className={compact ? 'inline-flex items-center gap-1.5' : 'block'}>
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
          Context
        </span>
        <select
          aria-label="Context window"
          className={`${selectClass} ${compact ? '' : 'mt-1 w-full'}`}
          value={contextWindow}
          onChange={(event) => update(mode, event.target.value)}
        >
          {CONTEXT_WINDOWS.map((value) => (
            <option key={value || 'default'} value={value}>
              {value ? `${value} messages` : 'Default'}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
