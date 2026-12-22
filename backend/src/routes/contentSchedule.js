const express = require('express');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const multer = require('multer');
const pool = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/authorize');
const { userCanAccessCreator, userSeesAllCreators } = require('../services/creatorAccess');
const { skipsGermanTranslation } = require('../services/germanTranslationPolicy');
const {
  parseBusinessDateTime,
  normalizeTimeZone,
  calendarDateString,
  calendarTimeString,
} = require('../services/businessTimezone');
const {
  ensureMediaDir,
  resolveStoredPath,
  isInsideMediaDir,
} = require('../services/scheduledMedia');
const { DEFAULT_AUDIENCE } = require('../services/contentScheduleRunner');
const { asIdList, asNamedRefs } = require('../services/scheduleNamedRefs');
const {
  getUnsendBeforeMass,
  setUnsendBeforeMass,
} = require('../services/appSettings');
const { listChannels } = require('../services/telegramWorker');
const {
  isValidUuid,
  normalizeChannelPeerId,
  normalizeVaultIds,
  findChannel,
  assertPostableChannel,
  validateChannelPostContent,
  snapshotChannelPayload,
  parseScheduledKind,
} = require('../services/telegramChannelSchedule');

const router = express.Router();


function staffTimeZone(req) {
  return normalizeTimeZone(req.user?.timezone);
}

const imageUpload = multer({
  storage: multer.diskStorage({
    destination(_req, _file, cb) {
      cb(null, ensureMediaDir());
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 80 },
  fileFilter(_req, file, cb) {
    const ok =
      typeof file.mimetype === 'string' &&
      /^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.mimetype);
    if (!ok) {
      return cb(new Error('Only JPEG, PNG, WebP, or GIF images are allowed'));
    }
    return cb(null, true);
  },
});

function normalizeMassPayload(platform, payload) {
  const next = payload && typeof payload === 'object' ? { ...payload } : {};
  if (platform === '4based') {
    const vaults = Array.isArray(next.vaults) ? next.vaults : [];
    if (vaults.length === 0 && next.vaultId) {
      next.vaults = [
        {
          id: String(next.vaultId),
          guid: next.vaultGuid || undefined,
          position: 0,
          is_teaser: false,
        },
      ];
    }
  } else if (platform === 'maloum') {
    const media = Array.isArray(next.media) ? next.media : [];
    const mediaId = next.mediaId || next.uploadId;
    if (media.length === 0 && mediaId) {
      next.media = [{ mediaId: String(mediaId), type: 'picture' }];
    }
  } else if (platform === 'telegram') {
    const vaultIds = Array.isArray(next.vaultIds) ? next.vaultIds : [];
    if (vaultIds.length === 0 && next.vaultId) {
      next.vaultIds = [String(next.vaultId)];
    } else {
      next.vaultIds = vaultIds.map((id) => String(id || '').trim()).filter(Boolean);
    }
  } else if (platform === 'fansly') {
    const mediaIds = Array.isArray(next.mediaIds)
      ? next.mediaIds.map((id) => String(id || '').trim()).filter((id) => /^\d+$/.test(id))
      : [];
    const mediaId = String(next.mediaId || '').trim();
    if (mediaIds.length === 0 && /^\d+$/.test(mediaId)) {
      next.mediaIds = [mediaId];
    } else {
      next.mediaIds = mediaIds;
    }
    if (!next.mediaId && next.mediaIds[0]) next.mediaId = next.mediaIds[0];
  }
  return next;
}

function mapJob(row) {
  return {
    id: row.id,
    kind: row.kind,
    creatorId: row.creatorId,
    creatorName: row.displayName || null,
    platform: row.platform,
    runAt: row.runAt,
    status: row.status,
    bodyText: row.bodyText,
    translateBody: row.translateBody !== false,
    imageFileName: row.imageFileName,
    hasImage: Boolean(row.storedPath),
    payload: row.payload || {},
    lastError: row.lastError,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt || null,
  };
}

function mapSettings(row, creatorId) {
  const includeLists = asNamedRefs(row?.includeListIds);
  const excludeLists = asNamedRefs(row?.excludeListIds);
  const categoryLists = asNamedRefs(row?.categoryIds).slice(0, 3);
  return {
    creatorId,
    audienceFilters: asIdList(row?.audienceFilters).length
      ? asIdList(row.audienceFilters)
      : DEFAULT_AUDIENCE,
    includeListIds: includeLists.map((ref) => ref.id),
    excludeListIds: excludeLists.map((ref) => ref.id),
    categoryIds: categoryLists.map((ref) => ref.id),
    includeLists,
    excludeLists,
    categoryLists,
    telegramChannelPeerId: row?.telegramChannelPeerId || null,
    telegramChannelTitle: row?.telegramChannelTitle || null,
  };
}

async function loadSavedChannelSettings(creatorId) {
  const result = await pool.query(
    `SELECT "telegramChannelPeerId", "telegramChannelTitle"
     FROM creator_schedule_settings
     WHERE "creatorId" = $1`,
    [creatorId]
  );
  return {
    telegramChannelPeerId: result.rows[0]?.telegramChannelPeerId || null,
    telegramChannelTitle: result.rows[0]?.telegramChannelTitle || null,
  };
}

async function resolveSavedPostableChannel(creatorId) {
  const saved = await loadSavedChannelSettings(creatorId);
  const peerId = normalizeChannelPeerId(saved.telegramChannelPeerId);
  if (!peerId) {
    throw new Error('Select a Telegram channel for this creator first');
  }
  const channels = await listChannels(creatorId, { limit: 200 });
  const channel = assertPostableChannel(findChannel(channels, peerId));
  return {
    peerId,
    channelTitle: channel.displayName || channel.title || saved.telegramChannelTitle || 'Channel',
    canPost: channel.canPost !== false,
  };
}

async function assertOwnedVaultIds(creatorId, vaultIds) {
  if (!vaultIds.length) return [];
  const items = await pool.query(
    `SELECT id FROM telegram_vault_items
     WHERE "creatorId" = $1 AND id = ANY($2::uuid[])`,
    [creatorId, vaultIds]
  );
  if (items.rows.length !== vaultIds.length) {
    throw new Error('One or more vault items were not found');
  }
  return vaultIds;
}

async function accessibleCreatorIds(user) {
  if (userSeesAllCreators(user)) return null;
  const result = await pool.query(
    `SELECT "creatorId" FROM creator_staff_assignments WHERE "userId" = $1`,
    [user.id]
  );
  return result.rows.map((row) => row.creatorId);
}

function normalizePlatform(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === '4based' || raw === 'fourbased') return '4based';
  if (raw === 'maloum') return 'maloum';
  if (raw === 'telegram') return 'telegram';
  if (raw === 'fansly') return 'fansly';
  return null;
}

function parseTranslateBody(value, defaultValue = true) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  return defaultValue;
}

function detectKind(entry) {
  const explicit = String(entry?.type || entry?.kind || '').trim().toLowerCase();
  if (explicit === 'mass_message' || explicit === 'mass-message') return 'mass_message';
  if (explicit === 'feed_post' || explicit === 'feed' || explicit === 'post') {
    return 'feed_post';
  }
  if (entry?.image_file || entry?.imageFile || entry?.caption) return 'feed_post';
  if (entry?.mass_message || entry?.message || entry?.massMessage) {
    return 'mass_message';
  }
  return null;
}

function parseImportEntries(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    parsed = JSON.parse(raw);
  }
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.jobs)) {
    return parsed.jobs;
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') return [parsed];
  throw new Error('JSON must be an array of jobs');
}

async function resolveCreator(modelName, platform) {
  const name = String(modelName || '').trim();
  if (!name || !platform) return { error: 'model and platform are required' };
  const result = await pool.query(
    `SELECT id, "displayName", platform
     FROM creators
     WHERE platform = $1 AND lower(trim("displayName")) = lower(trim($2::text))`,
    [platform, name]
  );
  if (result.rows.length === 0) {
    return { error: `No ${platform} creator named "${name}"` };
  }
  if (result.rows.length > 1) {
    return { error: `Multiple ${platform} creators named "${name}"` };
  }
  return { creator: result.rows[0] };
}

async function insertJob({
  kind,
  creatorId,
  platform,
  runAt,
  bodyText,
  translateBody = true,
  imageFileName,
  storedPath,
  payload,
  userId,
}) {
  const id = randomUUID();
  const result = await pool.query(
    `INSERT INTO scheduled_content_jobs (
       id, kind, "creatorId", platform, "runAt", status, "bodyText", "translateBody",
       "imageFileName", "storedPath", payload, "createdByUserId"
     ) VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9,$10::jsonb,$11)
     RETURNING *`,
    [
      id,
      kind,
      creatorId,
      platform,
      runAt,
      bodyText || '',
      skipsGermanTranslation(platform) ? false : translateBody !== false,
      imageFileName || null,
      storedPath || null,
      JSON.stringify(payload || {}),
      userId || null,
    ]
  );
  return result.rows[0];
}

async function insertAsset({ originalFileName, storedPath, mimeType, userId }) {
  const id = randomUUID();
  const result = await pool.query(
    `INSERT INTO scheduled_content_assets (
       id, "originalFileName", "storedPath", "mimeType", "createdByUserId"
     ) VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [id, originalFileName || 'image', storedPath, mimeType || null, userId || null]
  );
  return result.rows[0];
}

function mapAsset(row) {
  return {
    id: row.id,
    originalFileName: row.originalFileName,
    mimeType: row.mimeType,
    createdAt: row.createdAt,
  };
}

function collectRowErrors(entry, {
  kind,
  platform,
  runAt,
  creator,
  creatorError,
  allowed,
  assetId,
  vaultPayload,
}) {
  const errors = [];
  if (!kind) {
    errors.push('Could not tell if this row is a mass message or feed post');
  }
  if (!platform) {
    errors.push('platform must be 4based, maloum, telegram, or fansly');
  }
  if (platform === 'telegram' && kind === 'feed_post') {
    errors.push('Telegram can only schedule mass messages');
  }
  if (!runAt) {
    errors.push('datetime is required');
  }
  if (creatorError) errors.push(creatorError);
  if (creator && allowed === false) {
    errors.push(`No access to ${creator.displayName}`);
  }
  if (kind === 'feed_post' && platform === 'fansly') {
    const mediaId = String(vaultPayload?.mediaId || '').trim();
    if (!/^\d+$/.test(mediaId)) {
      errors.push('Pick a Fansly vault item');
    }
  } else if (kind === 'feed_post') {
    const hasVault =
      (platform === '4based' && vaultPayload?.vaultId) ||
      (platform === 'maloum' && (vaultPayload?.mediaId || vaultPayload?.uploadId));
    if (!assetId && !hasVault) {
      errors.push('Pick an uploaded image or a vault item');
    }
  }
  return errors;
}

router.use(authenticate, requirePermission('mass_messages.send'));

router.get('/', async (req, res) => {
  try {
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    const to = req.query.to ? new Date(String(req.query.to)) : null;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const creatorId =
      typeof req.query.creatorId === 'string' ? req.query.creatorId.trim() : '';
    const kind = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';

    const allowedIds = await accessibleCreatorIds(req.user);
    const params = [];
    const where = [];
    if (allowedIds) {
      if (allowedIds.length === 0) {
        return res.json({ jobs: [] });
      }
      params.push(allowedIds);
      where.push(`j."creatorId" = ANY($${params.length}::uuid[])`);
    }
    if (from && !Number.isNaN(from.getTime())) {
      params.push(from.toISOString());
      where.push(`j."runAt" >= $${params.length}`);
    }
    if (to && !Number.isNaN(to.getTime())) {
      params.push(to.toISOString());
      where.push(`j."runAt" <= $${params.length}`);
    }
    if (status) {
      params.push(status);
      where.push(`j.status = $${params.length}`);
    }
    if (creatorId) {
      if (!isValidUuid(creatorId)) {
        return res.status(400).json({ error: 'Invalid creator ID' });
      }
      const allowed = await userCanAccessCreator(req.user, creatorId);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this creator' });
      }
      params.push(creatorId);
      where.push(`j."creatorId" = $${params.length}`);
    }
    if (kind) {
      if (!['mass_message', 'feed_post', 'channel_post'].includes(kind)) {
        return res.status(400).json({ error: 'Invalid job kind' });
      }
      params.push(kind);
      where.push(`j.kind = $${params.length}`);
    }

    const hasRange =
      (from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()));
    const showArchived =
      req.query.archived === '1' || req.query.archived === 'true';
    const selectSql = `SELECT j.*, c."displayName"
       FROM scheduled_content_jobs j
       JOIN creators c ON c.id = j."creatorId"`;

    // History (no date range): all pending/running, plus the 80 newest completed.
    // Oldest-first LIMIT 2000 was dropping tonight's pending jobs under old sent/cancelled rows.
    if (!hasRange && !status) {
      const pendingWhere = [
        ...where,
        `j.status IN ('pending', 'running')`,
        `j."archivedAt" IS NULL`,
      ];
      const completedWhere = showArchived
        ? [
            ...where,
            `j."archivedAt" IS NOT NULL`,
            `j.kind = 'mass_message'`,
            `j.status IN ('sent', 'cancelled')`,
          ]
        : [
            ...where,
            `j.status NOT IN ('pending', 'running')`,
            `j."archivedAt" IS NULL`,
          ];
      const [pending, completed] = await Promise.all([
        pool.query(
          `${selectSql} WHERE ${pendingWhere.join(' AND ')} ORDER BY j."runAt" ASC`,
          params
        ),
        pool.query(
          `${selectSql} WHERE ${completedWhere.join(' AND ')} ORDER BY j."archivedAt" DESC NULLS LAST, j."runAt" DESC LIMIT 80`,
          params
        ),
      ]);
      return res.json({
        jobs: [...pending.rows, ...completed.rows].map(mapJob),
      });
    }

    where.push(`j."archivedAt" IS NULL`);
    const result = await pool.query(
      `${selectSql}
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY j."runAt" ASC
       LIMIT ${hasRange ? 5000 : 2000}`,
      params
    );
    res.json({ jobs: result.rows.map(mapJob) });
  } catch (err) {
    console.error('List scheduled content error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/archive', async (req, res) => {
  try {
    const allowedIds = await accessibleCreatorIds(req.user);
    if (allowedIds && allowedIds.length === 0) {
      return res.json({ archived: 0 });
    }
    const params = [];
    const filters = [
      `"archivedAt" IS NULL`,
      `kind = 'mass_message'`,
      `status IN ('sent', 'cancelled')`,
    ];
    if (allowedIds) {
      params.push(allowedIds);
      filters.push(`"creatorId" = ANY($${params.length}::uuid[])`);
    }
    const result = await pool.query(
      `UPDATE scheduled_content_jobs
       SET "archivedAt" = NOW(), "updatedAt" = NOW()
       WHERE ${filters.join(' AND ')}`,
      params
    );
    res.json({ archived: result.rowCount || 0 });
  } catch (err) {
    console.error('Archive scheduled mass messages error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

function canManageScheduleFlags(user) {
  const role = user?.role;
  return role === 'owner' || role === 'manager';
}

router.get('/unsend-before-mass', async (req, res) => {
  try {
    const enabled = await getUnsendBeforeMass();
    res.json({ enabled, canEdit: canManageScheduleFlags(req.user) });
  } catch (err) {
    console.error('Get unsend-before-mass setting error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/unsend-before-mass', async (req, res) => {
  if (!canManageScheduleFlags(req.user)) {
    return res.status(403).json({ error: 'Owner or manager access required' });
  }
  try {
    const body = req.body || {};
    if (typeof body.enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    const enabled = await setUnsendBeforeMass(body.enabled, req.user.id);
    res.json({ enabled, canEdit: true });
  } catch (err) {
    console.error('Update unsend-before-mass setting error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/settings', async (req, res) => {
  try {
    const allowedIds = await accessibleCreatorIds(req.user);
    const params = [];
    let where = '';
    if (allowedIds) {
      if (allowedIds.length === 0) {
        return res.json({ settings: [] });
      }
      params.push(allowedIds);
      where = `WHERE c.id = ANY($1::uuid[])`;
    }
    const result = await pool.query(
      `SELECT c.id, c."displayName", c.platform, s."audienceFilters",
              s."includeListIds", s."excludeListIds", s."categoryIds",
              s."telegramChannelPeerId", s."telegramChannelTitle"
       FROM creators c
       LEFT JOIN creator_schedule_settings s ON s."creatorId" = c.id
       ${where}
       ORDER BY c."displayName" ASC`,
      params
    );
    res.json({
      settings: result.rows.map((row) => ({
        ...mapSettings(row, row.id),
        displayName: row.displayName,
        platform: row.platform,
      })),
    });
  } catch (err) {
    console.error('List schedule settings error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/settings/:creatorId', async (req, res) => {
  const { creatorId } = req.params;
  if (!isValidUuid(creatorId)) {
    return res.status(400).json({ error: 'Invalid creator ID' });
  }
  try {
    const allowed = await userCanAccessCreator(req.user, creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have access to this creator' });
    }
    const body = req.body || {};
    const existing = await pool.query(
      `SELECT * FROM creator_schedule_settings WHERE "creatorId" = $1`,
      [creatorId]
    );
    const current = existing.rows[0] || null;
    const targetingProvided =
      body.audienceFilters !== undefined ||
      body.includeLists !== undefined ||
      body.includeListIds !== undefined ||
      body.excludeLists !== undefined ||
      body.excludeListIds !== undefined ||
      body.categoryLists !== undefined ||
      body.categoryIds !== undefined;
    const audienceFilters = targetingProvided
      ? asIdList(body.audienceFilters)
      : asIdList(current?.audienceFilters);
    const includeLists = targetingProvided
      ? asNamedRefs(body.includeLists || body.includeListIds)
      : asNamedRefs(current?.includeListIds);
    const excludeLists = targetingProvided
      ? asNamedRefs(body.excludeLists || body.excludeListIds)
      : asNamedRefs(current?.excludeListIds);
    const categoryLists = targetingProvided
      ? asNamedRefs(body.categoryLists || body.categoryIds).slice(0, 3)
      : asNamedRefs(current?.categoryIds).slice(0, 3);

    let telegramChannelPeerId = current?.telegramChannelPeerId || null;
    let telegramChannelTitle = current?.telegramChannelTitle || null;
    if (body.telegramChannelPeerId !== undefined) {
      const creator = await pool.query(
        `SELECT id, platform FROM creators WHERE id = $1`,
        [creatorId]
      );
      if (!creator.rows[0] || creator.rows[0].platform !== 'telegram') {
        return res.status(400).json({ error: 'Channel selection is only for Telegram creators' });
      }
      const nextPeerId = normalizeChannelPeerId(body.telegramChannelPeerId);
      if (!nextPeerId) {
        telegramChannelPeerId = null;
        telegramChannelTitle = null;
      } else {
        const channels = await listChannels(creatorId, { limit: 200 });
        const channel = findChannel(channels, nextPeerId);
        try {
          assertPostableChannel(channel);
        } catch (err) {
          return res.status(400).json({ error: err.message });
        }
        telegramChannelPeerId = nextPeerId;
        telegramChannelTitle =
          String(body.telegramChannelTitle || '').trim() ||
          channel.displayName ||
          channel.title ||
          'Channel';
      }
    }

    const result = await pool.query(
      `INSERT INTO creator_schedule_settings (
         "creatorId", "audienceFilters", "includeListIds", "excludeListIds", "categoryIds",
         "telegramChannelPeerId", "telegramChannelTitle"
       ) VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb,$5::jsonb,$6,$7)
       ON CONFLICT ("creatorId") DO UPDATE SET
         "audienceFilters" = EXCLUDED."audienceFilters",
         "includeListIds" = EXCLUDED."includeListIds",
         "excludeListIds" = EXCLUDED."excludeListIds",
         "categoryIds" = EXCLUDED."categoryIds",
         "telegramChannelPeerId" = EXCLUDED."telegramChannelPeerId",
         "telegramChannelTitle" = EXCLUDED."telegramChannelTitle",
         "updatedAt" = NOW()
       RETURNING *`,
      [
        creatorId,
        JSON.stringify(audienceFilters.length ? audienceFilters : DEFAULT_AUDIENCE),
        JSON.stringify(includeLists),
        JSON.stringify(excludeLists),
        JSON.stringify(categoryLists),
        telegramChannelPeerId,
        telegramChannelTitle,
      ]
    );
    res.json({ settings: mapSettings(result.rows[0], creatorId) });
  } catch (err) {
    console.error('Update schedule settings error:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

router.get('/:id/asset', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }
  try {
    const result = await pool.query(
      `SELECT "creatorId", "storedPath", "imageFileName"
       FROM scheduled_content_jobs WHERE id = $1`,
      [id]
    );
    const row = result.rows[0];
    if (!row) return res.status(404).json({ error: 'Job not found' });
    const allowed = await userCanAccessCreator(req.user, row.creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have access to this creator' });
    }
    if (!row.storedPath || !isInsideMediaDir(row.storedPath) || !fs.existsSync(row.storedPath)) {
      return res.status(404).json({ error: 'Image not found' });
    }
    res.sendFile(path.resolve(row.storedPath));
  } catch (err) {
    console.error('Get scheduled asset error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/', (req, res, next) => {
  imageUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    return next();
  });
}, async (req, res) => {
  try {
    const body = req.body || {};
    const kind = parseScheduledKind(body.kind);
    const platform = normalizePlatform(body.platform);
    const creatorId = String(body.creatorId || '').trim();
    const runAt = parseBusinessDateTime(body.runAt || body.datetime, staffTimeZone(req));
    if (!isValidUuid(creatorId)) {
      return res.status(400).json({ error: 'creatorId is required' });
    }
    if (!platform) {
      return res.status(400).json({ error: 'platform must be 4based, maloum, telegram, or fansly' });
    }
    if (platform === 'telegram' && kind === 'feed_post') {
      return res.status(400).json({ error: 'Telegram can only schedule mass messages' });
    }
    if (kind === 'channel_post' && platform !== 'telegram') {
      return res.status(400).json({ error: 'Channel posts are only for Telegram creators' });
    }
    if (!runAt) {
      return res.status(400).json({ error: 'runAt / datetime is required' });
    }
    const allowed = await userCanAccessCreator(req.user, creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have access to this creator' });
    }
    const creator = await pool.query(
      `SELECT id, platform, "displayName" FROM creators WHERE id = $1`,
      [creatorId]
    );
    if (!creator.rows[0] || creator.rows[0].platform !== platform) {
      return res.status(400).json({ error: 'Creator does not match platform' });
    }

    let payload = {};
    if (typeof body.payload === 'string' && body.payload.trim()) {
      try {
        payload = JSON.parse(body.payload);
      } catch {
        return res.status(400).json({ error: 'payload must be JSON' });
      }
    } else if (body.payload && typeof body.payload === 'object') {
      payload = body.payload;
    }

    const bodyText = String(body.bodyText || body.message || body.caption || '');
    let nextPayload = kind === 'mass_message' ? normalizeMassPayload(platform, payload) : payload;
    if (kind === 'channel_post') {
      try {
        const vaultIds = normalizeVaultIds(payload);
        validateChannelPostContent({ bodyText, vaultIds });
        await assertOwnedVaultIds(creatorId, vaultIds);
        const channel = await resolveSavedPostableChannel(creatorId);
        nextPayload = snapshotChannelPayload(channel, vaultIds);
      } catch (err) {
        return res.status(400).json({ error: err.message || 'Could not schedule channel post' });
      }
    }

    const row = await insertJob({
      kind,
      creatorId,
      platform,
      runAt,
      bodyText,
      translateBody: kind === 'channel_post' ? false : parseTranslateBody(body.translateBody, true),
      imageFileName: req.file?.originalname || body.imageFileName || null,
      storedPath: req.file?.path || null,
      payload: nextPayload,
      userId: req.user.id,
    });
    res.status(201).json({ job: mapJob({ ...row, displayName: creator.rows[0].displayName }) });
  } catch (err) {
    console.error('Create scheduled content error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/assets/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid asset ID' });
  }
  try {
    const result = await pool.query(
      `SELECT * FROM scheduled_content_assets WHERE id = $1`,
      [id]
    );
    const row = result.rows[0];
    if (!row) return res.status(404).json({ error: 'Asset not found' });
    if (row.createdByUserId && row.createdByUserId !== req.user.id) {
      return res.status(403).json({ error: 'You do not have access to this asset' });
    }
    if (!row.storedPath || !isInsideMediaDir(row.storedPath) || !fs.existsSync(row.storedPath)) {
      return res.status(404).json({ error: 'Image not found' });
    }
    res.sendFile(path.resolve(row.storedPath));
  } catch (err) {
    console.error('Get scheduled preview asset error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/assets', (req, res, next) => {
  imageUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    return next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'file is required' });
    }
    const row = await insertAsset({
      originalFileName: req.file.originalname,
      storedPath: req.file.path,
      mimeType: req.file.mimetype,
      userId: req.user.id,
    });
    res.status(201).json({ asset: mapAsset(row) });
  } catch (err) {
    if (req.file?.path) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
    }
    console.error('Upload scheduled asset error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/import', (req, res, next) => {
  imageUpload.array('files', 80)(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    return next();
  });
}, async (req, res) => {
  const uploaded = Array.isArray(req.files) ? req.files : [];
  const tz = staffTimeZone(req);
  try {
    let rawJobs = req.body?.jobs;
    if (!rawJobs && req.body?.json) rawJobs = req.body.json;
    if (!rawJobs) {
      return res.status(400).json({ error: 'jobs JSON is required' });
    }
    const entries = parseImportEntries(rawJobs);
    const assets = [];
    const filesByName = new Map();
    for (const file of uploaded) {
      const row = await insertAsset({
        originalFileName: file.originalname,
        storedPath: file.path,
        mimeType: file.mimetype,
        userId: req.user.id,
      });
      const mapped = mapAsset(row);
      assets.push(mapped);
      const key = String(file.originalname || '').trim().toLowerCase();
      if (key && !filesByName.has(key)) filesByName.set(key, mapped);
    }

    const rows = [];
    const usedNames = new Set();

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index] || {};
      const platform = normalizePlatform(entry.platform);
      const kind = detectKind(entry);
      const rawDate = entry.datetime || entry.runAt || entry.date;
      const runAt = parseBusinessDateTime(rawDate, tz);
      const model = String(entry.model || entry.creator || entry.displayName || '').trim();
      const resolved = platform ? await resolveCreator(model, platform) : { error: null, creator: null };
      const creator = resolved.creator || null;
      let allowed = null;
      if (creator) {
        allowed = await userCanAccessCreator(req.user, creator.id);
      }

      const bodyText =
        kind === 'feed_post'
          ? String(entry.caption || entry.bodyText || '')
          : String(entry.mass_message || entry.message || entry.bodyText || '');

      const fileName = String(entry.image_file || entry.imageFile || '').trim();
      const matched = fileName ? filesByName.get(fileName.toLowerCase()) : null;
      if (matched) usedNames.add(fileName.toLowerCase());

      const errors = collectRowErrors(entry, {
        kind,
        platform,
        runAt,
        creator,
        creatorError: resolved.error || (!model && platform ? 'model is required' : null),
        allowed,
        assetId: matched?.id || null,
        vaultPayload: null,
      });

      rows.push({
        index,
        included: errors.length === 0,
        kind,
        platform,
        model,
        creatorId: creator && allowed ? creator.id : null,
        creatorName: creator && allowed ? creator.displayName : null,
        date: runAt ? calendarDateString(runAt, tz) : '',
        time: runAt ? calendarTimeString(runAt, tz) : '',
        runAt: runAt ? runAt.toISOString() : null,
        bodyText,
        translateBody: parseTranslateBody(entry.translate ?? entry.translateBody, true),
        imageFileName: fileName || matched?.originalFileName || null,
        assetId: kind === 'feed_post' ? matched?.id || null : null,
        errors,
      });
    }

    const unusedFiles = assets
      .filter((asset) => !usedNames.has(String(asset.originalFileName || '').toLowerCase()))
      .map((asset) => asset.originalFileName);

    res.json({
      rows,
      assets,
      unusedFiles,
      timeZone: tz,
    });
  } catch (err) {
    for (const file of uploaded) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        // ignore
      }
    }
    if (err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    console.error('Preview scheduled content import error:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

router.post('/import/commit', async (req, res) => {
  const tz = staffTimeZone(req);
  try {
    const incoming = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (incoming.length === 0) {
      return res.status(400).json({ error: 'rows are required' });
    }

    const created = [];
    const errors = [];

    for (let index = 0; index < incoming.length; index += 1) {
      const entry = incoming[index] || {};
      if (entry.included === false || entry.include === false) continue;

      const kind = entry.kind === 'feed_post' ? 'feed_post' : entry.kind === 'mass_message' ? 'mass_message' : null;
      const platform = normalizePlatform(entry.platform);
      const creatorId = String(entry.creatorId || '').trim();
      const runAt = parseBusinessDateTime(
        entry.runAt ||
          (entry.date && entry.time ? `${entry.date} ${entry.time}` : entry.datetime),
        tz
      );
      const bodyText = String(entry.bodyText || entry.caption || entry.message || '');
      let payload = {};
      if (entry.payload && typeof entry.payload === 'object') {
        payload = entry.payload;
      }

      if (!kind || !platform || !isValidUuid(creatorId) || !runAt) {
        errors.push({
          index,
          error: !runAt ? 'datetime is required' : 'kind, platform, and creator are required',
        });
        continue;
      }
      if (platform === 'telegram' && kind === 'feed_post') {
        errors.push({ index, error: 'Telegram can only schedule mass messages' });
        continue;
      }
      if (kind === 'feed_post' && platform === 'fansly') {
        const mediaId = String(payload.mediaId || '').trim();
        if (!/^\d+$/.test(mediaId)) {
          errors.push({ index, error: 'Pick a Fansly vault item' });
          continue;
        }
      }

      const allowed = await userCanAccessCreator(req.user, creatorId);
      if (!allowed) {
        errors.push({ index, error: 'You do not have access to this creator' });
        continue;
      }
      const creator = await pool.query(
        `SELECT id, platform, "displayName" FROM creators WHERE id = $1`,
        [creatorId]
      );
      if (!creator.rows[0] || creator.rows[0].platform !== platform) {
        errors.push({ index, error: 'Creator does not match platform' });
        continue;
      }

      let storedPath = null;
      let imageFileName = null;
      const assetId = typeof entry.assetId === 'string' ? entry.assetId.trim() : '';
      const hasVault =
        (platform === '4based' && payload.vaultId) ||
        (platform === 'maloum' && (payload.mediaId || payload.uploadId));

      if (kind === 'feed_post') {
        if (assetId) {
          if (!isValidUuid(assetId)) {
            errors.push({ index, error: 'Invalid asset ID' });
            continue;
          }
          const asset = await pool.query(
            `SELECT * FROM scheduled_content_assets WHERE id = $1`,
            [assetId]
          );
          const row = asset.rows[0];
          if (
            !row ||
            (row.createdByUserId && row.createdByUserId !== req.user.id) ||
            !row.storedPath ||
            !isInsideMediaDir(row.storedPath) ||
            !fs.existsSync(row.storedPath)
          ) {
            errors.push({ index, error: 'Uploaded image not found' });
            continue;
          }
          const dest = resolveStoredPath(`${randomUUID()}${path.extname(row.storedPath)}`);
          fs.copyFileSync(row.storedPath, dest);
          storedPath = dest;
          imageFileName = row.originalFileName;
        } else if (!hasVault) {
          errors.push({ index, error: 'Pick an uploaded image or a vault item' });
          continue;
        }
      }

      const row = await insertJob({
        kind,
        creatorId,
        platform,
        runAt,
        bodyText,
        translateBody: parseTranslateBody(entry.translateBody ?? entry.translate, true),
        imageFileName,
        storedPath,
        payload: kind === 'mass_message' ? normalizeMassPayload(platform, payload) : payload,
        userId: req.user.id,
      });
      created.push(mapJob({ ...row, displayName: creator.rows[0].displayName }));
    }

    res.status(201).json({ jobs: created, errors });
  } catch (err) {
    console.error('Commit scheduled content import error:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }
  try {
    const existing = await pool.query(
      `SELECT j.*, c."displayName", c.platform AS "creatorPlatform"
       FROM scheduled_content_jobs j
       JOIN creators c ON c.id = j."creatorId"
       WHERE j.id = $1`,
      [id]
    );
    const row = existing.rows[0];
    if (!row) return res.status(404).json({ error: 'Job not found' });
    const allowed = await userCanAccessCreator(req.user, row.creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have access to this creator' });
    }
    if (row.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending jobs can be updated' });
    }
    const runAt = req.body?.runAt
      ? parseBusinessDateTime(req.body.runAt, staffTimeZone(req))
      : row.runAt;
    if (!runAt) {
      return res.status(400).json({ error: 'Invalid runAt' });
    }
    const bodyText =
      req.body?.bodyText != null ? String(req.body.bodyText) : row.bodyText;
    const updated = await pool.query(
      `UPDATE scheduled_content_jobs
       SET "runAt" = $2, "bodyText" = $3, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, runAt, bodyText]
    );
    res.json({ job: mapJob({ ...updated.rows[0], displayName: row.displayName }) });
  } catch (err) {
    console.error('Update scheduled content error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:id/cancel', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }
  try {
    const existing = await pool.query(
      `SELECT * FROM scheduled_content_jobs WHERE id = $1`,
      [id]
    );
    const row = existing.rows[0];
    if (!row) return res.status(404).json({ error: 'Job not found' });
    const allowed = await userCanAccessCreator(req.user, row.creatorId);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have access to this creator' });
    }
    if (row.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending jobs can be cancelled' });
    }
    await pool.query(
      `UPDATE scheduled_content_jobs
       SET status = 'cancelled', "updatedAt" = NOW()
       WHERE id = $1`,
      [id]
    );
    if (row.storedPath && isInsideMediaDir(row.storedPath)) {
      try {
        fs.unlinkSync(row.storedPath);
      } catch {
        // ignore
      }
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Cancel scheduled content error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
