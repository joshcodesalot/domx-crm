const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { VIEW_ONCE_TTL_SECONDS, describeSelfDestruct } = require('./telegramSelfDestruct');

describe('telegram self-destruct media', () => {
  it('marks a view-once photo without treating it as expired', () => {
    const info = describeSelfDestruct({
      media: { type: 'photo', ttlSeconds: VIEW_ONCE_TTL_SECONDS, hasSpoiler: false },
    });
    assert.deepEqual(info, {
      selfDestruct: true,
      expired: false,
      ttlSeconds: VIEW_ONCE_TTL_SECONDS,
      kind: 'photo',
      placeholder: 'View once photo',
    });
  });

  it('marks a timed video separately from a spoiler photo', () => {
    const timed = describeSelfDestruct({
      media: { type: 'video', ttlSeconds: 8 },
    });
    assert.equal(timed.expired, false);
    assert.equal(timed.kind, 'video');
    assert.equal(timed.ttlSeconds, 8);
    assert.equal(timed.placeholder, 'Self-destructing video');

    assert.equal(
      describeSelfDestruct({ media: { type: 'photo', hasSpoiler: true } }),
      null
    );
  });

  it('marks a TTL message with no file as already destroyed', () => {
    const info = describeSelfDestruct({
      media: null,
      raw: { media: { _: 'messageMediaPhoto', ttlSeconds: 5 } },
    });
    assert.deepEqual(info, {
      selfDestruct: true,
      expired: true,
      ttlSeconds: 5,
      kind: 'photo',
      placeholder: 'Photo self-destructed',
    });
  });
});
