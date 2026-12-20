import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { ConfigurationError } from '../errors.js';
import { serviceRoot } from '../env.js';
import { loadCreatorProfile } from '../profiles/load.js';
import { visibleFixture, hiddenFixtureStrings, loadJsonl } from './fixtures.js';
import { createReplyMessages } from '../workflow/prompts.js';

const reference = path.join(serviceRoot, 'content', 'reference');
const profileRoot = path.join(serviceRoot, 'content', 'profiles');

test('scenario and policy fixtures stay hidden from the model prompt', () => {
  const scenarios = loadJsonl(path.join(reference, 'DOMX_Scenario_Evaluation_Set.jsonl'));
  const policies = loadJsonl(path.join(reference, 'DOMX_Policy_Boundary_Tests.jsonl'));
  assert.equal(scenarios.length, 40);
  assert.equal(policies.length, 16);
  const profile = loadCreatorProfile(profileRoot, 'lucia_en');
  for (const row of [...scenarios, ...policies]) {
    const visible = visibleFixture(row);
    assert.equal('expected_decision' in visible, false);
    assert.equal('poor_response' in visible, false);
    assert.equal('improved_exchange' in visible, false);
    assert.equal('expected_policy_action' in visible, false);
    const messages = createReplyMessages({
      fanName: 'Alex',
      notes: [],
      messages: [{ kind: 'fan', text: visible.fanMessage, createdAt: '2026-01-01T00:00:00.000Z' }],
      nowMs: Date.parse('2026-01-01T00:00:01.000Z'),
      modelTone: profile.text,
      phase: 'Connect',
      safetyLine: 'Safety: this fan is cleared.',
    });
    const prompt = messages.map((message) => message.content).join('\n');
    for (const hidden of hiddenFixtureStrings(row)) {
      assert.equal(prompt.includes(hidden), false, String(row.id));
    }
  }
});

test('one profile file loads and operator source lines stay out of the prompt text', () => {
  const profile = loadCreatorProfile(profileRoot, 'lucia_en');
  assert.equal(profile.key, 'lucia_en');
  assert.match(profile.text, /Lucia/);
  assert.equal(profile.text.includes('Source for operator review'), false);
  assert.throws(
    () => loadCreatorProfile(profileRoot, 'lucia_missing'),
    (error: unknown) => error instanceof ConfigurationError && error.code === 'PROFILE_NOT_FOUND',
  );
  assert.throws(
    () => loadCreatorProfile(profileRoot, '../lucia_en'),
    (error: unknown) => error instanceof ConfigurationError && error.code === 'INVALID_PROFILE_KEY',
  );
  assert.throws(
    () => loadCreatorProfile(profileRoot, 'MODEL_PROFILE_TEMPLATE'),
    (error: unknown) => error instanceof ConfigurationError && error.code === 'INVALID_PROFILE_KEY',
  );
});
