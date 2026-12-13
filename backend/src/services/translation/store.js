const pool = require('../../db/pool');
const { getTranslatorSettings } = require('../appSettings');
const { clampContextWindow, clampMode, PLATFORMS } = require('./constants');

const CACHE_TTL_MS = 20_000;
const cache = new Map();

const FAN_FIELDS = [
  'preferredName',
  'nickname',
  'pronouns',
  'preferredLanguage',
  'tone',
  'notes',
  'boundaries',
  'openQuestions',
  'answeredQuestions',
];

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function cleanPlatform(value) {
  const platform = String(value || '').trim().toLowerCase();
  return PLATFORMS.includes(platform) ? platform : '';
}

function asStringList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim().slice(0, 120))
    .slice(0, 40);
}

function clip(value, max = 800) {
  return String(value || '').trim().slice(0, max);
}

function sanitizeFanContext(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result = {};
  for (const key of FAN_FIELDS) {
    if (typeof input[key] !== 'string') continue;
    const value = clip(input[key]);
    if (value) result[key] = value;
  }
  return result;
}

function emptyProfile(creatorId) {
  return {
    creatorId,
    languageStyle: '',
    messageLength: 'short',
    formality: 1,
    casualness: 3,
    playfulness: 3,
    dominance: 2,
    emojiPreference: 0,
    preferredExpressions: [],
    prohibitedExpressions: [],
    preferredVocabulary: [],
    customTerminology: '',
    capitalization: 'normal',
    punctuation: 'light',
    regionalPreference: 'standard',
    additionalInstructions: '',
    modeOverride: null,
    contextWindowOverride: null,
    updatedAt: null,
  };
}

function mapProfile(row) {
  if (!row) return null;
  return {
    creatorId: row.creatorId,
    languageStyle: row.languageStyle || '',
    messageLength: row.messageLength || 'short',
    formality: row.formality,
    casualness: row.casualness,
    playfulness: row.playfulness,
    dominance: row.dominance,
    emojiPreference: row.emojiPreference,
    preferredExpressions: asStringList(row.preferredExpressions),
    prohibitedExpressions: asStringList(row.prohibitedExpressions),
    preferredVocabulary: asStringList(row.preferredVocabulary),
    customTerminology: row.customTerminology || '',
    capitalization: row.capitalization || 'normal',
    punctuation: row.punctuation || 'light',
    regionalPreference: row.regionalPreference || 'standard',
    additionalInstructions: clip(row.additionalInstructions, 2000),
    modeOverride: row.modeOverride || null,
    contextWindowOverride: row.contextWindowOverride || null,
    updatedAt: row.updatedAt || null,
  };
}

function mapTerm(row) {
  return {
    id: row.id,
    scope: row.scope,
    platform: row.platform,
    creatorId: row.creatorId,
    sourceTerm: row.sourceTerm,
    preferredGerman: row.preferredGerman,
    alternatives: asStringList(row.alternatives),
    prohibitedTranslations: asStringList(row.prohibitedTranslations),
    usageContext: row.usageContext || '',
    inflectionNotes: row.inflectionNotes || '',
    priority: row.priority || 0,
    enabled: row.enabled !== false,
    updatedAt: row.updatedAt || null,
  };
}

function clearTranslatorCache() {
  cache.clear();
}

async function loadProfile(creatorId) {
  if (!isUuid(creatorId)) return null;
  const result = await pool.query(
    `SELECT * FROM creator_translation_profiles WHERE "creatorId" = $1`,
    [creatorId]
  );
  return mapProfile(result.rows[0]);
}

async function loadTerms({ platform, creatorId }) {
  const params = [];
  const clauses = [`(scope = 'global')`];
  if (platform) {
    params.push(platform);
    clauses.push(`(scope = 'platform' AND platform = $${params.length})`);
  }
  if (isUuid(creatorId)) {
    params.push(creatorId);
    clauses.push(`(scope = 'creator' AND "creatorId" = $${params.length})`);
  }
  const result = await pool.query(
    `SELECT *
     FROM translation_terms
     WHERE enabled = TRUE AND (${clauses.join(' OR ')})
     ORDER BY priority DESC, "sourceTerm" ASC
     LIMIT 80`,
    params
  );
  return result.rows.map(mapTerm);
}

async function loadTelegramFan(creatorId, fanId) {
  const telegramUserId = clip(fanId, 64);
  if (!telegramUserId) return {};
  const extra = {};
  const notes = await pool.query(
    `SELECT notes FROM telegram_fan_notes WHERE "telegramUserId" = $1`,
    [telegramUserId]
  );
  if (notes.rows[0]?.notes) extra.notes = clip(notes.rows[0].notes);
  if (isUuid(creatorId)) {
    const profile = await pool.query(
      `SELECT nickname, "displayName"
       FROM telegram_fan_profiles
       WHERE "creatorId" = $1 AND "telegramUserId" = $2`,
      [creatorId, telegramUserId]
    );
    const row = profile.rows[0];
    if (row?.nickname) extra.nickname = clip(row.nickname, 120);
    if (row?.displayName) extra.preferredName = clip(row.displayName, 120);
  }
  return extra;
}

async function loadTranslationContext({
  platform,
  creatorId,
  fanId,
  fanContext,
  mode,
  contextWindow,
}) {
  const cleanPlatform = cleanPlatform(platform);
  const key = `${cleanPlatform}:${creatorId || ''}`;
  const hit = cache.get(key);
  let bundle = hit && hit.expires > Date.now() ? hit.value : null;
  if (!bundle) {
    let settings;
    try {
      settings = await getTranslatorSettings();
    } catch (error) {
      console.error('Translator settings unavailable:', error);
      settings = {
        defaultMode: 'contextual',
        defaultContextWindow: 20,
        temperature: 0.3,
        model: '',
        retentionDays: 180,
        promptUsdPerMillion: 0,
        completionUsdPerMillion: 0,
        requestTimeoutMs: 45000,
      };
    }
    let profile = null;
    let terms = [];
    try {
      profile = await loadProfile(creatorId);
      terms = await loadTerms({ platform: cleanPlatform, creatorId });
    } catch (error) {
      console.error('Translator profile lookup failed:', error);
    }
    bundle = { settings, profile, terms };
    cache.set(key, { expires: Date.now() + CACHE_TTL_MS, value: bundle });
  }

  const resolvedMode = clampMode(
    mode || bundle.profile?.modeOverride || bundle.settings.defaultMode
  );
  const resolvedWindow = clampContextWindow(
    contextWindow || bundle.profile?.contextWindowOverride || bundle.settings.defaultContextWindow
  );

  let fan = sanitizeFanContext(fanContext);
  if (cleanPlatform === 'telegram' && fanId) {
    try {
      const stored = await loadTelegramFan(creatorId, fanId);
      fan = { ...stored, ...fan };
    } catch (error) {
      console.error('Translator fan context lookup failed:', error);
    }
  }

  return {
    settings: bundle.settings,
    profile: bundle.profile,
    terms: bundle.terms,
    mode: resolvedMode,
    contextWindow: resolvedWindow,
    fanContext: fan,
    platform: cleanPlatform,
  };
}

function intensity(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 5) return fallback;
  return number;
}

function sanitizeProfilePatch(input) {
  const source = input && typeof input === 'object' ? input : {};
  const messageLength = ['short', 'medium', 'long'].includes(source.messageLength)
    ? source.messageLength
    : 'short';
  const capitalization = ['normal', 'lowercase', 'sentence'].includes(source.capitalization)
    ? source.capitalization
    : 'normal';
  const punctuation = ['light', 'standard', 'expressive'].includes(source.punctuation)
    ? source.punctuation
    : 'light';
  const regionalPreference = ['standard', 'northern', 'southern', 'austrian', 'swiss'].includes(source.regionalPreference)
    ? source.regionalPreference
    : 'standard';
  const modeOverride = ['strict', 'contextual', 'protected'].includes(source.modeOverride)
    ? source.modeOverride
    : null;
  const contextWindowOverride = [8, 12, 20, 30, 50].includes(Number(source.contextWindowOverride))
    ? Number(source.contextWindowOverride)
    : null;
  return {
    languageStyle: clip(source.languageStyle, 400),
    messageLength,
    formality: intensity(source.formality, 1),
    casualness: intensity(source.casualness, 3),
    playfulness: intensity(source.playfulness, 3),
    dominance: intensity(source.dominance, 2),
    emojiPreference: intensity(source.emojiPreference, 0),
    preferredExpressions: asStringList(source.preferredExpressions),
    prohibitedExpressions: asStringList(source.prohibitedExpressions),
    preferredVocabulary: asStringList(source.preferredVocabulary),
    customTerminology: clip(source.customTerminology, 2000),
    capitalization,
    punctuation,
    regionalPreference,
    additionalInstructions: clip(source.additionalInstructions, 2000),
    modeOverride,
    contextWindowOverride,
  };
}

async function saveProfile(creatorId, patch, userId) {
  const profile = sanitizeProfilePatch(patch);
  const result = await pool.query(
    `INSERT INTO creator_translation_profiles (
       "creatorId", "languageStyle", "messageLength", formality, casualness, playfulness,
       dominance, "emojiPreference", "preferredExpressions", "prohibitedExpressions",
       "preferredVocabulary", "customTerminology", capitalization, punctuation,
       "regionalPreference", "additionalInstructions", "modeOverride", "contextWindowOverride",
       "updatedAt", "updatedByUserId"
     )
     VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9::jsonb, $10::jsonb,
       $11::jsonb, $12, $13, $14,
       $15, $16, $17, $18,
       NOW(), $19
     )
     ON CONFLICT ("creatorId") DO UPDATE SET
       "languageStyle" = EXCLUDED."languageStyle",
       "messageLength" = EXCLUDED."messageLength",
       formality = EXCLUDED.formality,
       casualness = EXCLUDED.casualness,
       playfulness = EXCLUDED.playfulness,
       dominance = EXCLUDED.dominance,
       "emojiPreference" = EXCLUDED."emojiPreference",
       "preferredExpressions" = EXCLUDED."preferredExpressions",
       "prohibitedExpressions" = EXCLUDED."prohibitedExpressions",
       "preferredVocabulary" = EXCLUDED."preferredVocabulary",
       "customTerminology" = EXCLUDED."customTerminology",
       capitalization = EXCLUDED.capitalization,
       punctuation = EXCLUDED.punctuation,
       "regionalPreference" = EXCLUDED."regionalPreference",
       "additionalInstructions" = EXCLUDED."additionalInstructions",
       "modeOverride" = EXCLUDED."modeOverride",
       "contextWindowOverride" = EXCLUDED."contextWindowOverride",
       "updatedAt" = NOW(),
       "updatedByUserId" = EXCLUDED."updatedByUserId"
     RETURNING *`,
    [
      creatorId,
      profile.languageStyle,
      profile.messageLength,
      profile.formality,
      profile.casualness,
      profile.playfulness,
      profile.dominance,
      profile.emojiPreference,
      JSON.stringify(profile.preferredExpressions),
      JSON.stringify(profile.prohibitedExpressions),
      JSON.stringify(profile.preferredVocabulary),
      profile.customTerminology,
      profile.capitalization,
      profile.punctuation,
      profile.regionalPreference,
      profile.additionalInstructions,
      profile.modeOverride,
      profile.contextWindowOverride,
      userId || null,
    ]
  );
  clearTranslatorCache();
  return mapProfile(result.rows[0]);
}

function sanitizeTerm(input) {
  const source = input && typeof input === 'object' ? input : {};
  const scope = ['global', 'platform', 'creator'].includes(source.scope) ? source.scope : '';
  const platform = cleanPlatform(source.platform);
  const creatorId = isUuid(source.creatorId) ? source.creatorId : null;
  const priority = Number(source.priority);
  return {
    scope,
    platform: scope === 'platform' ? platform : null,
    creatorId: scope === 'creator' ? creatorId : null,
    sourceTerm: clip(source.sourceTerm, 160),
    preferredGerman: clip(source.preferredGerman, 240),
    alternatives: asStringList(source.alternatives),
    prohibitedTranslations: asStringList(source.prohibitedTranslations),
    usageContext: clip(source.usageContext, 500),
    inflectionNotes: clip(source.inflectionNotes, 500),
    priority: Number.isFinite(priority) ? Math.max(-100, Math.min(1000, Math.round(priority))) : 0,
    enabled: source.enabled !== false,
  };
}

function termError(term) {
  if (!term.scope) return 'Scope is required';
  if (!term.sourceTerm || !term.preferredGerman) return 'Source term and German translation are required';
  if (term.scope === 'platform' && !term.platform) return 'Platform is required';
  if (term.scope === 'creator' && !term.creatorId) return 'Creator is required';
  return '';
}

async function listTerms() {
  const result = await pool.query(
    `SELECT * FROM translation_terms
     ORDER BY scope, priority DESC, "sourceTerm" ASC`
  );
  return result.rows.map(mapTerm);
}

async function createTerm(input, userId) {
  const term = sanitizeTerm(input);
  const error = termError(term);
  if (error) {
    const failure = new Error(error);
    failure.status = 400;
    throw failure;
  }
  let result;
  try {
    result = await pool.query(
      `INSERT INTO translation_terms (
         scope, platform, "creatorId", "sourceTerm", "preferredGerman", alternatives,
         "prohibitedTranslations", "usageContext", "inflectionNotes", priority, enabled,
         "updatedByUserId"
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        term.scope,
        term.platform,
        term.creatorId,
        term.sourceTerm,
        term.preferredGerman,
        JSON.stringify(term.alternatives),
        JSON.stringify(term.prohibitedTranslations),
        term.usageContext,
        term.inflectionNotes,
        term.priority,
        term.enabled,
        userId || null,
      ]
    );
  } catch (error) {
    if (error.code === '23505') {
      const failure = new Error('That term already exists in this scope');
      failure.status = 400;
      throw failure;
    }
    throw error;
  }
  clearTranslatorCache();
  return mapTerm(result.rows[0]);
}

async function updateTerm(id, input, userId) {
  if (!isUuid(id)) {
    const failure = new Error('Term not found');
    failure.status = 404;
    throw failure;
  }
  const term = sanitizeTerm(input);
  const error = termError(term);
  if (error) {
    const failure = new Error(error);
    failure.status = 400;
    throw failure;
  }
  const result = await pool.query(
    `UPDATE translation_terms SET
       scope = $2,
       platform = $3,
       "creatorId" = $4,
       "sourceTerm" = $5,
       "preferredGerman" = $6,
       alternatives = $7::jsonb,
       "prohibitedTranslations" = $8::jsonb,
       "usageContext" = $9,
       "inflectionNotes" = $10,
       priority = $11,
       enabled = $12,
       "updatedAt" = NOW(),
       "updatedByUserId" = $13
     WHERE id = $1
     RETURNING *`,
    [
      id,
      term.scope,
      term.platform,
      term.creatorId,
      term.sourceTerm,
      term.preferredGerman,
      JSON.stringify(term.alternatives),
      JSON.stringify(term.prohibitedTranslations),
      term.usageContext,
      term.inflectionNotes,
      term.priority,
      term.enabled,
      userId || null,
    ]
  );
  if (!result.rows[0]) {
    const failure = new Error('Term not found');
    failure.status = 404;
    throw failure;
  }
  clearTranslatorCache();
  return mapTerm(result.rows[0]);
}

async function deleteTerm(id) {
  if (!isUuid(id)) return false;
  const result = await pool.query(`DELETE FROM translation_terms WHERE id = $1`, [id]);
  clearTranslatorCache();
  return result.rowCount > 0;
}

module.exports = {
  isUuid,
  emptyProfile,
  sanitizeFanContext,
  sanitizeProfilePatch,
  clearTranslatorCache,
  loadProfile,
  loadTranslationContext,
  saveProfile,
  listTerms,
  createTerm,
  updateTerm,
  deleteTerm,
};
