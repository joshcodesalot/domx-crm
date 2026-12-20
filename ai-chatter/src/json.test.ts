import assert from 'node:assert/strict';
import test from 'node:test';
import { parseModelJson } from './json.js';

test('parseModelJson reads fenced JSON', () => {
  const parsed = parseModelJson('```json\n{"action":"reply_text","reply_text":"Hey"}\n```') as {
    action: string;
    reply_text: string;
  };
  assert.equal(parsed.action, 'reply_text');
  assert.equal(parsed.reply_text, 'Hey');
});

test('parseModelJson reads a fenced reply with a long unicode escape', () => {
  const raw = '```json\n{"reply_text":"sorry for the confusion i\'m here to help you today \\U0001F600","notes":[]}\n```';
  const parsed = parseModelJson(raw) as { reply_text: string; notes: unknown[] };
  assert.equal(parsed.reply_text, "sorry for the confusion i'm here to help you today \u{1F600}");
  assert.deepEqual(parsed.notes, []);
});

test('parseModelJson rejects text without an object', () => {
  assert.throws(() => parseModelJson('not json'), /JSON/);
});
