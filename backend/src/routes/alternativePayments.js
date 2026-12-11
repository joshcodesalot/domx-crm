const express = require('express');
const { randomUUID } = require('crypto');
const pool = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { requireOwnerOrManager } = require('../middleware/authorize');
const { userCanAccessCreator } = require('../services/creatorAccess');
const {
  ASSIGNABLE_SALE_ROLES,
  findAssignableUser,
} = require('../services/assignableStaff');
const { scheduleSalesTelegramSync } = require('../services/salesTelegram');

const router = express.Router();

const PAYMENT_METHODS = new Set(['revolut', 'amazon', 'paypal', 'crypto']);
const CURRENCIES = new Set(['EUR', 'USD']);
const STATUSES = new Set(['pending', 'approved']);
const STAFF_ROLES = ['chatter', 'team_leader'];

function isOwnerOrManager(user) {
  return user?.role === 'owner' || user?.role === 'manager';
}

function isFilingStaff(user) {
  return STAFF_ROLES.includes(user?.role);
}

function requireFilerOrManager(req, res, next) {
  if (isOwnerOrManager(req.user) || isFilingStaff(req.user)) return next();
  return res.status(403).json({ error: 'Insufficient permissions' });
}

const PAYMENT_SELECT = `
  SELECT p.id,
         p."saleCode",
         to_char(p."saleDate", 'YYYY-MM-DD') AS "saleDate",
         p."fanName",
         p."creatorId",
         COALESCE(c."displayName", NULLIF(p."creatorName", '')) AS "creatorName",
         c.username AS "creatorUsername",
         c."avatarUrl" AS "creatorAvatarUrl",
         c.platform AS "creatorPlatform",
         p."chatterId",
         COALESCE(u.name, NULLIF(p."chatterName", '')) AS "chatterName",
         p."paymentMethod",
         p.amount,
         p.currency,
         p.notes,
         p.status,
         p."approvedBy",
         p."approvedAt",
         p."createdAt",
         p."updatedAt"
  FROM alternative_payments p
  LEFT JOIN creators c ON c.id = p."creatorId"
  LEFT JOIN users u ON u.id = p."chatterId"
`;

function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '')
  );
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function emptyToNull(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseAmount(value) {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}

function serializePayment(row) {
  return {
    id: row.id,
    saleCode: row.saleCode,
    saleDate: row.saleDate,
    fanName: row.fanName || null,
    creatorId: row.creatorId || null,
    creatorName: row.creatorName || null,
    creatorUsername: row.creatorUsername || null,
    creatorAvatarUrl: row.creatorAvatarUrl || null,
    creatorPlatform: row.creatorPlatform || null,
    chatterId: row.chatterId || null,
    chatterName: row.chatterName || null,
    paymentMethod: row.paymentMethod,
    amount: Number(row.amount) || 0,
    currency: row.currency === 'USD' ? 'USD' : 'EUR',
    notes: row.notes || null,
    status: row.status === 'pending' ? 'pending' : 'approved',
    approvedBy: row.approvedBy || null,
    approvedAt: row.approvedAt || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapCurrencyTotals(rows) {
  return rows
    .map((row) => ({
      currency: row.currency === 'USD' ? 'USD' : 'EUR',
      amount: Number(row.amount) || 0,
    }))
    .filter((row) => row.amount > 0);
}

function sendRouteError(res, err, logLabel) {
  if (err.status === 400 || err.status === 403 || err.status === 404) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(logLabel, err);
  return res.status(500).json({ error: 'Internal server error' });
}

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The original error is the one to surface.
    }
    throw err;
  } finally {
    client.release();
  }
}

async function loadPayment(client, id) {
  const result = await client.query(`${PAYMENT_SELECT} WHERE p.id = $1`, [id]);
  return result.rows[0] || null;
}

async function resolveCreator(client, creatorId) {
  if (!creatorId) return null;
  const result = await client.query(
    `SELECT id, "displayName" AS name, platform FROM creators WHERE id = $1`,
    [creatorId]
  );
  const creator = result.rows[0] || null;
  if (creator && creator.platform !== 'telegram') {
    const error = new Error('Alternative payments can only be attached to a Telegram creator');
    error.status = 400;
    throw error;
  }
  return creator;
}

async function resolveChatter(client, chatterId) {
  if (!chatterId) return null;
  const result = await client.query(
    `SELECT id, name, email, role
     FROM users
     WHERE id = $1 AND role = ANY($2::text[])`,
    [chatterId, ASSIGNABLE_SALE_ROLES]
  );
  return result.rows[0] || null;
}

async function syncLedger(client, paymentId) {
  const result = await client.query(
    `SELECT p.id,
            to_char(p."saleDate", 'YYYY-MM-DD') AS "saleDate",
            p."fanName",
            p."creatorId",
            p."chatterId",
            p.amount,
            p.currency,
            p.status,
            p.notes,
            c."displayName" AS "creatorName",
            c.username AS "creatorUsername",
            c."avatarUrl" AS "creatorAvatarUrl",
            u.name AS "chatterName",
            u.email AS "chatterEmail"
     FROM alternative_payments p
     LEFT JOIN creators c ON c.id = p."creatorId"
     LEFT JOIN users u ON u.id = p."chatterId"
     WHERE p.id = $1`,
    [paymentId]
  );
  const payment = result.rows[0];
  if (!payment || payment.status !== 'approved') return null;

  const messageId = `altpay:${payment.id}`;
  const sentAt = `${payment.saleDate}T12:00:00.000Z`;
  const ledger = await client.query(
    `INSERT INTO messaging_dashboard_entries (
       id,
       "creatorId",
       "creatorName",
       "creatorUsername",
       "creatorAvatarUrl",
       platform,
       "chatterId",
       "chatterName",
       "chatterEmail",
       "chatId",
       "fanId",
       "fanUsername",
       "maloumMessageId",
       "contentType",
       "actualSentText",
       "priceNet",
       currency,
       purchased,
       "unlockedAt",
       "payoutVerified",
       "payoutVerifiedAt",
       "sentAt"
     ) VALUES (
       $1, $2, $3, $4, $5, 'alternative', $6, $7, $8, $9,
       NULL, $10, $11, 'alternative_payment', $12, $13, $14,
       TRUE, $15, TRUE, $15, $15
     )
     ON CONFLICT ("maloumMessageId") DO UPDATE SET
       "creatorId" = EXCLUDED."creatorId",
       "creatorName" = EXCLUDED."creatorName",
       "creatorUsername" = EXCLUDED."creatorUsername",
       "creatorAvatarUrl" = EXCLUDED."creatorAvatarUrl",
       platform = 'alternative',
       "chatterId" = EXCLUDED."chatterId",
       "chatterName" = EXCLUDED."chatterName",
       "chatterEmail" = EXCLUDED."chatterEmail",
       "fanUsername" = EXCLUDED."fanUsername",
       "actualSentText" = EXCLUDED."actualSentText",
       "priceNet" = EXCLUDED."priceNet",
       currency = EXCLUDED.currency,
       purchased = TRUE,
       "unlockedAt" = EXCLUDED."unlockedAt",
       "payoutVerified" = TRUE,
       "payoutVerifiedAt" = EXCLUDED."payoutVerifiedAt",
       "sentAt" = EXCLUDED."sentAt",
       "updatedAt" = NOW()
     RETURNING id`,
    [
      randomUUID(),
      payment.creatorId,
      payment.creatorName || '',
      payment.creatorUsername || null,
      payment.creatorAvatarUrl || null,
      payment.chatterId,
      payment.chatterName || '',
      payment.chatterEmail || null,
      messageId,
      payment.fanName || null,
      messageId,
      payment.notes || null,
      payment.amount,
      payment.currency === 'USD' ? 'USD' : 'EUR',
      sentAt,
    ]
  );

  const messagingEntryId = ledger.rows[0].id;
  await client.query(
    `UPDATE alternative_payments
     SET "messagingEntryId" = $2,
         "creatorName" = $3,
         "chatterName" = $4,
         "updatedAt" = NOW()
     WHERE id = $1`,
    [
      payment.id,
      messagingEntryId,
      payment.creatorName || null,
      payment.chatterName || null,
    ]
  );
  return messagingEntryId;
}

function readPayload(body, { partial } = {}) {
  const source = body && typeof body === 'object' ? body : {};
  const errors = [];
  const payload = {};

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'saleDate')) {
    const saleDate = typeof source.saleDate === 'string' ? source.saleDate.trim() : '';
    if (!isIsoDate(saleDate)) errors.push('A valid sale date is required');
    else payload.saleDate = saleDate;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'paymentMethod')) {
    const paymentMethod = String(source.paymentMethod || '').trim().toLowerCase();
    if (!PAYMENT_METHODS.has(paymentMethod)) errors.push('Payment method is invalid');
    else payload.paymentMethod = paymentMethod;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'amount')) {
    const amount = parseAmount(source.amount);
    if (amount == null) errors.push('Amount must be zero or greater');
    else payload.amount = amount;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'currency')) {
    const currency = String(source.currency || 'EUR').trim().toUpperCase();
    if (!CURRENCIES.has(currency)) errors.push('Currency must be EUR or USD');
    else payload.currency = currency;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'fanName')) {
    const fanName = emptyToNull(source.fanName == null ? '' : String(source.fanName));
    if (fanName && fanName.length > 200) errors.push('Fan name is too long');
    else payload.fanName = fanName;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'notes')) {
    const notes = emptyToNull(source.notes == null ? '' : String(source.notes));
    if (notes && notes.length > 2000) errors.push('Notes are too long');
    else payload.notes = notes;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'creatorId')) {
    const creatorId = emptyToNull(source.creatorId == null ? '' : String(source.creatorId));
    if (creatorId && !isValidUuid(creatorId)) errors.push('Creator is invalid');
    else payload.creatorId = creatorId;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'chatterId')) {
    const chatterId = emptyToNull(source.chatterId == null ? '' : String(source.chatterId));
    if (chatterId && !isValidUuid(chatterId)) errors.push('Chatter is invalid');
    else payload.chatterId = chatterId;
  }

  return { payload, errors };
}

async function sumByStatus(whereClause, values, status) {
  const sumValues = [...values, status];
  const statusCondition = `p.status = $${sumValues.length}`;
  const where = whereClause ? `${whereClause} AND ${statusCondition}` : `WHERE ${statusCondition}`;
  const result = await pool.query(
    `SELECT p.currency,
            COALESCE(SUM(p.amount), 0)::float AS amount
     FROM alternative_payments p
     ${where}
     GROUP BY p.currency`,
    sumValues
  );
  return mapCurrencyTotals(result.rows);
}

async function assertFilingCreator(user, creatorId) {
  if (!creatorId) {
    const error = new Error('A Telegram creator is required');
    error.status = 400;
    throw error;
  }
  const allowed = await userCanAccessCreator(user, creatorId);
  if (!allowed) {
    const error = new Error('You can only file sales for a Telegram creator assigned to you');
    error.status = 403;
    throw error;
  }
}

router.get('/', authenticate, requireFilerOrManager, async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      paymentMethod,
      chatterId,
      creatorId,
      status,
      page = '1',
      limit = '20',
    } = req.query;

    const conditions = [];
    const values = [];
    const filing = isFilingStaff(req.user);

    function add(condition, value) {
      values.push(value);
      conditions.push(condition.replace('?', `$${values.length}`));
    }

    if (startDate != null && String(startDate).trim() !== '') {
      if (!isIsoDate(String(startDate))) {
        return res.status(400).json({ error: 'Invalid startDate' });
      }
      add('p."saleDate" >= ?::date', String(startDate));
    }
    if (endDate != null && String(endDate).trim() !== '') {
      if (!isIsoDate(String(endDate))) {
        return res.status(400).json({ error: 'Invalid endDate' });
      }
      add('p."saleDate" <= ?::date', String(endDate));
    }
    if (paymentMethod != null && String(paymentMethod).trim() !== '') {
      const method = String(paymentMethod).trim().toLowerCase();
      if (!PAYMENT_METHODS.has(method)) {
        return res.status(400).json({ error: 'Invalid payment method' });
      }
      add('p."paymentMethod" = ?', method);
    }
    if (filing) {
      add('p."chatterId" = ?', req.user.id);
    } else if (chatterId === 'unassigned') {
      conditions.push('p."chatterId" IS NULL');
    } else if (chatterId != null && String(chatterId).trim() !== '') {
      if (!isValidUuid(String(chatterId))) {
        return res.status(400).json({ error: 'Invalid chatterId' });
      }
      add('p."chatterId" = ?', String(chatterId));
    }
    if (creatorId === 'unassigned') {
      conditions.push('p."creatorId" IS NULL');
    } else if (creatorId != null && String(creatorId).trim() !== '') {
      if (!isValidUuid(String(creatorId))) {
        return res.status(400).json({ error: 'Invalid creatorId' });
      }
      add('p."creatorId" = ?', String(creatorId));
    }

    const statusFilter = String(status || '').trim().toLowerCase();
    if (statusFilter && !STATUSES.has(statusFilter)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const listValues = [...values];
    const listConditions = [...conditions];
    if (statusFilter) {
      listValues.push(statusFilter);
      listConditions.push(`p.status = $${listValues.length}`);
    }
    const listWhere = listConditions.length > 0 ? `WHERE ${listConditions.join(' AND ')}` : '';
    const parsedPage = Math.max(Number.parseInt(String(page), 10) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number.parseInt(String(limit), 10) || 20, 1), 100);
    const offset = (parsedPage - 1) * parsedLimit;

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM alternative_payments p
       ${listWhere}`,
      listValues
    );
    const total = countResult.rows[0]?.total || 0;

    const dataResult = await pool.query(
      `${PAYMENT_SELECT}
       ${listWhere}
       ORDER BY p."saleDate" DESC, p."saleCode" DESC
       LIMIT $${listValues.length + 1} OFFSET $${listValues.length + 2}`,
      [...listValues, parsedLimit, offset]
    );

    const [totals, pendingTotals] = await Promise.all([
      sumByStatus(whereClause, values, 'approved'),
      sumByStatus(whereClause, values, 'pending'),
    ]);

    const from = total === 0 ? 0 : offset + 1;
    const to = total === 0 ? 0 : Math.min(offset + dataResult.rows.length, total);

    res.json({
      data: dataResult.rows.map(serializePayment),
      totals,
      pendingTotals,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        from,
        to,
      },
    });
  } catch (err) {
    console.error('list alternative payments failed:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/', authenticate, requireFilerOrManager, async (req, res) => {
  const filing = isFilingStaff(req.user);
  const source = filing ? { ...req.body, chatterId: req.user.id } : req.body;
  const { payload, errors } = readPayload(source);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0] });
  }

  try {
    const created = await withTransaction(async (client) => {
      const creator = await resolveCreator(client, payload.creatorId);
      if (payload.creatorId && !creator) {
        const error = new Error('Creator not found');
        error.status = 400;
        throw error;
      }
      if (filing) await assertFilingCreator(req.user, payload.creatorId);
      const chatter = await resolveChatter(client, payload.chatterId);
      if (payload.chatterId && !chatter) {
        const error = new Error('Assignee must be a chatter, team leader, manager, or owner');
        error.status = 400;
        throw error;
      }

      const status = filing ? 'pending' : 'approved';
      const id = randomUUID();
      await client.query(
        `INSERT INTO alternative_payments (
           id,
           "saleCode",
           "saleDate",
           "fanName",
           "creatorId",
           "creatorName",
           "chatterId",
           "chatterName",
           "paymentMethod",
           amount,
           currency,
           notes,
           status,
           "approvedBy",
           "approvedAt",
           "createdBy",
           "updatedBy"
         ) VALUES (
           $1,
           'ALT-' || lpad(nextval('alternative_payment_sale_seq')::text, 3, '0'),
           $2::date,
           $3, $4, $5, $6, $7, $8, $9, $10, $11,
           $12, $13,
           CASE WHEN $12 = 'approved' THEN NOW() ELSE NULL END,
           $14, $14
         )`,
        [
          id,
          payload.saleDate,
          payload.fanName,
          creator?.id || null,
          creator?.name || null,
          chatter?.id || null,
          chatter?.name || null,
          payload.paymentMethod,
          payload.amount,
          payload.currency,
          payload.notes,
          status,
          filing ? null : req.user.id,
          req.user.id,
        ]
      );
      const entryId = await syncLedger(client, id);
      const payment = await loadPayment(client, id);
      return { payment, entryId };
    });

    scheduleSalesTelegramSync(created.entryId);
    res.status(201).json({ payment: serializePayment(created.payment) });
  } catch (err) {
    return sendRouteError(res, err, 'create alternative payment failed:');
  }
});

router.patch('/:id', authenticate, requireFilerOrManager, async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment id' });
  }
  const filing = isFilingStaff(req.user);
  const { payload, errors } = readPayload(req.body, { partial: true });
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0] });
  }
  if (filing) delete payload.chatterId;
  if (Object.keys(payload).length === 0) {
    return res.status(400).json({ error: 'No changes to save' });
  }

  try {
    const updated = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id, "creatorId", "chatterId", status
         FROM alternative_payments
         WHERE id = $1
         FOR UPDATE`,
        [req.params.id]
      );
      if (!existing.rows[0]) {
        const error = new Error('Payment not found');
        error.status = 404;
        throw error;
      }
      if (
        filing &&
        (existing.rows[0].chatterId !== req.user.id || existing.rows[0].status !== 'pending')
      ) {
        const error = new Error('You can only edit your own pending sales');
        error.status = 403;
        throw error;
      }

      const nextCreatorId = Object.prototype.hasOwnProperty.call(payload, 'creatorId')
        ? payload.creatorId
        : existing.rows[0].creatorId;
      const nextChatterId = Object.prototype.hasOwnProperty.call(payload, 'chatterId')
        ? payload.chatterId
        : existing.rows[0].chatterId;
      const creator = await resolveCreator(client, nextCreatorId);
      if (nextCreatorId && !creator) {
        const error = new Error('Creator not found');
        error.status = 400;
        throw error;
      }
      if (filing) await assertFilingCreator(req.user, nextCreatorId);
      const chatter = await resolveChatter(client, nextChatterId);
      if (nextChatterId && !chatter) {
        const error = new Error('Assignee must be a chatter, team leader, manager, or owner');
        error.status = 400;
        throw error;
      }

      const sets = [];
      const values = [];
      function set(column, value) {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      }

      if (Object.prototype.hasOwnProperty.call(payload, 'saleDate')) {
        set('"saleDate"', payload.saleDate);
      }
      if (Object.prototype.hasOwnProperty.call(payload, 'fanName')) set('"fanName"', payload.fanName);
      if (Object.prototype.hasOwnProperty.call(payload, 'paymentMethod')) {
        set('"paymentMethod"', payload.paymentMethod);
      }
      if (Object.prototype.hasOwnProperty.call(payload, 'amount')) set('amount', payload.amount);
      if (Object.prototype.hasOwnProperty.call(payload, 'currency')) set('currency', payload.currency);
      if (Object.prototype.hasOwnProperty.call(payload, 'notes')) set('notes', payload.notes);
      if (Object.prototype.hasOwnProperty.call(payload, 'creatorId')) {
        set('"creatorId"', creator?.id || null);
        set('"creatorName"', creator?.name || null);
      }
      if (Object.prototype.hasOwnProperty.call(payload, 'chatterId')) {
        set('"chatterId"', chatter?.id || null);
        set('"chatterName"', chatter?.name || null);
      }
      set('"updatedBy"', req.user.id);
      sets.push('"updatedAt" = NOW()');
      values.push(req.params.id);

      await client.query(
        `UPDATE alternative_payments
         SET ${sets.join(', ')}
         WHERE id = $${values.length}`,
        values
      );
      const entryId = await syncLedger(client, req.params.id);
      const payment = await loadPayment(client, req.params.id);
      return { payment, entryId };
    });

    scheduleSalesTelegramSync(updated.entryId);
    res.json({ payment: serializePayment(updated.payment) });
  } catch (err) {
    return sendRouteError(res, err, 'update alternative payment failed:');
  }
});

router.post('/:id/transfer', authenticate, requireFilerOrManager, async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment id' });
  }
  const userId = req.body?.userId;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ error: 'Invalid assignee' });
  }

  try {
    const updated = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id, "chatterId"
         FROM alternative_payments
         WHERE id = $1
         FOR UPDATE`,
        [req.params.id]
      );
      if (!existing.rows[0]) {
        const error = new Error('Payment not found');
        error.status = 404;
        throw error;
      }

      const isHolder = existing.rows[0].chatterId === req.user.id;
      if (!isOwnerOrManager(req.user) && !isHolder) {
        const error = new Error('You can only transfer a sale assigned to you');
        error.status = 403;
        throw error;
      }

      const assignee = await findAssignableUser(client, userId);
      if (!assignee) {
        const error = new Error('Assignee must be a chatter, team leader, manager, or owner');
        error.status = 400;
        throw error;
      }

      let entryId = null;
      if (existing.rows[0].chatterId !== assignee.id) {
        await client.query(
          `UPDATE alternative_payments
           SET "chatterId" = $2,
               "chatterName" = $3,
               "updatedBy" = $4,
               "updatedAt" = NOW()
           WHERE id = $1`,
          [req.params.id, assignee.id, assignee.name || null, req.user.id]
        );
        entryId = await syncLedger(client, req.params.id);
      }
      const payment = await loadPayment(client, req.params.id);
      return { payment, entryId };
    });

    scheduleSalesTelegramSync(updated.entryId);
    res.json({ payment: serializePayment(updated.payment) });
  } catch (err) {
    return sendRouteError(res, err, 'transfer alternative payment failed:');
  }
});

router.post('/:id/approve', authenticate, requireOwnerOrManager, async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment id' });
  }

  try {
    const approved = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id, status
         FROM alternative_payments
         WHERE id = $1
         FOR UPDATE`,
        [req.params.id]
      );
      if (!existing.rows[0]) {
        const error = new Error('Payment not found');
        error.status = 404;
        throw error;
      }
      if (existing.rows[0].status !== 'approved') {
        await client.query(
          `UPDATE alternative_payments
           SET status = 'approved',
               "approvedBy" = $2,
               "approvedAt" = NOW(),
               "updatedBy" = $2,
               "updatedAt" = NOW()
           WHERE id = $1`,
          [req.params.id, req.user.id]
        );
      }
      const entryId = await syncLedger(client, req.params.id);
      const payment = await loadPayment(client, req.params.id);
      return { payment, entryId };
    });

    scheduleSalesTelegramSync(approved.entryId);
    res.json({ payment: serializePayment(approved.payment) });
  } catch (err) {
    return sendRouteError(res, err, 'approve alternative payment failed:');
  }
});

router.delete('/:id', authenticate, requireFilerOrManager, async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(400).json({ error: 'Invalid payment id' });
  }

  try {
    const removed = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id, "messagingEntryId", "chatterId", status
         FROM alternative_payments
         WHERE id = $1
         FOR UPDATE`,
        [req.params.id]
      );
      if (!existing.rows[0]) return false;
      if (
        isFilingStaff(req.user) &&
        (existing.rows[0].chatterId !== req.user.id || existing.rows[0].status !== 'pending')
      ) {
        const error = new Error('You can only delete your own pending sales');
        error.status = 403;
        throw error;
      }
      await client.query('DELETE FROM alternative_payments WHERE id = $1', [req.params.id]);
      await client.query(
        `DELETE FROM messaging_dashboard_entries
         WHERE id = $1 OR "maloumMessageId" = $2`,
        [existing.rows[0].messagingEntryId, `altpay:${req.params.id}`]
      );
      return true;
    });

    if (!removed) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    res.json({ ok: true });
  } catch (err) {
    return sendRouteError(res, err, 'delete alternative payment failed:');
  }
});

module.exports = router;
