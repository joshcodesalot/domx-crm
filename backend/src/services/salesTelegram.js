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

const SELECT_PENDING_SQL = `
  SELECT e.id,
         e."fanUsername",
         e."chatterName",
         e."priceNet",
         e.currency,
         e.platform,
         e."contentType",
         e."unlockedAt",
         e."sentAt",
         p."paymentMethod"
  FROM messaging_dashboard_entries e
  LEFT JOIN alternative_payments p
    ON e."contentType" = 'alternative_payment'
   AND e."maloumMessageId" = 'altpay:' || p.id::text
  WHERE e.purchased = true
    AND e."priceNet" > 0
    AND e."salesTelegramNotifiedAt" IS NULL
  ORDER BY COALESCE(e."unlockedAt", e."sentAt") ASC
  LIMIT $1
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

async function sendSaleMessage(fetchImpl, config, text) {
  const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: config.chatId,
      message_thread_id: config.topicId,
      text,
      disable_web_page_preview: true,
    }),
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
}

async function flushSalesTelegram(options = {}) {
  const config = readSalesTelegramConfig(options.env || process.env);
  if (!config) return { sent: 0, skipped: 'unconfigured' };

  const query = options.query || ((sql, params) => pool.query(sql, params));
  const fetchImpl = options.fetchImpl || global.fetch;
  const nowMs = options.nowMs ?? Date.now();
  const log = options.log || ((message, extra) => logger.error(message, extra));

  await query(SILENT_STAMP_SQL, [SALES_TELEGRAM_MAX_AGE_MS]);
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
    try {
      await sendSaleMessage(fetchImpl, config, formatSaleMessage(row));
      sent += 1;
    } catch (err) {
      await query(RELEASE_SQL, [row.id]);
      log('sales telegram send failed', {
        entryId: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { sent };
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
  startSalesTelegramNotifier,
};
