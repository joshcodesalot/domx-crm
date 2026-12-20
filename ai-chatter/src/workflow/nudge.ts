export const NUDGE_MIN_MS = 180_000;
export const NUDGE_MAX_MS = 240_000;

export type NudgeLook = {
  kind: 'fan' | 'creator_sent' | 'draft';
  createdAt: string;
  idempotencyKey?: string | null;
};

export type NudgeDecision = 'send' | 'fan_replied' | 'already_nudged' | 'too_soon' | 'nothing';

export function nudgeDelayMs(random: () => number = Math.random): number {
  const roll = Math.min(1, Math.max(0, random()));
  return Math.round(NUDGE_MIN_MS + (NUDGE_MAX_MS - NUDGE_MIN_MS) * roll);
}

export function nudgeDecision(messages: NudgeLook[], nowMs: number): NudgeDecision {
  const visible = [...messages]
    .filter((message) => message.kind !== 'draft')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || 0);
  let lastFan = -1;
  for (let index = 0; index < visible.length; index += 1) {
    if (visible[index].kind === 'fan') lastFan = index;
  }
  if (lastFan < 0) return 'nothing';
  if (visible[visible.length - 1]?.kind === 'fan') {
    return visible.slice(0, lastFan).some((message) => message.kind === 'creator_sent') ? 'fan_replied' : 'nothing';
  }
  const after = visible.slice(lastFan + 1).filter((message) => message.kind === 'creator_sent');
  if (after.some((message) => (message.idempotencyKey ?? '').endsWith(':nudge'))) return 'already_nudged';
  const latest = after[after.length - 1];
  if (!latest) return 'nothing';
  const sentAt = Date.parse(latest.createdAt);
  if (!Number.isFinite(sentAt) || nowMs - sentAt < NUDGE_MIN_MS) return 'too_soon';
  return 'send';
}
