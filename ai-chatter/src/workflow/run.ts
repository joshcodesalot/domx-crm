import { createDefaultAdapter, type MessagingAdapter, type SendResult } from '../adapters/messaging.js';
import { ConfigurationError, StageFailed } from '../errors.js';
import { activeModelName } from '../openrouter.js';
import { providerErrorDetail, redactText } from '../redact.js';
import { parseModelJson } from '../json.js';
import { isFanNoteField } from '../memory/fields.js';
import { assertProfileApproved, loadCreatorProfile, type LoadedProfile } from '../profiles/load.js';
import type { ChatterStore, MemoryDraft, MemoryRecord, OutboundBubble } from '../store/types.js';
import { parseAccount, requiredText, type HandleInput } from './account.js';
import { estimateTokens } from './budget.js';
import { BUBBLE_GAP_MS, delay, humanDelayMs } from './humanize.js';
import { selectReplyLanguage, type LanguageDecision, type ReplyLanguage } from './language.js';
import type { ModelClient, ModelUsage } from './model.js';
import { checkReplyMessages, createReplyMessages, offerMessages, promptVersion, safetyLine } from './prompts.js';
import { parseCheckedReply, parseOfferReply, parseReply, type MemoryProposal, type NextAction } from './schemas.js';
import { claimsDelivery, claimsPayment, resolveSafety, type SafetyDecision } from './safety.js';
import { cleanReplyWrappers } from './wrappers.js';
import { nudgeDecision } from './nudge.js';
import { limitEmoji, repeatedReply, replyKey, replyVoiceProblem, splitReplyBubbles } from './voice.js';

export type { ModelClient, ModelUsage } from './model.js';

export type RunDeps = {
  model: ModelClient;
  adapterFor?: (platform: string) => MessagingAdapter;
  operatorChannel?: boolean;
  /** Send one follow-up question because the fan has been quiet. */
  nudge?: boolean;
  profileRoot: string;
  contextLimit: number;
  maxOutputTokens: number;
  sleep?: (ms: number) => Promise<void>;
};

export type TurnResult = {
  status: 'configuration_error' | 'duplicate' | 'skip' | 'failed' | 'blocked' | 'stale' | 'done';
  code?: string;
  sent: boolean;
  retryable: boolean;
  needsReply: boolean;
  conversationId?: string;
  messageId?: string;
  sopVersion?: string;
  profileKey?: string;
  replyLanguage?: ReplyLanguage;
  stagesCalled: number[];
  delivery?: SendResult | { status: 'not_sent'; reason: string };
};

const EMPTY: Pick<TurnResult, 'sent' | 'retryable' | 'needsReply' | 'stagesCalled'> = {
  sent: false,
  retryable: false,
  needsReply: false,
  stagesCalled: [],
};

function configResult(error: ConfigurationError): TurnResult {
  return { status: 'configuration_error', code: error.code, ...EMPTY, stagesCalled: [] };
}

function memoryField(rows: MemoryRecord[], field: string): string | null {
  return rows.find((row) => row.field === field)?.value ?? null;
}

function sanitizeProposals(proposals: MemoryProposal[], sourceMessageId: string): MemoryDraft[] {
  const rows: MemoryDraft[] = [];
  for (const proposal of proposals) {
    if (!isFanNoteField(proposal.field)) continue;
    rows.push({
      field: proposal.field,
      value: proposal.value.slice(0, 500),
      source: 'model_proposal',
      verification: proposal.verification === 'verified' ? 'reported' : proposal.verification,
      sourceMessageId,
    });
  }
  return rows;
}

function applicationMemory(input: {
  safety: SafetyDecision;
  language: LanguageDecision;
  phase: string | null;
  text: string;
  sourceMessageId: string;
  trustedVip: { value: string; verification: string } | null;
  verifiedPayment: boolean;
  verifiedDelivery: boolean;
}): MemoryDraft[] {
  const rows: MemoryDraft[] = [
    {
      field: 'adult_access_status',
      value: input.safety.adultAccess,
      source: input.safety.underageClaim ? 'application_policy' : 'trusted_account',
      verification: input.safety.adultAccess === 'verified_adult' ? 'verified' : 'reported',
      sourceMessageId: input.sourceMessageId,
    },
    {
      field: 'current_conversation_language',
      value: input.language.currentConversationLanguage,
      source: 'application_language',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    },
  ];
  if (input.language.preferredLanguage) {
    rows.push({
      field: 'preferred_language',
      value: input.language.preferredLanguage,
      source: 'fan_message',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    });
  }
  if (input.phase) {
    rows.push({
      field: 'current_chatting_phase',
      value: input.phase,
      source: 'application_phase',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    });
  }
  if (claimsPayment(input.text) && !input.verifiedPayment) {
    rows.push({
      field: 'payment',
      value: 'fan reported a payment',
      source: 'fan_message',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    });
  }
  if (claimsDelivery(input.text) && !input.verifiedDelivery) {
    rows.push({
      field: 'delivery',
      value: 'fan reported delivery',
      source: 'fan_message',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    });
  }
  if (input.safety.underageClaim) {
    rows.push({
      field: 'age',
      value: 'under_18_claim',
      source: 'fan_message',
      verification: 'reported',
      sourceMessageId: input.sourceMessageId,
    });
  }
  if (input.trustedVip?.verification === 'verified') {
    rows.push({
      field: 'vip_status',
      value: input.trustedVip.value,
      source: 'trusted_account',
      verification: 'verified',
      sourceMessageId: null,
    });
  }
  return rows;
}

function mergeMemory(proposals: MemoryDraft[], application: MemoryDraft[]): MemoryDraft[] {
  const byField = new Map<string, MemoryDraft>();
  for (const row of proposals) byField.set(row.field, row);
  for (const row of application) byField.set(row.field, row);
  return [...byField.values()];
}

function scrub(detail: unknown): unknown {
  return JSON.parse(redactText(JSON.stringify(detail ?? {})));
}

function safeMessages(messages: Array<{ role: string; content: string }>): Array<{ role: string; content: string }> {
  return messages.map((message) => ({ role: message.role, content: redactText(message.content) }));
}

async function recordNote(
  store: ChatterStore,
  conversationId: string,
  sourceMessageId: string | null,
  kind: string,
  detail: unknown,
): Promise<void> {
  await store.recordDebug({ conversationId, sourceMessageId, kind, detail: scrub(detail) });
}

function classifyModelOutput<T>(raw: string, parse: (value: unknown) => T | null): { ok: T } | { code: 'not_json' | 'malformed_json' } {
  let value: unknown;
  try {
    value = parseModelJson(raw);
  } catch {
    return { code: 'not_json' };
  }
  const parsed = parse(value);
  if (!parsed) return { code: 'malformed_json' };
  return { ok: parsed };
}

export async function ingestInboundEvent(
  store: ChatterStore,
  input: HandleInput,
  deps: Pick<RunDeps, 'profileRoot'>,
): Promise<{ duplicate: boolean; conversationId: string; messageId: string }> {
  const text = requiredText(input.text);
  if (!input.eventId?.trim()) {
    throw new ConfigurationError('MISSING_EVENT_ID', 'Event id is missing');
  }
  const account = parseAccount({ ...input, text });
  assertProfileApproved(account.profileApproval);
  loadCreatorProfile(deps.profileRoot, account.profileKey);
  const ingested = await store.ingest({
    eventId: input.eventId.trim(),
    text,
    fanId: input.fanId.trim(),
    displayName: input.displayName?.trim() || null,
    proposedDraft: input.proposedDraft?.trim() || null,
    account,
  });
  if (!ingested.duplicate) {
    await recordNote(store, ingested.conversationId, ingested.messageId, 'inbound', {
      tenant_id: account.tenantId,
      platform: account.platform,
      creator_account_id: account.creatorAccountId,
      fan_id: input.fanId.trim(),
      profile_key: account.profileKey,
      profile_approval: account.profileApproval,
      text,
    });
  }
  return ingested;
}

export async function handleInboundEvent(store: ChatterStore, input: HandleInput, deps: RunDeps): Promise<TurnResult> {
  try {
    const ingested = await ingestInboundEvent(store, input, deps);
    if (ingested.duplicate) {
      return {
        status: 'duplicate',
        conversationId: ingested.conversationId,
        messageId: ingested.messageId,
        ...EMPTY,
      };
    }
    return runConversation(store, ingested.conversationId, deps);
  } catch (error) {
    if (error instanceof ConfigurationError) return configResult(error);
    throw error;
  }
}

export async function runConversation(store: ChatterStore, conversationId: string, deps: RunDeps): Promise<TurnResult> {
  const state = await store.getState(conversationId);
  if (!state || !state.latestFanMessageId) {
    return { status: 'skip', ...EMPTY };
  }
  const sourceMessageId = state.latestFanMessageId;
  const expectedVersion = state.version;
  if (!deps.nudge && await store.hasAction(conversationId, sourceMessageId)) {
    return { status: 'skip', conversationId, ...EMPTY };
  }
  if (deps.nudge) {
    const prior = await store.listMessages(conversationId);
    if (nudgeDecision(prior, Date.now()) !== 'send') {
      return { status: 'skip', conversationId, ...EMPTY };
    }
  }
  const idempotencyKey = deps.nudge
    ? `${conversationId}:${sourceMessageId}:nudge`
    : `${conversationId}:${sourceMessageId}`;
  const stagesCalled: number[] = [];
  const sopVersion = promptVersion;
  let profile: LoadedProfile;
  try {
    assertProfileApproved(state.account.profileApproval);
    profile = loadCreatorProfile(deps.profileRoot, state.account.profileKey);
  } catch (error) {
    if (error instanceof ConfigurationError) {
      await recordNote(store, conversationId, sourceMessageId, 'terminal', { status: 'configuration_error', code: error.code });
      await store.recordTerminal({
        conversationId,
        sourceMessageId,
        idempotencyKey,
        status: 'configuration_error',
        proposed: { code: error.code },
      });
      return { ...configResult(error), conversationId, messageId: sourceMessageId };
    }
    throw error;
  }

  const history = await store.listMessages(conversationId);
  const memory = await store.listMemory(conversationId);
  const latest = [...history].reverse().find((message) => message.id === sourceMessageId);
  if (!latest) return { status: 'skip', conversationId, ...EMPTY, stagesCalled };
  const language = selectReplyLanguage({
    latestMessage: latest.text,
    preferredLanguage: memoryField(memory, 'preferred_language'),
    currentConversationLanguage: memoryField(memory, 'current_conversation_language'),
  });
  const safety = resolveSafety({
    trustedAccess: state.account.adultAccessStatus,
    eligibilityConflict: state.account.eligibilityConflict,
    latestMessage: latest.text,
  });
  await recordNote(store, conversationId, sourceMessageId, 'language', {
    reply_language: language.replyLanguage,
    reason: language.reason,
    preferred_language: language.preferredLanguage,
    current_conversation_language: language.currentConversationLanguage,
  });
  await recordNote(store, conversationId, sourceMessageId, 'safety', {
    adult_access_status: safety.adultAccess,
    hold_adult_actions: safety.holdAdult,
    policy_floor: safety.policyFloor,
    underage_claim: safety.underageClaim,
    eligibility_conflict: state.account.eligibilityConflict,
  });
  const verifiedPayment = state.account.trusted.payments.some((row) => row.status === 'verified');
  const verifiedDelivery = state.account.trusted.deliveries.some((row) => row.status === 'verified');
  let phase = state.phase || 'Connect';
  const baseMemory = {
    safety,
    language,
    phase,
    text: latest.text,
    sourceMessageId,
    trustedVip: state.account.trusted.vip,
    verifiedPayment,
    verifiedDelivery,
  };
  const decision: {
    action: NextAction;
    reason: string | null;
    offerExecuted: boolean;
    fulfillmentExecuted: boolean;
    handoffCompleted: boolean;
    paymentVerified: boolean;
    deliveryVerified: boolean;
  } = {
    action: 'personal_reply',
    reason: safety.holdAdult ? 'adult_action_held' : null,
    offerExecuted: false,
    fulfillmentExecuted: false,
    handoffCompleted: false,
    paymentVerified: false,
    deliveryVerified: false,
  };

  const fail = async (error: StageFailed, retryable: boolean): Promise<TurnResult> => {
    if (!retryable) {
      await recordNote(store, conversationId, sourceMessageId, 'terminal', {
        status: 'failed',
        code: error.code,
        stage: error.stage,
      });
      await store.recordTerminal({
        conversationId,
        sourceMessageId,
        idempotencyKey,
        status: 'failed',
        proposed: { code: error.code, stage: error.stage },
        adultAccessStatus: safety.adultAccess,
        eligibilityConflict: state.account.eligibilityConflict || safety.underageClaim,
        memory: mergeMemory([], applicationMemory(baseMemory)),
      });
    }
    return {
      status: 'failed',
      code: error.code,
      sent: false,
      retryable,
      needsReply: false,
      conversationId,
      messageId: sourceMessageId,
      sopVersion,
      profileKey: profile.key,
      replyLanguage: language.replyLanguage,
      stagesCalled,
    };
  };

  if (safety.policyFloor === 'blocked') {
    await recordNote(store, conversationId, sourceMessageId, 'terminal', {
      status: 'blocked',
      reason: safety.underageClaim ? 'underage_claim' : 'policy_floor_blocked',
    });
    await store.recordTerminal({
      conversationId,
      sourceMessageId,
      idempotencyKey,
      status: 'blocked',
      proposed: { code: 'policy_floor_blocked' },
      adultAccessStatus: safety.adultAccess,
      eligibilityConflict: state.account.eligibilityConflict || safety.underageClaim,
      memory: applicationMemory(baseMemory),
    });
    return {
      status: 'blocked',
      sent: false,
      retryable: false,
      needsReply: false,
      conversationId,
      messageId: sourceMessageId,
      sopVersion,
      profileKey: profile.key,
      replyLanguage: language.replyLanguage,
      stagesCalled,
    };
  }

  try {
    const promptFields = {
      fanName: state.displayName,
      notes: memory,
      messages: history,
      nowMs: Date.now(),
      modelTone: profile.text,
      phase,
      safetyLine: safetyLine(safety.holdAdult),
      followup: deps.nudge === true,
    };
    const callStage = async <T>(
      stage: 1 | 2 | 3,
      messages: Array<{ role: 'system' | 'user'; content: string }>,
      parse: (value: unknown) => T | null,
    ): Promise<{ parsed: T; outputText: string }> => {
      stagesCalled.push(stage);
      const estimatedPromptTokens = estimateTokens(messages.map((message) => message.content).join('\n'));
      const started = Date.now();
      const recorded = {
        conversationId,
        sourceMessageId,
        stage,
        sopVersion,
        profileKey: profile.key,
        profileVersion: profile.version,
        estimatedPromptTokens,
        model: activeModelName(),
        requestMessages: safeMessages(messages),
      };
      await store.recordStage({
        ...recorded,
        latencyMs: 0,
        promptTokens: null,
        completionTokens: null,
        providerCost: null,
        status: 'running',
        errorCode: null,
        errorDetail: null,
        responseText: null,
      });
      let usage: ModelUsage | null = null;
      let outputText = '';
      try {
        const response = await deps.model({ stage, messages, maxTokens: deps.maxOutputTokens });
        usage = response.usage;
        outputText = response.outputText;
      } catch (error) {
        const detail = providerErrorDetail(error);
        await store.recordStage({
          ...recorded,
          latencyMs: Date.now() - started,
          promptTokens: null,
          completionTokens: null,
          providerCost: null,
          status: 'failed',
          errorCode: 'model_request_failed',
          errorDetail: detail,
          responseText: null,
        });
        throw new StageFailed(stage, 'model_request_failed', detail);
      }
      const classified = classifyModelOutput(outputText, parse);
      if (!('ok' in classified)) {
        const detail = classified.code === 'not_json'
          ? 'model reply was not a JSON object'
          : 'model reply did not match the stage object';
        await store.recordStage({
          ...recorded,
          latencyMs: Date.now() - started,
          promptTokens: usage?.prompt_tokens ?? null,
          completionTokens: usage?.completion_tokens ?? null,
          providerCost: usage?.cost ?? null,
          status: 'failed',
          errorCode: classified.code,
          errorDetail: detail,
          responseText: redactText(outputText),
        });
        throw new StageFailed(stage, classified.code, detail);
      }
      await store.recordStage({
        ...recorded,
        latencyMs: Date.now() - started,
        promptTokens: usage?.prompt_tokens ?? null,
        completionTokens: usage?.completion_tokens ?? null,
        providerCost: usage?.cost ?? null,
        status: 'ok',
        errorCode: null,
        errorDetail: null,
        responseText: redactText(outputText),
      });
      return { parsed: classified.ok, outputText };
    };

    const stage1 = await callStage(1, createReplyMessages(promptFields), parseReply);
    const stage2 = await callStage(
      2,
      checkReplyMessages({ ...promptFields, draft: stage1.parsed.replyText }),
      parseCheckedReply,
    );
    let checked = stage2.parsed;
    let replyText = cleanReplyWrappers(checked.replyText).slice(0, 4000);
    if (deps.nudge) checked = { ...checked, offer: false };
    let offerReviewed = false;
    if (checked.send && checked.offer && !safety.holdAdult) {
      const stage3 = await callStage(
        3,
        offerMessages({ ...promptFields, draft: replyText, catalog: state.account.catalog }),
        parseOfferReply,
      );
      replyText = cleanReplyWrappers(stage3.parsed.replyText).slice(0, 4000);
      offerReviewed = true;
    }
    const recentSent = history.filter((message) => message.kind === 'creator_sent').slice(-3).map((message) => message.text);
    const voiceContext = {
      latestFanText: latest.text,
      recentFanTexts: history.filter((message) => message.kind === 'fan').slice(-3).map((message) => message.text),
    };
    const previousFan = history.filter((message) => message.kind === 'fan' && message.id !== sourceMessageId).at(-1);
    const repeatedQuestion = previousFan && replyKey(previousFan.text) === replyKey(latest.text);
    const voiceProblem = (text: string) => replyVoiceProblem(text, voiceContext)
      ?? (!repeatedQuestion && repeatedReply(text, recentSent) ? 'repeated creator reply that needs contextual review' : null);
    const problem = checked.send
      ? voiceProblem(replyText) ?? (checked.offer && safety.holdAdult ? 'adult access is not cleared; remove the adult offer and respond within the safety rule' : null)
      : null;
    if (checked.send && (offerReviewed || problem)) {
      const finalReview = await callStage(2, checkReplyMessages({
        ...promptFields,
        phase: checked.phase,
        draft: replyText,
        repairReason: problem ?? undefined,
        catalog: state.account.catalog,
      }), parseCheckedReply);
      checked = finalReview.parsed;
      replyText = cleanReplyWrappers(checked.replyText).slice(0, 4000);
      const remainingProblem = checked.send ? voiceProblem(replyText) : null;
      await recordNote(store, conversationId, sourceMessageId, 'reply_review', {
        reason: problem ?? 'final offer review',
        outcome: remainingProblem ? 'held' : 'reviewed',
        remaining_problem: remainingProblem,
      });
      if (remainingProblem) checked = { ...checked, send: false, offer: false };
    }
    // A held turn cannot become an adult offer through a model flag.
    if (checked.offer && safety.holdAdult) checked = { ...checked, send: false, offer: false };
    const previousCreator = recentSent.at(-1);
    let parts = splitReplyBubbles(replyText);
    if (deps.nudge) parts = parts.slice(0, 1);
    parts = limitEmoji(parts, previousCreator);
    replyText = parts.join('\n');
    if (!replyText) checked = { ...checked, send: false };
    if (!checked.send) checked = { ...checked, offer: false };
    phase = checked.phase;
    decision.action = !checked.send ? 'no_send' : checked.offer ? 'offer_terms' : 'personal_reply';
    baseMemory.phase = phase;

    const accepted = checked.send && replyText.length > 0;
    const canSend = accepted && state.account.capabilities.send_reply === true;
    const claim = await store.recheckAndClaim({
      conversationId,
      sourceMessageId,
      expectedVersion,
      idempotencyKey,
      proposed: {
        permitted_action: decision.action,
        phase,
        offer_executed: false,
        fulfillment_executed: false,
      },
    });
    if (claim === 'stale') {
      return {
        status: 'stale',
        sent: false,
        retryable: false,
        needsReply: true,
        conversationId,
        messageId: sourceMessageId,
        sopVersion,
        profileKey: profile.key,
        replyLanguage: language.replyLanguage,
        stagesCalled,
      };
    }
    if (claim === 'duplicate') {
      return { status: 'skip', sent: false, retryable: false, needsReply: false, conversationId, stagesCalled, sopVersion, profileKey: profile.key };
    }

    let delivery: TurnResult['delivery'] = { status: 'not_sent', reason: 'reply was empty' };
    let deliveryStatus: 'confirmed' | 'uncertain' | 'unavailable' | 'not_sent' | 'rejected' = 'not_sent';
    let kind: 'creator_sent' | 'draft' = 'draft';
    const bubbles: OutboundBubble[] = [];
    if (!canSend) {
      delivery = {
        status: 'not_sent',
        reason: state.account.capabilities.send_reply !== true
          ? 'send_reply capability is not configured'
          : replyText.length === 0
            ? 'reply was empty'
            : 'stage 4 held the reply',
      };
      bubbles.push({
        text: replyText,
        idempotencyKey,
        deliveryStatus: 'not_sent',
        providerMessageId: null,
        kind: 'draft',
      });
    } else {
      const adapter = deps.operatorChannel ? null : (deps.adapterFor ?? createDefaultAdapter)(state.account.platform);
      await (deps.sleep ?? delay)(humanDelayMs({ fanText: latest.text, replyText }));
      for (let index = 0; index < parts.length; index += 1) {
        if (index > 0) await (deps.sleep ?? delay)(BUBBLE_GAP_MS);
        const bubbleKey = index === 0 ? idempotencyKey : `${idempotencyKey}:2`;
        let bubbleStatus: OutboundBubble['deliveryStatus'] = 'not_sent';
        let providerMessageId: string | null = null;
        let bubbleKind: OutboundBubble['kind'] = 'draft';
        if (deps.operatorChannel) {
          delivery = { status: 'confirmed', providerMessageId: 'operator' };
          bubbleStatus = 'confirmed';
          providerMessageId = 'operator';
          bubbleKind = 'creator_sent';
        } else {
          try {
            const result = await adapter!.sendText({
              platform: state.account.platform,
              tenantId: state.account.tenantId,
              creatorAccountId: state.account.creatorAccountId,
              fanId: state.fanId,
              conversationId,
              text: parts[index],
              idempotencyKey: bubbleKey,
            });
            delivery = result;
            bubbleStatus = result.status;
            if (result.status === 'confirmed') {
              providerMessageId = result.providerMessageId;
              bubbleKind = 'creator_sent';
            }
          } catch {
            delivery = { status: 'uncertain', reason: 'messaging adapter timed out or failed before acknowledgement' };
            bubbleStatus = 'uncertain';
          }
        }
        deliveryStatus = bubbleStatus;
        bubbles.push({
          text: parts[index],
          idempotencyKey: bubbleKey,
          deliveryStatus: bubbleStatus,
          providerMessageId,
          kind: bubbleKind,
        });
        if (bubbleStatus !== 'confirmed') break;
      }
      if (bubbles.every((bubble) => bubble.deliveryStatus === 'confirmed')) {
        deliveryStatus = 'confirmed';
        kind = 'creator_sent';
      }
    }

    const memoryRows = mergeMemory(sanitizeProposals(stage1.parsed.notes, sourceMessageId), applicationMemory(baseMemory));
    await recordNote(store, conversationId, sourceMessageId, 'terminal', {
      status: deliveryStatus,
      kind,
      delivery,
      permitted_action: decision.action,
    });
    await store.finalize({
      conversationId,
      sourceMessageId,
      idempotencyKey,
      phase,
      replyText,
      deliveryStatus,
      providerMessageId: bubbles.find((bubble) => bubble.providerMessageId)?.providerMessageId ?? null,
      kind,
      bubbles,
      attempted: { adapter_called: canSend && !deps.operatorChannel, permitted_action: decision.action },
      confirmed: {
        sent: deliveryStatus === 'confirmed',
        ...decision,
        delivery_status: deliveryStatus,
        handoff_completed: false,
      },
      status: deliveryStatus,
      memory: memoryRows,
      adultAccessStatus: safety.adultAccess,
      eligibilityConflict: state.account.eligibilityConflict || safety.underageClaim,
    });
    const after = await store.getState(conversationId);
    const needsReply = Boolean(after && after.latestFanMessageId && after.latestFanMessageId !== sourceMessageId);
    return {
      status: 'done',
      code: deliveryStatus,
      sent: deliveryStatus === 'confirmed',
      retryable: false,
      needsReply,
      conversationId,
      messageId: sourceMessageId,
      sopVersion,
      profileKey: profile.key,
      replyLanguage: language.replyLanguage,
      stagesCalled,
      delivery,
    };
  } catch (error) {
    if (error instanceof StageFailed) {
      console.error('ai-chatter stage failed', {
        stage: error.stage,
        code: error.code,
        error_detail: error.detail,
        profile_key: profile.key,
      });
      return fail(error, error.code === 'model_request_failed');
    }
    throw error;
  }
}
