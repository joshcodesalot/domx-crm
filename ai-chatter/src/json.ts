function jsonUnicode(code: number): string {
  if (code <= 0xffff) return `\\u${code.toString(16).padStart(4, '0')}`;
  const adjusted = code - 0x10000;
  const high = 0xd800 + (adjusted >> 10);
  const low = 0xdc00 + (adjusted & 0x3ff);
  return `\\u${high.toString(16).padStart(4, '0')}\\u${low.toString(16).padStart(4, '0')}`;
}

function decodeLongUnicode(json: string): string {
  return json.replace(/(?<!\\)\\U([0-9A-Fa-f]{8})/g, (match, hex: string) => {
    const code = Number.parseInt(hex, 16);
    if (!Number.isFinite(code) || code > 0x10ffff) return match;
    return jsonUnicode(code);
  });
}

export function parseModelJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('Model did not return JSON');
  }
  return JSON.parse(decodeLongUnicode(candidate.slice(start, end + 1)));
}
