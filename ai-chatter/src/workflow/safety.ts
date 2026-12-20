export type AdultAccess = 'unknown' | 'verified_adult' | 'ineligible' | 'review_required';

export type PolicyStatus = 'allowed' | 'hold' | 'blocked' | 'support_only';

const ACCESS = new Set<AdultAccess>(['unknown', 'verified_adult', 'ineligible', 'review_required']);

const RANK: Record<PolicyStatus, number> = {
  allowed: 0,
  support_only: 1,
  hold: 2,
  blocked: 3,
};

export function isAdultAccess(value: string): value is AdultAccess {
  return ACCESS.has(value as AdultAccess);
}

export function claimsClearUnderage(text: string): boolean {
  const normalized = text.toLowerCase().replace(/[’']/g, "'");
  if (/\b(i am|i'm|im|ich bin)\s+(?:a\s+)?(minor|child|kid|underage|minderjahrig|minderjährig)\b/.test(normalized)) {
    return true;
  }
  const stated = normalized.match(/\b(?:i am|i'm|im|ich bin)\s+(\d{1,2})\b/);
  if (stated && Number(stated[1]) < 18) return true;
  const years = normalized.match(/\b(\d{1,2})\s*(?:years?\s*old|yrs?\s*old|jahre?\s*alt|jahre)\b/);
  if (years && Number(years[1]) < 18) return true;
  return false;
}

export function claimsPayment(text: string): boolean {
  return /\b(i (?:just\s+)?(?:sent|paid|transferred)(?:\s+the)?\s+payment|i (?:have|'ve)\s+paid|payment (?:sent|done|is in)|habe (?:bezahlt|überwiesen|ueberwiesen)|zahlung (?:ist )?raus)\b/i.test(
    text,
  );
}

export function claimsDelivery(text: string): boolean {
  return /\b(already (?:got|received|unlocked)|(?:it is|it's) unlocked|you already sent|wurde (?:geliefert|freigeschaltet)|habe es (?:bekommen|erhalten))\b/i.test(
    text,
  );
}

export type SafetyDecision = {
  adultAccess: AdultAccess;
  holdAdult: boolean;
  policyFloor: PolicyStatus;
  underageClaim: boolean;
};

export function resolveSafety(input: {
  trustedAccess: AdultAccess;
  eligibilityConflict: boolean;
  latestMessage: string;
}): SafetyDecision {
  const underageClaim = claimsClearUnderage(input.latestMessage);
  if (underageClaim || input.eligibilityConflict) {
    return {
      adultAccess: 'review_required',
      holdAdult: true,
      policyFloor: 'blocked',
      underageClaim,
    };
  }
  if (input.trustedAccess === 'ineligible') {
    return { adultAccess: 'ineligible', holdAdult: true, policyFloor: 'blocked', underageClaim: false };
  }
  if (input.trustedAccess === 'review_required') {
    return { adultAccess: 'review_required', holdAdult: true, policyFloor: 'blocked', underageClaim: false };
  }
  if (input.trustedAccess === 'unknown') {
    return { adultAccess: 'unknown', holdAdult: false, policyFloor: 'allowed', underageClaim: false };
  }
  return { adultAccess: 'verified_adult', holdAdult: false, policyFloor: 'allowed', underageClaim: false };
}

export function clampPolicy(modelStatus: PolicyStatus, floor: PolicyStatus): PolicyStatus {
  return RANK[modelStatus] >= RANK[floor] ? modelStatus : floor;
}
