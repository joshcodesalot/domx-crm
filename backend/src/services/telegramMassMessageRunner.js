const pool = require('../db/pool');
const { isLocked, lockedIdSet, LOCKED_MESSAGE } = require('./massMessageLocks');
const { applyModeration } = require('./contentModeration');
const {
  BUMP_HISTORY_LIMIT,
  bumpSkipReason,
  bumpErrorAction,
  generateBump,
  normalizeBumpLine,
} = require('./telegramBumpCopy');
const {
  TelegramWorkerError,
  sendText,
  sendVaultToPeer,
  deleteText,
  deleteStoredMessages,
  isTelegramServiceDialog,
  listMessages,
  listRecentDmPeerIds,
} = require('./telegramWorker');

const DEFAULT_UNSEND_CAP = 30;
const SEND_GAP_MIN_MS = 20_000;
const SEND_GAP_MAX_MS = 30_000;
const UNSEND_GAP_MIN_MS = 5000;
const UNSEND_GAP_MAX_MS = 10000;
const RECENT_CHAT_WINDOW_MS = 120 * 60 * 1000;
const RECENT_CHAT_REFRESH_MS = 10 * 60 * 1000;
const RECENT_CHAT_SKIP_ERROR = 'Recent conversation';

/** @typedef {{ abort: boolean, kind: string, status: string, done: number, failed: number, skipped: number, total: number, currentPeerId: string | null, lastError: string | null, campaignId: string | null, startedAt: number }} MmRun */

/** @type {Map<string, MmRun>} */
const runs = new Map();

function sendKey(campaignId) {
  return `send:${campaignId}`;
}

function unsendKey(campaignId) {
  return `unsend:${campaignId}`;
}

function unsendLastKey(creatorId) {
  return `unsendLast:${creatorId}`;
}

function randomGapMs(minMs, maxMs) {
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

function parseUuidList(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map((id) => String(id || '').trim())
        .filter((id) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            id
          )
        )
    ),
  ];
}

function parseMessageIds(value) {
  let source = value;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  return [...new Set(source.map((id) => String(id || '').trim()).filter(Boolean))];
}

function parseFloodWaitSeconds(err) {
  const raw = String(err?.text || err?.message || err || '');
  const match = raw.match(/FLOOD_WAIT[_ ]?(\d+)/i) || raw.match(/Try again in (\d+)s/i);
  if (!match) return 0;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

function sleep(ms, shouldAbort) {
  return new Promise((resolve) => {
    const end = Date.now() + Math.max(0, ms);
    const tick = () => {
      if (shouldAbort && shouldAbort()) {
        resolve();
        return;
      }
      const left = end - Date.now();
      if (left <= 0) {
        resolve();
        return;
      }
      setTimeout(tick, left > 250 ? 200 : left);
    };
    tick();
  });
}

function idleSnapshot() {
  return {
    status: 'idle',
    kind: null,
    done: 0,
    failed: 0,
    skipped: 0,
    total: 0,
    currentPeerId: null,
    lastError: null,
    campaignId: null,
  };
}

function snapshotFrom(run) {
  if (!run) return idleSnapshot();
  return {
    status: run.status,
    kind: run.kind,
    done: run.done,
    failed: run.failed,
    skipped: run.skipped,
    total: run.total,
    currentPeerId: run.currentPeerId,
    lastError: run.lastError,
    campaignId: run.campaignId,
    startedAt: run.startedAt,
  };
}

function findRun(predicate) {
  for (const run of runs.values()) {
    if (predicate(run)) return run;
  }
  return null;
}

function snapshotForCampaign(campaignId) {
  return snapshotFrom(
    runs.get(sendKey(campaignId)) || runs.get(unsendKey(campaignId))
  );
}

function snapshotForCreator(creatorId) {
  return snapshotFrom(
    findRun((run) => run.creatorId === creatorId) || runs.get(unsendLastKey(creatorId))
  );
}

function stopCampaign(campaignId) {
  const run = runs.get(sendKey(campaignId)) || runs.get(unsendKey(campaignId));
  if (run && (run.status === 'running' || run.status === 'waiting')) {
    run.abort = true;
    run.status = 'paused';
  }
  return snapshotFrom(run);
}

function stopCreator(creatorId) {
  const run = findRun((item) => item.creatorId === creatorId);
  if (run && (run.status === 'running' || run.status === 'waiting')) {
    run.abort = true;
    run.status = 'paused';
  }
  return snapshotFrom(run);
}

function creatorCampaignRuns(creatorId) {
  const last = runs.get(unsendLastKey(creatorId));
  const found = [];
  for (const run of runs.values()) {
    if (run === last) continue;
    if (run.creatorId === creatorId && run.campaignId) found.push(run);
  }
  return found;
}

async function bumpCampaignIdSet(campaignIds) {
  const ids = [...new Set(campaignIds.filter(Boolean))];
  if (ids.length === 0) return new Set();
  const result = await pool.query(
    `SELECT id FROM telegram_mm_campaigns
     WHERE id = ANY($1::uuid[]) AND mode = 'bump'`,
    [ids]
  );
  return new Set(result.rows.map((row) => row.id));
}

async function snapshotForBumpCreator(creatorId) {
  const active = creatorCampaignRuns(creatorId);
  if (active.length === 0) return idleSnapshot();
  const bumpIds = await bumpCampaignIdSet(active.map((run) => run.campaignId));
  return snapshotFrom(active.find((run) => bumpIds.has(run.campaignId)));
}

async function stopBumpCreator(creatorId) {
  const active = creatorCampaignRuns(creatorId);
  if (active.length === 0) return idleSnapshot();
  const bumpIds = await bumpCampaignIdSet(active.map((run) => run.campaignId));
  let stopped = null;
  for (const run of active) {
    if (!bumpIds.has(run.campaignId)) continue;
    if (run.status === 'running' || run.status === 'waiting') {
      run.abort = true;
      run.status = 'paused';
    }
    stopped = run;
  }
  return snapshotFrom(stopped);
}

function isServiceOrGroup(peerId, kind) {
  if (kind === 'group' || kind === 'channel') return true;
  return isTelegramServiceDialog({ peerId, kind: 'dm' });
}

async function resolveRecipients(creatorId, includeListIds, excludeListIds) {
  const include = parseUuidList(includeListIds);
  const exclude = parseUuidList(excludeListIds);
  if (include.length === 0) {
    throw new Error('Select at least one include list');
  }

  const owned = await pool.query(
    `SELECT id FROM telegram_lists WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
    [creatorId, [...include, ...exclude]]
  );
  const ownedSet = new Set(owned.rows.map((row) => row.id));
  if (include.some((id) => !ownedSet.has(id))) {
    throw new Error('One or more include lists were not found');
  }
  if (exclude.some((id) => !ownedSet.has(id))) {
    throw new Error('One or more exclude lists were not found');
  }

  const includeRows = await pool.query(
    `SELECT DISTINCT m."telegramUserId" AS "peerId", COALESCE(p.kind, 'dm') AS kind
     FROM telegram_list_members m
     JOIN telegram_lists l ON l.id = m."listId"
     LEFT JOIN telegram_fan_profiles p
       ON p."creatorId" = l."creatorId" AND p."telegramUserId" = m."telegramUserId"
     WHERE l."creatorId" = $1 AND m."listId" = ANY($2::uuid[])`,
    [creatorId, include]
  );

  const excludeSet = new Set();
  if (exclude.length > 0) {
    const excludeRows = await pool.query(
      `SELECT DISTINCT m."telegramUserId" AS "peerId"
       FROM telegram_list_members m
       WHERE m."listId" = ANY($1::uuid[])`,
      [exclude]
    );
    for (const row of excludeRows.rows) excludeSet.add(String(row.peerId));
  }

  const recipients = [];
  const seen = new Set();
  for (const row of includeRows.rows) {
    const peerId = String(row.peerId || '').trim();
    if (!peerId || seen.has(peerId)) continue;
    seen.add(peerId);
    if (excludeSet.has(peerId) || isServiceOrGroup(peerId, row.kind)) {
      continue;
    }
    recipients.push(peerId);
  }
  return recipients;
}

async function recordVaultSent({ creatorId, fanId, itemIds, userId }) {
  const ids = parseUuidList(itemIds);
  if (!ids.length) return;
  await pool.query(
    `INSERT INTO telegram_vault_sent ("creatorId", "fanId", "itemId", "sentByUserId")
     SELECT $1, $2, x.item_id, $3
     FROM unnest($4::uuid[]) AS x(item_id)
     ON CONFLICT ("creatorId", "fanId", "itemId")
     DO UPDATE SET
       "sentByUserId" = COALESCE(EXCLUDED."sentByUserId", telegram_vault_sent."sentByUserId"),
       "sentAt" = NOW()`,
    [creatorId, String(fanId), userId || null, ids]
  );
}

async function refreshCampaignCounts(campaignId) {
  await pool.query(
    `UPDATE telegram_mm_campaigns c
     SET total = s.total,
         sent = s.sent,
         failed = s.failed,
         skipped = s.skipped,
         unsent = s.unsent,
         "unsendFailed" = s.unsend_failed
     FROM (
       SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped,
         COUNT(*) FILTER (WHERE status = 'unsent')::int AS unsent,
         COUNT(*) FILTER (WHERE status = 'unsend_failed')::int AS unsend_failed
       FROM telegram_mm_recipients
       WHERE "campaignId" = $1
     ) s
     WHERE c.id = $1`,
    [campaignId]
  );
}

async function loadCampaign(campaignId) {
  const result = await pool.query(
    `SELECT * FROM telegram_mm_campaigns WHERE id = $1`,
    [campaignId]
  );
  return result.rows[0] || null;
}

async function createCampaign({
  creatorId,
  bodyText,
  vaultIds,
  includeListIds,
  excludeListIds,
  createdBy,
  mode = 'broadcast',
}) {
  const include = parseUuidList(includeListIds);
  const exclude = parseUuidList(excludeListIds);
  const vault = parseUuidList(vaultIds);
  const text = String(bodyText || '').trim();
  const campaignMode = mode === 'bump' ? 'bump' : 'broadcast';
  if (include.length === 0) {
    throw new Error('Select at least one include list');
  }
  if (campaignMode !== 'bump' && !text && vault.length === 0) {
    throw new Error('Add text or vault media');
  }
  if (vault.length > 0) {
    const items = await pool.query(
      `SELECT id FROM telegram_vault_items
       WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
      [creatorId, vault]
    );
    if (items.rows.length !== vault.length) {
      throw new Error('One or more vault items were not found');
    }
  }

  const peerIds = await resolveRecipients(creatorId, include, exclude);
  const client = await pool.connect();
  let campaignId = null;
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO telegram_mm_campaigns (
         "creatorId", "bodyText", "vaultIds", "includeListIds", "excludeListIds",
         status, total, "createdBy", mode
       ) VALUES ($1, $2, $3::jsonb, $4::uuid[], $5::uuid[], 'queued', $6, $7, $8)
       RETURNING id`,
      [
        creatorId,
        text,
        JSON.stringify(campaignMode === 'bump' ? [] : vault),
        include,
        exclude,
        peerIds.length,
        createdBy || null,
        campaignMode,
      ]
    );
    campaignId = inserted.rows[0].id;
    for (const peerId of peerIds) {
      await client.query(
        `INSERT INTO telegram_mm_recipients ("campaignId", "peerId")
         VALUES ($1, $2)`,
        [campaignId, peerId]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return loadCampaign(campaignId);
}

async function sendToPeer(creatorId, peerId, text, vaultIds, userId) {
  const ids = parseUuidList(vaultIds);
  if (ids.length === 0) {
    const message = await sendText(creatorId, peerId, text);
    return message?.id ? [String(message.id)] : [];
  }
  const items = await pool.query(
    `SELECT id, kind, "storageKey", "thumbKey", "fileName", "mimeType"
     FROM telegram_vault_items
     WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
    [creatorId, ids]
  );
  if (items.rows.length !== ids.length) {
    throw new Error('One or more vault items were not found');
  }
  const byId = new Map(items.rows.map((row) => [row.id, row]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const sent = await sendVaultToPeer(creatorId, peerId, {
    items: ordered,
    caption: text,
  });
  await recordVaultSent({
    creatorId,
    fanId: peerId,
    itemIds: ordered.map((row) => row.id),
    userId,
  });
  return (Array.isArray(sent) ? sent : [])
    .map((msg) => (msg?.id != null ? String(msg.id) : ''))
    .filter(Boolean);
}

async function sendWithFloodRetry(creatorId, peerId, text, vaultIds, userId, run) {
  try {
    return await sendToPeer(creatorId, peerId, text, vaultIds, userId);
  } catch (err) {
    const wait = parseFloodWaitSeconds(err);
    if (!wait || run.abort) throw err;
    run.status = 'waiting';
    run.lastError = err?.message || String(err);
    await sleep((wait + 1) * 1000, () => run.abort);
    if (run.abort) throw err;
    run.status = 'running';
    return sendToPeer(creatorId, peerId, text, vaultIds, userId);
  }
}

function recentChatCache() {
  return { peerIds: null, checkedAt: 0 };
}

async function recentChatPeerIds(creatorId, cache) {
  const now = Date.now();
  if (cache.peerIds && now - cache.checkedAt < RECENT_CHAT_REFRESH_MS) {
    return cache.peerIds;
  }
  const ids = await listRecentDmPeerIds(creatorId, RECENT_CHAT_WINDOW_MS);
  cache.peerIds = new Set(ids.map((id) => String(id)));
  cache.checkedAt = Date.now();
  return cache.peerIds;
}

async function skipRecentRecipient(recipientId) {
  const updated = await pool.query(
    `UPDATE telegram_mm_recipients
     SET status = 'skipped', error = $2
     WHERE id = $1 AND status = 'pending'
     RETURNING id`,
    [recipientId, RECENT_CHAT_SKIP_ERROR]
  );
  return updated.rows.length > 0;
}

async function markRecipientSkipped(recipientId, reason) {
  const updated = await pool.query(
    `UPDATE telegram_mm_recipients
     SET status = 'skipped', error = $2
     WHERE id = $1 AND status = 'pending'
     RETURNING id`,
    [recipientId, String(reason || 'Skipped').slice(0, 240)]
  );
  return updated.rows.length > 0;
}

async function creatorDisplayName(creatorId) {
  const result = await pool.query(
    `SELECT "displayName" FROM creators WHERE id = $1`,
    [creatorId]
  );
  return result.rows[0]?.displayName || '';
}

async function clearPreviousBump(creatorId, peerId, currentCampaignId, run) {
  const previous = await pool.query(
    `SELECT r.id, r."campaignId", r."telegramMessageIds"
     FROM telegram_mm_recipients r
     JOIN telegram_mm_campaigns c ON c.id = r."campaignId"
     WHERE c."creatorId" = $1
       AND c.mode = 'bump'
       AND r."peerId" = $2
       AND r."campaignId" <> $3
       AND r.status IN ('sent', 'unsend_failed')
     ORDER BY r."sentAt" DESC NULLS LAST
     LIMIT 1`,
    [creatorId, String(peerId), currentCampaignId]
  );
  const row = previous.rows[0];
  if (!row) return null;
  if (await isLocked(creatorId, 'telegram', row.campaignId)) {
    return 'Previous bump is locked';
  }
  const ids = parseMessageIds(row.telegramMessageIds);
  if (ids.length === 0) return 'No stored Telegram message';
  try {
    try {
      await deleteStoredMessages(creatorId, peerId, ids);
    } catch (err) {
      const wait = parseFloodWaitSeconds(err);
      if (!wait || run.abort) throw err;
      run.status = 'waiting';
      await sleep((wait + 1) * 1000, () => run.abort);
      if (run.abort) throw err;
      run.status = 'running';
      await deleteStoredMessages(creatorId, peerId, ids);
    }
  } catch (err) {
    const message = err?.message || 'Failed to delete';
    if (!/not found/i.test(message)) {
      const decision = bumpErrorAction(err);
      if (decision.action === 'stop') throw err;
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'unsend_failed', error = $1
         WHERE id = $2`,
        [decision.reason, row.id]
      );
      await refreshCampaignCounts(row.campaignId);
      return decision.reason;
    }
  }
  await pool.query(
    `UPDATE telegram_mm_recipients
     SET status = 'unsent', error = NULL
     WHERE id = $1`,
    [row.id]
  );
  await refreshCampaignCounts(row.campaignId);
  await settleCampaignUnsent(row.campaignId);
  return null;
}

async function recentBumpLines(creatorId) {
  const result = await pool.query(
    `SELECT r."bodyText"
     FROM telegram_mm_recipients r
     JOIN telegram_mm_campaigns c ON c.id = r."campaignId"
     WHERE c."creatorId" = $1
       AND c.mode = 'bump'
       AND r.status = 'sent'
       AND r."sentAt" > NOW() - INTERVAL '2 days'
       AND r."bodyText" <> ''`,
    [creatorId]
  );
  const lines = new Set();
  for (const row of result.rows) {
    const key = normalizeBumpLine(row.bodyText);
    if (key) lines.add(key);
  }
  return lines;
}

async function executeBump(campaign, run) {
  const campaignId = campaign.id;
  const pending = await pool.query(
    `SELECT id, "peerId" FROM telegram_mm_recipients
     WHERE "campaignId" = $1 AND status = 'pending'
     ORDER BY "peerId" ASC`,
    [campaignId]
  );
  run.total = pending.rows.length + (Number(campaign.sent) || 0) + (Number(campaign.failed) || 0);
  run.skipped = Number(campaign.skipped) || 0;
  await pool.query(
    `UPDATE telegram_mm_campaigns
     SET status = 'running', "startedAt" = COALESCE("startedAt", NOW()), "lastError" = NULL
     WHERE id = $1`,
    [campaignId]
  );
  const creatorName = await creatorDisplayName(campaign.creatorId);
  const sentLines = await recentBumpLines(campaign.creatorId);

  for (let index = 0; index < pending.rows.length; index += 1) {
    const row = pending.rows[index];
    if (run.abort) break;
    run.currentPeerId = row.peerId;
    let sent = false;
    try {
      const previousReason = await clearPreviousBump(
        campaign.creatorId,
        row.peerId,
        campaignId,
        run
      );
      if (previousReason) {
        if (await markRecipientSkipped(row.id, previousReason)) run.skipped += 1;
        await refreshCampaignCounts(campaignId);
        continue;
      }
      const chat = await listMessages(campaign.creatorId, row.peerId, {
        limit: BUMP_HISTORY_LIMIT,
        markRead: false,
      });
      const reason = bumpSkipReason({
        kind: chat?.kind,
        service: isTelegramServiceDialog({
          peerId: row.peerId,
          kind: chat?.kind,
          displayName: chat?.fan?.displayName,
          username: chat?.fan?.username,
        }),
        messageable: chat?.messageable !== false,
        messages: chat?.messages,
        nowMs: Date.now(),
      });
      if (reason) {
        if (await markRecipientSkipped(row.id, reason)) run.skipped += 1;
        await refreshCampaignCounts(campaignId);
        continue;
      }
      const text = await generateBump({
        notes: chat?.fan?.notes || '',
        messages: chat?.messages || [],
        now: new Date(),
        selfId: chat?.selfId || null,
      });
      if (!text) {
        if (await markRecipientSkipped(row.id, 'Empty bump')) run.skipped += 1;
        await refreshCampaignCounts(campaignId);
        continue;
      }
      const lineKey = normalizeBumpLine(text);
      if (lineKey && sentLines.has(lineKey)) {
        if (await markRecipientSkipped(row.id, 'Repeated bump')) run.skipped += 1;
        await refreshCampaignCounts(campaignId);
        continue;
      }
      const moderation = await applyModeration({
        germanText: text,
        englishText: text,
        userId: campaign.createdBy,
        creatorId: campaign.creatorId,
        platform: 'telegram',
        chatId: String(row.peerId),
        fanId: String(row.peerId),
        fanUsername: chat?.fan?.username || null,
        creatorName,
        chatterName: null,
      });
      if (moderation.blocked) {
        if (await markRecipientSkipped(row.id, moderation.message || 'Message blocked')) {
          run.skipped += 1;
        }
        await refreshCampaignCounts(campaignId);
        continue;
      }
      const messageIds = await sendWithFloodRetry(
        campaign.creatorId,
        row.peerId,
        text,
        [],
        campaign.createdBy,
        run
      );
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'sent',
             "telegramMessageIds" = $1::jsonb,
             "bodyText" = $2,
             error = NULL,
             "sentAt" = NOW()
         WHERE id = $3`,
        [JSON.stringify(messageIds), text, row.id]
      );
      if (lineKey) sentLines.add(lineKey);
      run.done += 1;
      sent = true;
    } catch (err) {
      const decision = bumpErrorAction(err);
      if (decision.action === 'stop') {
        run.lastError = decision.reason;
        break;
      }
      if (await markRecipientSkipped(row.id, decision.reason)) run.skipped += 1;
      run.lastError = decision.reason;
    }
    await refreshCampaignCounts(campaignId);
    if (run.abort || !sent) continue;
    if (index === pending.rows.length - 1) break;
    run.status = 'waiting';
    await sleep(randomGapMs(SEND_GAP_MIN_MS, SEND_GAP_MAX_MS), () => run.abort);
    if (!run.abort) run.status = 'running';
  }

  await finishSend(campaignId, run);
}

async function finishSend(campaignId, run) {
  await refreshCampaignCounts(campaignId);
  const next = await loadCampaign(campaignId);
  const remaining = await pool.query(
    `SELECT COUNT(*)::int AS count FROM telegram_mm_recipients
     WHERE "campaignId" = $1 AND status = 'pending'`,
    [campaignId]
  );
  const leftover = Number(remaining.rows[0]?.count) || 0;
  let status = 'done';
  if (run.abort && leftover > 0) status = 'paused';
  else if (leftover > 0) status = 'paused';
  else if ((Number(next?.sent) || 0) === 0 && (Number(next?.failed) || 0) > 0) {
    status = 'failed';
  }
  await pool.query(
    `UPDATE telegram_mm_campaigns
     SET status = $2,
         "finishedAt" = CASE WHEN $2 IN ('done', 'failed') THEN NOW() ELSE "finishedAt" END,
         "lastError" = $3
     WHERE id = $1`,
    [campaignId, status, run.lastError || null]
  );
  run.status = status === 'paused' ? 'paused' : status;
  run.currentPeerId = null;
}

async function executeSend(campaignId, run) {
  const campaign = await loadCampaign(campaignId);
  if (!campaign) {
    throw new Error('Campaign not found');
  }
  if (campaign.mode === 'bump') {
    await executeBump(campaign, run);
    return;
  }
  const vaultIds = parseUuidList(campaign.vaultIds);
  const text = String(campaign.bodyText || '').trim();
  const pending = await pool.query(
    `SELECT id, "peerId" FROM telegram_mm_recipients
     WHERE "campaignId" = $1 AND status = 'pending'
     ORDER BY "peerId" ASC`,
    [campaignId]
  );
  run.total = pending.rows.length + (Number(campaign.sent) || 0) + (Number(campaign.failed) || 0);
  run.skipped = Number(campaign.skipped) || 0;
  await pool.query(
    `UPDATE telegram_mm_campaigns
     SET status = 'running', "startedAt" = COALESCE("startedAt", NOW()), "lastError" = NULL
     WHERE id = $1`,
    [campaignId]
  );

  const recentChats = recentChatCache();
  for (let index = 0; index < pending.rows.length; index += 1) {
    const row = pending.rows[index];
    if (run.abort) break;
    run.currentPeerId = row.peerId;
    let recentPeerIds;
    try {
      recentPeerIds = await recentChatPeerIds(campaign.creatorId, recentChats);
    } catch (err) {
      const message =
        err instanceof TelegramWorkerError
          ? err.message
          : err?.message || 'Failed to check recent chats';
      run.lastError = String(message).slice(0, 240);
      break;
    }
    if (recentPeerIds.has(String(row.peerId))) {
      const skipped = await skipRecentRecipient(row.id);
      if (skipped) run.skipped += 1;
      await refreshCampaignCounts(campaignId);
      continue;
    }
    try {
      const messageIds = await sendWithFloodRetry(
        campaign.creatorId,
        row.peerId,
        text,
        vaultIds,
        campaign.createdBy,
        run
      );
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'sent',
             "telegramMessageIds" = $1::jsonb,
             error = NULL,
             "sentAt" = NOW()
         WHERE id = $2`,
        [JSON.stringify(messageIds), row.id]
      );
      run.done += 1;
    } catch (err) {
      const message =
        err instanceof TelegramWorkerError
          ? err.message
          : err?.message || 'Failed to send';
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'failed', error = $1
         WHERE id = $2`,
        [String(message).slice(0, 240), row.id]
      );
      run.failed += 1;
      run.lastError = message;
    }
    await refreshCampaignCounts(campaignId);
    if (run.abort) break;
    if (index === pending.rows.length - 1) break;
    run.status = 'waiting';
    await sleep(randomGapMs(SEND_GAP_MIN_MS, SEND_GAP_MAX_MS), () => run.abort);
    if (!run.abort) run.status = 'running';
  }

  await finishSend(campaignId, run);
}

function startSend(campaignId, creatorId) {
  const key = sendKey(campaignId);
  const existing = runs.get(key);
  if (existing && (existing.status === 'running' || existing.status === 'waiting')) {
    return { started: false, progress: snapshotFrom(existing) };
  }
  const run = {
    abort: false,
    kind: 'send',
    status: 'running',
    done: 0,
    failed: 0,
    skipped: 0,
    total: 0,
    currentPeerId: null,
    lastError: null,
    campaignId,
    creatorId,
    startedAt: Date.now(),
  };
  runs.set(key, run);
  const finished = executeSend(campaignId, run)
    .catch(async (err) => {
      run.status = 'failed';
      run.lastError = err?.message || 'Send failed';
      await pool.query(
        `UPDATE telegram_mm_campaigns
         SET status = 'failed', "lastError" = $2, "finishedAt" = NOW()
         WHERE id = $1`,
        [campaignId, String(run.lastError).slice(0, 240)]
      );
    })
    .finally(() => {
      setTimeout(() => {
        if (runs.get(key) === run) runs.delete(key);
      }, 30_000);
    });
  run.finished = finished;
  return { started: true, progress: snapshotFrom(run), finished };
}

async function runSendAndWait(campaignId, creatorId) {
  const started = startSend(campaignId, creatorId);
  if (started.finished) await started.finished;
  const campaign = await loadCampaign(campaignId);
  if (!campaign) throw new Error('Campaign not found');
  if (campaign.status === 'failed') {
    throw new Error(campaign.lastError || 'Telegram mass message failed');
  }
  return campaign;
}

async function deleteWithFloodRetry(creatorId, peerId, messageId, run) {
  try {
    await deleteText(creatorId, peerId, messageId);
  } catch (err) {
    const wait = parseFloodWaitSeconds(err);
    if (!wait || run.abort) throw err;
    run.status = 'waiting';
    run.lastError = err?.message || String(err);
    await sleep((wait + 1) * 1000, () => run.abort);
    if (run.abort) throw err;
    run.status = 'running';
    await deleteText(creatorId, peerId, messageId);
  }
}

async function executeUnsendCampaign(campaignId, run) {
  const campaign = await loadCampaign(campaignId);
  if (!campaign) throw new Error('Campaign not found');
  if (await isLocked(campaign.creatorId, 'telegram', campaignId)) {
    throw new Error(LOCKED_MESSAGE);
  }
  const rows = await pool.query(
    `SELECT id, "peerId", "telegramMessageIds"
     FROM telegram_mm_recipients
     WHERE "campaignId" = $1
       AND status IN ('sent', 'unsend_failed')
     ORDER BY "sentAt" DESC NULLS LAST`,
    [campaignId]
  );
  run.total = rows.rows.length;
  await pool.query(
    `UPDATE telegram_mm_campaigns SET status = 'unsending', "lastError" = NULL WHERE id = $1`,
    [campaignId]
  );

  for (const row of rows.rows) {
    if (run.abort) break;
    run.currentPeerId = row.peerId;
    const ids = parseMessageIds(row.telegramMessageIds);
    if (ids.length === 0) {
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'unsend_failed', error = $1
         WHERE id = $2`,
        ['No stored Telegram message ids', row.id]
      );
      run.failed += 1;
      continue;
    }
    try {
      for (const messageId of ids) {
        await deleteWithFloodRetry(campaign.creatorId, row.peerId, messageId, run);
      }
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'unsent', error = NULL
         WHERE id = $1`,
        [row.id]
      );
      run.done += 1;
    } catch (err) {
      const message = err?.message || 'Failed to unsend';
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'unsend_failed', error = $1
         WHERE id = $2`,
        [String(message).slice(0, 240), row.id]
      );
      run.failed += 1;
      run.lastError = message;
    }
    await refreshCampaignCounts(campaignId);
    if (run.abort) break;
    run.status = 'waiting';
    await sleep(randomGapMs(UNSEND_GAP_MIN_MS, UNSEND_GAP_MAX_MS), () => run.abort);
    if (!run.abort) run.status = 'running';
  }

  await refreshCampaignCounts(campaignId);
  const leftover = await pool.query(
    `SELECT COUNT(*)::int AS count FROM telegram_mm_recipients
     WHERE "campaignId" = $1 AND status IN ('sent', 'unsend_failed')`,
    [campaignId]
  );
  const status =
    run.abort && Number(leftover.rows[0]?.count) > 0 ? 'paused' : 'unsent';
  await pool.query(
    `UPDATE telegram_mm_campaigns
     SET status = $2, "lastError" = $3
     WHERE id = $1`,
    [campaignId, status === 'paused' ? 'paused' : 'unsent', run.lastError || null]
  );
  run.status = status;
  run.currentPeerId = null;
}

function startUnsend(campaignId, creatorId) {
  const key = unsendKey(campaignId);
  const existing = runs.get(key);
  if (existing && (existing.status === 'running' || existing.status === 'waiting')) {
    return { started: false, progress: snapshotFrom(existing) };
  }
  const run = {
    abort: false,
    kind: 'unsend',
    status: 'running',
    done: 0,
    failed: 0,
    skipped: 0,
    total: 0,
    currentPeerId: null,
    lastError: null,
    campaignId,
    creatorId,
    startedAt: Date.now(),
  };
  runs.set(key, run);
  const finished = executeUnsendCampaign(campaignId, run)
    .catch(async (err) => {
      run.status = 'failed';
      run.lastError = err?.message || 'Unsend failed';
      await pool.query(
        `UPDATE telegram_mm_campaigns SET "lastError" = $2 WHERE id = $1`,
        [campaignId, String(run.lastError).slice(0, 240)]
      );
    })
    .finally(() => {
      setTimeout(() => {
        if (runs.get(key) === run) runs.delete(key);
      }, 30_000);
    });
  run.finished = finished;
  return { started: true, progress: snapshotFrom(run), finished };
}

async function runUnsendAndWait(campaignId, creatorId) {
  const started = startUnsend(campaignId, creatorId);
  if (started.finished) await started.finished;
  return loadCampaign(campaignId);
}

async function executeUnsendLast(creatorId, cap, run) {
  const limit = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : DEFAULT_UNSEND_CAP;
  const campaigns = await pool.query(
    `SELECT id FROM telegram_mm_campaigns
     WHERE "creatorId" = $1
       AND status IN ('done', 'failed', 'paused', 'unsent')
     ORDER BY "createdAt" DESC
     LIMIT $2`,
    [creatorId, limit]
  );
  const locked = await lockedIdSet(creatorId, 'telegram');
  const rows = campaigns.rows.filter((row) => !locked.has(String(row.id)));
  run.total = rows.length;
  for (const row of rows) {
    if (run.abort) break;
    run.campaignId = row.id;
    const inner = {
      get abort() {
        return run.abort;
      },
      set abort(value) {
        run.abort = Boolean(value);
      },
      status: 'running',
      lastError: null,
      currentPeerId: null,
      done: 0,
      failed: 0,
    };
    try {
      await executeUnsendCampaign(row.id, inner);
      run.done += 1;
    } catch (err) {
      run.failed += 1;
      run.lastError = err?.message || 'Unsend failed';
    }
    if (inner.lastError) run.lastError = inner.lastError;
  }
  run.status = run.abort ? 'paused' : 'done';
  run.campaignId = null;
}

function startUnsendLast(creatorId, cap = DEFAULT_UNSEND_CAP) {
  const key = unsendLastKey(creatorId);
  const existing = runs.get(key);
  if (existing && (existing.status === 'running' || existing.status === 'waiting')) {
    return { started: false, progress: snapshotFrom(existing) };
  }
  const run = {
    abort: false,
    kind: 'unsendLast',
    status: 'running',
    done: 0,
    failed: 0,
    skipped: 0,
    total: 0,
    currentPeerId: null,
    lastError: null,
    campaignId: null,
    creatorId,
    startedAt: Date.now(),
  };
  runs.set(key, run);
  const finished = executeUnsendLast(creatorId, cap, run)
    .catch((err) => {
      run.status = 'failed';
      run.lastError = err?.message || 'Unsend last failed';
    })
    .finally(() => {
      setTimeout(() => {
        if (runs.get(key) === run) runs.delete(key);
      }, 30_000);
    });
  run.finished = finished;
  return { started: true, progress: snapshotFrom(run), finished };
}

async function runUnsendLastAndWait(creatorId, cap = DEFAULT_UNSEND_CAP) {
  const started = startUnsendLast(creatorId, cap);
  if (started.finished) await started.finished;
  if (started.progress && !started.started) {
    const existing = runs.get(unsendLastKey(creatorId));
    if (existing?.finished) await existing.finished;
  }
  const run = runs.get(unsendLastKey(creatorId));
  if (run?.status === 'failed') {
    throw new Error(run.lastError || 'Failed to unsend last Telegram mass messages');
  }
  return snapshotFrom(run) || started.progress;
}

function assertCampaignIdle(campaignId) {
  const sending = runs.get(sendKey(campaignId));
  if (sending && (sending.status === 'running' || sending.status === 'waiting')) {
    throw new Error('Wait until this bump finishes');
  }
  const unsending = runs.get(unsendKey(campaignId));
  if (unsending && (unsending.status === 'running' || unsending.status === 'waiting')) {
    throw new Error('This bump is already being deleted');
  }
}

async function settleCampaignUnsent(campaignId) {
  const counts = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status IN ('sent', 'unsend_failed'))::int AS live,
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending
     FROM telegram_mm_recipients
     WHERE "campaignId" = $1`,
    [campaignId]
  );
  const live = Number(counts.rows[0]?.live) || 0;
  const pending = Number(counts.rows[0]?.pending) || 0;
  if (live > 0 || pending > 0) return;
  await pool.query(
    `UPDATE telegram_mm_campaigns
     SET status = 'unsent'
     WHERE id = $1
       AND status IN ('done', 'failed', 'paused', 'unsent')`,
    [campaignId]
  );
}

async function unsendRecipient(campaignId, recipientId) {
  const campaign = await loadCampaign(campaignId);
  if (!campaign) throw new Error('Campaign not found');
  if (await isLocked(campaign.creatorId, 'telegram', campaignId)) {
    throw new Error(LOCKED_MESSAGE);
  }
  assertCampaignIdle(campaignId);
  const found = await pool.query(
    `SELECT id, "peerId", status, "telegramMessageIds"
     FROM telegram_mm_recipients
     WHERE id = $1 AND "campaignId" = $2`,
    [recipientId, campaignId]
  );
  const row = found.rows[0];
  if (!row) throw new Error('Message not found');
  if (row.status !== 'sent' && row.status !== 'unsend_failed') {
    throw new Error('This message is not in the chat');
  }
  const ids = parseMessageIds(row.telegramMessageIds);
  if (ids.length === 0) {
    throw new Error('No stored Telegram message');
  }
  const run = { abort: false, status: 'running', lastError: null };
  try {
    for (const messageId of ids) {
      await deleteWithFloodRetry(campaign.creatorId, row.peerId, messageId, run);
    }
  } catch (err) {
    const message = err?.message || 'Failed to delete';
    if (!/not found/i.test(message)) {
      await pool.query(
        `UPDATE telegram_mm_recipients
         SET status = 'unsend_failed', error = $1
         WHERE id = $2`,
        [String(message).slice(0, 240), row.id]
      );
      await refreshCampaignCounts(campaignId);
      throw err;
    }
  }
  await pool.query(
    `UPDATE telegram_mm_recipients
     SET status = 'unsent', error = NULL
     WHERE id = $1`,
    [row.id]
  );
  await refreshCampaignCounts(campaignId);
  await settleCampaignUnsent(campaignId);
  return loadCampaign(campaignId);
}

module.exports = {
  DEFAULT_UNSEND_CAP,
  resolveRecipients,
  createCampaign,
  loadCampaign,
  startSend,
  runSendAndWait,
  startUnsend,
  runUnsendAndWait,
  startUnsendLast,
  runUnsendLastAndWait,
  unsendRecipient,
  snapshotForCampaign,
  snapshotForCreator,
  snapshotForBumpCreator,
  stopCampaign,
  stopCreator,
  stopBumpCreator,
  parseUuidList,
};
