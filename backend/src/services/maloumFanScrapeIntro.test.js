const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  INTRO_ATTEMPT_CAP,
  introAction,
  introIsSendable,
  classifyIntroFailure,
  validateIntroSettings,
  normalizeIntroMedia,
  messageIdFromSendResult,
} = require('./maloumFanScrapeIntro');

const textPreset = {
  enabled: true,
  text: 'hey',
  media: [],
  priceNet: 0,
};

describe('maloum fan scrape intro', () => {
  it('sends only when the preset has text or media and the fan is new', () => {
    assert.equal(introIsSendable({ enabled: false, text: 'hey', media: [], priceNet: 0 }), false);
    assert.equal(introIsSendable({ enabled: true, text: '  ', media: [], priceNet: 0 }), false);
    assert.equal(introAction(null, textPreset), 'send');
    assert.equal(
      introAction(null, { enabled: false, text: '', media: [], priceNet: 0 }),
      'mark_skipped'
    );
  });

  it('never messages legacy or already finished rows', () => {
    assert.equal(introAction({ introStatus: null, introAttempts: 0 }, textPreset), 'skip');
    assert.equal(introAction({ introStatus: 'sent', introAttempts: 1 }, textPreset), 'skip');
    assert.equal(introAction({ introStatus: 'skipped', introAttempts: 0 }, textPreset), 'skip');
  });

  it('retries a failed intro until the attempt cap', () => {
    assert.equal(
      introAction({ introStatus: 'failed', introAttempts: 1 }, textPreset),
      'retry'
    );
    assert.equal(
      introAction({ introStatus: 'pending', introAttempts: 0 }, textPreset),
      'retry'
    );
    assert.equal(
      introAction(
        { introStatus: 'failed', introAttempts: INTRO_ATTEMPT_CAP },
        textPreset
      ),
      'skip'
    );
    assert.equal(
      introAction(
        { introStatus: 'failed', introAttempts: 1 },
        { enabled: false, text: 'hey', media: [], priceNet: 0 }
      ),
      'skip'
    );
  });

  it('treats fan rejections as final and throttle errors as retryable', () => {
    assert.equal(classifyIntroFailure({ status: 403 }, 1).final, true);
    assert.equal(classifyIntroFailure({ status: 403 }, 1).attempts, INTRO_ATTEMPT_CAP);
    assert.equal(classifyIntroFailure({ status: 429 }, 1).final, false);
    assert.equal(classifyIntroFailure({ status: 503 }, 1).final, false);
    assert.equal(classifyIntroFailure(new Error('socket hang up'), 1).final, false);
    assert.equal(classifyIntroFailure({ status: 500 }, INTRO_ATTEMPT_CAP).final, true);
  });

  it('rejects a priced intro without media and an enabled empty intro', () => {
    assert.equal(
      validateIntroSettings({ enabled: true, text: 'hi', media: [], priceNet: 5 }).ok,
      false
    );
    assert.equal(
      validateIntroSettings({ enabled: true, text: '  ', media: [], priceNet: 0 }).ok,
      false
    );
    const saved = validateIntroSettings({
      enabled: true,
      text: 'hi',
      media: [{ uploadId: 'up-1', type: 'picture', width: 10, height: 20 }, { mediaId: 'up-1' }],
      priceNet: 0,
    });
    assert.equal(saved.ok, true);
    assert.deepEqual(normalizeIntroMedia(saved.media), [
      { mediaId: 'up-1', type: 'picture', width: 10, height: 20 },
    ]);
  });

  it('reads a message id from a string or a Maloum message payload', () => {
    assert.equal(messageIdFromSendResult('abc'), 'abc');
    assert.equal(messageIdFromSendResult({ _id: 'm1' }), 'm1');
    assert.equal(messageIdFromSendResult({ message: { _id: 'm2' } }), 'm2');
    assert.equal(messageIdFromSendResult({}), null);
  });
});
