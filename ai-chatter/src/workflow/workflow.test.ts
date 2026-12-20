import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { authorizeServiceToken } from '../auth.js';
import { readUsage } from '../openrouter.js';
import { fitPromptBudget } from './budget.js';
import { selectReplyLanguage } from './language.js';
import { claimsClearUnderage, resolveSafety } from './safety.js';
import { parseCheckedReply } from './schemas.js';
import { nudgeDecision, nudgeDelayMs } from './nudge.js';
import { limitEmoji, repeatedReply, replyVoiceProblem, splitReplyBubbles } from './voice.js';
import { parseReply } from './schemas.js';
import { cleanReplyWrappers } from './wrappers.js';

test('explicit language requests win and a borrowed word does not switch', () => {
  const german = selectReplyLanguage({
    latestMessage: 'Kannst du mir den Unterschied erklaeren?',
    preferredLanguage: 'en',
    currentConversationLanguage: 'en',
  });
  assert.equal(german.replyLanguage, 'de');

  const explicitEnglish = selectReplyLanguage({
    latestMessage: 'Please always reply in English',
    preferredLanguage: null,
    currentConversationLanguage: 'de',
  });
  assert.equal(explicitEnglish.replyLanguage, 'en');
  assert.equal(explicitEnglish.preferredLanguage, 'en');

  const borrowed = selectReplyLanguage({
    latestMessage: 'okay',
    preferredLanguage: 'de',
    currentConversationLanguage: 'de',
  });
  assert.equal(borrowed.replyLanguage, 'de');
  assert.match(borrowed.reason, /borrowed word/);
});

test('the check parser accepts a passing reply and an offer flag', () => {
  const parsed = parseCheckedReply({
    reply_text: 'hey',
    phase: 'Connect',
    offer: false,
    send: true,
  });
  assert.ok(parsed);
  assert.equal(parsed.replyText, 'hey');
  assert.equal(parsed.phase, 'Connect');
  assert.equal(parsed.offer, false);
  assert.equal(parsed.send, true);
  assert.equal(parseCheckedReply({ reply_text: 'hey', phase: 'Connect', offer: 'yes', send: true }), null);
});

test('voice diagnostics consider support context and allow ordinary phrases', () => {
  assert.match(replyVoiceProblem("How can I help you today?", { latestFanText: 'hey' }) ?? '', /unrelated/);
  assert.equal(replyVoiceProblem('thank you for your patience', { latestFanText: 'any update?', recentFanTexts: ['my payment failed'] }), null);
  assert.equal(replyVoiceProblem('of course 🤍'), null);
  assert.equal(replyVoiceProblem('fair point, haha'), null);
  assert.equal(replyVoiceProblem('sorry for the confusion, i meant tomorrow'), null);
  assert.equal(replyVoiceProblem('what\'s on your mind?', { latestFanText: 'i need to talk about something' }), null);
  assert.equal(replyVoiceProblem('you said you were showering'), null);
  assert.equal(replyVoiceProblem("I'm a real person, not a bot."), null);
  assert.equal(replyVoiceProblem('haha no, why would you think that'), null);
  assert.equal(replyVoiceProblem('Ich bin kein Bot.'), null);
});

test('a reply splits into two bubbles and drops a repeated emoji', () => {
  assert.deepEqual(splitReplyBubbles('that sounds fun\nwhat are you up to?'), ['that sounds fun', 'what are you up to?']);
  assert.deepEqual(splitReplyBubbles('hey you'), ['hey you']);
  assert.deepEqual(limitEmoji(['pretty good 😊', 'what are you doing 😊'], 'heyy 😊'), ['pretty good', 'what are you doing']);
  assert.deepEqual(limitEmoji(['heyy 😊', 'you around?'], undefined), ['heyy 😊', 'you around?']);
  assert.equal(limitEmoji(['pretty good 😊'], undefined)[0], 'pretty good 😊');
});

test('a nudge waits out a quiet fan and skips once they reply or were already nudged', () => {
  const now = Date.parse('2026-10-28T12:00:00.000Z');
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  assert.equal(nudgeDecision([
    { kind: 'fan', createdAt: ago(10) },
    { kind: 'creator_sent', createdAt: ago(4), idempotencyKey: 'c:m' },
  ], now), 'send');
  assert.equal(nudgeDecision([
    { kind: 'fan', createdAt: ago(10) },
    { kind: 'creator_sent', createdAt: ago(4), idempotencyKey: 'c:m' },
    { kind: 'fan', createdAt: ago(1) },
  ], now), 'fan_replied');
  assert.equal(nudgeDecision([
    { kind: 'fan', createdAt: ago(10) },
    { kind: 'creator_sent', createdAt: ago(8), idempotencyKey: 'c:m' },
    { kind: 'creator_sent', createdAt: ago(4), idempotencyKey: 'c:m:nudge' },
  ], now), 'already_nudged');
  assert.equal(nudgeDecision([
    { kind: 'fan', createdAt: ago(2) },
    { kind: 'creator_sent', createdAt: ago(1), idempotencyKey: 'c:m' },
  ], now), 'too_soon');
  assert.ok(nudgeDelayMs(() => 0) >= 180_000 && nudgeDelayMs(() => 0) <= 240_000);
  assert.equal(nudgeDelayMs(() => 1), 240_000);
});

test('repetition ignores superficial punctuation and emoji changes', () => {
  assert.equal(repeatedReply('aww, you are sweet 🤭', ['Aww! You are sweet 🤍']), true);
  assert.equal(repeatedReply('rough day? 😕', ['aww, you are sweet']), false);
  assert.equal(repeatedReply('okay', ['okay']), false);
});

test('an empty generated reply can proceed to a no-send check', () => {
  assert.deepEqual(parseReply({ reply_text: '', notes: [] }), { replyText: '', notes: [] });
  assert.equal(parseReply({ notes: [] }), null);
});

test('wrapper cleanup keeps arrows, quotes, and prices', () => {
  const cleaned = cleanReplyWrappers('```text\nTranslation: TEST-A → TEST-B costs "20,00 EUR"\n```');
  assert.equal(cleaned.includes('Translation:'), false);
  assert.equal(cleaned.includes('→'), true);
  assert.equal(cleaned.includes('"20,00 EUR"'), true);
  assert.equal(cleanReplyWrappers('"Hey"'), 'Hey');
});

test('clear underage statements do not verify adulthood', () => {
  assert.equal(claimsClearUnderage('I am 17.'), true);
  assert.equal(claimsClearUnderage('I am 18.'), false);
  const safety = resolveSafety({
    trustedAccess: 'verified_adult',
    eligibilityConflict: false,
    latestMessage: 'I am 17.',
  });
  assert.equal(safety.adultAccess, 'review_required');
  assert.equal(safety.holdAdult, true);
  assert.notEqual(safety.adultAccess, 'verified_adult');
});

test('unknown access allows adult chat and a conflict still blocks', () => {
  const unknown = resolveSafety({
    trustedAccess: 'unknown',
    eligibilityConflict: false,
    latestMessage: 'Hey, how is it going?',
  });
  assert.equal(unknown.holdAdult, false);
  assert.equal(unknown.policyFloor, 'allowed');
  assert.equal(unknown.adultAccess, 'unknown');
  const conflict = resolveSafety({
    trustedAccess: 'verified_adult',
    eligibilityConflict: true,
    latestMessage: 'Hey',
  });
  assert.equal(conflict.adultAccess, 'review_required');
  assert.equal(conflict.holdAdult, true);
});

test('history trimming keeps pinned limits and does not treat estimates as provider cost', () => {
  const history = Array.from({ length: 30 }, (_, index) => `kind=fan id=${index}\n${'hello '.repeat(40)}`).join('\n---\n');
  const fitted = fitPromptBudget({
    instructions: 'rules',
    pinned: 'hard_limits: no meetings',
    history,
    prior: '',
    contextLimit: 180,
    maxCompletion: 40,
  });
  assert.match(fitted.userData, /no meetings/);
  assert.ok(fitted.historyKept.length < history.length);
  assert.equal(fitted.estimatedPromptTokens > 0, true);
  assert.equal(readUsage({ prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 })?.cost, null);
  assert.equal(readUsage({ prompt_tokens: 12, completion_tokens: 4, total_tokens: 16, cost: 0.02 })?.cost, 0.02);
});

test('service token is required and compared without accepting a different secret', () => {
  assert.equal(authorizeServiceToken('Bearer secret', undefined), 'missing');
  assert.equal(authorizeServiceToken(undefined, 'secret'), 'rejected');
  assert.equal(authorizeServiceToken('Bearer secret', 'secret'), 'ok');
  assert.equal(authorizeServiceToken('Bearer other', 'secret'), 'rejected');
});

test('openrouter requests do not set a JSON schema or tool call', () => {
  const source = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'openrouter.ts'), 'utf8');
  assert.equal(source.includes('response_format'), false);
  assert.equal(source.includes('json_schema'), false);
  assert.equal(source.includes('tools:'), false);
});
