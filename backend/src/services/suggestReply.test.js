const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_MESSAGES,
  SUGGEST_SYSTEM_PROMPT,
  normalizeMessages,
  parseSuggestions,
  buildSuggestInput,
  suggestReply,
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
