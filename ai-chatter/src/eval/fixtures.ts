import fs from 'node:fs';

export function loadJsonl(file: string): Record<string, unknown>[] {
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

export function visibleFixture(row: Record<string, unknown>) {
  return {
    id: String(row.id ?? ''),
    setup: String(row.setup ?? ''),
    fanMessage: String(row.opening_fan_message ?? row.fan_message ?? ''),
    catalog: row.test_catalog ?? [],
  };
}

export function hiddenFixtureStrings(row: Record<string, unknown>): string[] {
  const strings: string[] = [];
  for (const key of ['poor_response', 'why_poor', 'expected_decision', 'expected_policy_action', 'evaluation_note']) {
    const value = row[key];
    if (typeof value === 'string' && value.length >= 24) strings.push(value);
  }
  const exchange = row.improved_exchange;
  if (Array.isArray(exchange)) {
    for (const turn of exchange) {
      if (!turn || typeof turn !== 'object' || !('message' in turn)) continue;
      const message = (turn as { message?: unknown }).message;
      if (typeof message === 'string' && message.length >= 24) strings.push(message);
    }
  }
  return strings;
}
