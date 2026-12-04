const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  SALES_TELEGRAM_MAX_AGE_MS,
  formatSaleMessage,
  salePlatformLabel,
  shouldAnnounceSale,
  readSalesTelegramConfig,
  flushSalesTelegram,
} = require('./salesTelegram');

const NOW = Date.parse('2026-12-04T00:00:00.000Z');
const CONFIGURED = {
  SALES_TELEGRAM_BOT_TOKEN: '123:test-token',
  SALES_TELEGRAM_CHAT_ID: '-100123',
  SALES_TELEGRAM_TOPIC_ID: '42',
};

function sale(overrides = {}) {
  return {
    id: 'sale-1',
    fanUsername: 'fan1',
    chatterName: 'chatter1',
    priceNet: 100,
    currency: 'USD',
    platform: 'fansly',
    contentType: 'chat_product',
    unlockedAt: new Date(NOW - 60 * 60 * 1000).toISOString(),
    sentAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(),
    paymentMethod: null,
    ...overrides,
  };
}

describe('sales telegram message', () => {
  it('formats a platform purchase', () => {
    assert.equal(
      formatSaleMessage(sale()),
      'Fan Name: fan1\nAmount: $100.00\nPlatform: Fansly\nChatter: chatter1'
    );
  });

  it('uses euro formatting and falls back when names are blank', () => {
    assert.equal(
      formatSaleMessage(
        sale({
          fanUsername: '  ',
          chatterName: null,
          priceNet: '80.5',
          currency: 'EUR',
          platform: 'maloum',
        })
      ),
      'Fan Name: Unknown\nAmount: €80.50\nPlatform: Maloum\nChatter: Unknown'
    );
  });

  it('labels alternative payments by payment method', () => {
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: 'paypal' })), 'PayPal');
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: 'revolut' })), 'Revolut');
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: 'amazon' })), 'Amazon');
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: 'crypto' })), 'Crypto');
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: 'bitcoin' })), 'Crypto');
    assert.equal(salePlatformLabel(sale({ contentType: 'alternative_payment', paymentMethod: null })), 'Alternative');
    assert.equal(
      formatSaleMessage(
        sale({
          contentType: 'alternative_payment',
          paymentMethod: 'paypal',
          platform: 'alternative',
          currency: 'USD',
        })
      ),
      'Fan Name: fan1\nAmount: $100.00\nPlatform: PayPal\nChatter: chatter1'
    );
  });

  it('labels each platform', () => {
    assert.equal(salePlatformLabel(sale({ platform: 'fansly' })), 'Fansly');
    assert.equal(salePlatformLabel(sale({ platform: 'maloum' })), 'Maloum');
    assert.equal(salePlatformLabel(sale({ platform: '4based' })), '4based');
    assert.equal(salePlatformLabel(sale({ platform: 'telegram' })), 'Telegram');
  });
});

describe('sales telegram age window', () => {
  it('announces a platform sale from the last 48 hours', () => {
    assert.equal(
      shouldAnnounceSale(sale({ unlockedAt: new Date(NOW - SALES_TELEGRAM_MAX_AGE_MS).toISOString() }), NOW),
      true
    );
  });

  it('skips a platform sale older than 48 hours', () => {
    assert.equal(
      shouldAnnounceSale(
        sale({ unlockedAt: new Date(NOW - SALES_TELEGRAM_MAX_AGE_MS - 1).toISOString() }),
        NOW
      ),
      false
    );
  });

  it('still announces an older alternative payment', () => {
    assert.equal(
      shouldAnnounceSale(
        sale({
          contentType: 'alternative_payment',
          paymentMethod: 'revolut',
          unlockedAt: new Date(NOW - 10 * SALES_TELEGRAM_MAX_AGE_MS).toISOString(),
        }),
        NOW
      ),
      true
    );
  });
});

describe('sales telegram flush', () => {
  it('does nothing when the bot is not configured', async () => {
    let queried = false;
    const result = await flushSalesTelegram({
      env: {},
      nowMs: NOW,
      query: async () => {
        queried = true;
        return { rows: [] };
      },
    });
    assert.equal(result.skipped, 'unconfigured');
    assert.equal(queried, false);
    assert.equal(readSalesTelegramConfig({ ...CONFIGURED, SALES_TELEGRAM_TOPIC_ID: '0' }), null);
  });

  it('stamps an old platform sale without sending it', async () => {
    const calls = [];
    const sent = [];
    await flushSalesTelegram({
      env: CONFIGURED,
      nowMs: NOW,
      query: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT e.id')) {
          return {
            rows: [
              sale({
                id: 'old-sale',
                unlockedAt: new Date(NOW - SALES_TELEGRAM_MAX_AGE_MS - 1000).toISOString(),
              }),
            ],
          };
        }
        return { rows: [] };
      },
      fetchImpl: async (url, init) => {
        sent.push({ url, init });
        return { ok: true, json: async () => ({ ok: true }) };
      },
    });
    assert.equal(sent.length, 0);
    const stamp = calls.find(
      (call) => call.params[0] === 'old-sale' && call.sql.includes('= NOW()') && !call.sql.includes('RETURNING')
    );
    assert.ok(stamp);
    assert.equal(
      calls.some((call) => call.sql.includes('= NULL') && call.params[0] === 'old-sale'),
      false
    );
    const silent = calls.find((call) => call.params[0] === SALES_TELEGRAM_MAX_AGE_MS);
    assert.ok(silent);
  });

  it('releases the claim when Telegram rejects the message', async () => {
    const calls = [];
    await flushSalesTelegram({
      env: CONFIGURED,
      nowMs: NOW,
      query: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT e.id')) return { rows: [sale({ id: 'live-sale' })] };
        if (sql.includes('RETURNING id')) return { rows: [{ id: params[0] }] };
        return { rows: [] };
      },
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        json: async () => ({ ok: false, description: 'chat not found' }),
      }),
      log: () => {},
    });
    const release = calls.find((call) => call.sql.includes('SET "salesTelegramNotifiedAt" = NULL'));
    assert.ok(release);
    assert.deepEqual(release.params, ['live-sale']);
  });

  it('posts a claimed sale into the topic', async () => {
    const sent = [];
    const result = await flushSalesTelegram({
      env: CONFIGURED,
      nowMs: NOW,
      query: async (sql, params) => {
        if (sql.includes('SELECT e.id')) return { rows: [sale()] };
        if (sql.includes('RETURNING id')) return { rows: [{ id: params[0] }] };
        return { rows: [] };
      },
      fetchImpl: async (url, init) => {
        sent.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    assert.equal(result.sent, 1);
    assert.equal(sent[0].url, 'https://api.telegram.org/bot123:test-token/sendMessage');
    assert.equal(sent[0].body.chat_id, '-100123');
    assert.equal(sent[0].body.message_thread_id, 42);
    assert.equal(
      sent[0].body.text,
      'Fan Name: fan1\nAmount: $100.00\nPlatform: Fansly\nChatter: chatter1'
    );
  });
});
