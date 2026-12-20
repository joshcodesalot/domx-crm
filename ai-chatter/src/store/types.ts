import type { VerificationStatus } from '../memory/fields.js';
import type { AdultAccess } from '../workflow/safety.js';

export type CapabilityFlag = boolean | null;

export type Capabilities = {
  read_history: CapabilityFlag;
  read_orders: CapabilityFlag;
  verify_payment: CapabilityFlag;
  send_reply: CapabilityFlag;
  send_paid_media: CapabilityFlag;
  schedule_followup: CapabilityFlag;
  send_mass_message: CapabilityFlag;
  record_suppression: CapabilityFlag;
  cancel_queued_send: CapabilityFlag;
  receive_handoff_ack: CapabilityFlag;
};

export type CatalogItem = {
  id: string;
  priceId: string;
  title: string;
  amountCents: number;
  currency: string;
};

export type TrustedPayment = {
  id: string;
  status: 'verified' | 'reported';
  itemId: string | null;
};

export type TrustedRecords = {
  vip: { value: string; verification: VerificationStatus } | null;
  payments: TrustedPayment[];
  deliveries: TrustedPayment[];
  ownership: Array<{ itemId: string; status: 'verified' | 'reported' }>;
};

export type AccountConfig = {
  tenantId: string;
  platform: string;
  creatorAccountId: string;
  profileKey: string;
  profileApproval: string;
  profileVersion: string | null;
  capabilities: Capabilities;
  catalog: CatalogItem[];
  adultAccessStatus: AdultAccess;
  eligibilityConflict: boolean;
  trusted: TrustedRecords;
};

export type StoredMessage = {
  id: string;
  conversationId: string;
  kind: 'fan' | 'creator_sent' | 'draft';
  text: string;
  deliveryStatus: 'received' | 'draft' | 'attempted' | 'confirmed' | 'uncertain' | 'unavailable' | 'not_sent' | 'rejected';
  providerMessageId: string | null;
  idempotencyKey: string | null;
  createdAt: string;
};

export type MemoryRecord = {
  tenantId: string;
  platform: string;
  creatorAccountId: string;
  fanId: string;
  field: string;
  value: string;
  source: string;
  verification: VerificationStatus;
  sourceMessageId: string | null;
  observedAt: string;
};

export type MemoryDraft = {
  field: string;
  value: string;
  source: string;
  verification: VerificationStatus;
  sourceMessageId: string | null;
};

export type ConversationState = {
  id: string;
  version: number;
  tenantId: string;
  platform: string;
  creatorAccountId: string;
  fanId: string;
  displayName: string | null;
  phase: string;
  latestFanMessageId: string | null;
  account: AccountConfig;
  proposedDraft: string | null;
};

export type StageRun = {
  conversationId: string;
  sourceMessageId: string | null;
  stage: number;
  sopVersion: string;
  profileKey: string;
  profileVersion: string | null;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  providerCost: number | null;
  estimatedPromptTokens: number;
  status: 'running' | 'ok' | 'failed';
  errorCode: string | null;
  errorDetail: string | null;
  model: string | null;
  requestMessages: Array<{ role: string; content: string }> | null;
  responseText: string | null;
};

export type DebugEvent = {
  conversationId: string;
  sourceMessageId: string | null;
  kind: string;
  detail: unknown;
};

export type StoredDebugEvent = DebugEvent & {
  id: string;
  createdAt: string;
};

export type StoredStage = StageRun & {
  id: string;
  createdAt: string;
};

export type StoredAction = {
  id: string;
  conversationId: string;
  sourceMessageId: string;
  status: string;
  createdAt: string;
};

export type ActionRecord = {
  conversationId: string;
  sourceMessageId: string;
  idempotencyKey: string;
  status: string;
  proposed: unknown;
  attempted: unknown;
  confirmed: unknown;
};

export type IngestEvent = {
  eventId: string;
  text: string;
  fanId: string;
  displayName: string | null;
  proposedDraft: string | null;
  account: AccountConfig;
};

export type ClaimInput = {
  conversationId: string;
  sourceMessageId: string;
  expectedVersion: number;
  idempotencyKey: string;
  proposed: unknown;
};

export type OutboundBubble = {
  text: string;
  idempotencyKey: string;
  deliveryStatus: StoredMessage['deliveryStatus'];
  providerMessageId: string | null;
  kind: 'creator_sent' | 'draft';
};

export type FinalizeInput = {
  conversationId: string;
  sourceMessageId: string;
  idempotencyKey: string;
  phase: string;
  replyText: string;
  deliveryStatus: StoredMessage['deliveryStatus'];
  providerMessageId: string | null;
  kind: StoredMessage['kind'];
  bubbles?: OutboundBubble[];
  attempted: unknown;
  confirmed: unknown;
  status: string;
  memory: MemoryDraft[];
  adultAccessStatus: AdultAccess;
  eligibilityConflict: boolean;
};

export interface ChatterStore {
  ingest(event: IngestEvent): Promise<{ duplicate: boolean; conversationId: string; messageId: string }>;
  getState(conversationId: string): Promise<ConversationState | null>;
  listMessages(conversationId: string): Promise<StoredMessage[]>;
  listMemory(conversationId: string): Promise<MemoryRecord[]>;
  listStages(conversationId: string): Promise<StoredStage[]>;
  listActions(conversationId: string): Promise<StoredAction[]>;
  insertFanMessage(conversationId: string, text: string): Promise<StoredMessage>;
  hasAction(conversationId: string, sourceMessageId: string): Promise<boolean>;
  recheckAndClaim(input: ClaimInput): Promise<'stale' | 'owned' | 'duplicate'>;
  finalize(input: FinalizeInput): Promise<void>;
  recordStage(run: StageRun): Promise<void>;
  recordDebug(event: DebugEvent): Promise<void>;
  recordTerminal(input: {
    conversationId: string;
    sourceMessageId: string;
    idempotencyKey: string;
    status: string;
    proposed: unknown;
    adultAccessStatus?: AdultAccess;
    eligibilityConflict?: boolean;
    memory?: MemoryDraft[];
  }): Promise<void>;
}
