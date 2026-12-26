const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_FAN_NOTES_TEMPLATE,
  mergeFanNotes,
  isBlankNotes,
} = require('./aiWarmupNotes');

describe('ai warmup notes', () => {
  it('fills empty template fields without wiping chatter notes', () => {
    const existing = DEFAULT_FAN_NOTES_TEMPLATE.replace(
      '📍 Location:',
      '📍 Location: Berlin'
    );
    const incoming = DEFAULT_FAN_NOTES_TEMPLATE.replace(
      '🎂 Age:',
      '🎂 Age: 29'
    ).replace('📍 Location:', '📍 Location: Hamburg');
    const merged = mergeFanNotes(existing, incoming);
    assert.match(merged, /Location: Berlin/);
    assert.match(merged, /Age: 29/);
    assert.doesNotMatch(merged, /Location: Hamburg/);
  });

  it('starts from the template when notes are blank', () => {
    assert.equal(isBlankNotes(''), true);
    const merged = mergeFanNotes('', '🎂 Age: 31');
    assert.match(merged, /Age: 31/);
    assert.match(merged, /Fetishes \/ Kinks:/);
  });
});
