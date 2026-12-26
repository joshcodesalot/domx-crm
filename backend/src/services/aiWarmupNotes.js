const DEFAULT_FAN_NOTES_TEMPLATE = `🖤 Fetishes / Kinks:
🎓 Experience Level:
🚫 Hard Limits:
🧸 Toys Owned:
💎 VIP Status:
⛓️ Ongoing Sessions / Tasks:
✅ Progress / Completed:
🤍 Aftercare Needs:
📝 Last Session Notes:
🎂 Age:
📍 Location:
💍 Relationship Status:`;

const FIELD_ALIASES = {
  'fetishes / kinks': '🖤 Fetishes / Kinks:',
  fetishes: '🖤 Fetishes / Kinks:',
  kinks: '🖤 Fetishes / Kinks:',
  'experience level': '🎓 Experience Level:',
  'hard limits': '🚫 Hard Limits:',
  limits: '🚫 Hard Limits:',
  'toys owned': '🧸 Toys Owned:',
  toys: '🧸 Toys Owned:',
  'vip status': '💎 VIP Status:',
  vip: '💎 VIP Status:',
  'ongoing sessions / tasks': '⛓️ Ongoing Sessions / Tasks:',
  'progress / completed': '✅ Progress / Completed:',
  'aftercare needs': '🤍 Aftercare Needs:',
  'last session notes': '📝 Last Session Notes:',
  age: '🎂 Age:',
  location: '📍 Location:',
  'relationship status': '💍 Relationship Status:',
};

function cleanValue(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalLabel(label) {
  const key = String(label || '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim()
    .toLowerCase();
  return FIELD_ALIASES[key] || `${String(label || '').trim()}:`;
}

function parseNotes(text) {
  const source = String(text || '').replace(/\r\n/g, '\n');
  const fields = new Map();
  const extras = [];
  for (const rawLine of source.split('\n')) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    const match = line.match(/^(.*?):\s*(.*)$/);
    if (!match) {
      extras.push(line.trim());
      continue;
    }
    fields.set(canonicalLabel(match[1]), cleanValue(match[2]));
  }
  return { fields, extras };
}

function templateFields() {
  return parseNotes(DEFAULT_FAN_NOTES_TEMPLATE).fields;
}

function isBlankNotes(text) {
  const value = String(text || '').trim();
  if (!value) return true;
  if (value === DEFAULT_FAN_NOTES_TEMPLATE.trim()) return true;
  const parsed = parseNotes(value);
  for (const fieldValue of parsed.fields.values()) {
    if (fieldValue) return false;
  }
  return parsed.extras.length === 0;
}

function mergeFanNotes(existingNotes, incomingNotes) {
  const incoming = String(incomingNotes || '').trim();
  if (!incoming) return String(existingNotes || '');

  const baseText = isBlankNotes(existingNotes)
    ? DEFAULT_FAN_NOTES_TEMPLATE
    : String(existingNotes || '');
  const current = parseNotes(baseText);
  const next = parseNotes(incoming);
  const merged = new Map(templateFields());

  for (const [label, value] of current.fields) {
    merged.set(label, value);
  }

  for (const [label, value] of next.fields) {
    if (!value) continue;
    const existing = cleanValue(merged.get(label));
    if (!existing) merged.set(label, value);
  }

  const extras = [...current.extras];
  for (const extra of next.extras) {
    if (extra && !extras.includes(extra) && !String(existingNotes || '').includes(extra)) {
      extras.push(extra);
    }
  }

  const lines = [];
  const seen = new Set();
  for (const label of templateFields().keys()) {
    lines.push(`${label} ${merged.get(label) || ''}`.trimEnd());
    seen.add(label);
  }
  for (const [label, value] of merged) {
    if (seen.has(label)) continue;
    lines.push(`${label} ${value || ''}`.trimEnd());
  }
  if (extras.length > 0) {
    lines.push(...extras);
  }
  return lines.join('\n');
}

module.exports = {
  DEFAULT_FAN_NOTES_TEMPLATE,
  parseNotes,
  isBlankNotes,
  mergeFanNotes,
};
