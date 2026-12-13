const pool = require('../../db/pool');
const { PROMPT_VERSION } = require('./constants');

let lastPruneAt = 0;

function estimateCost(promptTokens, completionTokens, settings) {
  const promptRate = Number(settings?.promptUsdPerMillion) || 0;
  const completionRate = Number(settings?.completionUsdPerMillion) || 0;
  const cost = ((promptTokens || 0) / 1_000_000) * promptRate
    + ((completionTokens || 0) / 1_000_000) * completionRate;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

async function maybePrune(retentionDays) {
  const days = Number(retentionDays) || 180;
  if (Date.now() - lastPruneAt < 6 * 60 * 60 * 1000) return;
  lastPruneAt = Date.now();
  await pool.query(
    `DELETE FROM translation_events
     WHERE "createdAt" < NOW() - ($1::int * INTERVAL '1 day')`,
    [days]
  );
}

async function recordTranslationEvent(entry) {
  const settings = entry.settings || {};
  const cost = estimateCost(entry.promptTokens, entry.completionTokens, settings);
  try {
    const result = await pool.query(
      `INSERT INTO translation_events (
         "chatterId", "creatorId", platform, mode, "contextWindow",
         "proposedText", "translatedText", classification, "correctionSeverity",
         "riskLevel", "intentChanged", "correctionReason", "requiresReview", significant,
         "formalPronounDetected", "commercialIssueDetected", "unsupportedPromiseDetected",
         flags, validation, confidence, "processingMs", model, "promptVersion",
         "promptTokens", "completionTokens", "estimatedCostUsd",
         "fanName", "contextEnglish"
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9,
         $10, $11, $12, $13, $14,
         $15, $16, $17,
         $18::jsonb, $19::jsonb, $20::jsonb, $21, $22, $23,
         $24, $25, $26,
         $27, $28
       )
       RETURNING id`,
      [
        entry.chatterId || null,
        entry.creatorId || null,
        entry.platform || null,
        entry.mode,
        entry.contextWindow || null,
        entry.proposedText,
        entry.translatedText,
        entry.classification,
        entry.correctionSeverity,
        entry.riskLevel,
        Boolean(entry.intentChanged),
        entry.correctionReason || null,
        Boolean(entry.requiresReview),
        Boolean(entry.significant),
        Boolean(entry.formalPronounDetected),
        Boolean(entry.commercialIssueDetected),
        Boolean(entry.unsupportedPromiseDetected),
        JSON.stringify(entry.flags || []),
        JSON.stringify(entry.validation || {}),
        JSON.stringify(entry.confidence || {}),
        entry.processingMs || null,
        entry.model || null,
        entry.promptVersion || PROMPT_VERSION,
        entry.promptTokens || null,
        entry.completionTokens || null,
        cost,
        entry.fanName || null,
        entry.contextEnglish || null,
      ]
    );
    void maybePrune(settings.retentionDays).catch((error) => {
      console.error('Translation event prune failed:', error);
    });
    return result.rows[0]?.id || null;
  } catch (error) {
    console.error('Translation event insert failed:', error);
    return null;
  }
}

function mapEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    chatterId: row.chatterId,
    chatterName: row.chatterName || null,
    creatorId: row.creatorId,
    creatorName: row.creatorName || null,
    fanName: row.fanName || null,
    contextEnglish: row.contextEnglish || null,
    platform: row.platform,
    mode: row.mode,
    contextWindow: row.contextWindow,
    proposedText: row.proposedText,
    translatedText: row.translatedText,
    classification: row.classification,
    correctionSeverity: row.correctionSeverity,
    riskLevel: row.riskLevel,
    intentChanged: row.intentChanged,
    correctionReason: row.correctionReason,
    chatterDecision: row.chatterDecision,
    manuallyEdited: row.manuallyEdited,
    editedText: row.editedText,
    requiresReview: row.requiresReview,
    significant: row.significant,
    formalPronounDetected: row.formalPronounDetected,
    commercialIssueDetected: row.commercialIssueDetected,
    unsupportedPromiseDetected: row.unsupportedPromiseDetected,
    flags: row.flags || [],
    validation: row.validation || {},
    confidence: row.confidence || {},
    processingMs: row.processingMs,
    model: row.model,
    promptVersion: row.promptVersion,
    promptTokens: row.promptTokens,
    completionTokens: row.completionTokens,
    estimatedCostUsd: row.estimatedCostUsd == null ? null : Number(row.estimatedCostUsd),
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
  };
}

const EVENT_SELECT = `
  SELECT e.*, u.name AS "chatterName", c."displayName" AS "creatorName"
  FROM translation_events e
  LEFT JOIN users u ON u.id = e."chatterId"
  LEFT JOIN creators c ON c.id = e."creatorId"
`;

async function getTranslationEvent(id) {
  const result = await pool.query(`${EVENT_SELECT} WHERE e.id = $1`, [id]);
  return mapEvent(result.rows[0]);
}

function filterClauses(query) {
  const clauses = [];
  const params = [];
  function add(sql, value) {
    params.push(value);
    clauses.push(sql.replace('?', `$${params.length}`));
  }
  if (query.chatterId) add('e."chatterId" = ?', query.chatterId);
  if (query.creatorId) add('e."creatorId" = ?', query.creatorId);
  if (query.platform) add('e.platform = ?', query.platform);
  if (query.mode) add('e.mode = ?', query.mode);
  if (query.classification) add('e.classification = ?', query.classification);
  if (query.riskLevel) add('e."riskLevel" = ?', query.riskLevel);
  if (query.startDate) add('e."createdAt" >= ?::date', query.startDate);
  if (query.endDate) add(`e."createdAt" < (?::date + INTERVAL '1 day')`, query.endDate);
  if (query.flagged !== '0' && query.flagged !== 'false') {
    clauses.push('e.significant = TRUE');
  }
  return { clauses, params };
}

async function listTranslationEvents(query) {
  const { clauses, params } = filterClauses(query);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
  const offset = Math.max(0, Number(query.offset) || 0);
  params.push(limit, offset);
  const result = await pool.query(
    `${EVENT_SELECT}
     ${where}
     ORDER BY e."createdAt" DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return result.rows.map(mapEvent);
}

function rate(count, total) {
  if (!total) return 0;
  return count / total;
}

async function translationAnalytics(query) {
  const { clauses, params } = filterClauses({ ...query, flagged: '0' });
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const totals = await pool.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE classification <> 'CORRECT' OR "intentChanged")::int AS corrections,
       COUNT(*) FILTER (WHERE classification = 'MAJOR_MISUNDERSTANDING')::int AS major,
       COUNT(*) FILTER (WHERE classification = 'MINOR_MISUNDERSTANDING')::int AS minor,
       COUNT(*) FILTER (WHERE classification = 'REPEATED_QUESTION')::int AS repeated,
       COUNT(*) FILTER (WHERE "formalPronounDetected")::int AS formal_pronouns,
       COUNT(*) FILTER (WHERE "commercialIssueDetected")::int AS commercial,
       COUNT(*) FILTER (WHERE "unsupportedPromiseDetected")::int AS promises,
       COUNT(*) FILTER (WHERE "chatterDecision" = 'accepted')::int AS accepted,
       COUNT(*) FILTER (WHERE "chatterDecision" IS NOT NULL)::int AS decisions,
       COUNT(*) FILTER (WHERE "manuallyEdited")::int AS edited,
       AVG("processingMs") AS avg_ms,
       AVG("estimatedCostUsd") AS avg_cost
     FROM translation_events e
     ${where}`,
    params
  );
  const row = totals.rows[0] || {};
  const total = row.total || 0;
  const bucket = ['day', 'week', 'month'].includes(query.bucket) ? query.bucket : 'day';
  const series = await pool.query(
    `SELECT date_trunc('${bucket}', e."createdAt") AS bucket, COUNT(*)::int AS total
     FROM translation_events e
     ${where}
     GROUP BY 1
     ORDER BY 1 ASC`,
    params
  );
  return {
    total,
    contextualCorrectionRate: rate(row.corrections || 0, total),
    majorMisunderstandingRate: rate(row.major || 0, total),
    minorMisunderstandingRate: rate(row.minor || 0, total),
    repeatedQuestionRate: rate(row.repeated || 0, total),
    formalPronounRate: rate(row.formal_pronouns || 0, total),
    commercialValidationFailures: row.commercial || 0,
    commercialValidationFailureRate: rate(row.commercial || 0, total),
    unsupportedPromiseDetections: row.promises || 0,
    unsupportedPromiseRate: rate(row.promises || 0, total),
    acceptanceRate: rate(row.accepted || 0, row.decisions || 0),
    manualEditingRate: rate(row.edited || 0, total),
    averageProcessingMs: row.avg_ms == null ? null : Number(row.avg_ms),
    averageCostUsd: row.avg_cost == null ? null : Number(row.avg_cost),
    counts: {
      corrections: row.corrections || 0,
      major: row.major || 0,
      minor: row.minor || 0,
      repeated: row.repeated || 0,
      formalPronouns: row.formal_pronouns || 0,
      decisions: row.decisions || 0,
      accepted: row.accepted || 0,
      edited: row.edited || 0,
    },
    series: series.rows.map((item) => ({
      bucket: item.bucket,
      total: item.total,
    })),
    disclaimer: 'AI classifications are review signals. They are not proof of a chatter mistake and are not a basis for discipline on their own.',
  };
}

async function glossGerman(text) {
  const source = String(text || '').trim();
  if (!source) return null;
  try {
    const { translateDeToEn } = require('../googleTranslate');
    const english = await translateDeToEn(source);
    return english || null;
  } catch (error) {
    console.error('Translation context English gloss failed:', error);
    return null;
  }
}

function fanNameFrom(fanContext) {
  const preferred = String(fanContext?.preferredName || '').trim();
  const nickname = String(fanContext?.nickname || '').trim();
  return (preferred || nickname).slice(0, 120) || null;
}

async function recordTranslationFeedback({ eventId, decision, editedText, contextEnglish }) {
  const edited = typeof editedText === 'string' ? editedText.trim() : '';
  const manuallyEdited = decision === 'edited' || Boolean(edited);
  const result = await pool.query(
    `UPDATE translation_events SET
       "chatterDecision" = $2,
       "manuallyEdited" = $3,
       "editedText" = $4,
       "contextEnglish" = CASE WHEN $5 THEN $6 ELSE "contextEnglish" END,
       "decidedAt" = NOW()
     WHERE id = $1
     RETURNING id`,
    [eventId, decision, manuallyEdited, edited || null, manuallyEdited, contextEnglish || null]
  );
  return result.rows[0]?.id || null;
}

module.exports = {
  estimateCost,
  recordTranslationEvent,
  glossGerman,
  fanNameFrom,
  getTranslationEvent,
  listTranslationEvents,
  translationAnalytics,
  recordTranslationFeedback,
};
