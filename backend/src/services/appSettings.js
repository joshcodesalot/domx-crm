const pool = require('../db/pool');

const UNSEND_BEFORE_MASS_KEY = 'schedule.unsend_before_mass';

let appSettingsReady = false;

function asBoolean(value, fallback = true) {
  if (value === true || value === false) return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

async function ensureAppSettingsTable() {
  if (appSettingsReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedByUserId" UUID REFERENCES users(id) ON DELETE SET NULL
    )
  `);
  await pool.query(
    `INSERT INTO app_settings (key, value)
     VALUES ($1, 'true'::jsonb)
     ON CONFLICT (key) DO NOTHING`,
    [UNSEND_BEFORE_MASS_KEY]
  );
  appSettingsReady = true;
}

async function getUnsendBeforeMass() {
  await ensureAppSettingsTable();
  const result = await pool.query(`SELECT value FROM app_settings WHERE key = $1`, [
    UNSEND_BEFORE_MASS_KEY,
  ]);
  return asBoolean(result.rows[0]?.value, true);
}

async function setUnsendBeforeMass(enabled, userId) {
  await ensureAppSettingsTable();
  const value = Boolean(enabled);
  await pool.query(
    `INSERT INTO app_settings (key, value, "updatedByUserId")
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       "updatedAt" = NOW(),
       "updatedByUserId" = EXCLUDED."updatedByUserId"`,
    [UNSEND_BEFORE_MASS_KEY, JSON.stringify(value), userId || null]
  );
  return value;
}

const TRANSLATOR_SETTINGS_KEY = 'translator.settings';

const TRANSLATOR_DEFAULTS = {
  defaultMode: 'contextual',
  defaultContextWindow: 20,
  temperature: 0.3,
  model: '',
  retentionDays: 180,
  promptUsdPerMillion: 0,
  completionUsdPerMillion: 0,
  requestTimeoutMs: 45000,
};

function clampTranslatorSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  const mode = ['strict', 'contextual', 'protected'].includes(source.defaultMode)
    ? source.defaultMode
    : TRANSLATOR_DEFAULTS.defaultMode;
  const windowSize = [8, 12, 20, 30, 50].includes(Number(source.defaultContextWindow))
    ? Number(source.defaultContextWindow)
    : TRANSLATOR_DEFAULTS.defaultContextWindow;
  const temperature = Number(source.temperature);
  const retentionDays = Number(source.retentionDays);
  const timeoutMs = Number(source.requestTimeoutMs);
  const promptRate = Number(source.promptUsdPerMillion);
  const completionRate = Number(source.completionUsdPerMillion);
  return {
    defaultMode: mode,
    defaultContextWindow: windowSize,
    temperature: Number.isFinite(temperature)
      ? Math.min(1, Math.max(0, temperature))
      : TRANSLATOR_DEFAULTS.temperature,
    model: typeof source.model === 'string' ? source.model.trim().slice(0, 200) : '',
    retentionDays: Number.isFinite(retentionDays)
      ? Math.min(3650, Math.max(7, Math.round(retentionDays)))
      : TRANSLATOR_DEFAULTS.retentionDays,
    promptUsdPerMillion: Number.isFinite(promptRate) && promptRate >= 0 ? promptRate : 0,
    completionUsdPerMillion:
      Number.isFinite(completionRate) && completionRate >= 0 ? completionRate : 0,
    requestTimeoutMs: Number.isFinite(timeoutMs)
      ? Math.min(120000, Math.max(5000, Math.round(timeoutMs)))
      : TRANSLATOR_DEFAULTS.requestTimeoutMs,
  };
}

async function getTranslatorSettings() {
  await ensureAppSettingsTable();
  const result = await pool.query(`SELECT value FROM app_settings WHERE key = $1`, [
    TRANSLATOR_SETTINGS_KEY,
  ]);
  return clampTranslatorSettings(result.rows[0]?.value);
}

async function setTranslatorSettings(patch, userId) {
  await ensureAppSettingsTable();
  const current = await getTranslatorSettings();
  const next = clampTranslatorSettings({ ...current, ...(patch || {}) });
  await pool.query(
    `INSERT INTO app_settings (key, value, "updatedByUserId")
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       "updatedAt" = NOW(),
       "updatedByUserId" = EXCLUDED."updatedByUserId"`,
    [TRANSLATOR_SETTINGS_KEY, JSON.stringify(next), userId || null]
  );
  return next;
}

module.exports = {
  UNSEND_BEFORE_MASS_KEY,
  TRANSLATOR_SETTINGS_KEY,
  TRANSLATOR_DEFAULTS,
  getUnsendBeforeMass,
  setUnsendBeforeMass,
  getTranslatorSettings,
  setTranslatorSettings,
  clampTranslatorSettings,
};
