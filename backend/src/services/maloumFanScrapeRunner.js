const { randomUUID } = require('crypto');
const pool = require('../db/pool');
const { decryptJson, decryptSecret } = require('./crypto');
const { decryptAccessToken } = require('./maloumAuthTokens');
const maloumClient = require('./maloumClient');
const { scheduleSentArchive } = require('./fanChatArchive');
const { startHeartbeat, noteTickFailure } = require('./opsEvents');
const {
  introPresetFromJob,
  introIsSendable,
  introAction,
  classifyIntroFailure,
  messageIdFromSendResult,
} = require('./maloumFanScrapeIntro');

const COMMENT_DELAY_MS = 1200;
const STEP_DELAY_MS = 350;
const POST_CHECK_COOLDOWN_MIN_MS = 10_000;
const POST_CHECK_COOLDOWN_MAX_MS = 15_000;
const COOLDOWN_POLL_MS = 500;
const CHECKPOINT_SAVE_MIN_MS = 2000;

/** @type {Map<string, { generation: number }>} */
const activeRuns = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomPostCheckCooldownMs() {
  return (
    POST_CHECK_COOLDOWN_MIN_MS +
    Math.floor(
      Math.random() * (POST_CHECK_COOLDOWN_MAX_MS - POST_CHECK_COOLDOWN_MIN_MS + 1)
    )
  );
}

function formatCooldownSeconds(ms) {
  return (ms / 1000).toFixed(3);
}

async function sleepInterruptible(ms, motherCreatorId, generation) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await assertStillRunning(motherCreatorId, generation);
    const remaining = end - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(remaining, COOLDOWN_POLL_MS));
  }
}

function formatFanLabel(username, fanId) {
  const id = fanId != null && String(fanId).trim() ? String(fanId) : null;
  const name =
    username != null && String(username).trim() ? String(username).trim() : null;
  if (name && id) return `${name}/${id}`;
  return name || id || 'unknown';
}

const MAX_RECENT_LOGS = 200;

function normalizeRecentLogs(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ at: 0, text: item.trim() });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    out.push({
      at: Number(item.at) || 0,
      text,
    });
  }
  return out.slice(-MAX_RECENT_LOGS);
}

function appendActivityLog(cp, text) {
  const line = String(text || '').trim();
  if (!line) return cp;
  const logs = Array.isArray(cp?.recentLogs) ? cp.recentLogs.slice() : [];
  logs.push({ at: Date.now(), text: line });
  return {
    ...cp,
    recentLogs: logs.length > MAX_RECENT_LOGS ? logs.slice(-MAX_RECENT_LOGS) : logs,
  };
}

function logFanToCheckpoint(cp, sign, label, outcome) {
  return appendActivityLog(cp, `${sign} ${label} - ${outcome}`);
}

function defaultCheckpoint() {
  return {
    sourceCreators: [],
    creatorIndex: 0,
    postIndex: 0,
    posts: [],
    commentNext: null,
    processedFans: 0,
    skippedFans: 0,
    failedFans: 0,
    skippedPosts: 0,
    distributedFans: 0,
    distributeFailed: 0,
    distributeListCache: {},
    importFanIndex: 0,
    importCreatorIndex: 0,
    invalidUsernames: [],
    lastError: null,
    currentCreatorUsername: null,
    currentPostId: null,
    statusMessage: null,
    recentLogs: [],
  };
}

function normalizeCheckpoint(raw) {
  const base = defaultCheckpoint();
  if (!raw || typeof raw !== 'object') return base;
  const listCache =
    raw.distributeListCache && typeof raw.distributeListCache === 'object'
      ? raw.distributeListCache
      : {};
  return {
    ...base,
    ...raw,
    sourceCreators: Array.isArray(raw.sourceCreators) ? raw.sourceCreators : [],
    posts: Array.isArray(raw.posts) ? raw.posts : [],
    invalidUsernames: Array.isArray(raw.invalidUsernames)
      ? raw.invalidUsernames
      : [],
    creatorIndex: Number(raw.creatorIndex) || 0,
    postIndex: Number(raw.postIndex) || 0,
    processedFans: Number(raw.processedFans) || 0,
    skippedFans: Number(raw.skippedFans) || 0,
    failedFans: Number(raw.failedFans) || 0,
    skippedPosts: Number(raw.skippedPosts) || 0,
    distributedFans: Number(raw.distributedFans) || 0,
    distributeFailed: Number(raw.distributeFailed) || 0,
    distributeListCache: listCache,
    importFanIndex: Number(raw.importFanIndex) || 0,
    importCreatorIndex: Number(raw.importCreatorIndex) || 0,
    commentNext:
      raw.commentNext === undefined || raw.commentNext === null
        ? null
        : String(raw.commentNext),
    statusMessage:
      typeof raw.statusMessage === 'string' ? raw.statusMessage : null,
    recentLogs: normalizeRecentLogs(raw.recentLogs),
    creatorSkipReason: undefined,
  };
}

function normalizeUsernameList(input) {
  const raw = Array.isArray(input)
    ? input.join('\n')
    : typeof input === 'string'
      ? input
      : '';
  const parts = raw
    .split(/[\n,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      let value = part.replace(/^@+/, '');
      const urlMatch = value.match(
        /(?:https?:\/\/)?(?:app\.)?maloum\.com\/creator\/([^/?#]+)/i
      );
      if (urlMatch) value = urlMatch[1];
      return value.trim().toLowerCase();
    })
    .filter(Boolean);

  const seen = new Set();
  const out = [];
  for (const username of parts) {
    if (seen.has(username)) continue;
    seen.add(username);
    out.push(username);
  }
  return out;
}

function normalizeIdList(input) {
  if (Array.isArray(input)) {
    return [...new Set(input.map((v) => String(v).trim()).filter(Boolean))];
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map((v) => String(v).trim()).filter(Boolean))];
      }
    } catch {
      // fall through to whitespace split
    }
    return [
      ...new Set(
        trimmed
          .split(/[\n,\s]+/)
          .map((v) => v.trim())
          .filter(Boolean)
      ),
    ];
  }
  return [];
}

function normalizeUuidList(input) {
  if (!Array.isArray(input)) return [];
  return [
    ...new Set(
      input
        .map((v) => String(v).trim())
        .filter((v) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            v
          )
        )
    ),
  ];
}

function normalizeTargetCreatorListIds(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = String(rawKey || '').trim();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        key
      )
    ) {
      continue;
    }
    const listId = String(rawValue || '').trim();
    if (!listId) continue;
    out[key] = listId;
  }
  return out;
}

function skipPostReason(err) {
  const status = err?.status;
  const message = String(err?.message || '');
  if (
    status === 401 ||
    /unauthorized/i.test(message)
  ) {
    return 'UNAUTHORIZED';
  }
  if (status === 403 || /forbidden/i.test(message)) {
    return 'FORBIDDEN';
  }
  return 'LOCKED/MISSING';
}

function isAuthError(err) {
  const status = err?.status;
  const message = String(err?.message || '');
  return status === 401 || /unauthorized/i.test(message);
}

function isSkippablePostError(err) {
  const status = err?.status;
  const message = String(err?.message || '');
  if (status === 401 || status === 403 || status === 404) return true;
  if (/unauthorized/i.test(message)) return true;
  if (/forbidden/i.test(message)) return true;
  if (/could not be found/i.test(message)) return true;
  if (/post/i.test(message) && /not found/i.test(message)) return true;
  return false;
}

function checkpointCursor(cp) {
  return [
    Number(cp?.creatorIndex) || 0,
    Number(cp?.postIndex) || 0,
    cp?.currentPostId || '',
    Number(cp?.importFanIndex) || 0,
    Number(cp?.importCreatorIndex) || 0,
  ].join(':');
}

function skipCurrentTarget(cp, reason, sourceMode) {
  const normalized = normalizeCheckpoint(cp);
  if (sourceMode === 'import_ids') {
    const fanIndex = Number(normalized.importFanIndex) || 0;
    return appendActivityLog(
      {
        ...normalized,
        lastError: null,
        importFanIndex: fanIndex + 1,
        importCreatorIndex: 0,
        statusMessage: `Import · skipped ${reason.toLowerCase()} fan · added ${normalized.processedFans}`,
      },
      `- FAN index ${fanIndex + 1} - SKIPPED - ${reason}`
    );
  }

  const posts = normalized.posts;
  const postIndex = normalized.postIndex;
  const postId =
    normalized.currentPostId ||
    (posts.length > 0 && postIndex < posts.length ? posts[postIndex] : null);
  const username = normalized.currentCreatorUsername;
  const sources = normalized.sourceCreators;
  const creatorIndex = Number(normalized.creatorIndex) || 0;

  if (postId) {
    const skippedPosts = (normalized.skippedPosts || 0) + 1;
    const label = username ? `@${username}` : 'creator';
    return appendActivityLog(
      {
        ...normalized,
        skippedPosts,
        lastError: null,
        commentNext: null,
        currentPostId: null,
        postIndex: postIndex + 1,
        statusMessage: `${label} · skipped ${reason.toLowerCase()} post · fans ${normalized.processedFans} · skipped posts ${skippedPosts}`,
      },
      `- POST ${postId} - SKIPPED - ${reason}`
    );
  }

  if (username || (sources.length > 0 && creatorIndex < sources.length)) {
    const skippedName = username || sources[creatorIndex] || 'unknown';
    return appendActivityLog(
      {
        ...normalized,
        lastError: null,
        creatorSkipReason: undefined,
        creatorIndex: creatorIndex + 1,
        postIndex: 0,
        posts: [],
        commentNext: null,
        currentPostId: null,
        statusMessage: `@${skippedName} · skipped ${reason.toLowerCase()} creator · fans ${normalized.processedFans}`,
      },
      `- CREATOR @${skippedName} - SKIPPED - ${reason}`
    );
  }

  return {
    ...normalized,
    lastError: null,
  };
}

async function recoverFromAuthError(creator) {
  const previousToken = creator?.accessToken || null;
  try {
    const { refreshCreatorTokens } = require('./maloumTokenRefresh');
    await refreshCreatorTokens(creator.id);
  } catch (err) {
    console.warn(
      `[fan-scrape] token refresh failed creator=${creator?.id}`,
      err?.message || err
    );
  }
  try {
    const fresh = await loadMaloumCreator(creator.id);
    Object.assign(creator, fresh);
    return Boolean(fresh.accessToken && fresh.accessToken !== previousToken);
  } catch (err) {
    console.warn(
      `[fan-scrape] reload after auth error failed creator=${creator?.id}`,
      err?.message || err
    );
    return false;
  }
}

async function withAuthRetry(creator, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === 'ABORTED') throw err;
    if (!isAuthError(err)) throw err;
    const recovered = await recoverFromAuthError(creator);
    if (!recovered) throw err;
    return fn();
  }
}

function asListArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.data)) return raw.data;
  return [];
}

async function loadMaloumCreator(creatorId) {
  const result = await pool.query(
    `SELECT id, platform, "displayName", "providerUserId", "encryptedSession",
            "encryptedAccessToken", "encryptedProxy", "connectionStatus", "accountId"
     FROM creators
     WHERE id = $1`,
    [creatorId]
  );

  if (result.rows.length === 0) {
    throw new Error('Creator not found');
  }

  const row = result.rows[0];
  if (row.platform !== 'maloum') {
    throw new Error('Creator is not a Maloum account');
  }

  let session = {};
  try {
    if (row.encryptedSession) {
      session = decryptJson(row.encryptedSession) || {};
    }
  } catch {
    throw new Error('Failed to decrypt Maloum session');
  }

  const accessToken =
    decryptAccessToken(row.encryptedAccessToken) ||
    decryptSecret(row.encryptedAccessToken) ||
    null;
  let proxyUrl = decryptSecret(row.encryptedProxy) || null;
  if (!proxyUrl) {
    try {
      proxyUrl = maloumClient.resolveMaloumProxyUrl(null);
    } catch {
      proxyUrl = null;
    }
  }

  if (!accessToken) {
    throw new Error('Maloum account is missing auth credentials. Please reconnect.');
  }
  if (!proxyUrl) {
    throw new Error(
      'Maloum proxy is required. Set MALOUM_PROXY_URL in backend .env or reconnect with a proxy.'
    );
  }

  return {
    id: row.id,
    displayName: row.displayName,
    accountId: row.accountId,
    providerUserId: row.providerUserId || null,
    accessToken,
    proxyUrl,
    timezone: 'UTC',
    session: {
      ...session,
      providerUserId: row.providerUserId || null,
      accessToken,
    },
  };
}

async function loadJobRow(motherCreatorId) {
  const result = await pool.query(
    `SELECT * FROM maloum_fan_scrape_jobs WHERE "motherCreatorId" = $1`,
    [motherCreatorId]
  );
  return result.rows[0] || null;
}

function rowToJob(row) {
  if (!row) return null;
  const intro = introPresetFromJob(row);
  return {
    id: row.id,
    motherCreatorId: row.motherCreatorId,
    targetListId: row.targetListId || null,
    targetListName: row.targetListName || null,
    status: row.status,
    sourceMode: row.sourceMode,
    topCreatorsLimit: row.topCreatorsLimit,
    postsPerCreator: row.postsPerCreator,
    customUsernames: Array.isArray(row.customUsernames) ? row.customUsernames : [],
    distributeToAllCreators: Boolean(row.distributeToAllCreators),
    distributeListName: row.distributeListName || 'Fan Scrape',
    importFanIds: Array.isArray(row.importFanIds) ? row.importFanIds : [],
    messageText: intro.text,
    introEnabled: intro.enabled,
    introMedia: intro.media,
    priceNet: intro.priceNet,
    targetCreatorIds: Array.isArray(row.targetCreatorIds)
      ? row.targetCreatorIds
      : [],
    targetCreatorListIds: normalizeTargetCreatorListIds(row.targetCreatorListIds),
    checkpoint: normalizeCheckpoint(row.checkpoint),
    startedAt: row.startedAt || null,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    createdByUserId: row.createdByUserId || null,
  };
}

function abortError() {
  const err = new Error('ABORTED');
  err.code = 'ABORTED';
  return err;
}

/** @type {Map<string, { lastAt: number, latest: object|null }>} */
const checkpointSaveState = new Map();

async function writeCheckpoint(motherCreatorId, checkpoint, status) {
  const payload = JSON.stringify(normalizeCheckpoint(checkpoint));
  if (status === 'running') {
    const result = await pool.query(
      `UPDATE maloum_fan_scrape_jobs
       SET checkpoint = $2::jsonb,
           "updatedAt" = NOW()
       WHERE "motherCreatorId" = $1
         AND status = 'running'
       RETURNING *`,
      [motherCreatorId, payload]
    );
    if (!result.rows[0]) {
      await pool.query(
        `UPDATE maloum_fan_scrape_jobs
         SET checkpoint = $2::jsonb,
             "updatedAt" = NOW()
         WHERE "motherCreatorId" = $1
           AND status = 'paused'`,
        [motherCreatorId, payload]
      );
      throw abortError();
    }
    return rowToJob(result.rows[0]);
  }

  const result = await pool.query(
    `UPDATE maloum_fan_scrape_jobs
     SET checkpoint = $2::jsonb,
         status = COALESCE($3, status),
         "updatedAt" = NOW()
     WHERE "motherCreatorId" = $1
     RETURNING *`,
    [motherCreatorId, payload, status || null]
  );
  return rowToJob(result.rows[0]);
}

function peekLatestCheckpoint(motherCreatorId) {
  return checkpointSaveState.get(motherCreatorId)?.latest || null;
}

async function saveCheckpoint(motherCreatorId, checkpoint, status) {
  const latest = normalizeCheckpoint(checkpoint);
  const prev = checkpointSaveState.get(motherCreatorId) || { lastAt: 0, latest: null };
  checkpointSaveState.set(motherCreatorId, { lastAt: prev.lastAt, latest });

  if (status === 'running') {
    const now = Date.now();
    if (prev.lastAt && now - prev.lastAt < CHECKPOINT_SAVE_MIN_MS) {
      return null;
    }
    checkpointSaveState.set(motherCreatorId, { lastAt: now, latest });
    return writeCheckpoint(motherCreatorId, latest, status);
  }

  checkpointSaveState.delete(motherCreatorId);
  return writeCheckpoint(motherCreatorId, latest, status);
}

async function getJobStatus(motherCreatorId) {
  const result = await pool.query(
    `SELECT status FROM maloum_fan_scrape_jobs WHERE "motherCreatorId" = $1`,
    [motherCreatorId]
  );
  return result.rows[0]?.status || null;
}

async function assertStillRunning(motherCreatorId, generation) {
  const active = activeRuns.get(motherCreatorId);
  if (!active || active.generation !== generation || active.aborted) {
    throw abortError();
  }
  const status = await getJobStatus(motherCreatorId);
  if (status !== 'running') {
    throw abortError();
  }
}

async function loadFanIntro(creatorId, fanId) {
  const result = await pool.query(
    `SELECT "chatId", "introStatus", "introAttempts"
     FROM maloum_fan_scrape_fans
     WHERE "motherCreatorId" = $1 AND "fanId" = $2
     LIMIT 1`,
    [creatorId, fanId]
  );
  return result.rows[0] || null;
}

async function upsertFan(motherCreatorId, payload) {
  await pool.query(
    `INSERT INTO maloum_fan_scrape_fans (
       id, "motherCreatorId", "fanId", "chatId", username,
       "sourceCreatorUsername", "sourcePostId", "listId", "introStatus"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT ("motherCreatorId", "fanId") DO UPDATE SET
       "chatId" = COALESCE(EXCLUDED."chatId", maloum_fan_scrape_fans."chatId"),
       username = COALESCE(EXCLUDED.username, maloum_fan_scrape_fans.username),
       "sourceCreatorUsername" = COALESCE(
         EXCLUDED."sourceCreatorUsername",
         maloum_fan_scrape_fans."sourceCreatorUsername"
       ),
       "sourcePostId" = COALESCE(
         EXCLUDED."sourcePostId",
         maloum_fan_scrape_fans."sourcePostId"
       ),
       "listId" = COALESCE(EXCLUDED."listId", maloum_fan_scrape_fans."listId"),
       "introStatus" = COALESCE(
         maloum_fan_scrape_fans."introStatus",
         EXCLUDED."introStatus"
       ),
       "scrapedAt" = NOW()`,
    [
      randomUUID(),
      motherCreatorId,
      payload.fanId,
      payload.chatId || null,
      payload.username || null,
      payload.sourceCreatorUsername || null,
      payload.sourcePostId || null,
      payload.listId || null,
      payload.introStatus || null,
    ]
  );
}

/** @type {Map<string, Map<string, object>>} */
const runIntroCaches = new Map();

function introCacheFor(motherCreatorId) {
  let cache = runIntroCaches.get(motherCreatorId);
  if (!cache) {
    cache = new Map();
    runIntroCaches.set(motherCreatorId, cache);
  }
  return cache;
}

function seedIntroPreset(job) {
  if (!job?.motherCreatorId) return;
  introCacheFor(job.motherCreatorId).set(
    job.motherCreatorId,
    introPresetFromJob(job)
  );
}

async function loadIntroPreset(creatorId, cache, knownJob) {
  if (cache.has(creatorId)) return cache.get(creatorId);
  if (knownJob && knownJob.motherCreatorId === creatorId) {
    const preset = introPresetFromJob(knownJob);
    cache.set(creatorId, preset);
    return preset;
  }
  const result = await pool.query(
    `SELECT "introEnabled", "messageText", "introMedia", "priceNet"
     FROM maloum_fan_scrape_jobs
     WHERE "motherCreatorId" = $1`,
    [creatorId]
  );
  const preset = introPresetFromJob(result.rows[0] || null);
  cache.set(creatorId, preset);
  return preset;
}

async function updateIntro(creatorId, fanId, { status, messageId, error, attempts }) {
  await pool.query(
    `UPDATE maloum_fan_scrape_fans
     SET "introStatus" = $3,
         "introMessageId" = COALESCE($4, "introMessageId"),
         "introError" = $5,
         "introAttempts" = $6
     WHERE "motherCreatorId" = $1 AND "fanId" = $2`,
    [creatorId, fanId, status, messageId || null, error || null, attempts]
  );
}

async function recordIntroVaultSent(creatorId, fanId, chatId, media) {
  for (const item of media) {
    if (!item?.mediaId) continue;
    await pool.query(
      `INSERT INTO maloum_vault_sent (
         "creatorId", "fanId", "chatId", "uploadId", "sentByUserId", "sentAt"
       ) VALUES ($1, $2, $3, $4, NULL, NOW())
       ON CONFLICT ("creatorId", "fanId", "uploadId") DO UPDATE SET
         "chatId" = COALESCE(EXCLUDED."chatId", maloum_vault_sent."chatId"),
         "sentAt" = maloum_vault_sent."sentAt"`,
      [creatorId, fanId, chatId || null, item.mediaId]
    );
  }
}

async function deliverIntro(recipient, fanId, chatId, username, preset, attemptsSoFar) {
  const nextAttempts = (Number(attemptsSoFar) || 0) + 1;
  if (!chatId) {
    const failure = classifyIntroFailure(
      { status: 400, message: 'No chat opened' },
      nextAttempts
    );
    await updateIntro(recipient.id, fanId, {
      status: 'failed',
      messageId: null,
      error: 'No chat opened',
      attempts: failure.attempts,
    });
    return { ok: false, error: 'No chat opened' };
  }

  await updateIntro(recipient.id, fanId, {
    status: 'pending',
    messageId: null,
    error: null,
    attempts: nextAttempts,
  });

  try {
    const sent =
      preset.media.length > 0
        ? await withAuthRetry(recipient, () =>
            maloumClient.sendMedia(recipient, chatId, {
              media: preset.media,
              text: preset.text,
              priceNet: preset.priceNet,
            })
          )
        : await withAuthRetry(recipient, () =>
            maloumClient.sendText(recipient, chatId, { text: preset.text })
          );
    const messageId = messageIdFromSendResult(sent);
    await updateIntro(recipient.id, fanId, {
      status: 'sent',
      messageId,
      error: null,
      attempts: nextAttempts,
    });
    if (preset.media.length > 0) {
      try {
        await recordIntroVaultSent(recipient.id, fanId, chatId, preset.media);
      } catch (err) {
        console.warn(
          `[fan-scrape] vault sent record failed creator=${recipient.id}`,
          err?.message || err
        );
      }
    }
    if (messageId) {
      const priceNet = preset.priceNet > 0 ? preset.priceNet : null;
      try {
        scheduleSentArchive({
          creatorId: recipient.id,
          platform: 'maloum',
          platformChatId: chatId,
          platformFanId: fanId,
          fanUsername: username,
          providerUserId: recipient.providerUserId,
          rawMessage: {
            _id: messageId,
            senderId: recipient.providerUserId,
            sentAt: new Date().toISOString(),
            content: {
              text: preset.text,
              media: preset.media,
              priceNet: priceNet || undefined,
            },
          },
          priceNet,
          currency: 'EUR',
        });
      } catch (err) {
        console.warn(
          `[fan-scrape] intro archive failed creator=${recipient.id}`,
          err?.message || err
        );
      }
    }
    return { ok: true, messageId };
  } catch (err) {
    if (err?.code === 'ABORTED') throw err;
    const failure = classifyIntroFailure(err, nextAttempts);
    const reason = err?.message || 'Intro failed';
    await updateIntro(recipient.id, fanId, {
      status: 'failed',
      messageId: null,
      error: reason,
      attempts: failure.attempts,
    });
    return { ok: false, error: reason };
  }
}

async function placeFanOnList(
  recipient,
  fanId,
  username,
  listId,
  sourceCreatorUsername,
  sourcePostId,
  preset
) {
  const existing = await loadFanIntro(recipient.id, fanId);
  const action = introAction(existing, preset);

  if (existing && action !== 'retry') {
    return { added: false, skipped: true, outcome: 'SKIPPED - ALREADY ADDED' };
  }

  if (existing && action === 'retry') {
    let chatId = existing.chatId || null;
    if (!chatId) {
      chatId = await withAuthRetry(recipient, async () => {
        const chat = await maloumClient.createChat(recipient, fanId);
        return chat?._id || null;
      });
      if (chatId) {
        await pool.query(
          `UPDATE maloum_fan_scrape_fans
           SET "chatId" = $3
           WHERE "motherCreatorId" = $1 AND "fanId" = $2`,
          [recipient.id, fanId, chatId]
        );
      }
    }
    const result = await deliverIntro(
      recipient,
      fanId,
      chatId,
      username,
      preset,
      existing.introAttempts
    );
    return {
      added: false,
      skipped: false,
      retried: true,
      outcome: result.ok ? 'INTRO SENT' : `INTRO FAILED - ${result.error}`,
      error: result.ok ? null : result.error,
    };
  }

  const introStatus = introIsSendable(preset) ? 'pending' : 'skipped';
  const chatId = await withAuthRetry(recipient, () =>
    addFanToCreatorList(
      recipient,
      fanId,
      username,
      listId,
      sourceCreatorUsername,
      sourcePostId,
      introStatus
    )
  );
  if (!introIsSendable(preset)) {
    return { added: true, skipped: false, outcome: 'ADDED TO THE LIST' };
  }
  const result = await deliverIntro(recipient, fanId, chatId, username, preset, 0);
  return {
    added: true,
    skipped: false,
    outcome: result.ok
      ? 'ADDED TO THE LIST · INTRO SENT'
      : `ADDED TO THE LIST · INTRO FAILED - ${result.error}`,
    error: result.ok ? null : result.error,
  };
}

async function listMaloumCreatorIds(excludeId) {
  const result = await pool.query(
    `SELECT id FROM creators
     WHERE platform = 'maloum'
       AND "encryptedAccessToken" IS NOT NULL
       ${excludeId ? 'AND id <> $1' : ''}
     ORDER BY "displayName" ASC NULLS LAST`,
    excludeId ? [excludeId] : []
  );
  return result.rows.map((row) => row.id);
}

async function resolveDistributeListId(recipient, listName, cache) {
  const key = recipient.id;
  if (cache[key]) return cache[key];

  const wanted = String(listName || 'Fan Scrape').trim().toLowerCase();
  let next;
  for (;;) {
    const page = await maloumClient.listChatLists(recipient, { limit: 25, next });
    const data = asListArray(page);
    const match = data.find(
      (list) => String(list?.name || '').trim().toLowerCase() === wanted
    );
    if (match?._id) {
      cache[key] = match._id;
      return match._id;
    }
    if (!page?.next || data.length === 0) break;
    next = page.next;
    await sleep(STEP_DELAY_MS);
  }

  const created = await maloumClient.createChatList(
    recipient,
    String(listName || 'Fan Scrape').trim() || 'Fan Scrape'
  );
  const id = created?._id || null;
  if (id) cache[key] = id;
  return id;
}

async function addFanToCreatorList(
  recipient,
  fanId,
  username,
  listId,
  sourceCreatorUsername,
  sourcePostId,
  introStatus
) {
  const chat = await maloumClient.createChat(recipient, fanId);
  const chatId = chat?._id || null;
  const assignedRaw = await maloumClient.getMemberChatLists(recipient, fanId);
  const assigned = asListArray(assignedRaw);
  const currentIds = assigned.map((list) => list._id).filter(Boolean);
  if (!currentIds.includes(listId)) {
    await maloumClient.setMemberChatLists(recipient, fanId, [...currentIds, listId]);
  }
  await upsertFan(recipient.id, {
    fanId,
    chatId,
    username: username || null,
    sourceCreatorUsername,
    sourcePostId,
    listId,
    introStatus: introStatus || null,
  });
  return chatId;
}

async function distributeFanToOthers(
  motherCreatorId,
  job,
  fan,
  sourceCreatorUsername,
  sourcePostId,
  cp,
  generation
) {
  const fanId = fan?._id;
  if (!fanId || !job.distributeToAllCreators) return cp;

  const listName = job.distributeListName || 'Fan Scrape';
  const cache = { ...(cp.distributeListCache || {}) };
  const otherIds = await listMaloumCreatorIds(motherCreatorId);
  let distributedFans = cp.distributedFans || 0;
  let distributeFailed = cp.distributeFailed || 0;

  for (const recipientId of otherIds) {
    await assertStillRunning(motherCreatorId, generation);
    const label = formatFanLabel(fan.username, fanId);
    const preset = await loadIntroPreset(
      recipientId,
      introCacheFor(motherCreatorId),
      null
    );
    const existing = await loadFanIntro(recipientId, fanId);
    if (existing && introAction(existing, preset) !== 'retry') {
      cp = logFanToCheckpoint(cp, '-', label, 'SKIPPED - ALREADY ADDED');
      await sleep(STEP_DELAY_MS);
      continue;
    }
    try {
      const recipient = await loadMaloumCreator(recipientId);
      const listId = await resolveDistributeListId(recipient, listName, cache);
      if (!listId) {
        distributeFailed += 1;
        cp = logFanToCheckpoint(cp, '-', label, 'FAILED - Missing distribute list');
        continue;
      }
      const placed = await placeFanOnList(
        recipient,
        fanId,
        fan.username || null,
        listId,
        sourceCreatorUsername,
        sourcePostId,
        preset
      );
      if (placed.skipped) {
        cp = logFanToCheckpoint(cp, '-', label, placed.outcome);
      } else {
        if (placed.added) distributedFans += 1;
        cp = logFanToCheckpoint(
          { ...cp, lastError: placed.error || null },
          placed.error ? '-' : '+',
          label,
          placed.outcome
        );
      }
    } catch (err) {
      if (err?.code === 'ABORTED') throw err;
      distributeFailed += 1;
      const reason = err?.message || 'Distribute failed';
      cp = logFanToCheckpoint(
        { ...cp, lastError: reason },
        '-',
        label,
        `FAILED - ${reason}`
      );
    }
    await sleep(STEP_DELAY_MS);
  }

  return {
    ...cp,
    distributeListCache: cache,
    distributedFans,
    distributeFailed,
  };
}

async function resolveSourceCreators(creator, job, generation) {
  let cp = { ...job.checkpoint };
  if (cp.sourceCreators.length > 0) return cp;

  if (job.sourceMode === 'top_creators') {
    cp = {
      ...cp,
      statusMessage: 'Loading top creators…',
    };
    await saveCheckpoint(job.motherCreatorId, cp, 'running');

    const usernames = [];
    let next;
    const limit = job.topCreatorsLimit || 50;
    while (usernames.length < limit) {
      await assertStillRunning(job.motherCreatorId, generation);
      const pageLimit = Math.min(15, limit - usernames.length);
      const page = await withAuthRetry(creator, () =>
        maloumClient.listTopCreators(creator, {
          limit: pageLimit,
          next,
        })
      );
      const data = Array.isArray(page?.data)
        ? page.data
        : Array.isArray(page)
          ? page
          : [];
      for (const item of data) {
        const username = item?.user?.username?.trim().toLowerCase();
        if (username && !usernames.includes(username)) usernames.push(username);
        if (usernames.length >= limit) break;
      }
      if (page?.next == null || data.length === 0) break;
      next = page.next;
      await sleep(STEP_DELAY_MS);
    }

    cp = {
      ...cp,
      sourceCreators: usernames,
      creatorIndex: 0,
      postIndex: 0,
      posts: [],
      commentNext: null,
      statusMessage: `Loaded ${usernames.length} top creators`,
    };
    await saveCheckpoint(job.motherCreatorId, cp, 'running');
    return cp;
  }

  cp = {
    ...cp,
    statusMessage: 'Resolving custom usernames…',
  };
  await saveCheckpoint(job.motherCreatorId, cp, 'running');

  const usernames = normalizeUsernameList(job.customUsernames || []);
  const valid = [];
  const invalid = [...(cp.invalidUsernames || [])];
  for (const username of usernames) {
    await assertStillRunning(job.motherCreatorId, generation);
    try {
      const profile = await withAuthRetry(creator, () =>
        maloumClient.getUserProfile(creator, username)
      );
      const resolved = profile?.username?.trim().toLowerCase() || username;
      if (!valid.includes(resolved)) valid.push(resolved);
    } catch {
      if (!invalid.includes(username)) invalid.push(username);
    }
    await sleep(STEP_DELAY_MS);
  }

  cp = {
    ...cp,
    sourceCreators: valid,
    invalidUsernames: invalid,
    creatorIndex: 0,
    postIndex: 0,
    posts: [],
    commentNext: null,
    statusMessage: `Resolved ${valid.length} creators (${invalid.length} invalid)`,
  };
  await saveCheckpoint(job.motherCreatorId, cp, 'running');
  return cp;
}

async function ensureCreatorPosts(creator, motherCreatorId, username, postsLimit, cp, generation) {
  if (cp.posts.length > 0) return cp;

  cp = {
    ...cp,
    statusMessage: `Loading posts for @${username}…`,
    currentCreatorUsername: username,
  };
  await saveCheckpoint(motherCreatorId, cp, 'running');

  const postIds = [];
  let next;
  let skipReason = null;
  while (postIds.length < postsLimit) {
    await assertStillRunning(motherCreatorId, generation);
    let page;
    try {
      page = await withAuthRetry(creator, () =>
        maloumClient.listUserPosts(creator, username, {
          limit: Math.min(15, postsLimit - postIds.length),
          next,
        })
      );
    } catch (err) {
      if (err?.code === 'ABORTED') throw err;
      if (isSkippablePostError(err)) {
        if (postIds.length === 0) skipReason = skipPostReason(err);
        break;
      }
      throw err;
    }
    const data = Array.isArray(page?.data)
      ? page.data
      : Array.isArray(page)
        ? page
        : [];
    for (const post of data) {
      if (post?._id && !postIds.includes(post._id)) postIds.push(post._id);
      if (postIds.length >= postsLimit) break;
    }
    if (!page?.next || data.length === 0) break;
    next = page.next;
    await sleep(STEP_DELAY_MS);
  }

  if (skipReason) {
    return {
      ...cp,
      posts: [],
      postIndex: 0,
      commentNext: null,
      currentPostId: null,
      currentCreatorUsername: username,
      creatorSkipReason: skipReason,
    };
  }

  cp = {
    ...cp,
    posts: postIds,
    postIndex: 0,
    commentNext: null,
    currentCreatorUsername: username,
    statusMessage: `@${username} · ${postIds.length} posts`,
  };
  await saveCheckpoint(motherCreatorId, cp, 'running');
  return cp;
}

async function processFan(creator, motherCreatorId, listId, fan, sourceCreatorUsername, sourcePostId, cp, job) {
  const fanId = fan?._id;
  const label = formatFanLabel(fan?.username, fanId);
  if (!fanId) {
    return logFanToCheckpoint(
      { ...cp, skippedFans: cp.skippedFans + 1 },
      '-',
      label,
      'SKIPPED - MISSING ID'
    );
  }
  if (fan.isCreator) {
    return logFanToCheckpoint(
      { ...cp, skippedFans: cp.skippedFans + 1 },
      '-',
      label,
      'SKIPPED - IS CREATOR'
    );
  }

  try {
    const preset = await loadIntroPreset(
      motherCreatorId,
      introCacheFor(motherCreatorId),
      job
    );
    const placed = await placeFanOnList(
      creator,
      fanId,
      fan.username || null,
      listId,
      sourceCreatorUsername,
      sourcePostId,
      preset
    );
    if (placed.skipped) {
      return logFanToCheckpoint(
        { ...cp, skippedFans: cp.skippedFans + 1 },
        '-',
        label,
        placed.outcome
      );
    }
    if (placed.retried) {
      return logFanToCheckpoint(
        { ...cp, lastError: placed.error || null },
        placed.error ? '-' : '+',
        label,
        placed.outcome
      );
    }
    return logFanToCheckpoint(
      {
        ...cp,
        processedFans: cp.processedFans + 1,
        lastError: placed.error || null,
      },
      '+',
      label,
      placed.outcome
    );
  } catch (err) {
    if (err?.code === 'ABORTED') throw err;
    const reason = err?.message || 'Failed to process fan';
    return logFanToCheckpoint(
      {
        ...cp,
        failedFans: cp.failedFans + 1,
        lastError: reason,
      },
      '-',
      label,
      `FAILED - ${reason}`
    );
  }
}

async function resolveImportTargets(job) {
  const configured = normalizeUuidList(job.targetCreatorIds || []).filter(
    (id) => id !== job.motherCreatorId
  );
  if (configured.length === 0) return [job.motherCreatorId];
  return [job.motherCreatorId, ...configured];
}

function missingImportListCreatorIds(job, targetIds) {
  const listMap = normalizeTargetCreatorListIds(job.targetCreatorListIds);
  const missing = [];
  for (const recipientId of targetIds) {
    if (recipientId === job.motherCreatorId) continue;
    if (!listMap[recipientId]) missing.push(recipientId);
  }
  return missing;
}

async function runImportToLists(motherCreatorId, job, generation) {
  const fanIds = normalizeIdList(job.importFanIds || []);
  if (fanIds.length === 0) {
    await saveCheckpoint(
      motherCreatorId,
      {
        ...job.checkpoint,
        lastError: 'Paste at least one fan ID to import',
        statusMessage: 'Missing import fan IDs',
      },
      'failed'
    );
    return;
  }

  if (!job.targetListId) {
    await saveCheckpoint(
      motherCreatorId,
      {
        ...job.checkpoint,
        lastError: 'Select or create a target list first',
        statusMessage: 'Missing target list',
      },
      'failed'
    );
    return;
  }

  const targetIds = await resolveImportTargets(job);
  const missingLists = missingImportListCreatorIds(job, targetIds);
  if (missingLists.length > 0) {
    await saveCheckpoint(
      motherCreatorId,
      {
        ...job.checkpoint,
        lastError: 'Select a list for each selected creator',
        statusMessage: 'Missing per-creator lists',
      },
      'failed'
    );
    return;
  }

  const listMap = normalizeTargetCreatorListIds(job.targetCreatorListIds);
  seedIntroPreset(job);
  let cp = normalizeCheckpoint(job.checkpoint);
  const cache = { ...(cp.distributeListCache || {}) };
  // Mother always uses the explicitly selected list.
  cache[motherCreatorId] = job.targetListId;
  for (const [creatorId, listId] of Object.entries(listMap)) {
    cache[creatorId] = listId;
  }

  while (cp.importFanIndex < fanIds.length) {
    await assertStillRunning(motherCreatorId, generation);
    const fanId = fanIds[cp.importFanIndex];

    while (cp.importCreatorIndex < targetIds.length) {
      await assertStillRunning(motherCreatorId, generation);
      const recipientId = targetIds[cp.importCreatorIndex];
      cp = {
        ...cp,
        distributeListCache: cache,
        statusMessage: `Import list · fan ${cp.importFanIndex + 1}/${fanIds.length} · creator ${cp.importCreatorIndex + 1}/${targetIds.length} · added ${cp.processedFans}`,
      };
      await saveCheckpoint(motherCreatorId, cp, 'running');

      const label = formatFanLabel(null, fanId);
      const preset = await loadIntroPreset(
        recipientId,
        introCacheFor(motherCreatorId),
        recipientId === motherCreatorId ? job : null
      );
      const existing = await loadFanIntro(recipientId, fanId);
      if (existing && introAction(existing, preset) !== 'retry') {
        cp = logFanToCheckpoint(
          { ...cp, skippedFans: cp.skippedFans + 1 },
          '-',
          label,
          'SKIPPED - ALREADY ADDED'
        );
      } else {
        try {
          const recipient = await loadMaloumCreator(recipientId);
          let listId = cache[recipientId];
          if (!listId) {
            if (recipientId === motherCreatorId) {
              listId = job.targetListId;
              cache[recipientId] = listId;
            } else {
              listId = listMap[recipientId] || null;
              if (listId) cache[recipientId] = listId;
            }
          }
          if (!listId) {
            throw new Error('Select a list for each selected creator');
          }
          const placed = await placeFanOnList(
            recipient,
            fanId,
            null,
            listId,
            'import_ids',
            null,
            preset
          );
          if (placed.skipped) {
            cp = logFanToCheckpoint(
              { ...cp, skippedFans: cp.skippedFans + 1 },
              '-',
              label,
              placed.outcome
            );
          } else if (placed.retried) {
            cp = logFanToCheckpoint(
              {
                ...cp,
                distributeListCache: cache,
                lastError: placed.error || null,
              },
              placed.error ? '-' : '+',
              label,
              placed.outcome
            );
          } else {
            cp = logFanToCheckpoint(
              {
                ...cp,
                processedFans: cp.processedFans + 1,
                distributeListCache: cache,
                lastError: placed.error || null,
              },
              '+',
              label,
              placed.outcome
            );
            if (placed.added && recipientId !== motherCreatorId) {
              cp = {
                ...cp,
                distributedFans: (cp.distributedFans || 0) + 1,
              };
            }
          }
        } catch (err) {
          if (err?.code === 'ABORTED') throw err;
          const reason = err?.message || 'Failed to add fan to list';
          cp = logFanToCheckpoint(
            {
              ...cp,
              failedFans: cp.failedFans + 1,
              distributeListCache: cache,
              lastError: reason,
            },
            '-',
            label,
            `FAILED - ${reason}`
          );
        }
      }

      cp = {
        ...cp,
        importCreatorIndex: cp.importCreatorIndex + 1,
        distributeListCache: cache,
      };
      await saveCheckpoint(motherCreatorId, cp, 'running');
      await sleep(STEP_DELAY_MS);
    }

    cp = {
      ...cp,
      importFanIndex: cp.importFanIndex + 1,
      importCreatorIndex: 0,
      distributeListCache: cache,
    };
    await saveCheckpoint(motherCreatorId, cp, 'running');
  }

  cp = {
    ...cp,
    lastError: null,
    distributeListCache: cache,
    statusMessage: `Completed · ${cp.processedFans} added · ${cp.skippedFans} skipped · ${cp.failedFans} failed`,
  };
  await saveCheckpoint(motherCreatorId, cp, 'completed');
  console.log(
    `[fan-scrape] import completed mother=${motherCreatorId} processed=${cp.processedFans}`
  );
}

async function runListScrape(motherCreatorId, job, generation) {
  seedIntroPreset(job);
  const creator = await loadMaloumCreator(motherCreatorId);
  if (!job.targetListId) {
    await saveCheckpoint(
      motherCreatorId,
      {
        ...job.checkpoint,
        lastError: 'Select or create a target list first',
        statusMessage: 'Missing target list',
      },
      'failed'
    );
    return;
  }

  let cp = await resolveSourceCreators(creator, job, generation);
  if (cp.sourceCreators.length === 0) {
    await saveCheckpoint(
      motherCreatorId,
      {
        ...cp,
        lastError: 'No source creators to scrape',
        statusMessage: 'No source creators found',
      },
      'failed'
    );
    return;
  }

  while (cp.creatorIndex < cp.sourceCreators.length) {
    await assertStillRunning(motherCreatorId, generation);
    const username = cp.sourceCreators[cp.creatorIndex];
    cp = {
      ...cp,
      currentCreatorUsername: username,
    };
    cp = await ensureCreatorPosts(
      creator,
      motherCreatorId,
      username,
      job.postsPerCreator || 50,
      cp,
      generation
    );

    if (cp.creatorSkipReason) {
      const reason = cp.creatorSkipReason;
      cp = appendActivityLog(
        {
          ...cp,
          creatorSkipReason: undefined,
          creatorIndex: cp.creatorIndex + 1,
          postIndex: 0,
          posts: [],
          commentNext: null,
          currentPostId: null,
          lastError: null,
          statusMessage: `@${username} · skipped ${reason.toLowerCase()} creator · fans ${cp.processedFans}`,
        },
        `- CREATOR @${username} - SKIPPED - ${reason}`
      );
      await saveCheckpoint(motherCreatorId, cp, 'running');
      continue;
    }

    while (cp.postIndex < cp.posts.length) {
      await assertStillRunning(motherCreatorId, generation);
      const postId = cp.posts[cp.postIndex];
      const cooldownMs = randomPostCheckCooldownMs();
      cp = {
        ...cp,
        currentPostId: postId,
        statusMessage: `@${username} · post ${cp.postIndex + 1}/${cp.posts.length} · fans ${cp.processedFans}${cp.skippedPosts ? ` · skipped posts ${cp.skippedPosts}` : ''} · cooldown ${formatCooldownSeconds(cooldownMs)}s`,
      };
      await saveCheckpoint(motherCreatorId, cp, 'running');
      await sleepInterruptible(cooldownMs, motherCreatorId, generation);

      let commentNext = cp.commentNext || undefined;
      let pageDone = false;
      let postSkipped = false;

      while (!pageDone) {
        await assertStillRunning(motherCreatorId, generation);
        await sleep(COMMENT_DELAY_MS);
        let page;
        try {
          page = await withAuthRetry(creator, () =>
            maloumClient.listPostComments(creator, postId, {
              limit: 15,
              next: commentNext,
            })
          );
        } catch (err) {
          if (isSkippablePostError(err)) {
            const reason = skipPostReason(err);
            const skippedPosts = (cp.skippedPosts || 0) + 1;
            cp = appendActivityLog(
              {
                ...cp,
                skippedPosts,
                lastError: null,
                commentNext: null,
                currentPostId: null,
                postIndex: cp.postIndex + 1,
                statusMessage: `@${username} · skipped ${reason.toLowerCase()} post · fans ${cp.processedFans} · skipped posts ${skippedPosts}`,
              },
              `- POST ${postId} - SKIPPED - ${reason}`
            );
            await saveCheckpoint(motherCreatorId, cp, 'running');
            postSkipped = true;
            break;
          }
          throw err;
        }

        const comments = Array.isArray(page?.data)
          ? page.data
          : Array.isArray(page)
            ? page
            : [];

        for (const comment of comments) {
          await assertStillRunning(motherCreatorId, generation);
          const before = cp.processedFans;
          cp = await processFan(
            creator,
            motherCreatorId,
            job.targetListId,
            comment?.user,
            username,
            postId,
            cp,
            job
          );
          if (job.distributeToAllCreators && cp.processedFans > before) {
            cp = await distributeFanToOthers(
              motherCreatorId,
              job,
              comment?.user,
              username,
              postId,
              cp,
              generation
            );
          }
          cp = {
            ...cp,
            commentNext: page?.next || null,
            statusMessage: `@${username} · post ${cp.postIndex + 1}/${cp.posts.length} · fans ${cp.processedFans}${cp.distributedFans ? ` · distributed ${cp.distributedFans}` : ''}`,
          };
          await saveCheckpoint(motherCreatorId, cp, 'running');
          await sleep(STEP_DELAY_MS);
        }

        if (!page?.next || comments.length === 0) {
          pageDone = true;
          commentNext = undefined;
        } else {
          commentNext = page.next;
          cp = { ...cp, commentNext: page.next };
          await saveCheckpoint(motherCreatorId, cp, 'running');
        }
      }

      if (postSkipped) continue;

      cp = {
        ...cp,
        postIndex: cp.postIndex + 1,
        commentNext: null,
      };
      await saveCheckpoint(motherCreatorId, cp, 'running');
    }

    cp = {
      ...cp,
      creatorIndex: cp.creatorIndex + 1,
      postIndex: 0,
      posts: [],
      commentNext: null,
      currentPostId: null,
    };
    await saveCheckpoint(motherCreatorId, cp, 'running');
  }

  cp = {
    ...cp,
    lastError: null,
    statusMessage: `Completed · ${cp.processedFans} added · ${cp.skippedFans} skipped · ${cp.failedFans} failed · ${cp.skippedPosts || 0} posts skipped${cp.distributedFans ? ` · ${cp.distributedFans} distributed` : ''}`,
  };
  await saveCheckpoint(motherCreatorId, cp, 'completed');
  console.log(`[fan-scrape] completed mother=${motherCreatorId} processed=${cp.processedFans}`);
}

async function runJob(motherCreatorId, generation) {
  try {
    while (true) {
      await assertStillRunning(motherCreatorId, generation);
      const row = await loadJobRow(motherCreatorId);
      if (!row) return;
      const job = rowToJob(row);
      if (job.status !== 'running') return;

      try {
        if (job.sourceMode === 'import_ids') {
          await runImportToLists(motherCreatorId, job, generation);
        } else {
          await runListScrape(motherCreatorId, job, generation);
        }
        return;
      } catch (err) {
        if (err?.code === 'ABORTED') throw err;
        if (!isSkippablePostError(err)) throw err;

        const latest =
          peekLatestCheckpoint(motherCreatorId) ||
          normalizeCheckpoint(job.checkpoint);
        const before = checkpointCursor(latest);
        const skipped = skipCurrentTarget(
          latest,
          skipPostReason(err),
          job.sourceMode
        );
        const persisted = normalizeCheckpoint(skipped);
        checkpointSaveState.set(motherCreatorId, {
          lastAt: Date.now(),
          latest: persisted,
        });
        await writeCheckpoint(motherCreatorId, persisted, 'running');
        console.log(
          `[fan-scrape] skipped ${skipPostReason(err)} mother=${motherCreatorId}; continuing`
        );
        if (checkpointCursor(persisted) === before) {
          await sleepInterruptible(1500, motherCreatorId, generation);
        }
      }
    }
  } catch (err) {
    if (err?.code === 'ABORTED') {
      const row = await loadJobRow(motherCreatorId);
      if (row && row.status === 'paused') {
        const cp =
          peekLatestCheckpoint(motherCreatorId) ||
          normalizeCheckpoint(row.checkpoint);
        await saveCheckpoint(
          motherCreatorId,
          {
            ...cp,
            statusMessage: `Paused · ${cp.processedFans} processed`,
          },
          'paused'
        );
      }
      console.log(`[fan-scrape] paused/stopped mother=${motherCreatorId}`);
      return;
    }

    console.error(`[fan-scrape] failed mother=${motherCreatorId}`, err);
    try {
      const row = await loadJobRow(motherCreatorId);
      const cp =
        peekLatestCheckpoint(motherCreatorId) ||
        normalizeCheckpoint(row?.checkpoint);
      await saveCheckpoint(
        motherCreatorId,
        {
          ...cp,
          lastError: err?.message || 'Scrape failed',
          statusMessage: err?.message || 'Scrape failed',
        },
        'failed'
      );
    } catch (saveErr) {
      console.error('[fan-scrape] failed to persist error state', saveErr);
    }
  } finally {
    checkpointSaveState.delete(motherCreatorId);
    runIntroCaches.delete(motherCreatorId);
    const active = activeRuns.get(motherCreatorId);
    if (active && active.generation === generation) {
      activeRuns.delete(motherCreatorId);
    }
  }
}

function isActive(motherCreatorId) {
  return activeRuns.has(motherCreatorId);
}

async function startJob(motherCreatorId) {
  const row = await loadJobRow(motherCreatorId);
  if (!row) {
    throw Object.assign(new Error('Fan scrape job not found'), { status: 404 });
  }
  const job = rowToJob(row);

  if (job.sourceMode === 'import_ids') {
    if (!normalizeIdList(job.importFanIds).length) {
      throw Object.assign(new Error('Paste at least one fan ID to import'), {
        status: 400,
      });
    }
    if (!job.targetListId) {
      throw Object.assign(new Error('Select or create a target list first'), {
        status: 400,
      });
    }
    const targetIds = await resolveImportTargets(job);
    if (missingImportListCreatorIds(job, targetIds).length > 0) {
      throw Object.assign(
        new Error('Select a list for each selected creator'),
        { status: 400 }
      );
    }
  } else {
    if (!job.targetListId) {
      throw Object.assign(new Error('Select or create a target list first'), {
        status: 400,
      });
    }
    if (
      job.sourceMode === 'custom_usernames' &&
      (!job.customUsernames || job.customUsernames.length === 0) &&
      (!job.checkpoint.sourceCreators || job.checkpoint.sourceCreators.length === 0)
    ) {
      throw Object.assign(new Error('Add at least one creator username'), {
        status: 400,
      });
    }
  }

  const updated = await pool.query(
    `UPDATE maloum_fan_scrape_jobs
     SET status = 'running',
         "startedAt" = COALESCE("startedAt", NOW()),
         checkpoint = jsonb_set(
           COALESCE(checkpoint, '{}'::jsonb),
           '{statusMessage}',
           '"Starting…"'::jsonb,
           true
         ),
         "updatedAt" = NOW()
     WHERE "motherCreatorId" = $1
     RETURNING *`,
    [motherCreatorId]
  );

  if (!activeRuns.has(motherCreatorId)) {
    const generation = Date.now();
    activeRuns.set(motherCreatorId, { generation });
    setImmediate(() => {
      void runJob(motherCreatorId, generation);
    });
    console.log(`[fan-scrape] started mother=${motherCreatorId}`);
  } else {
    console.log(`[fan-scrape] already running in-process mother=${motherCreatorId}`);
  }

  return rowToJob(updated.rows[0]);
}

async function stopJob(motherCreatorId) {
  const updated = await pool.query(
    `UPDATE maloum_fan_scrape_jobs
     SET status = CASE
           WHEN status = 'completed' THEN 'completed'
           WHEN status = 'failed' THEN 'failed'
           ELSE 'paused'
         END,
         checkpoint = CASE
           WHEN status IN ('completed', 'failed') THEN checkpoint
           ELSE jsonb_set(
             COALESCE(checkpoint, '{}'::jsonb),
             '{statusMessage}',
             '"Stopping…"'::jsonb,
             true
           )
         END,
         "updatedAt" = NOW()
     WHERE "motherCreatorId" = $1
     RETURNING *`,
    [motherCreatorId]
  );
  const active = activeRuns.get(motherCreatorId);
  if (active) {
    active.aborted = true;
  }
  return rowToJob(updated.rows[0]);
}

async function resumeRunningJobs() {
  startHeartbeat('maloumFanScrape');
  try {
    const result = await pool.query(
      `SELECT "motherCreatorId"
       FROM maloum_fan_scrape_jobs
       WHERE status = 'running'`
    );
    for (const row of result.rows) {
      const motherCreatorId = row.motherCreatorId;
      if (activeRuns.has(motherCreatorId)) continue;
      const generation = Date.now() + Math.floor(Math.random() * 1000);
      activeRuns.set(motherCreatorId, { generation });
      console.log(`[fan-scrape] resuming mother=${motherCreatorId}`);
      setImmediate(() => {
        void runJob(motherCreatorId, generation);
      });
    }
  } catch (err) {
    noteTickFailure('maloumFanScrape', err);
    console.error('[fan-scrape] resumeRunningJobs failed', err);
  }
}

module.exports = {
  startJob,
  stopJob,
  resumeRunningJobs,
  isActive,
  normalizeCheckpoint,
  defaultCheckpoint,
  normalizeUsernameList,
  normalizeIdList,
  normalizeUuidList,
  normalizeTargetCreatorListIds,
  rowToJob,
};
