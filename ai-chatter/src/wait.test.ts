import assert from 'node:assert/strict';
import test from 'node:test';
import { providerErrorDetail, redactSecrets } from './redact.js';
import { assessWait } from './wait.js';

test('provider errors drop API keys and bearer tokens', () => {
  const detail = providerErrorDetail({
    status: 401,
    message: 'Invalid key sk-or-v1-secretvalue and Bearer local-service-token',
  });
  assert.equal(detail.includes('sk-or-v1-secretvalue'), false);
  assert.equal(detail.includes('local-service-token'), false);
  assert.match(detail, /401/);
  assert.equal(redactSecrets('x'.repeat(800)).length, 500);
});

test('the tester stops on a terminal action without a reply', () => {
  const waiting = assessWait(0, {
    messages: [{ id: 'fan-1', kind: 'fan' }],
    stages: [{
      id: 'stage-1',
      stage: 1,
      status: 'failed',
      error_code: 'model_request_failed',
      error_detail: '401 unauthorized',
      created_at: '2026-01-01T00:00:01.000Z',
    }],
    actions: [],
    job_state: 'retry',
  }, new Set());
  assert.equal(waiting.outcome, 'wait');
  assert.match(waiting.lines[0], /stage 1 failed: model_request_failed/);

  const stopped = assessWait(0, {
    messages: [{ id: 'fan-1', kind: 'fan' }],
    stages: [],
    actions: [{ source_message_id: 'fan-1', status: 'failed' }],
    job_state: null,
  }, new Set());
  assert.equal(stopped.outcome, 'failed');
  assert.equal(stopped.detail, 'turn failed');

  const replied = assessWait(0, {
    messages: [
      { id: 'fan-1', kind: 'fan' },
      { id: 'draft-1', kind: 'draft' },
    ],
    stages: [],
    actions: [{ source_message_id: 'fan-1', status: 'unavailable' }],
    job_state: 'completed',
  }, new Set());
  assert.equal(replied.outcome, 'reply');
});
