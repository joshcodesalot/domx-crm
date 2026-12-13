const {
  CLASSIFICATIONS,
  SEVERITIES,
  VALIDATION_STATES,
  clampScore,
} = require('./constants');

const CLASSIFICATION_SET = new Set(CLASSIFICATIONS);
const SEVERITY_SET = new Set(SEVERITIES);
const VALIDATION_SET = new Set(VALIDATION_STATES);

function extractJsonObject(raw) {
  let text = String(raw || '').trim();
  if (!text) return null;
  text = text.replace(/<\|[^|>\r\n]*\|>/g, '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function validationState(value, fallback = 'NOT_APPLICABLE') {
  const state = String(value || '').trim().toUpperCase();
  return VALIDATION_SET.has(state) ? state : fallback;
}

function emptyConfidence() {
  return {
    context: null,
    translation: null,
    intentPreservation: null,
    pronouns: null,
    naturalness: null,
    commercialAccuracy: null,
  };
}

function parseModelPayload(raw) {
  const value = extractJsonObject(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Response was not a JSON object' };
  }

  const translation = typeof value.translation === 'string' ? value.translation.trim() : '';
  if (!translation) {
    return { ok: false, error: 'JSON is missing translation' };
  }
  if (translation.startsWith('{') && translation.endsWith('}')) {
    return { ok: false, error: 'Translation contains JSON instead of the message' };
  }

  const classification = String(value.classification || '').trim().toUpperCase();
  if (!CLASSIFICATION_SET.has(classification)) {
    return { ok: false, error: 'JSON classification is missing or invalid' };
  }
  if (typeof value.intentChanged !== 'boolean') {
    return { ok: false, error: 'JSON intentChanged must be boolean' };
  }
  const correctionSeverity = String(value.correctionSeverity || '').trim().toUpperCase();
  if (!SEVERITY_SET.has(correctionSeverity)) {
    return { ok: false, error: 'JSON correctionSeverity is missing or invalid' };
  }

  const confidenceIn = value.confidence && typeof value.confidence === 'object'
    ? value.confidence
    : {};
  const confidence = emptyConfidence();
  for (const key of Object.keys(confidence)) {
    confidence[key] = clampScore(confidenceIn[key]);
  }

  const validationIn = value.validation && typeof value.validation === 'object'
    ? value.validation
    : {};
  const validation = {
    informalPronouns: validationState(validationIn.informalPronouns, 'PASS'),
    numericalAccuracy: validationState(validationIn.numericalAccuracy),
    currencyAccuracy: validationState(validationIn.currencyAccuracy),
    unsupportedPromises: validationState(validationIn.unsupportedPromises),
    repeatedQuestion: validationState(validationIn.repeatedQuestion),
    contextualRelevance: validationState(validationIn.contextualRelevance, 'PASS'),
  };

  const flags = Array.isArray(value.flags)
    ? value.flags.filter((flag) => typeof flag === 'string' && flag.trim()).map((flag) => flag.trim()).slice(0, 20)
    : [];

  const correctionReason = typeof value.correctionReason === 'string' && value.correctionReason.trim()
    ? value.correctionReason.trim().slice(0, 500)
    : null;

  return {
    ok: true,
    value: {
      translation,
      classification,
      intentChanged: value.intentChanged,
      correctionSeverity,
      correctionReason,
      confidence,
      validation,
      flags,
    },
  };
}

module.exports = {
  extractJsonObject,
  parseModelPayload,
  emptyConfidence,
};
