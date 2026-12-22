const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeChannelPeerId,
  normalizeVaultIds,
  findChannel,
  assertPostableChannel,
  validateChannelPostContent,
  snapshotChannelPayload,
  jobTimeoutMs,
  parseScheduledKind,
  JOB_TIMEOUT_MS,
  TELEGRAM_MASS_TIMEOUT_MS,
} = require('./telegramChannelSchedule');

const CHANNEL = {
  peerId: '-1001234567890',
  kind: 'channel',
  title: 'VIP Channel',
  displayName: 'VIP Channel',
  canPost: true,
};

describe('telegram channel schedule helpers', () => {
  it('requires a saved numeric channel peer id', () => {
    assert.equal(normalizeChannelPeerId(''), '');
    assert.equal(normalizeChannelPeerId('abc'), '');
    assert.equal(normalizeChannelPeerId('-1001234567890'), '-1001234567890');
    assert.equal(findChannel([CHANNEL], ''), null);
    assert.equal(findChannel([CHANNEL], CHANNEL.peerId)?.displayName, 'VIP Channel');
  });

  it('rejects a missing or unpostable channel', () => {
    assert.throws(() => assertPostableChannel(null), /Select a Telegram channel/);
    assert.throws(
      () => assertPostableChannel({ ...CHANNEL, canPost: false }),
      /cannot post/
    );
    assert.equal(assertPostableChannel(CHANNEL).peerId, CHANNEL.peerId);
  });

  it('normalizes vault ids and requires text or vault media', () => {
    const vaultId = '11111111-1111-4111-8111-111111111111';
    assert.deepEqual(normalizeVaultIds({ vaultIds: [vaultId, vaultId, 'nope'] }), [vaultId]);
    assert.deepEqual(normalizeVaultIds({ vaultId }), [vaultId]);
    assert.throws(
      () => validateChannelPostContent({ bodyText: '  ', vaultIds: [] }),
      /text or vault media/
    );
    assert.deepEqual(
      validateChannelPostContent({ bodyText: ' hello ', vaultIds: [] }),
      { bodyText: 'hello', vaultIds: [] }
    );
  });

  it('snapshots the saved channel onto the job payload', () => {
    const vaultId = '11111111-1111-4111-8111-111111111111';
    assert.deepEqual(snapshotChannelPayload(CHANNEL, [vaultId]), {
      peerId: CHANNEL.peerId,
      channelTitle: 'VIP Channel',
      vaultIds: [vaultId],
    });
  });

  it('keeps channel posts on the short timeout and mass sends on the long timeout', () => {
    assert.equal(
      jobTimeoutMs({ platform: 'telegram', kind: 'channel_post' }),
      JOB_TIMEOUT_MS
    );
    assert.equal(
      jobTimeoutMs({ platform: 'telegram', kind: 'mass_message' }),
      TELEGRAM_MASS_TIMEOUT_MS
    );
    assert.equal(jobTimeoutMs({ platform: 'maloum', kind: 'feed_post' }), JOB_TIMEOUT_MS);
  });

  it('parses channel_post separately from mass messages and feed posts', () => {
    assert.equal(parseScheduledKind('channel_post'), 'channel_post');
    assert.equal(parseScheduledKind('feed_post'), 'feed_post');
    assert.equal(parseScheduledKind('mass_message'), 'mass_message');
    assert.equal(parseScheduledKind(''), 'mass_message');
  });
});
