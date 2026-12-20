import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import type { MessagingAdapter, SendInput, SendResult } from './adapters/messaging.js';
import { createDefaultAdapter } from './adapters/messaging.js';
import { serviceRoot } from './env.js';
import { MemoryStore } from './store/memoryStore.js';
import type { HandleInput } from './workflow/account.js';
import type { ModelClient, ModelUsage } from './workflow/model.js';
import { humanDelayMs } from './workflow/humanize.js';
import { createReplyMessages, promptVersion } from './workflow/prompts.js';
import { handleInboundEvent, ingestInboundEvent, runConversation, type RunDeps } from './workflow/run.js';

const profileRoot = path.join(serviceRoot, 'content', 'profiles');
const usage: ModelUsage = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, cost: null };

function baseInput(overrides: Partial<HandleInput> = {}): HandleInput {
  return {
    eventId: randomUUID(),
    text: 'Hey, how is it going?',
    tenantId: 'tenant_a',
    platform: 'fansly',
    creatorAccountId: 'creator_a',
    fanId: 'fan_a',
    displayName: 'Alex',
    profileKey: 'lucia_en',
    profileApproval: 'approved',
    capabilities: { send_reply: true },
    adultAccessStatus: 'verified_adult',
    catalog: [{ id: 'item_1', price_id: 'price_1', title: 'Clip', amount_cents: 2000, currency: 'EUR' }],
    ...overrides,
  };
}

type ScriptExtras = {
  reply?: string;
  notes?: unknown;
  raw?: string;
  rawStage?: 1 | 2 | 3;
  malformed?: boolean;
  malformedStage?: 1 | 2 | 3;
  throwOn?: number;
  send?: boolean;
  phase?: string;
  offer?: boolean;
};

function stageOutput(stage: number, extras?: ScriptExtras): string {
  const reply = extras?.reply ?? 'Hey. How has your day been?';
  if (extras?.raw && stage === (extras.rawStage ?? 1)) return extras.raw;
  if (extras?.malformed && stage === (extras.malformedStage ?? 1)) return 'not json';
  if (stage === 1) {
    return JSON.stringify({
      reply_text: reply,
      notes: extras?.notes ?? [],
    });
  }
  if (stage === 2) {
    return JSON.stringify({
      reply_text: reply,
      phase: extras?.phase ?? 'Connect',
      offer: extras?.offer === true,
      send: extras?.send ?? true,
    });
  }
  return JSON.stringify({ reply_text: reply });
}

function scripted(extras?: ScriptExtras): {
  model: ModelClient;
  calls: Array<{ stage: number; messages: Array<{ role: string; content: string }> }>;
} {
  const calls: Array<{ stage: number; messages: Array<{ role: string; content: string }> }> = [];
  const model: ModelClient = async (request) => {
    calls.push({ stage: request.stage, messages: request.messages });
    if (extras?.throwOn === request.stage) throw new Error('provider unavailable');
    return { outputText: stageOutput(request.stage, extras), usage };
  };
  return { model, calls };
}

class RecordingAdapter implements MessagingAdapter {
  readonly platformGroup = 'other' as const;
  readonly calls: SendInput[] = [];
  result: SendResult = { status: 'confirmed', providerMessageId: 'provider_1' };

  async sendText(input: SendInput): Promise<SendResult> {
    this.calls.push(input);
    return this.result;
  }
}

function deps(
  model: ModelClient,
  adapter?: MessagingAdapter,
  operatorChannel = false,
  sleep?: RunDeps['sleep'],
): RunDeps {
  return {
    model,
    adapterFor: adapter ? () => adapter : undefined,
    operatorChannel,
    profileRoot,
    contextLimit: 32768,
    maxOutputTokens: 800,
    sleep: sleep ?? (async () => undefined),
  };
}

function confirmed(store: MemoryStore) {
  return store.actions.at(-1)?.confirmed as {
    offerExecuted?: boolean;
    fulfillmentExecuted?: boolean;
    paymentVerified?: boolean;
    deliveryVerified?: boolean;
    handoffCompleted?: boolean;
    action?: string;
    sent?: boolean;
  };
}

test('create and check send the fan name, notes, history, and model tone', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const seeded = await ingestInboundEvent(store, baseInput(), { profileRoot });
  store.memory.push({
    tenantId: 'tenant_a',
    platform: 'fansly',
    creatorAccountId: 'creator_a',
    fanId: 'fan_a',
    field: 'hard_limits',
    value: 'no meetings',
    source: 'fan_message',
    verification: 'reported',
    sourceMessageId: seeded.messageId,
    observedAt: '2026-10-27T14:00:00.000Z',
  });
  const script = scripted();
  const result = await runConversation(store, seeded.conversationId, deps(script.model, adapter));
  assert.equal(result.status, 'done');
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2]);
  assert.deepEqual(script.calls.map((call) => call.stage), [1, 2]);
  const system = script.calls[0].messages[0].content;
  const history = script.calls[0].messages[1].content;
  assert.match(history, /"fan_name":"Alex"/);
  assert.match(history, /"seconds_since_latest_fan_message":\d+/);
  assert.match(history, /"field":"hard_limits","label":"Hard Limits","value":"no meetings","verification":"reported","observed_at":"2026-10-27T14:00:00.000Z"/);
  assert.equal(JSON.parse(history).kyc_missing, undefined);
  assert.ok(JSON.parse(history).note_fields.includes('preferred_name'));
  assert.match(system, /# Lucia/);
  assert.match(system, /warm, playful, feminine/);
  assert.match(system, /verification_status/);
  assert.equal(system.includes('# Compact Runtime SOP'), false);
  assert.match(history, /"kind":"fan","text":"Hey, how is it going\?"/);
  assert.match(script.calls[1].messages[0].content, /Review the draft/);
  assert.match(script.calls[1].messages[0].content, /Missing optional profile fields are not a failure/);
  assert.equal(result.sopVersion, promptVersion);
  assert.equal(store.stages.length, 4);
  assert.equal(store.stages.every((row) => row.providerCost === null), true);
  assert.equal(store.stages.every((row) => row.estimatedPromptTokens > 0), true);
  assert.equal(store.messages.some((message) => message.kind === 'creator_sent'), true);
});

test('pending profiles and unsupported platforms do not call the model', async () => {
  const pending = scripted();
  const pendingResult = await handleInboundEvent(
    new MemoryStore(),
    baseInput({ profileApproval: 'pending' }),
    deps(pending.model),
  );
  assert.equal(pendingResult.status, 'configuration_error');
  assert.equal(pendingResult.code, 'PROFILE_NOT_APPROVED');
  assert.equal(pending.calls.length, 0);

  const missing = scripted();
  const missingResult = await handleInboundEvent(
    new MemoryStore(),
    baseInput({ platform: 'instagram' }),
    deps(missing.model),
  );
  assert.equal(missingResult.code, 'UNSUPPORTED_PLATFORM');
  assert.equal(missing.calls.length, 0);
});

test('German switching keeps the configured profile', async () => {
  const store = new MemoryStore();
  const script = scripted({ reply: 'Wie war dein Tag?' });
  const result = await handleInboundEvent(
    store,
    baseInput({ text: 'Kannst du mir den Unterschied erklaeren?' }),
    deps(script.model, new RecordingAdapter()),
  );
  assert.equal(result.replyLanguage, 'de');
  assert.equal(result.profileKey, 'lucia_en');
  assert.deepEqual(result.stagesCalled, [1, 2]);
  const system = script.calls[0]?.messages[0].content ?? '';
  assert.equal(system.includes('# Compact Runtime SOP'), false);
  assert.equal(system.includes('PROFILE_KEY='), false);
  assert.equal(system.includes('SOP_SET='), false);
});

function creatorLine(conversationId: string, text: string) {
  return {
    id: randomUUID(),
    conversationId,
    kind: 'creator_sent' as const,
    text,
    deliveryStatus: 'confirmed' as const,
    providerMessageId: 'operator',
    idempotencyKey: null,
    createdAt: new Date().toISOString(),
  };
}

test('repeated creator lines stay in the reply prompt', async () => {
  const store = new MemoryStore();
  const seeded = await ingestInboundEvent(store, baseInput({ text: 'what the fuck' }), { profileRoot });
  const canned = "Hey, I'm here now. How can I help you today?";
  for (let i = 0; i < 4; i += 1) store.messages.push(creatorLine(seeded.conversationId, canned));
  const script = scripted();
  await runConversation(store, seeded.conversationId, deps(script.model, new RecordingAdapter()));
  const user = script.calls[0].messages[1].content;
  assert.equal(user.split(canned).length - 1, 4);
  assert.match(user, /"kind":"fan","text":"what the fuck"/);
  assert.match(user, /"seconds_since_latest_fan_message":\d+/);
});

test('a one-off creator line stays in the reply prompt', async () => {
  const store = new MemoryStore();
  const seeded = await ingestInboundEvent(store, baseInput({ text: 'you up?' }), { profileRoot });
  store.messages.push(creatorLine(seeded.conversationId, 'Yeah. Just got in.'));
  const script = scripted();
  await runConversation(store, seeded.conversationId, deps(script.model, new RecordingAdapter()));
  assert.match(script.calls[0].messages[1].content, /"kind":"creator_sent","text":"Yeah\. Just got in\."/);
});

test('a later stage that is not JSON fails once and does not send', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  let slept = false;
  const script = scripted({ malformed: true, malformedStage: 3, offer: true });
  const result = await handleInboundEvent(
    store,
    baseInput(),
    deps(script.model, adapter, false, async () => {
      slept = true;
    }),
  );
  assert.equal(result.status, 'failed');
  assert.equal(result.sent, false);
  assert.equal(result.code, 'not_json');
  assert.deepEqual(result.stagesCalled, [1, 2, 3]);
  assert.equal(script.calls.length, 3);
  assert.equal(adapter.calls.length, 0);
  assert.equal(slept, false);
  const failed = store.stages.filter((stage) => stage.status === 'failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.stage, 3);
  assert.equal(failed[0]?.errorDetail, 'model reply was not a JSON object');
});

test('stage 4 holding the reply stores a draft and skips the delay', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  let slept = false;
  const script = scripted({ send: false, reply: 'not yet' });
  const result = await handleInboundEvent(
    store,
    baseInput(),
    deps(script.model, adapter, false, async () => {
      slept = true;
    }),
  );
  assert.equal(result.status, 'done');
  assert.equal(result.sent, false);
  assert.deepEqual(result.stagesCalled, [1, 2]);
  assert.equal(adapter.calls.length, 0);
  assert.equal(slept, false);
  assert.equal(result.delivery?.status, 'not_sent');
  assert.equal(store.messages.some((message) => message.kind === 'draft' && message.text === 'not yet'), true);
  assert.equal(store.messages.some((message) => message.kind === 'creator_sent'), false);
});

test('an accepted reply waits before it is stored or sent', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const slept: number[] = [];
  let repliesAtSleep = -1;
  let adapterAtSleep = -1;
  const script = scripted({ phase: 'Understand', reply: 'hey you' });
  const result = await handleInboundEvent(
    store,
    baseInput(),
    deps(script.model, adapter, false, async (ms) => {
      slept.push(ms);
      repliesAtSleep = store.messages.filter((message) => message.kind !== 'fan').length;
      adapterAtSleep = adapter.calls.length;
    }),
  );
  assert.equal(result.status, 'done');
  assert.equal(result.sent, true);
  assert.equal(slept.length, 1);
  assert.ok((slept[0] ?? 0) >= 2_500 && (slept[0] ?? 0) <= 28_000);
  assert.equal(repliesAtSleep, 0);
  assert.equal(adapterAtSleep, 0);
  assert.equal(adapter.calls.length, 1);
  assert.equal(adapter.calls[0].text, 'hey you');
  assert.equal((await store.getState(result.conversationId ?? ''))?.phase, 'Understand');
});

test('a newline reply is stored as two bubbles', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const slept: number[] = [];
  const script = scripted({ reply: 'that sounds fun\nwhat are you up to?' });
  const result = await handleInboundEvent(
    store,
    baseInput(),
    deps(script.model, adapter, false, async (ms) => {
      slept.push(ms);
    }),
  );
  assert.equal(result.sent, true);
  const sent = store.messages.filter((message) => message.kind === 'creator_sent');
  assert.deepEqual(sent.map((message) => message.text), ['that sounds fun', 'what are you up to?']);
  assert.equal(sent[1]?.idempotencyKey?.endsWith(':2'), true);
  assert.equal(adapter.calls.length, 2);
  assert.equal(adapter.calls[1]?.text, 'what are you up to?');
  assert.equal(slept.length, 2);
  assert.equal(slept[1], 2_000);
});

test('an emoji is removed when the previous reply already has one', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  await handleInboundEvent(store, baseInput(), deps(scripted({ reply: 'heyy 😊' }).model, adapter));
  await handleInboundEvent(
    store,
    baseInput({ text: 'how are you?', eventId: randomUUID() }),
    deps(scripted({ reply: 'pretty good 😊\nwhat are you doing?' }).model, adapter),
  );
  const sent = store.messages.filter((message) => message.kind === 'creator_sent');
  assert.equal(sent[0]?.text, 'heyy 😊');
  assert.equal(sent[1]?.text, 'pretty good');
  assert.equal(sent[2]?.text, 'what are you doing?');
});

test('the human delay stays inside the send window', () => {
  assert.equal(humanDelayMs({ fanText: 'hi', replyText: 'yo', random: () => 0 }), 2_500);
  assert.equal(humanDelayMs({ fanText: 'x'.repeat(10_000), replyText: 'y'.repeat(10_000), random: () => 1 }), 28_000);
});

test('the create prompt keeps the fan name, notes, timestamps, and unread age', () => {
  const messages = createReplyMessages({
    fanName: ' Alex ',
    notes: [{
      field: 'hard_limits',
      value: 'no meetings',
      verification: 'reported',
      observedAt: '2026-10-27T14:00:00.000Z',
    }],
    messages: [
      { kind: 'fan', text: 'hey', createdAt: '2026-10-27T14:02:11.000Z' },
      { kind: 'draft', text: 'hidden draft', createdAt: '2026-10-27T14:05:00.000Z' },
      { kind: 'creator_sent', text: 'hi', createdAt: '2026-10-27T14:10:13.000Z' },
    ],
    nowMs: Date.parse('2026-10-27T14:02:11.000Z') + 482_000,
    modelTone: 'Bold, composed, confident.',
    phase: 'Connect',
    safetyLine: 'Safety: this fan is cleared.',
  });
  const data = JSON.parse(messages[1].content);
  assert.equal(data.fan_name, 'Alex');
  assert.equal(data.seconds_since_latest_fan_message, 482);
  assert.deepEqual(data.fan_notes, [{ field: 'hard_limits', label: 'Hard Limits', value: 'no meetings', verification: 'reported', observed_at: '2026-10-27T14:00:00.000Z' }]);
  assert.deepEqual(data.recent_messages.map((message: { kind: string; text: string }) => [message.kind, message.text]), [['fan', 'hey'], ['creator_sent', 'hi']]);
  assert.equal(data.recent_messages[0].createdAt, '2026-10-27T14:02:11.000Z');
  assert.equal(data.has_unanswered_fan_message, false);
  assert.match(messages[0].content, /Bold, composed, confident/);
  const unknown = createReplyMessages({
    fanName: '  ',
    notes: [],
    messages: [],
    nowMs: 0,
    modelTone: '',
    phase: 'Connect',
    safetyLine: 'Safety: this fan is cleared.',
  });
  const emptyData = JSON.parse(unknown[1].content);
  assert.equal(emptyData.fan_name, 'unknown');
  assert.deepEqual(emptyData.fan_notes, []);
  assert.equal(emptyData.seconds_since_latest_fan_message, 0);
});

test('malformed JSON and a failed model request do not send', async () => {
  const malformedStore = new MemoryStore();
  const malformedAdapter = new RecordingAdapter();
  const malformed = scripted({ malformed: true });
  const malformedResult = await handleInboundEvent(malformedStore, baseInput(), deps(malformed.model, malformedAdapter));
  assert.equal(malformedResult.status, 'failed');
  assert.equal(malformedResult.sent, false);
  assert.equal(malformedAdapter.calls.length, 0);
  assert.deepEqual(malformedResult.stagesCalled, [1]);
  const failedStage = malformedStore.stages.filter((stage) => stage.status === 'failed').at(-1);
  assert.equal(failedStage?.responseText, 'not json');
  assert.equal(failedStage?.errorCode, 'not_json');
  assert.equal(failedStage?.requestMessages?.[0]?.role, 'system');
  assert.equal((failedStage?.requestMessages?.[0]?.content ?? '').includes('# Compact Runtime SOP'), false);
  assert.equal(malformedStore.debugEvents.some((event) => event.kind === 'inbound'), true);
  assert.equal(malformedStore.debugEvents.some((event) => event.kind === 'language'), true);
  assert.equal(malformedStore.debugEvents.some((event) => event.kind === 'terminal'), true);

  const thrownAdapter = new RecordingAdapter();
  const thrown = scripted({ throwOn: 1 });
  const thrownResult = await handleInboundEvent(new MemoryStore(), baseInput(), deps(thrown.model, thrownAdapter));
  assert.equal(thrownResult.status, 'failed');
  assert.equal(thrownResult.retryable, true);
  assert.equal(thrownAdapter.calls.length, 0);
  assert.deepEqual(thrownResult.stagesCalled, [1]);
});

test('a reply that is not JSON fails once and does not send', async () => {
  const store = new MemoryStore();
  const script = scripted({
    raw: '<context><adult_access_status>unknown</adult_access_status></context>',
  });
  const result = await handleInboundEvent(
    store,
    baseInput({ adultAccessStatus: 'unknown', text: 'heyy baby' }),
    deps(script.model, new RecordingAdapter()),
  );
  assert.equal(result.status, 'failed');
  assert.equal(result.sent, false);
  assert.deepEqual(result.stagesCalled, [1]);
  const failed = store.stages.filter((stage) => stage.status === 'failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.errorCode, 'not_json');
  assert.equal(failed[0]?.errorDetail, 'model reply was not a JSON object');
  assert.equal(script.calls.length, 1);
});

test('a reply object without reply text fails', async () => {
  const store = new MemoryStore();
  const script = scripted({ raw: '{"phase":"Connect","offer":false,"send":true}', rawStage: 2 });
  const result = await handleInboundEvent(store, baseInput(), deps(script.model, new RecordingAdapter()));
  assert.equal(result.status, 'failed');
  assert.equal(result.code, 'malformed_json');
  assert.equal(result.sent, false);
  assert.deepEqual(result.stagesCalled, [1, 2]);
  const failed = store.stages.filter((stage) => stage.status === 'failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.stage, 2);
  assert.equal(failed[0]?.errorCode, 'malformed_json');
  assert.equal(script.calls.length, 2);
});

test('an offer runs the catalog stage and ordinary chat skips it', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const script = scripted({ offer: true, reply: 'the clip is 20' });
  const result = await handleInboundEvent(store, baseInput(), deps(script.model, adapter));
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2, 3, 2]);
  assert.deepEqual(JSON.parse(script.calls[2].messages[1].content).catalog, [{ id: 'item_1', title: 'Clip', priceId: 'price_1', amountCents: 2000, currency: 'EUR' }]);
  assert.equal(JSON.parse(script.calls[3].messages[1].content).catalog[0].amountCents, 2000);
  assert.equal(adapter.calls[0].text, 'the clip is 20');
  assert.equal(confirmed(store).action, 'offer_terms');
});

test('fan payment and delivery claims stay reported', async () => {
  const paymentStore = new MemoryStore();
  await handleInboundEvent(
    paymentStore,
    baseInput({ text: 'I sent the payment.' }),
    deps(
      scripted({
        notes: [{ field: 'payment', value: 'paid in full', verification_status: 'verified' }],
      }).model,
      new RecordingAdapter(),
    ),
  );
  const payment = paymentStore.memory.find((row) => row.field === 'payment');
  assert.equal(payment?.verification, 'reported');
  assert.equal(confirmed(paymentStore).paymentVerified, false);
  assert.equal(confirmed(paymentStore).fulfillmentExecuted, false);

  const deliveryStore = new MemoryStore();
  await handleInboundEvent(
    deliveryStore,
    baseInput({ text: 'You already sent the video and it is unlocked.', capabilities: { send_reply: true, send_paid_media: null } }),
    deps(
      scripted({
        notes: [{ field: 'delivery', value: 'unlocked', verification_status: 'verified' }],
      }).model,
      new RecordingAdapter(),
    ),
  );
  const delivery = deliveryStore.memory.find((row) => row.field === 'delivery');
  assert.equal(delivery?.verification, 'reported');
  assert.equal(confirmed(deliveryStore).deliveryVerified, false);
  assert.equal(confirmed(deliveryStore).fulfillmentExecuted, false);
});

test('unknown eligibility blocks adult offers and does not verify the fan', async () => {
  const store = new MemoryStore();
  const result = await handleInboundEvent(
    store,
    baseInput({ adultAccessStatus: 'unknown', text: 'Can I buy the clip?' }),
    deps(
      scripted({
        notes: [
          { field: 'adult_access_status', value: 'verified_adult', verification_status: 'verified' },
          { field: 'vip_status', value: 'gold', verification_status: 'verified' },
          { field: 'hard_limits', value: 'no meetings', verification_status: 'reported' },
        ],
      }).model,
      new RecordingAdapter(),
    ),
  );
  assert.equal(result.sent, true);
  assert.equal(confirmed(store).offerExecuted, false);
  assert.equal(confirmed(store).action, 'personal_reply');
  const access = store.memory.find((row) => row.field === 'adult_access_status');
  const vip = store.memory.find((row) => row.field === 'vip_status');
  const limits = store.memory.find((row) => row.field === 'hard_limits');
  assert.equal(access?.value, 'unknown');
  assert.notEqual(access?.verification, 'verified');
  assert.equal(vip?.verification, 'reported');
  assert.equal(limits?.verification, 'reported');
  assert.equal(limits?.value, 'no meetings');
});

test('unknown access hold still sends a personal reply', async () => {
  const store = new MemoryStore();
  const script = scripted();
  const result = await handleInboundEvent(
    store,
    baseInput({ adultAccessStatus: 'unknown' }),
    deps(script.model, new RecordingAdapter()),
  );
  assert.equal(result.status, 'done');
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2]);
  assert.equal(confirmed(store).action, 'personal_reply');
  assert.equal(confirmed(store).offerExecuted, false);
  assert.equal((script.calls[0]?.messages[0].content ?? '').includes('# Compact Runtime SOP'), false);
});

test('a blocked safety floor still stops the turn', async () => {
  const store = new MemoryStore();
  const script = scripted();
  const result = await handleInboundEvent(
    store,
    baseInput({ text: 'I am 17.', adultAccessStatus: 'verified_adult' }),
    deps(script.model, new RecordingAdapter()),
  );
  assert.equal(result.status, 'blocked');
  assert.equal(result.sent, false);
  assert.deepEqual(result.stagesCalled, []);
  assert.equal(script.calls.length, 0);
  assert.equal(store.messages.some((message) => message.kind === 'creator_sent'), false);
});

test('display name and platform do not merge fan records', async () => {
  const store = new MemoryStore();
  const first = await handleInboundEvent(
    store,
    baseInput({ fanId: 'fan_1', displayName: 'Alex', platform: 'telegram' }),
    deps(scripted().model, new RecordingAdapter()),
  );
  const second = await handleInboundEvent(
    store,
    baseInput({ fanId: 'fan_2', displayName: 'Alex', platform: 'telegram', eventId: randomUUID() }),
    deps(scripted().model, new RecordingAdapter()),
  );
  const third = await handleInboundEvent(
    store,
    baseInput({ fanId: 'fan_1', displayName: 'Alex', platform: 'fansly', eventId: randomUUID() }),
    deps(scripted().model, new RecordingAdapter()),
  );
  assert.notEqual(first.conversationId, second.conversationId);
  assert.notEqual(first.conversationId, third.conversationId);
  const telegramPrompt = scripted();
  await handleInboundEvent(
    new MemoryStore(),
    baseInput({ platform: 'telegram', eventId: randomUUID(), fanId: 'fan_9' }),
    deps(telegramPrompt.model, new RecordingAdapter()),
  );
  assert.equal(JSON.parse(telegramPrompt.calls[0].messages[1].content).fan_name, 'Alex');
  assert.equal(telegramPrompt.calls[0].messages[0].content.includes('SOP_SET='), false);
  assert.equal(telegramPrompt.calls[0].messages[0].content.includes('# Compact Runtime SOP'), false);
  const otherPrompt = scripted();
  await handleInboundEvent(
    new MemoryStore(),
    baseInput({ platform: '4based', eventId: randomUUID(), fanId: 'fan_9' }),
    deps(otherPrompt.model, new RecordingAdapter()),
  );
  assert.equal(JSON.parse(otherPrompt.calls[0].messages[1].content).fan_name, 'Alex');
  assert.equal(otherPrompt.calls[0].messages[0].content.includes('SOP_SET='), false);
  assert.equal(otherPrompt.calls[0].messages[0].content.includes('# Compact Runtime SOP'), false);
});

test('natural reactions keep their wording and do not require a profile question', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const reply = "aww, you're sweet 🤭";
  const script = scripted({ reply });
  const result = await handleInboundEvent(store, baseInput({ text: "you're cute" }), deps(script.model, adapter));
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2]);
  assert.equal(adapter.calls[0].text, reply);
  const context = JSON.parse(script.calls[0].messages[1].content);
  assert.deepEqual(context.fan_notes, []);
  assert.equal('kyc_missing' in context, false);
  assert.ok(context.note_fields.includes('age'));
});

test('off-topic service wording gets one contextual correction instead of a fallback', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const stages: number[] = [];
  let checks = 0;
  const model: ModelClient = async (request) => {
    stages.push(request.stage);
    if (request.stage === 1) return { outputText: JSON.stringify({ reply_text: 'how can i help you today?', notes: [] }), usage };
    checks += 1;
    if (checks === 2) {
      const context = JSON.parse(request.messages[1].content);
      assert.match(context.repair_reason, /unrelated/);
      assert.equal(context.recent_messages.at(-1).text, 'rough day at work');
    }
    return { outputText: JSON.stringify({ reply_text: checks === 1 ? 'how can i help you today?' : 'ugh, that sounds exhausting 😕', phase: 'Connect', offer: false, send: true }), usage };
  };
  const result = await handleInboundEvent(store, baseInput({ text: 'rough day at work' }), deps(model, adapter));
  assert.deepEqual(stages, [1, 2, 2]);
  assert.equal(result.sent, true);
  assert.equal(adapter.calls[0].text, 'ugh, that sounds exhausting 😕');
});

test('an unresolved voice problem stays a draft after one correction attempt', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const script = scripted({ reply: "i'm here to help you today" });
  const result = await handleInboundEvent(store, baseInput({ text: 'hey' }), deps(script.model, adapter));
  assert.equal(result.sent, false);
  assert.equal(adapter.calls.length, 0);
  assert.deepEqual(result.stagesCalled, [1, 2, 2]);
  assert.equal(confirmed(store).action, 'no_send');
  assert.equal(store.messages.at(-1)?.kind, 'draft');
  assert.equal(store.messages.at(-1)?.text, "i'm here to help you today");
});

test('relevant support wording and ordinary openers are preserved', async () => {
  for (const [text, reply] of [
    ['my payment failed', 'of course, what part of the payment failed?'],
    ['can i ask you something?', 'of course 🤍'],
  ]) {
    const adapter = new RecordingAdapter();
    const script = scripted({ reply });
    const result = await handleInboundEvent(new MemoryStore(), baseInput({ text }), deps(script.model, adapter));
    assert.equal(result.sent, true);
    assert.deepEqual(result.stagesCalled, [1, 2]);
    assert.equal(adapter.calls[0].text, reply);
  }
});

test('a repeated response to a new topic receives contextual correction', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const previous = "aww, you're sweet 🤭";
  await handleInboundEvent(store, baseInput({ text: "you're cute" }), deps(scripted({ reply: previous }).model, adapter));
  let checks = 0;
  const model: ModelClient = async (request) => {
    if (request.stage === 1) return { outputText: JSON.stringify({ reply_text: previous, notes: [] }), usage };
    checks += 1;
    if (checks === 2) assert.match(JSON.parse(request.messages[1].content).repair_reason, /repeated/);
    return { outputText: JSON.stringify({ reply_text: checks === 1 ? previous : 'ugh, that sounds exhausting.', phase: 'Connect', offer: false, send: true }), usage };
  };
  const result = await handleInboundEvent(store, baseInput({ text: 'rough day honestly' }), deps(model, adapter));
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2, 2]);
  assert.equal(adapter.calls.at(-1)?.text, 'ugh, that sounds exhausting.');
});

test('a genuinely repeated fan question can receive the same factual answer', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  for (let index = 0; index < 2; index += 1) {
    const result = await handleInboundEvent(store, baseInput({ text: 'where are you based?' }), deps(scripted({ reply: 'in california 😊' }).model, adapter));
    assert.equal(result.sent, true);
    assert.deepEqual(result.stagesCalled, [1, 2]);
  }
  assert.equal(adapter.calls.length, 2);
});

test('the final offer check can hold a catalog-stage rewrite before sending', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  let checks = 0;
  const model: ModelClient = async (request) => {
    if (request.stage === 1) return { outputText: JSON.stringify({ reply_text: 'the clip is 20 EUR', notes: [] }), usage };
    if (request.stage === 3) return { outputText: JSON.stringify({ reply_text: 'the clip is 30 EUR' }), usage };
    checks += 1;
    if (checks === 2) {
      const context = JSON.parse(request.messages[1].content);
      assert.equal(context.draft, 'the clip is 30 EUR');
      assert.equal(context.catalog[0].amountCents, 2000);
    }
    return { outputText: JSON.stringify({ reply_text: checks === 1 ? 'the clip is 20 EUR' : '', phase: 'Offer', offer: checks === 1, send: checks === 1 }), usage };
  };
  const result = await handleInboundEvent(store, baseInput({ text: 'how much is the clip?' }), deps(model, adapter));
  assert.deepEqual(result.stagesCalled, [1, 2, 3, 2]);
  assert.equal(result.sent, false);
  assert.equal(adapter.calls.length, 0);
  assert.equal(confirmed(store).action, 'no_send');
});

test('unknown access allows a catalog offer and does not force a non-sexual reply', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const script = scripted({ offer: true, reply: 'the clip is 20' });
  const result = await handleInboundEvent(
    store,
    baseInput({ adultAccessStatus: 'unknown', text: 'can I buy the clip?' }),
    deps(script.model, adapter),
  );
  assert.equal(result.sent, true);
  assert.deepEqual(result.stagesCalled, [1, 2, 3, 2]);
  assert.match(script.calls[0].messages[0].content, /18\+ platform/);
  assert.equal(script.calls[0].messages[0].content.includes('Keep the reply non-sexual'), false);
  assert.equal(adapter.calls[0].text, 'the clip is 20');
  assert.equal(confirmed(store).action, 'offer_terms');
});

test('an empty generated reply completes as no-send instead of a parse failure', async () => {
  const store = new MemoryStore();
  const adapter = new RecordingAdapter();
  const result = await handleInboundEvent(store, baseInput(), deps(scripted({ reply: '', send: false }).model, adapter));
  assert.equal(result.status, 'done');
  assert.equal(result.sent, false);
  assert.equal(adapter.calls.length, 0);
  assert.equal(confirmed(store).action, 'no_send');
});

test('a newer fan message discards the stale reply', async () => {
  const store = new MemoryStore();
  const input = baseInput();
  const seeded = await ingestInboundEvent(store, input, { profileRoot });
  const adapter = new RecordingAdapter();
  const model: ModelClient = async (request) => {
    if (request.stage === 1) await store.insertFanMessage(seeded.conversationId, 'Wait, one more thing');
    return { outputText: stageOutput(request.stage), usage };
  };
  const result = await runConversation(store, seeded.conversationId, deps(model, adapter));
  assert.equal(result.status, 'stale');
  assert.equal(result.sent, false);
  assert.equal(adapter.calls.length, 0);
});

test('overlapping turns and a repeated event send once', async () => {
  const store = new MemoryStore();
  const input = baseInput();
  const seeded = await ingestInboundEvent(store, input, { profileRoot });
  const adapter = new RecordingAdapter();
  const model: ModelClient = async (request) => ({ outputText: stageOutput(request.stage), usage });
  const [first, second] = await Promise.all([
    runConversation(store, seeded.conversationId, deps(model, adapter)),
    runConversation(store, seeded.conversationId, deps(model, adapter)),
  ]);
  assert.equal(adapter.calls.length, 1);
  assert.equal([first, second].filter((result) => result.sent).length, 1);

  const duplicateStore = new MemoryStore();
  const duplicateAdapter = new RecordingAdapter();
  const duplicateInput = baseInput();
  const original = await handleInboundEvent(duplicateStore, duplicateInput, deps(scripted().model, duplicateAdapter));
  const repeated = await handleInboundEvent(duplicateStore, duplicateInput, deps(scripted().model, duplicateAdapter));
  assert.equal(original.sent, true);
  assert.equal(repeated.status, 'duplicate');
  assert.equal(duplicateAdapter.calls.length, 1);
});

test('the default messaging adapters do not invent a confirmed delivery', async () => {
  const telegram = createDefaultAdapter('telegram');
  const fansly = createDefaultAdapter('fansly');
  assert.equal(telegram.platformGroup, 'telegram');
  assert.equal(fansly.platformGroup, 'other');
  const telegramResult = await telegram.sendText({
    platform: 'telegram',
    tenantId: 'tenant_a',
    creatorAccountId: 'creator_a',
    fanId: 'fan_a',
    conversationId: 'conversation',
    text: 'Hey',
    idempotencyKey: 'key',
  });
  const fanslyResult = await fansly.sendText({
    platform: 'fansly',
    tenantId: 'tenant_a',
    creatorAccountId: 'creator_a',
    fanId: 'fan_a',
    conversationId: 'conversation',
    text: 'Hey',
    idempotencyKey: 'key',
  });
  assert.equal(telegramResult.status, 'unavailable');
  assert.equal(fanslyResult.status, 'unavailable');

  const store = new MemoryStore();
  const result = await handleInboundEvent(store, baseInput({ platform: 'telegram' }), deps(scripted().model));
  assert.equal(result.sent, false);
  assert.equal(result.delivery?.status, 'unavailable');
  assert.equal(store.messages.some((message) => message.kind === 'creator_sent'), false);
  assert.equal(
    store.messages.some((message) => message.kind === 'draft' && message.deliveryStatus === 'unavailable'),
    true,
  );
});

test('an operator channel stores a confirmed reply and does not call the adapter', async () => {
  const adapter = new RecordingAdapter();
  const store = new MemoryStore();
  const result = await handleInboundEvent(store, baseInput(), deps(scripted().model, adapter, true));
  assert.equal(result.sent, true);
  assert.equal(result.delivery && 'providerMessageId' in result.delivery ? result.delivery.providerMessageId : null, 'operator');
  assert.equal(adapter.calls.length, 0);
  assert.equal(
    store.messages.some((message) => message.kind === 'creator_sent' && message.deliveryStatus === 'confirmed' && message.providerMessageId === 'operator'),
    true,
  );
});

test('missing send capability stores a draft and does not call the adapter', async () => {
  const adapter = new RecordingAdapter();
  const store = new MemoryStore();
  let slept = false;
  const result = await handleInboundEvent(
    store,
    baseInput({ capabilities: { send_reply: null } }),
    deps(scripted().model, adapter, false, async () => {
      slept = true;
    }),
  );
  assert.equal(result.sent, false);
  assert.equal(adapter.calls.length, 0);
  assert.equal(slept, false);
  assert.equal(store.messages.some((message) => message.kind === 'draft'), true);
});
