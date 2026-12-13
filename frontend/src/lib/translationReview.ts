import type { TranslationMeta, TranslateProposedInput, TranslationResult } from '@/lib/api';

export const TRANSLATION_MODE_KEY = 'domx_translation_mode';
export const TRANSLATION_WINDOW_KEY = 'domx_translation_context_window';
export const TRANSLATION_SETTINGS_EVENT = 'domx-translation-settings';

export const TRANSLATION_MODES = [
  { value: '', label: 'Default' },
  { value: 'strict', label: 'Strict' },
  { value: 'contextual', label: 'Contextual' },
  { value: 'protected', label: 'Protected' },
] as const;

export const CONTEXT_WINDOWS = ['', '8', '12', '20', '30', '50'] as const;

export interface TranslationReviewState {
  original: string;
  german: string;
  meta: TranslationMeta;
  eventId: string | null;
  request: TranslateProposedInput;
}

export function readStoredTranslationChoice() {
  const mode = localStorage.getItem(TRANSLATION_MODE_KEY) || '';
  const windowRaw = localStorage.getItem(TRANSLATION_WINDOW_KEY) || '';
  const contextWindow = ['8', '12', '20', '30', '50'].includes(windowRaw)
    ? Number(windowRaw)
    : undefined;
  return {
    mode: mode || undefined,
    contextWindow,
  };
}

export function writeStoredTranslationChoice(mode: string, contextWindow: string) {
  if (mode) localStorage.setItem(TRANSLATION_MODE_KEY, mode);
  else localStorage.removeItem(TRANSLATION_MODE_KEY);
  if (contextWindow) localStorage.setItem(TRANSLATION_WINDOW_KEY, contextWindow);
  else localStorage.removeItem(TRANSLATION_WINDOW_KEY);
  window.dispatchEvent(new Event(TRANSLATION_SETTINGS_EVENT));
}

export function shouldPauseTranslation(meta?: TranslationMeta | null): boolean {
  if (!meta || meta.skipped) return false;
  if (meta.requiresReview) return true;
  if (meta.intentChanged) return true;
  if (meta.riskLevel === 'MEDIUM' || meta.riskLevel === 'HIGH' || meta.riskLevel === 'CRITICAL') {
    return true;
  }
  if (meta.classification && meta.classification !== 'CORRECT') return true;
  return false;
}

export function fanContextFrom(input: {
  nickname?: string | null;
  preferredName?: string | null;
}): Record<string, string> | undefined {
  const fanContext: Record<string, string> = {};
  if (input.nickname?.trim()) fanContext.nickname = input.nickname.trim();
  if (input.preferredName?.trim()) fanContext.preferredName = input.preferredName.trim();
  return Object.keys(fanContext).length ? fanContext : undefined;
}

export async function resolveOutgoingTranslation(
  request: TranslateProposedInput,
  translate: (input: TranslateProposedInput) => Promise<TranslationResult>
): Promise<{ action: 'send'; text: string } | { action: 'review'; review: TranslationReviewState }> {
  const result = await translate(request);
  if (shouldPauseTranslation(result.meta)) {
    return {
      action: 'review',
      review: {
        original: request.text,
        german: result.translatedText,
        meta: result.meta,
        eventId: result.eventId,
        request,
      },
    };
  }
  return { action: 'send', text: result.translatedText };
}
