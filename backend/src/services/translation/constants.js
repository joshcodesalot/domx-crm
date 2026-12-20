const PROMPT_VERSION = '2026-12-19.v4';
const DEFAULT_TOP_P = 0.9;

const TRANSLATION_MODES = ['strict', 'contextual', 'protected'];
const CONTEXT_WINDOWS = [8, 12, 20, 30, 50];
const DEFAULT_MODE = 'contextual';
const DEFAULT_CONTEXT_WINDOW = 20;

const CLASSIFICATIONS = [
  'CORRECT',
  'MINOR_MISUNDERSTANDING',
  'MAJOR_MISUNDERSTANDING',
  'UNRELATED_RESPONSE',
  'AMBIGUOUS_CONTEXT',
  'REPEATED_QUESTION',
  'INCORRECT_REFERENCE',
  'INCORRECT_TONE',
  'INSUFFICIENT_CONTEXT',
];

const SEVERITIES = ['NONE', 'LOW', 'MEDIUM', 'HIGH'];
const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const VALIDATION_STATES = ['PASS', 'FAIL', 'NOT_APPLICABLE'];
const REGIONAL_PREFERENCES = ['standard', 'northern', 'southern', 'austrian', 'swiss'];
const PLATFORMS = ['maloum', '4based', 'telegram', 'fansly'];

function clampMode(value, fallback = DEFAULT_MODE) {
  const mode = String(value || '').trim().toLowerCase();
  return TRANSLATION_MODES.includes(mode) ? mode : fallback;
}

function clampContextWindow(value, fallback = DEFAULT_CONTEXT_WINDOW) {
  const size = Number(value);
  return CONTEXT_WINDOWS.includes(size) ? size : fallback;
}

function clampScore(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.min(100, Math.max(0, Math.round(number)));
}

module.exports = {
  PROMPT_VERSION,
  DEFAULT_TOP_P,
  TRANSLATION_MODES,
  CONTEXT_WINDOWS,
  DEFAULT_MODE,
  DEFAULT_CONTEXT_WINDOW,
  CLASSIFICATIONS,
  SEVERITIES,
  RISK_LEVELS,
  VALIDATION_STATES,
  REGIONAL_PREFERENCES,
  PLATFORMS,
  clampMode,
  clampContextWindow,
  clampScore,
};
