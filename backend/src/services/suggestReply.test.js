const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_MESSAGES,
  SUGGEST_SYSTEM_PROMPT,
  looksGerman,
  normalizeMessages,
  parseSuggestions,
  parseWarmup,
  buildSuggestInput,
  buildWarmupInput,
  suggestReply,
  generateWarmupReply,
} = require('./suggestReply');

describe('suggest reply history', () => {
  it('keeps the last 20 messages and drops anything older', () => {
    const messages = Array.from({ length: 25 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `line-${String(index).padStart(2, '0')}`,
    }));

    const normalized = normalizeMessages(messages);
    assert.equal(normalized.length, MAX_MESSAGES);
    assert.equal(normalized[0].content, 'line-05');
    assert.equal(normalized[19].content, 'line-24');
  });

  it('drops empty or invalid history rows', () => {
    const normalized = normalizeMessages([
      { role: 'user', content: '  hey  ' },
      { role: 'system', content: 'ignore me' },
      { role: 'assistant', content: '   ' },
      { role: 'assistant', content: 'hi there' },
      null,
    ]);
    assert.deepEqual(normalized, [
      { role: 'user', content: 'hey' },
      { role: 'assistant', content: 'hi there' },
    ]);
  });
});

describe('suggest reply prompt', () => {
  it('includes nickname, notes, platform, and the capped conversation', () => {
    const messages = Array.from({ length: 22 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${index}`,
    }));
    const input = buildSuggestInput({
      messages,
      fanNotes: 'likes teasing',
      fanNickname: 'pup',
      platform: 'telegram',
    });
    const user = input[1].content;
    assert.equal(input[0].content, SUGGEST_SYSTEM_PROMPT);
    assert.match(user, /Platform: telegram/);
    assert.match(user, /Fallback language if the chat has no written text: German/);
    assert.match(user, /Fan nickname: pup/);
    assert.match(user, /likes teasing/);
    assert.match(user, /Fan: msg-2/);
    assert.doesNotMatch(user, /Fan: msg-0(?:\n|$)/);
    assert.doesNotMatch(user, /Creator: msg-1(?:\n|$)/);
  });

  it('uses English as the Fansly fallback language', () => {
    const input = buildSuggestInput({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'fansly',
    });
    assert.match(input[1].content, /Fallback language if the chat has no written text: English/);
  });
});

describe('suggest reply parsing', () => {
  it('reads rapport and upsell from JSON, including fenced output', () => {
    const parsed = parseSuggestions('```json\n{"rapport":"hey you","upsell":"unlock it"}\n```');
    assert.deepEqual(parsed, { rapport: 'hey you', upsell: 'unlock it' });
  });

  it('rejects incomplete drafts', () => {
    assert.throws(
      () => parseSuggestions('{"rapport":"hey"}'),
      /incomplete drafts/
    );
    assert.throws(
      () => parseSuggestions('not json'),
      /incomplete drafts/
    );
  });
});

describe('suggest reply language', () => {
  it('treats umlauts and common German words as German', () => {
    assert.equal(looksGerman('na, alles gut?', 'maloum'), true);
    assert.equal(looksGerman('willst du mehr sehen?', 'telegram'), true);
    assert.equal(looksGerman('schön, dass du da bist', 'fansly'), true);
  });

  it('treats English drafts as English, including on Fansly', () => {
    assert.equal(looksGerman('hey, how are you?', 'fansly'), false);
    assert.equal(looksGerman('want to see more?', 'maloum'), false);
    assert.equal(looksGerman('hey babe', 'fansly'), false);
  });
});

describe('suggest reply generation', () => {
  it('returns two labeled drafts from the model output', async () => {
    const result = await suggestReply({
      messages: [
        { role: 'user', content: 'hey' },
        { role: 'assistant', content: 'hi' },
      ],
      platform: 'maloum',
      complete: async () => ({
        outputText: '{"rapport":"na, alles gut?","upsell":"willst du mehr sehen?"}',
      }),
      translate: async () => '',
    });

    assert.deepEqual(result.suggestions, [
      { id: 'rapport', label: 'Rapport', text: 'na, alles gut?' },
      { id: 'upsell', label: 'Upsell', text: 'willst du mehr sehen?' },
    ]);
  });

  it('adds Google English glosses to German drafts', async () => {
    const translated = [];
    const result = await suggestReply({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'telegram',
      complete: async () => ({
        outputText: '{"rapport":"na, alles gut?","upsell":"willst du mehr sehen?"}',
      }),
      translate: async (text) => {
        translated.push(text);
        return text === 'na, alles gut?' ? 'hey, all good?' : 'want to see more?';
      },
    });

    assert.deepEqual(translated.sort(), ['na, alles gut?', 'willst du mehr sehen?']);
    assert.deepEqual(result.suggestions, [
      {
        id: 'rapport',
        label: 'Rapport',
        text: 'na, alles gut?',
        translation: 'hey, all good?',
      },
      {
        id: 'upsell',
        label: 'Upsell',
        text: 'willst du mehr sehen?',
        translation: 'want to see more?',
      },
    ]);
  });

  it('skips translation for English drafts', async () => {
    let called = false;
    const result = await suggestReply({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'fansly',
      complete: async () => ({
        outputText: '{"rapport":"hey, how are you?","upsell":"want to see more?"}',
      }),
      translate: async () => {
        called = true;
        return 'should not run';
      },
    });

    assert.equal(called, false);
    assert.deepEqual(result.suggestions, [
      { id: 'rapport', label: 'Rapport', text: 'hey, how are you?' },
      { id: 'upsell', label: 'Upsell', text: 'want to see more?' },
    ]);
  });

  it('still returns drafts when English translation fails', async () => {
    const result = await suggestReply({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'maloum',
      complete: async () => ({
        outputText: '{"rapport":"na, alles gut?","upsell":"willst du mehr sehen?"}',
      }),
      translate: async () => {
        throw new Error('GOOGLE_TRANSLATE_API_KEY is not set');
      },
    });

    assert.deepEqual(result.suggestions, [
      { id: 'rapport', label: 'Rapport', text: 'na, alles gut?' },
      { id: 'upsell', label: 'Upsell', text: 'willst du mehr sehen?' },
    ]);
  });

  it('does not load the German translator', () => {
    const source = fs.readFileSync(path.join(__dirname, 'suggestReply.js'), 'utf8');
    assert.equal(source.includes('germanTranslator'), false);
    assert.equal(source.includes('translateToGerman'), false);
    assert.equal(source.includes('translateProposedMessage'), false);
  });
});

describe('warmup reply generation', () => {
  it('asks for the v4 warmup JSON object and includes the info sheet', () => {
    const input = buildWarmupInput({
      messages: [{ role: 'user', content: 'hey' }],
      fanNotes: 'likes teasing',
      platform: '4based',
      infoSheet: 'Speaks softly. Offers online sessions only.',
    });
    assert.match(input[0].content, /needsHumanHandoff/);
    assert.match(input[0].content, /horniness/);
    assert.match(input[0].content, /Do not impersonate a human/);
    assert.match(input[1].content, /Platform: 4based/);
    assert.match(input[1].content, /likes teasing/);
    assert.match(input[1].content, /Speaks softly/);
  });

  it('tells the model not to invent a profile when the info sheet is empty', () => {
    const input = buildWarmupInput({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'telegram',
    });
    assert.match(input[1].content, /Creator info sheet: \(none provided\)/);
    assert.match(input[1].content, /Do not invent a creator profile/);
  });

  it('parses optional follow-up, handoff flags, and scores', () => {
    assert.deepEqual(
      parseWarmup(
        '{"reply":"hey","followUp":"you up?","notes":"Age: 29","readyToUpsell":false,"needsHumanHandoff":false,"handoffReason":"","horniness":4,"readiness":3}'
      ),
      {
        reply: 'hey',
        followUp: 'you up?',
        notes: 'Age: 29',
        readyToUpsell: false,
        needsHumanHandoff: false,
        handoffReason: '',
        horniness: 4,
        readiness: 3,
      }
    );
    assert.equal(
      parseWarmup('{"reply":"","followUp":"","notes":"","readyToUpsell":true}').readyToUpsell,
      true
    );
    const handoff = parseWarmup(
      '{"reply":"","followUp":"","notes":"","readyToUpsell":false,"needsHumanHandoff":true,"handoffReason":"session_inquiry"}'
    );
    assert.equal(handoff.needsHumanHandoff, true);
    assert.equal(handoff.handoffReason, 'session_inquiry');
    assert.equal(parseWarmup('{"reply":"hey","horniness":99,"readiness":-4}').horniness, 10);
    assert.equal(parseWarmup('{"reply":"hey","horniness":99,"readiness":-4}').readiness, 0);
    assert.equal(parseWarmup('{"reply":"hey"}').horniness, null);
  });

  it('returns a generated warmup reply', async () => {
    const result = await generateWarmupReply({
      messages: [{ role: 'user', content: 'hey' }],
      platform: 'telegram',
      complete: async () => ({
        outputText: '{"reply":"hey you","followUp":"","notes":"","readyToUpsell":false}',
      }),
    });
    assert.equal(result.reply, 'hey you');
    assert.equal(result.followUp, '');
  });
});
