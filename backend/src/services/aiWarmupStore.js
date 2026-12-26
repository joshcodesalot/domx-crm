const pool = require('../db/pool');

function toConversation(row) {
  if (!row) return null;
  return {
    id: row.id,
    creatorId: row.creatorId,
    platform: row.platform,
    chatId: row.chatId,
    fanId: row.fanId || '',
    fanLabel: row.fanLabel || '',
    lastProcessedInboundId: row.lastProcessedInboundId || null,
    paused: Boolean(row.paused),
    pauseReason: row.pauseReason || null,
    presetSent: Boolean(row.presetSent),
    horniness: row.horniness == null ? null : Number(row.horniness),
    readiness: row.readiness == null ? null : Number(row.readiness),
    scoresUpdatedAt: row.scoresUpdatedAt || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toEscalation(row) {
  if (!row) return null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    creatorId: row.creatorId,
    platform: row.platform,
    chatId: row.chatId,
    fanId: row.fanId || '',
    fanLabel: row.fanLabel || '',
    creatorName: row.creatorName || '',
    reason: row.reason,
    fanMessage: row.fanMessage || '',
    status: row.status,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt || null,
  };
}

async function getCreatorAiState(creatorId) {
  const result = await pool.query(
    `SELECT id, "displayName", platform, "connectionStatus", "aiEnabled", "aiInfoSheet"
     FROM creators
     WHERE id = $1`,
    [creatorId]
  );
  return result.rows[0] || null;
}

async function listAiEnabledCreators() {
  const result = await pool.query(
    `SELECT id, "displayName", platform, "connectionStatus", "aiEnabled"
     FROM creators
     WHERE "aiEnabled" = TRUE
       AND "connectionStatus" = 'connected'`
  );
  return result.rows;
}

async function getConversation(creatorId, platform, chatId) {
  const result = await pool.query(
    `SELECT *
     FROM ai_warmup_conversations
     WHERE "creatorId" = $1 AND platform = $2 AND "chatId" = $3`,
    [creatorId, platform, String(chatId)]
  );
  return toConversation(result.rows[0]);
}

async function upsertConversation({
  creatorId,
  platform,
  chatId,
  fanId,
  fanLabel,
}) {
  const result = await pool.query(
    `INSERT INTO ai_warmup_conversations (
       "creatorId", platform, "chatId", "fanId", "fanLabel", "updatedAt"
     )
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT ("creatorId", platform, "chatId")
     DO UPDATE SET
       "fanId" = CASE
         WHEN EXCLUDED."fanId" <> '' THEN EXCLUDED."fanId"
         ELSE ai_warmup_conversations."fanId"
       END,
       "fanLabel" = CASE
         WHEN EXCLUDED."fanLabel" <> '' THEN EXCLUDED."fanLabel"
         ELSE ai_warmup_conversations."fanLabel"
       END,
       "updatedAt" = NOW()
     RETURNING *`,
    [
      creatorId,
      platform,
      String(chatId),
      String(fanId || ''),
      String(fanLabel || ''),
    ]
  );
  return toConversation(result.rows[0]);
}

async function updateScores(conversationId, { horniness, readiness } = {}) {
  if (horniness == null && readiness == null) {
    return getConversationById(conversationId);
  }
  const result = await pool.query(
    `UPDATE ai_warmup_conversations
     SET horniness = COALESCE($2, horniness),
         readiness = COALESCE($3, readiness),
         "scoresUpdatedAt" = NOW(),
         "updatedAt" = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      conversationId,
      horniness == null ? null : horniness,
      readiness == null ? null : readiness,
    ]
  );
  return toConversation(result.rows[0]);
}

async function getConversationById(conversationId) {
  const result = await pool.query(
    `SELECT * FROM ai_warmup_conversations WHERE id = $1`,
    [conversationId]
  );
  return toConversation(result.rows[0]);
}

async function markProcessed(conversationId, inboundId, { presetSent } = {}) {
  const result = await pool.query(
    `UPDATE ai_warmup_conversations
     SET "lastProcessedInboundId" = $2,
         "presetSent" = CASE WHEN $3::boolean IS NULL THEN "presetSent" ELSE $3 END,
         "updatedAt" = NOW()
     WHERE id = $1
     RETURNING *`,
    [conversationId, inboundId ? String(inboundId) : null, presetSent ?? null]
  );
  return toConversation(result.rows[0]);
}

async function pauseConversation(conversationId, reason) {
  const result = await pool.query(
    `UPDATE ai_warmup_conversations
     SET paused = TRUE,
         "pauseReason" = $2,
         "updatedAt" = NOW()
     WHERE id = $1
     RETURNING *`,
    [conversationId, reason || 'paused']
  );
  return toConversation(result.rows[0]);
}

async function resumeConversation(creatorId, platform, chatId) {
  const result = await pool.query(
    `UPDATE ai_warmup_conversations
     SET paused = FALSE,
         "pauseReason" = NULL,
         "updatedAt" = NOW()
     WHERE "creatorId" = $1 AND platform = $2 AND "chatId" = $3
     RETURNING *`,
    [creatorId, platform, String(chatId)]
  );
  return toConversation(result.rows[0]);
}

async function pauseByChat(creatorId, platform, chatId, reason) {
  const conversation = await upsertConversation({
    creatorId,
    platform,
    chatId,
    fanId: '',
    fanLabel: '',
  });
  return pauseConversation(conversation.id, reason);
}

async function createEscalation({
  conversation,
  creatorName,
  reason,
  fanMessage,
}) {
  const result = await pool.query(
    `INSERT INTO ai_warmup_escalations (
       "conversationId", "creatorId", platform, "chatId", "fanId", "fanLabel",
       "creatorName", reason, "fanMessage"
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      conversation.id,
      conversation.creatorId,
      conversation.platform,
      conversation.chatId,
      conversation.fanId || '',
      conversation.fanLabel || '',
      creatorName || '',
      reason,
      String(fanMessage || '').slice(0, 2000),
    ]
  );
  return toEscalation(result.rows[0]);
}

async function listOpenEscalationsForUser(userId, seesAll) {
  const result = seesAll
    ? await pool.query(
        `SELECT *
         FROM ai_warmup_escalations
         WHERE status = 'open'
         ORDER BY "createdAt" DESC
         LIMIT 50`
      )
    : await pool.query(
        `SELECT e.*
         FROM ai_warmup_escalations e
         INNER JOIN creator_staff_assignments a
           ON a."creatorId" = e."creatorId" AND a."userId" = $1
         WHERE e.status = 'open'
         ORDER BY e."createdAt" DESC
         LIMIT 50`,
        [userId]
      );
  return result.rows.map(toEscalation);
}

async function resolveEscalation(id, userId) {
  const result = await pool.query(
    `UPDATE ai_warmup_escalations
     SET status = 'resolved',
         "resolvedAt" = NOW(),
         "resolvedBy" = $2
     WHERE id = $1
     RETURNING *`,
    [id, userId || null]
  );
  return toEscalation(result.rows[0]);
}

async function getEscalation(id) {
  const result = await pool.query(
    `SELECT * FROM ai_warmup_escalations WHERE id = $1`,
    [id]
  );
  return toEscalation(result.rows[0]);
}

module.exports = {
  toConversation,
  toEscalation,
  getCreatorAiState,
  listAiEnabledCreators,
  getConversation,
  upsertConversation,
  markProcessed,
  updateScores,
  pauseConversation,
  resumeConversation,
  pauseByChat,
  createEscalation,
  listOpenEscalationsForUser,
  resolveEscalation,
  getEscalation,
};
