import { isVerificationStatus, type VerificationStatus } from '../memory/fields.js';

export const SOP_PHASES = [
  'Connect',
  'Understand',
  'Build interest',
  'Offer',
  'Resolve',
  'Fulfill',
  'Continue',
  'Reconnect',
  'Pause/Handoff',
] as const;

export type SopPhase = (typeof SOP_PHASES)[number];

export const NEXT_ACTIONS = [
  'personal_reply',
  'clarify',
  'handoff',
  'offer_terms',
  'request_fulfillment',
  'no_send',
] as const;

export type NextAction = (typeof NEXT_ACTIONS)[number];

export type MemoryProposal = {
  field: string;
  value: string;
  verification: VerificationStatus;
};

export type CheckedReply = {
  replyText: string;
  phase: SopPhase;
  offer: boolean;
  send: boolean;
};

export type OfferReply = { replyText: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function parseReply(value: unknown): { replyText: string; notes: MemoryProposal[] } | null {
  if (!isRecord(value) || typeof value.reply_text !== 'string') return null;
  const notes: MemoryProposal[] = [];
  if (value.notes !== undefined) {
    if (!Array.isArray(value.notes)) return null;
    for (const item of value.notes) {
      if (!isRecord(item)) continue;
      const field = typeof item.field === 'string' ? item.field.trim() : '';
      const fact = typeof item.value === 'string' ? item.value.trim() : '';
      if (!field || !fact) continue;
      const statusRaw = typeof item.verification_status === 'string' ? item.verification_status : 'reported';
      const verification = isVerificationStatus(statusRaw) ? statusRaw : 'unknown';
      notes.push({ field, value: fact, verification });
    }
  }
  return { replyText: value.reply_text.trim(), notes };
}

export function parseCheckedReply(value: unknown): CheckedReply | null {
  if (!isRecord(value) || typeof value.reply_text !== 'string') return null;
  if (typeof value.phase !== 'string' || !(SOP_PHASES as readonly string[]).includes(value.phase)) return null;
  if (typeof value.offer !== 'boolean' || typeof value.send !== 'boolean') return null;
  return {
    replyText: value.reply_text.trim(),
    phase: value.phase as SopPhase,
    offer: value.offer,
    send: value.send,
  };
}

export function parseOfferReply(value: unknown): OfferReply | null {
  if (!isRecord(value) || typeof value.reply_text !== 'string') return null;
  return { replyText: value.reply_text.trim() };
}
