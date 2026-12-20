const crypto = require('crypto');
const { createResponse } = require('./openRouterClient');
const { skipsGermanTranslation } = require('./germanTranslationPolicy');
const { runTranslation } = require('./translation/pipeline');
const { PROMPT_VERSION, DEFAULT_TOP_P } = require('./translation/constants');
const { V4_SYSTEM_PROMPT } = require('./translation/v4Prompt');
const { fanNameFrom, glossGerman } = require('./translation/events');

const RECENT_TTL_MS = 15_000;
const recentTranslations = new Map();
const inflightTranslations = new Map();

const VALID_ROLES = new Set(['user', 'assistant']);
const ARROW = /(?:→|->|=>)/;
const LABEL_PREFIX = /^(?:German|Deutsch|Translation|Übersetzung|Final German)\s*:\s*/i;

function stripModelTokens(value) {
  return String(value ?? '')
    .replace(/<\|[^|>\r\n]*\|>/g, '')
    .trim();
}

function escapeRegExp(value) {
  return String(value)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripBilingualWrapper(output, original = '') {
  let result = stripModelTokens(output)
    .replace(/\r\n/g, '\n');

  if (!result) return '';

  result = result.replace(
    /^```(?:text|german|deutsch)?\s*\n([\s\S]*?)\n```$/i,
    '$1'
  ).trim();

  result = result.replace(LABEL_PREFIX, '').trim();

  const source = String(original ?? '').trim();

  if (source) {
    const prefix = new RegExp(
      `^${escapeRegExp(source)}\\s*${ARROW.source}\\s*`,
      'i'
    );
    const match = result.match(prefix);

    if (match) {
      const next = result.slice(match[0].length).trim();
      if (next) result = next;
    }
  }

  if (
    result.length >= 2 &&
    (
      (result.startsWith('"') && result.endsWith('"')) ||
      (result.startsWith('„') && result.endsWith('“')) ||
      (result.startsWith('“') && result.endsWith('”'))
    )
  ) {
    result = result.slice(1, -1).trim();
  }

  return stripModelTokens(result);
}

function stripCreatorHistoryContent(content) {
  let text = stripModelTokens(content);
  if (!text) return '';

  const multilineParts = text.split(/\n\s*(?:→|->|=>)\s*\n/);
  if (multilineParts.length > 1) {
    return multilineParts[multilineParts.length - 1].trim();
  }

  const inlineParts = text
    .split(/\s*(?:→|->|=>)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (inlineParts.length > 1) {
    return inlineParts[inlineParts.length - 1];
  }

  return text;
}

function normalizeHistory(history, maxMessages = 20) {
  if (!Array.isArray(history)) return [];
  const limit = Number.isFinite(Number(maxMessages)) ? Number(maxMessages) : 20;

  return history
    .filter((message) =>
      message &&
      VALID_ROLES.has(message.role) &&
      typeof message.content === 'string' &&
      message.content.trim()
    )
    .slice(-limit)
    .map((message) => {
      const content = message.role === 'assistant'
        ? stripCreatorHistoryContent(message.content)
        : stripModelTokens(message.content);

      return [
        message.role === 'assistant' ? 'creator' : 'fan',
        content,
      ];
    })
    .filter((entry) => entry[1].length > 0);
}

function translationKey(parts) {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function pruneRecent() {
  const now = Date.now();
  for (const [key, entry] of recentTranslations) {
    if (entry.expires <= now) recentTranslations.delete(key);
  }
}

async function completeTranslation(args) {
  const request = {
    ...args,
    top_p: typeof args.top_p === 'number' ? args.top_p : DEFAULT_TOP_P,
  };
  try {
    return await createResponse(request);
  } catch (error) {
    const message = String(error?.message || '');
    if (typeof request.temperature === 'number' && /temperature/i.test(message)) {
      const next = { ...request };
      delete next.temperature;
      return createResponse(next);
    }
    throw error;
  }
}

async function translateProposedMessage(options = {}) {
  const original = String(options.text ?? '').trim();
  if (!original) {
    return {
      translatedText: '',
      eventId: null,
      meta: null,
    };
  }

  if (skipsGermanTranslation(options.platform)) {
    return {
      translatedText: original,
      eventId: null,
      meta: {
        translation: original,
        mode: 'strict',
        classification: 'CORRECT',
        intentChanged: false,
        correctionSeverity: 'NONE',
        correctionReason: null,
        confidence: {},
        validation: {},
        riskLevel: 'LOW',
        requiresReview: false,
        flags: [],
        validationPassed: true,
        skipped: true,
        promptVersion: PROMPT_VERSION,
      },
    };
  }

  const store = require('./translation/store');
  const events = require('./translation/events');
  const started = Date.now();
  const context = await store.loadTranslationContext({
    platform: options.platform,
    creatorId: options.creatorId,
    fanId: options.fanId,
    fanContext: options.fanContext,
    mode: options.mode,
    contextWindow: options.contextWindow,
  });
  const history = normalizeHistory(options.history, context.contextWindow);
  const key = translationKey({
    userId: options.userId || '',
    creatorId: options.creatorId || '',
    text: original,
    mode: context.mode,
    contextWindow: context.contextWindow,
    history,
  });
  pruneRecent();
  const cached = recentTranslations.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;
  if (inflightTranslations.has(key)) return inflightTranslations.get(key);

  const promise = (async () => {
    const result = await runTranslation({
      basePrompt: V4_SYSTEM_PROMPT,
      proposed: original,
      history,
      mode: context.mode,
      contextWindow: context.contextWindow,
      profile: context.profile,
      terms: context.terms,
      fanContext: context.fanContext,
      temperature: context.settings.temperature,
      topP: DEFAULT_TOP_P,
      timeoutMs: context.settings.requestTimeoutMs,
      model: context.settings.model || undefined,
      complete: completeTranslation,
    });
    const translatedText = stripBilingualWrapper(result.translatedText, original);
    if (!translatedText) throw new Error('Translation returned empty text');
    const processingMs = Date.now() - started;
    const contextEnglish = await glossGerman(translatedText);
    const meta = {
      ...result.meta,
      translation: translatedText,
      processingMs,
    };
    const eventId = await events.recordTranslationEvent({
      settings: context.settings,
      chatterId: options.userId,
      creatorId: store.isUuid(options.creatorId) ? options.creatorId : null,
      platform: context.platform || null,
      mode: meta.mode,
      contextWindow: context.contextWindow,
      proposedText: original,
      translatedText,
      classification: meta.classification,
      correctionSeverity: meta.correctionSeverity,
      riskLevel: meta.riskLevel,
      intentChanged: meta.intentChanged,
      correctionReason: meta.correctionReason,
      requiresReview: meta.requiresReview,
      significant: meta.significant,
      formalPronounDetected: meta.formalPronounDetected,
      commercialIssueDetected: meta.commercialIssueDetected,
      unsupportedPromiseDetected: meta.unsupportedPromiseDetected,
      flags: meta.flags,
      validation: meta.validation,
      confidence: meta.confidence,
      processingMs,
      model: result.model,
      promptVersion: meta.promptVersion,
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      fanName: fanNameFrom(context.fanContext),
      contextEnglish,
    });
    return { translatedText, eventId, meta };
  })();

  inflightTranslations.set(key, promise);
  try {
    const result = await promise;
    recentTranslations.set(key, { expires: Date.now() + RECENT_TTL_MS, result });
    return result;
  } finally {
    inflightTranslations.delete(key);
  }
}

async function translateToGermanFemdom(text, history = [], options = {}) {
  const result = await translateProposedMessage({
    text,
    history,
    ...options,
  });
  if (!result.translatedText) return '';
  if (result.meta?.requiresReview || result.meta?.validationPassed === false) {
    const error = new Error('Translation requires review');
    error.result = result;
    throw error;
  }
  return result.translatedText;
}

module.exports = {
  stripModelTokens,
  normalizeHistory,
  translateToGermanFemdom,
  translateProposedMessage,
};
