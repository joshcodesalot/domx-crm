export const FAN_NOTE_FIELDS = [
  'preferred_language',
  'preferred_name',
  'current_conversation_language',
  'current_chatting_phase',
  'fetishes_kinks',
  'experience_level',
  'hard_limits',
  'toys_owned',
  'vip_status',
  'ongoing_sessions',
  'progress_completed',
  'aftercare_needs',
  'last_session_notes',
  'adult_access_status',
  'safety_policy_status',
  'age',
  'location',
  'relationship_status',
  'next_action',
] as const;

export type FanNoteField = (typeof FAN_NOTE_FIELDS)[number];

export const VERIFICATION_STATUSES = [
  'reported',
  'verified',
  'inferred',
  'corrected',
  'unknown',
  'expired',
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const AUTHORITATIVE_FIELDS = new Set<string>([
  'adult_access_status',
  'vip_status',
  'safety_policy_status',
  'payment',
  'delivery',
  'ownership',
  'entitlement',
]);

const FIELD_SET = new Set<string>(FAN_NOTE_FIELDS);

export function isFanNoteField(value: string): value is FanNoteField {
  return FIELD_SET.has(value);
}

export function isVerificationStatus(value: string): value is VerificationStatus {
  return (VERIFICATION_STATUSES as readonly string[]).includes(value);
}

export function isAuthoritativeField(field: string): boolean {
  return AUTHORITATIVE_FIELDS.has(field);
}
