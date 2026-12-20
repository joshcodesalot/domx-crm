import { randomUUID } from 'node:crypto';
import type { AdultAccess } from '../workflow/safety.js';
import type {
  AccountConfig,
  ActionRecord,
  ChatterStore,
  ClaimInput,
  ConversationState,
  FinalizeInput,
  IngestEvent,
  MemoryDraft,
  MemoryRecord,
  DebugEvent,
  StageRun,
  StoredAction,
  StoredDebugEvent,
  StoredMessage,
  StoredStage,
} from './types.js';

type Convo = ConversationState;

function scopeKey(account: { tenantId: string; platform: string; creatorAccountId: string }, fanId: string): string {
  return `${account.tenantId}\0${account.platform}\0${account.creatorAccountId}\0${fanId}`;
}

export class MemoryStore implements ChatterStore {
  readonly messages: StoredMessage[] = [];
  readonly memory: MemoryRecord[] = [];
  readonly actions: Array<ActionRecord & { id: string; createdAt: string }> = [];
  readonly stages: StoredStage[] = [];
  readonly debugEvents: StoredDebugEvent[] = [];
  private readonly conversations = new Map<string, Convo>();
  private readonly byScope = new Map<string, string>();
  private readonly events = new Map<string, { conversationId: string; messageId: string }>();
  private readonly locks = new Map<string, Promise<void>>();
  private clock = 0;

  private stamp(): string {
    this.clock += 1;
    return new Date(Date.UTC(2026, 0, 1, 0, 0, this.clock)).toISOString();
  }

  private async locked<T>(id: string, fn: () => Promise<T> | T): Promise<T> {
    const previous = this.locks.get(id) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(id, previous.then(() => gate));
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async ingest(event: IngestEvent): Promise<{ duplicate: boolean; conversationId: string; messageId: string }> {
    const existing = this.events.get(event.eventId);
    if (existing) return { duplicate: true, ...existing };
    const key = scopeKey(event.account, event.fanId);
    let conversation = this.conversations.get(this.byScope.get(key) ?? '');
    if (!conversation) {
      conversation = {
        id: randomUUID(),
        version: 0,
        tenantId: event.account.tenantId,
        platform: event.account.platform,
        creatorAccountId: event.account.creatorAccountId,
        fanId: event.fanId,
        displayName: event.displayName,
        phase: 'Connect',
        latestFanMessageId: null,
        account: event.account,
        proposedDraft: event.proposedDraft,
      };
      this.conversations.set(conversation.id, conversation);
      this.byScope.set(key, conversation.id);
    } else {
      conversation.account = event.account;
      conversation.displayName = event.displayName ?? conversation.displayName;
      conversation.proposedDraft = event.proposedDraft;
    }
    const message = this.appendFan(conversation, event.text);
    this.events.set(event.eventId, { conversationId: conversation.id, messageId: message.id });
    return { duplicate: false, conversationId: conversation.id, messageId: message.id };
  }

  private appendFan(conversation: Convo, text: string): StoredMessage {
    const message: StoredMessage = {
      id: randomUUID(),
      conversationId: conversation.id,
      kind: 'fan',
      text,
      deliveryStatus: 'received',
      providerMessageId: null,
      idempotencyKey: null,
      createdAt: this.stamp(),
    };
    this.messages.push(message);
    conversation.latestFanMessageId = message.id;
    conversation.version += 1;
    return message;
  }

  async getState(conversationId: string): Promise<ConversationState | null> {
    const conversation = this.conversations.get(conversationId);
    return conversation ? { ...conversation, account: { ...conversation.account } } : null;
  }

  async listMessages(conversationId: string): Promise<StoredMessage[]> {
    return this.messages.filter((message) => message.conversationId === conversationId);
  }

  async listMemory(conversationId: string): Promise<MemoryRecord[]> {
    const conversation = this.conversations.get(conversationId);
    if (!conversation) return [];
    return this.memory.filter(
      (row) =>
        row.tenantId === conversation.tenantId &&
        row.platform === conversation.platform &&
        row.creatorAccountId === conversation.creatorAccountId &&
        row.fanId === conversation.fanId,
    );
  }

  async insertFanMessage(conversationId: string, text: string): Promise<StoredMessage> {
    return this.locked(conversationId, () => {
      const conversation = this.conversations.get(conversationId);
      if (!conversation) throw new Error('Conversation not found');
      return this.appendFan(conversation, text);
    });
  }

  async hasAction(conversationId: string, sourceMessageId: string): Promise<boolean> {
    return this.actions.some(
      (action) => action.conversationId === conversationId && action.sourceMessageId === sourceMessageId,
    );
  }

  async recheckAndClaim(input: ClaimInput): Promise<'stale' | 'owned' | 'duplicate'> {
    return this.locked(input.conversationId, () => {
      const conversation = this.conversations.get(input.conversationId);
      if (!conversation) return 'stale';
      if (conversation.latestFanMessageId !== input.sourceMessageId || conversation.version !== input.expectedVersion) {
        return 'stale';
      }
      if (this.actions.some((action) => action.idempotencyKey === input.idempotencyKey)) return 'duplicate';
      this.actions.push({
        id: randomUUID(),
        createdAt: this.stamp(),
        conversationId: input.conversationId,
        sourceMessageId: input.sourceMessageId,
        idempotencyKey: input.idempotencyKey,
        status: 'attempted',
        proposed: input.proposed,
        attempted: null,
        confirmed: null,
      });
      return 'owned';
    });
  }

  async finalize(input: FinalizeInput): Promise<void> {
    const conversation = this.conversations.get(input.conversationId);
    if (!conversation) return;
    const action = this.actions.find((row) => row.idempotencyKey === input.idempotencyKey);
    if (action) {
      action.status = input.status;
      action.attempted = input.attempted;
      action.confirmed = input.confirmed;
    }
    const bubbles = input.bubbles?.length
      ? input.bubbles
      : [{
          text: input.replyText,
          idempotencyKey: input.idempotencyKey,
          deliveryStatus: input.deliveryStatus,
          providerMessageId: input.providerMessageId,
          kind: input.kind,
        }];
    const firstAt = Date.parse(this.stamp());
    if (bubbles.length > 1) this.clock += 2;
    for (let index = 0; index < bubbles.length; index += 1) {
      const bubble = bubbles[index];
      this.messages.push({
        id: randomUUID(),
        conversationId: input.conversationId,
        kind: bubble.kind,
        text: bubble.text,
        deliveryStatus: bubble.deliveryStatus,
        providerMessageId: bubble.providerMessageId,
        idempotencyKey: bubble.idempotencyKey,
        createdAt: new Date(firstAt + index * 2_000).toISOString(),
      });
    }
    this.writeMemory(conversation, input.memory);
    conversation.phase = input.phase;
    conversation.account = {
      ...conversation.account,
      adultAccessStatus: input.adultAccessStatus,
      eligibilityConflict: input.eligibilityConflict,
    };
    conversation.version += 1;
  }

  async listStages(conversationId: string): Promise<StoredStage[]> {
    return this.stages.filter((stage) => stage.conversationId === conversationId);
  }

  async listActions(conversationId: string): Promise<StoredAction[]> {
    return this.actions
      .filter((action) => action.conversationId === conversationId)
      .map((action) => ({
        id: action.id,
        conversationId: action.conversationId,
        sourceMessageId: action.sourceMessageId,
        status: action.status,
        createdAt: action.createdAt,
      }));
  }

  async recordStage(run: StageRun): Promise<void> {
    this.stages.push({ ...run, id: randomUUID(), createdAt: this.stamp() });
  }

  async recordDebug(event: DebugEvent): Promise<void> {
    this.debugEvents.push({ ...event, id: randomUUID(), createdAt: this.stamp() });
  }

  async recordTerminal(input: {
    conversationId: string;
    sourceMessageId: string;
    idempotencyKey: string;
    status: string;
    proposed: unknown;
    adultAccessStatus?: AdultAccess;
    eligibilityConflict?: boolean;
    memory?: MemoryDraft[];
  }): Promise<void> {
    if (!this.actions.some((action) => action.idempotencyKey === input.idempotencyKey)) {
      this.actions.push({
        id: randomUUID(),
        createdAt: this.stamp(),
        conversationId: input.conversationId,
        sourceMessageId: input.sourceMessageId,
        idempotencyKey: input.idempotencyKey,
        status: input.status,
        proposed: input.proposed,
        attempted: null,
        confirmed: { sent: false },
      });
    }
    const conversation = this.conversations.get(input.conversationId);
    if (!conversation) return;
    if (input.memory) this.writeMemory(conversation, input.memory);
    if (input.adultAccessStatus) {
      conversation.account = {
        ...conversation.account,
        adultAccessStatus: input.adultAccessStatus,
        eligibilityConflict: input.eligibilityConflict ?? conversation.account.eligibilityConflict,
      };
    }
  }

  private writeMemory(conversation: Convo, drafts: MemoryDraft[]) {
    for (const draft of drafts) {
      const index = this.memory.findIndex(
        (row) =>
          row.tenantId === conversation.tenantId &&
          row.platform === conversation.platform &&
          row.creatorAccountId === conversation.creatorAccountId &&
          row.fanId === conversation.fanId &&
          row.field === draft.field,
      );
      const row: MemoryRecord = {
        tenantId: conversation.tenantId,
        platform: conversation.platform,
        creatorAccountId: conversation.creatorAccountId,
        fanId: conversation.fanId,
        field: draft.field,
        value: draft.value,
        source: draft.source,
        verification: draft.verification,
        sourceMessageId: draft.sourceMessageId,
        observedAt: this.stamp(),
      };
      if (index === -1) this.memory.push(row);
      else this.memory[index] = row;
    }
  }
}
