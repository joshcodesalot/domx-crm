const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  detectBotCheck,
  detectEscalation,
  detectReadyToUpsell,
  presetReply,
  replyDelayMs,
  followUpDelayMs,
  latestUnrepliedFanTurn,
} = require('./aiWarmupDetect');

describe('ai warmup detection', () => {
  it('detects bot, KI, AI, and are you real checks', () => {
    assert.equal(detectBotCheck('are you a bot?'), true);
    assert.equal(detectBotCheck('bist du ein bot'), true);
    assert.equal(detectBotCheck('bist du KI?'), true);
    assert.equal(detectBotCheck('is this AI'), true);
    assert.equal(detectBotCheck('are you real?'), true);
    assert.equal(detectBotCheck('hey how are you'), false);
    assert.equal(detectBotCheck('I like email'), false);
  });

  it('detects escalations and ready-to-upsell separately', () => {
    assert.equal(detectEscalation('I want a refund'), 'refund');
    assert.equal(detectEscalation('can we meetup'), 'meetup');
    assert.equal(detectReadyToUpsell('how much to unlock?'), true);
    assert.equal(detectReadyToUpsell('hey babe'), false);
  });

  it('returns language-matched preset replies', () => {
    assert.equal(
      presetReply('bist du ein bot?', 'telegram'),
      "haha nein, ich bin's wirklich was machst du so?"
    );
    assert.equal(
      presetReply('are you real?', 'fansly'),
      "haha no it's really me what are you up to?"
    );
  });
});

describe('ai warmup timing and turns', () => {
  it('never replies instantly and stays within the delay window', () => {
    const short = replyDelayMs('hey', () => 0);
    const long = replyDelayMs('x'.repeat(200), () => 0.99);
    assert.ok(short >= 12000);
    assert.ok(long <= 45000);
    const follow = followUpDelayMs(() => 0.5);
    assert.ok(follow >= 4000 && follow <= 12000);
  });

  it('only treats the latest unreplied fan messages as a turn', () => {
    assert.equal(
      latestUnrepliedFanTurn([
        { role: 'user', content: 'hey' },
        { role: 'assistant', content: 'hi' },
      ]),
      null
    );
    const turn = latestUnrepliedFanTurn([
      { id: '1', role: 'assistant', content: 'hi' },
      { id: '2', role: 'user', content: 'you there?' },
      { id: '3', role: 'user', content: 'hello?' },
    ]);
    assert.equal(turn.inboundId, '3');
    assert.match(turn.text, /you there/);
    assert.match(turn.text, /hello/);
  });
});
