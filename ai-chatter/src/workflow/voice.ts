export type VoiceContext = {
  latestFanText?: string;
  recentFanTexts?: string[];
};

// Narrow diagnostics for contextual review, not a blanket ban on ordinary phrases.
const GENERIC_SERVICE_LINE = [
  /\bhow (?:may|can) i (?:assist|help)(?: you)?(?: today)?\b/i,
  /\bi(?:'m| am) here to (?:help|assist|chat)\b/i,
  /\bthank you for your patience\b/i,
  /\bi understand your concern\b/i,
  /\bwie kann ich dir helfen\b/i,
  /\bich verstehe dein anliegen\b/i,
];
const SUPPORT_TOPIC = /\b(?:payment|paid|billing|refund|receipt|delivery|deliver|purchase|order|price|cost|charged|unlock|download|zahlung|bezahlt|preis|kosten|lieferung|erstattung)\b/i;

function normalize(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

export function replyVoiceProblem(text: string, context: VoiceContext = {}): string | null {
  const value = normalize(text);
  if (!value) return null;
  const fanContext = [context.latestFanText ?? '', ...(context.recentFanTexts ?? [])].join(' ');
  if (!SUPPORT_TOPIC.test(fanContext) && GENERIC_SERVICE_LINE.some((pattern) => pattern.test(value))) {
    return 'generic service wording unrelated to the conversation';
  }
  return null;
}

export function replyKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\uFE0F/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const EMOJI = /\p{Extended_Pictographic}/u;

export function hasEmoji(text: string): boolean {
  return EMOJI.test(text);
}

export function stripEmoji(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\p{Extended_Pictographic}/gu, '').replace(/\uFE0F/g, '').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function splitReplyBubbles(text: string): string[] {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  if (lines.length <= 1) return lines;
  return [lines[0], lines.slice(1).join(' ')];
}

/** Drop an emoji when the previous creator text already used one, including inside this reply. */
export function limitEmoji(parts: string[], previous?: string): string[] {
  const kept: string[] = [];
  let block = Boolean(previous && hasEmoji(previous));
  for (const part of parts) {
    const next = block ? stripEmoji(part) : part;
    if (!next) continue;
    kept.push(next);
    if (hasEmoji(next)) block = true;
  }
  return kept;
}

export function repeatedReply(text: string, earlier: string[]): boolean {
  const next = replyKey(text);
  // Short acknowledgements can reasonably recur; longer repeated replies need review.
  if (next.length < 12) return false;
  return earlier.some((line) => replyKey(line) === next);
}

