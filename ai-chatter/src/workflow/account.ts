import { ConfigurationError } from '../errors.js';
import { isVerificationStatus } from '../memory/fields.js';
import { isAdultAccess, type AdultAccess } from './safety.js';
import type { AccountConfig, Capabilities, CatalogItem, TrustedRecords } from '../store/types.js';

export type HandleInput = {
  eventId: string;
  text: string;
  tenantId: string;
  platform: string;
  creatorAccountId: string;
  fanId: string;
  displayName?: string | null;
  proposedDraft?: string | null;
  profileKey: string;
  profileApproval: string;
  profileVersion?: string | null;
  capabilities?: unknown;
  catalog?: unknown;
  adultAccessStatus?: string;
  eligibilityConflict?: boolean;
  trusted?: unknown;
};

const PLATFORMS = new Set(['telegram', 'maloum', '4based', 'fansly', 'onlyfans']);

const CAPABILITY_KEYS = [
  'read_history',
  'read_orders',
  'verify_payment',
  'send_reply',
  'send_paid_media',
  'schedule_followup',
  'send_mass_message',
  'record_suppression',
  'cancel_queued_send',
  'receive_handoff_ack',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function emptyCapabilities(): Capabilities {
  return {
    read_history: null,
    read_orders: null,
    verify_payment: null,
    send_reply: null,
    send_paid_media: null,
    schedule_followup: null,
    send_mass_message: null,
    record_suppression: null,
    cancel_queued_send: null,
    receive_handoff_ack: null,
  };
}

export function parseCapabilities(value: unknown): Capabilities {
  const capabilities = emptyCapabilities();
  if (value === undefined) return capabilities;
  if (!isRecord(value)) {
    throw new ConfigurationError('INVALID_CAPABILITIES', 'Capabilities must be an object');
  }
  for (const key of CAPABILITY_KEYS) {
    if (value[key] === undefined) continue;
    if (value[key] !== null && typeof value[key] !== 'boolean') {
      throw new ConfigurationError('INVALID_CAPABILITIES', `Capability ${key} must be true, false, or null`);
    }
    capabilities[key] = value[key] as boolean | null;
  }
  return capabilities;
}

export function parseCatalog(value: unknown): CatalogItem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ConfigurationError('INVALID_CATALOG', 'Catalog must be a list');
  }
  return value.map((item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.price_id !== 'string') {
      throw new ConfigurationError('INVALID_CATALOG', 'Catalog items need id and price_id');
    }
    if (typeof item.title !== 'string' || typeof item.amount_cents !== 'number' || typeof item.currency !== 'string') {
      throw new ConfigurationError('INVALID_CATALOG', 'Catalog items need title, amount_cents, and currency');
    }
    return {
      id: item.id,
      priceId: item.price_id,
      title: item.title,
      amountCents: item.amount_cents,
      currency: item.currency,
    };
  });
}

function parseTrusted(value: unknown): TrustedRecords {
  const empty: TrustedRecords = { vip: null, payments: [], deliveries: [], ownership: [] };
  if (value === undefined) return empty;
  if (!isRecord(value)) throw new ConfigurationError('INVALID_TRUSTED_RECORDS', 'Trusted records must be an object');
  if (value.vip !== undefined && value.vip !== null) {
    if (!isRecord(value.vip) || typeof value.vip.value !== 'string' || typeof value.vip.verification !== 'string') {
      throw new ConfigurationError('INVALID_TRUSTED_RECORDS', 'VIP record is invalid');
    }
    if (!isVerificationStatus(value.vip.verification)) {
      throw new ConfigurationError('INVALID_TRUSTED_RECORDS', 'VIP verification status is invalid');
    }
    empty.vip = { value: value.vip.value, verification: value.vip.verification };
  }
  empty.payments = parseTrustedList(value.payments, 'payments');
  empty.deliveries = parseTrustedList(value.deliveries, 'deliveries');
  if (value.ownership !== undefined) {
    if (!Array.isArray(value.ownership)) {
      throw new ConfigurationError('INVALID_TRUSTED_RECORDS', 'Ownership records must be a list');
    }
    empty.ownership = value.ownership.map((row) => {
      if (!isRecord(row) || typeof row.item_id !== 'string' || (row.status !== 'verified' && row.status !== 'reported')) {
        throw new ConfigurationError('INVALID_TRUSTED_RECORDS', 'Ownership record is invalid');
      }
      return { itemId: row.item_id, status: row.status };
    });
  }
  return empty;
}

function parseTrustedList(value: unknown, label: string): TrustedRecords['payments'] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ConfigurationError('INVALID_TRUSTED_RECORDS', `${label} must be a list`);
  }
  return value.map((row) => {
    if (!isRecord(row) || typeof row.id !== 'string' || (row.status !== 'verified' && row.status !== 'reported')) {
      throw new ConfigurationError('INVALID_TRUSTED_RECORDS', `${label} record is invalid`);
    }
    return {
      id: row.id,
      status: row.status,
      itemId: typeof row.item_id === 'string' ? row.item_id : null,
    };
  });
}

export function parseAccount(input: HandleInput): AccountConfig {
  const tenantId = input.tenantId?.trim() ?? '';
  const creatorAccountId = input.creatorAccountId?.trim() ?? '';
  const fanId = input.fanId?.trim() ?? '';
  const platform = input.platform?.trim().toLowerCase() ?? '';
  if (!tenantId) throw new ConfigurationError('MISSING_TENANT', 'Tenant is missing from account configuration');
  if (!creatorAccountId) {
    throw new ConfigurationError('MISSING_CREATOR_ACCOUNT', 'Creator account is missing from account configuration');
  }
  if (!fanId) throw new ConfigurationError('MISSING_FAN', 'Fan identifier is missing from account configuration');
  if (!platform) throw new ConfigurationError('MISSING_PLATFORM', 'Platform is missing from account configuration');
  if (!PLATFORMS.has(platform)) {
    throw new ConfigurationError('UNSUPPORTED_PLATFORM', 'Platform is not a supported route');
  }
  let adultAccessStatus: AdultAccess = 'unknown';
  if (input.adultAccessStatus !== undefined) {
    if (!isAdultAccess(input.adultAccessStatus)) {
      throw new ConfigurationError('INVALID_ADULT_ACCESS', 'Adult access status is not a supported value');
    }
    adultAccessStatus = input.adultAccessStatus;
  }
  if (input.eligibilityConflict !== undefined && typeof input.eligibilityConflict !== 'boolean') {
    throw new ConfigurationError('INVALID_ELIGIBILITY', 'Eligibility conflict must be a boolean');
  }
  return {
    tenantId,
    platform,
    creatorAccountId,
    profileKey: input.profileKey?.trim() ?? '',
    profileApproval: input.profileApproval?.trim() ?? '',
    profileVersion: input.profileVersion?.trim() || null,
    capabilities: parseCapabilities(input.capabilities),
    catalog: parseCatalog(input.catalog),
    adultAccessStatus,
    eligibilityConflict: input.eligibilityConflict ?? false,
    trusted: parseTrusted(input.trusted),
  };
}

export function requiredText(text: string | undefined): string {
  const value = text?.trim() ?? '';
  if (!value) throw new ConfigurationError('MISSING_TEXT', 'Fan message text is missing');
  if (value.length > 4000) throw new ConfigurationError('TEXT_TOO_LONG', 'Fan message text is too long');
  return value;
}
