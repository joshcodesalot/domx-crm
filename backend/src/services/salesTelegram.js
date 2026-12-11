const pool = require('../db/pool');
const logger = require('./logger');

const SALES_TELEGRAM_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const SALES_TELEGRAM_INTERVAL_MS = 15_000;
const SALES_TELEGRAM_BATCH = 20;

const PLATFORM_LABELS = {
  fansly: 'Fansly',
  maloum: 'Maloum',
  '4based': '4based',
  telegram: 'Telegram',
};

const METHOD_LABELS = {
  revolut: 'Revolut',
  paypal: 'PayPal',
  amazon: 'Amazon',
  crypto: 'Crypto',
  bitcoin: 'Crypto',
};

const SILENT_STAMP_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramNotifiedAt" = NOW()
  WHERE purchased = true
    AND "salesTelegramNotifiedAt" IS NULL
    AND "priceNet" > 0
    AND "contentType" IS DISTINCT FROM 'alternative_payment'
    AND COALESCE("unlockedAt", "sentAt") < NOW() - ($1::double precision * INTERVAL '1 millisecond')
`;

const BACKFILL_THRONE_SQL = `
  INSERT INTO messaging_dashboard_entries (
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
    "optimisticMessageId",
    "contentType",
    "englishMessage",
    "germanTranslatedMessage",
    "actualSentText",
    "priceNet",
    currency,
    purchased,
    "mediaCount",
    "pictureCount",
    "videoCount",
    "mediaJson",
    "previousFanMessageAt",
    "responseTimeSeconds",
    "sentAt"
  )
  SELECT gen_random_uuid(),
         NULL,
         COALESCE(NULLIF(BTRIM(n."throneCreatorUsername"), ''), 'Throne'),
         n."throneCreatorUsername",
         NULL,
         'telegram',
         n."claimedByUserId",
         COALESCE(NULLIF(BTRIM(n."claimedByUserName"), ''), 'Throne'),
         u.email,
         CASE
           WHEN NULLIF(BTRIM(n."throneCreatorId"), '') IS NOT NULL
             THEN 'throne:' || n."throneCreatorId"
           ELSE 'throne:gift'
         END,
         NULL,
         n."gifterUsername",
         'throne:' || n."eventId",
         NULL,
         'tip',
         CASE
           WHEN n."eventType" = 'contribution_purchased' THEN
             COALESCE(NULLIF(BTRIM(n."gifterUsername"), ''), 'Someone')
             || ' contributed to '
             || COALESCE(NULLIF(BTRIM(n."itemName"), ''), 'gift')
           WHEN n."eventType" = 'gift_crowdfunded' THEN
             COALESCE(NULLIF(BTRIM(n."itemName"), ''), 'gift') || ' was fully funded'
           ELSE
             COALESCE(NULLIF(BTRIM(n."gifterUsername"), ''), 'Someone')
             || ' bought '
             || COALESCE(NULLIF(BTRIM(n."itemName"), ''), 'gift')
         END,
         NULL,
         NULL,
         n.amount,
         COALESCE(NULLIF(BTRIM(n.currency), ''), 'USD'),
         true,
         0,
         0,
         0,
         NULL,
         NULL,
         NULL,
         n."createdAt"
  FROM throne_notifications n
  LEFT JOIN users u ON u.id = n."claimedByUserId"
  WHERE n.amount > 0
    AND n."createdAt" > NOW() - ($1::double precision * INTERVAL '1 millisecond')
    AND NOT EXISTS (
      SELECT 1
      FROM messaging_dashboard_entries existing
      WHERE existing."maloumMessageId" = 'throne:' || n."eventId"
    )
  ON CONFLICT ("maloumMessageId") DO NOTHING
`;

const REPLAY_THRONE_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramNotifiedAt" = NULL
  WHERE "maloumMessageId" LIKE 'throne:%'
    AND "salesTelegramMessageId" IS NULL
    AND "salesTelegramNotifiedAt" IS NOT NULL
    AND purchased = true
    AND "priceNet" > 0
    AND COALESCE("unlockedAt", "sentAt") > NOW() - ($1::double precision * INTERVAL '1 millisecond')
`;

const ENTRY_COLUMNS_SQL = `
  SELECT e.id,
         e."fanUsername",
         e."chatterName",
         e."priceNet",
         e.currency,
         e.platform,
         e."contentType",
         e."unlockedAt",
         e."sentAt",
         e.purchased,
         e."salesTelegramNotifiedAt",
         e."salesTelegramMessageId",
         p."paymentMethod"
  FROM messaging_dashboard_entries e
  LEFT JOIN alternative_payments p
    ON e."contentType" = 'alternative_payment'
   AND e."maloumMessageId" = 'altpay:' || p.id::text
`;

const SELECT_PENDING_SQL = `
  ${ENTRY_COLUMNS_SQL}
  WHERE e.purchased = true
    AND e."priceNet" > 0
    AND e."salesTelegramNotifiedAt" IS NULL
  ORDER BY COALESCE(e."unlockedAt", e."sentAt") ASC
  LIMIT $1
`;

const SELECT_ENTRY_SQL = `
  ${ENTRY_COLUMNS_SQL}
  WHERE e.id = $1
`;

const CLAIM_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramNotifiedAt" = NOW()
  WHERE id = $1
    AND "salesTelegramNotifiedAt" IS NULL
    AND purchased = true
  RETURNING id
`;

const RELEASE_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramNotifiedAt" = NULL
  WHERE id = $1
`;

const STAMP_ONE_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramNotifiedAt" = NOW()
  WHERE id = $1
    AND "salesTelegramNotifiedAt" IS NULL
`;

const SAVE_MESSAGE_ID_SQL = `
  UPDATE messaging_dashboard_entries
  SET "salesTelegramMessageId" = $2
  WHERE id = $1
`;

let notifierTimer = null;
let notifierRunning = false;

function displayName(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || 'Unknown';
}

function formatAmount(amount, currency) {
  const value = Number(amount);
  const safe = Number.isFinite(value) ? value : 0;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  const symbol = code === 'USD' ? '$' : '€';
  return `${symbol}${safe.toFixed(2)}`;
}

function salePlatformLabel(row) {
  if (row?.contentType === 'alternative_payment') {
    const method = typeof row.paymentMethod === 'string' ? row.paymentMethod.trim().toLowerCase() : '';
    return METHOD_LABELS[method] || 'Alternative';
  }
  const platform = typeof row?.platform === 'string' ? row.platform.trim().toLowerCase() : '';
  return PLATFORM_LABELS[platform] || 'Unknown';
}

function formatSaleMessage(row) {
  return [
    `Fan Name: ${displayName(row?.fanUsername)}`,
    `Amount: ${formatAmount(row?.priceNet, row?.currency)}`,
    `Platform: ${salePlatformLabel(row)}`,
    `Chatter: ${displayName(row?.chatterName)}`,
  ].join('\n');
}

function saleInstantMs(row) {
  const raw = row?.unlockedAt || row?.sentAt;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function shouldAnnounceSale(row, nowMs = Date.now()) {
  if (row?.contentType === 'alternative_payment') return true;
  const saleMs = saleInstantMs(row);
  if (saleMs == null) return false;
  return nowMs - saleMs <= SALES_TELEGRAM_MAX_AGE_MS;
}

function parseMessageId(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value.trim())) return Number(value.trim());
  return null;
}

function isPurchasedSale(row) {
  if (!row || (row.purchased !== true && row.purchased !== 't')) return false;
  const price = Number(row.priceNet);
  return Number.isFinite(price) && price > 0;
}

function readSalesTelegramConfig(env = process.env) {
  const token = typeof env.SALES_TELEGRAM_BOT_TOKEN === 'string' ? env.SALES_TELEGRAM_BOT_TOKEN.trim() : '';
  const chatId = typeof env.SALES_TELEGRAM_CHAT_ID === 'string' ? env.SALES_TELEGRAM_CHAT_ID.trim() : '';
  const topicRaw = typeof env.SALES_TELEGRAM_TOPIC_ID === 'string' ? env.SALES_TELEGRAM_TOPIC_ID.trim() : '';
  if (!token || !chatId || !/^[1-9]\d*$/.test(topicRaw)) return null;
  return {
    token,
    chatId,
    topicId: Number(topicRaw),
  };
}

async function telegramRequest(fetchImpl, config, method, payload) {
  const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok || !body || body.ok !== true) {
    const description = body && typeof body.description === 'string' ? body.description : `HTTP ${response.status}`;
    throw new Error(description);
  }
  return body.result || null;
}

async function sendSaleMessage(fetchImpl, config, text) {
  const result = await telegramRequest(fetchImpl, config, 'sendMessage', {
    chat_id: config.chatId,
    message_thread_id: config.topicId,
    text,
    disable_web_page_preview: true,
  });
  const messageId = parseMessageId(result?.message_id);
  if (messageId == null) throw new Error('Telegram did not return a message id');
  return messageId;
}

async function editSaleMessage(fetchImpl, config, messageId, text) {
  await telegramRequest(fetchImpl, config, 'editMessageText', {
    chat_id: config.chatId,
    message_id: messageId,
    text,
    disable_web_page_preview: true,
  });
}

function isUnmodifiedMessage(error) {
  return /message is not modified/i.test(error instanceof Error ? error.message : String(error || ''));
}

function isMissingMessage(error) {
  const message = error instanceof Error ? error.message : String(error || '');
  return /message to edit not found/i.test(message)
    || /message_id_invalid/i.test(message)
    || /message can't be edited/i.test(message);
}

async function saveMessageId(query, entryId, messageId) {
  await query(SAVE_MESSAGE_ID_SQL, [entryId, messageId]);
}

async function flushSalesTelegram(options = {}) {
  const config = readSalesTelegramConfig(options.env || process.env);
  if (!config) return { sent: 0, skipped: 'unconfigured' };

  const query = options.query || ((sql, params) => pool.query(sql, params));
  const fetchImpl = options.fetchImpl || global.fetch;
  const nowMs = options.nowMs ?? Date.now();
  const log = options.log || ((message, extra) => logger.error(message, extra));

  await query(SILENT_STAMP_SQL, [SALES_TELEGRAM_MAX_AGE_MS]);
  await query(BACKFILL_THRONE_SQL, [SALES_TELEGRAM_MAX_AGE_MS]);
  await query(REPLAY_THRONE_SQL, [SALES_TELEGRAM_MAX_AGE_MS]);
  const selected = await query(SELECT_PENDING_SQL, [SALES_TELEGRAM_BATCH]);
  const rows = Array.isArray(selected?.rows) ? selected.rows : [];
  let sent = 0;

  for (const row of rows) {
    if (!shouldAnnounceSale(row, nowMs)) {
      await query(STAMP_ONE_SQL, [row.id]);
      continue;
    }
    const claimed = await query(CLAIM_SQL, [row.id]);
    if (!Array.isArray(claimed?.rows) || claimed.rows.length === 0) continue;
    let messageId;
    try {
      messageId = await sendSaleMessage(fetchImpl, config, formatSaleMessage(row));
    } catch (err) {
      await query(RELEASE_SQL, [row.id]);
      log('sales telegram send failed', {
        entryId: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    try {
      await saveMessageId(query, row.id, messageId);
    } catch (err) {
      log('sales telegram message id save failed', {
        entryId: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    sent += 1;
  }

  return { sent };
}

async function syncSalesTelegramEntry(entryId, options = {}) {
  const config = readSalesTelegramConfig(options.env || process.env);
  if (!config || !entryId) return { skipped: 'unconfigured' };

  const query = options.query || ((sql, params) => pool.query(sql, params));
  const fetchImpl = options.fetchImpl || global.fetch;
  const log = options.log || ((message, extra) => logger.error(message, extra));
  const selected = await query(SELECT_ENTRY_SQL, [entryId]);
  const row = Array.isArray(selected?.rows) ? selected.rows[0] : null;
  if (!isPurchasedSale(row)) return { skipped: 'not-a-sale' };

  const text = formatSaleMessage(row);
  const messageId = parseMessageId(row.salesTelegramMessageId);
  const posted = row.salesTelegramNotifiedAt != null && row.salesTelegramNotifiedAt !== '';
  if (!posted && messageId == null) return { skipped: 'pending' };

  if (messageId != null) {
    try {
      await editSaleMessage(fetchImpl, config, messageId, text);
      return { edited: true };
    } catch (err) {
      if (isUnmodifiedMessage(err)) return { edited: true };
      if (!isMissingMessage(err)) {
        log('sales telegram edit failed', {
          entryId,
          error: err instanceof Error ? err.message : String(err),
        });
        return { edited: false };
      }
    }
  }

  try {
    const newId = await sendSaleMessage(fetchImpl, config, text);
    await saveMessageId(query, entryId, newId);
    if (!posted) await query(STAMP_ONE_SQL, [entryId]);
    return { sent: true, messageId: newId };
  } catch (err) {
    log('sales telegram resend failed', {
      entryId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { sent: false };
  }
}

function scheduleSalesTelegramSync(entryId) {
  if (!entryId) return;
  void syncSalesTelegramEntry(entryId).catch((err) => {
    logger.error('sales telegram sync failed', {
      entryId,
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

function startSalesTelegramNotifier() {
  if (notifierTimer) return notifierTimer;
  const tick = () => {
    if (notifierRunning) return;
    notifierRunning = true;
    flushSalesTelegram()
      .catch((err) => {
        logger.error('sales telegram pass failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        notifierRunning = false;
      });
  };
  tick();
  notifierTimer = setInterval(tick, SALES_TELEGRAM_INTERVAL_MS);
  if (typeof notifierTimer.unref === 'function') notifierTimer.unref();
  return notifierTimer;
}

module.exports = {
  SALES_TELEGRAM_MAX_AGE_MS,
  SALES_TELEGRAM_INTERVAL_MS,
  METHOD_LABELS,
  PLATFORM_LABELS,
  formatAmount,
  formatSaleMessage,
  salePlatformLabel,
  shouldAnnounceSale,
  readSalesTelegramConfig,
  flushSalesTelegram,
  syncSalesTelegramEntry,
  scheduleSalesTelegramSync,
  startSalesTelegramNotifier,
};
