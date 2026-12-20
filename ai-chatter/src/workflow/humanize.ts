const MIN_MS = 2_500;
const MAX_MS = 28_000;
export const BUBBLE_GAP_MS = 2_000;

export function humanDelayMs(input: { fanText: string; replyText: string; random?: () => number }): number {
  const read = Math.min(8_000, 600 + input.fanText.length * 30);
  const type = Math.min(18_000, 1_200 + input.replyText.length * 45);
  const roll = input.random ? input.random() : Math.random();
  const jitter = 0.85 + Math.min(1, Math.max(0, roll)) * 0.3;
  return Math.min(MAX_MS, Math.max(MIN_MS, Math.round((read + type) * jitter)));
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
