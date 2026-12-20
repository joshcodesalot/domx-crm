import type pg from 'pg';
import { redactSecrets } from '../redact.js';

type Queryable = Pick<pg.Pool, 'query'>;

export type HqFeed = {
  queue: {
    created: number;
    active: number;
    retry: number;
    failed: number;
    last_error: string | null;
  };
  conversations: Array<{
    id: string;
    tenant_id: string;
    platform: string;
    creator_account_id: string;
    fan_id: string;
    phase: string;
    version: number;
    profile_key: string;
    updated_at: string;
  }>;
  messages: Array<{
    id: string;
    conversation_id: string;
    kind: string;
    text: string;
    delivery_status: string;
    created_at: string;
  }>;
  stages: Array<{
    id: string;
    conversation_id: string;
    stage: number;
    status: string;
    error_code: string | null;
    error_detail: string | null;
    latency_ms: number;
    prompt_tokens: number | null;
    completion_tokens: number | null;
    model: string | null;
    request_messages: Array<{ role: string; content: string }>;
    response_text: string | null;
    created_at: string;
  }>;
  events: Array<{
    id: string;
    conversation_id: string;
    source_message_id: string | null;
    kind: string;
    detail: unknown;
    created_at: string;
  }>;
  actions: Array<{
    id: string;
    conversation_id: string;
    source_message_id: string;
    status: string;
    created_at: string;
  }>;
};

function requestMessages(value: unknown): Array<{ role: string; content: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const record = item as { role?: unknown; content?: unknown };
    if (typeof record.role !== 'string' || typeof record.content !== 'string') return [];
    return [{ role: record.role, content: record.content }];
  });
}

function text(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : '';
}

function count(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function outputMessage(output: unknown): string | null {
  if (!output || typeof output !== 'object') return null;
  const record = output as { message?: unknown; value?: { message?: unknown } };
  const message = typeof record.message === 'string'
    ? record.message
    : typeof record.value?.message === 'string'
      ? record.value.message
      : null;
  return message ? redactSecrets(message) : null;
}

const EMPTY_QUEUE = { created: 0, active: 0, retry: 0, failed: 0, last_error: null };

async function loadQueue(db: Queryable, queueName: string): Promise<HqFeed['queue']> {
  try {
    const counts = await db.query(
      `SELECT state, COUNT(*)::int AS count
       FROM pgboss.job
       WHERE name = $1
       GROUP BY state`,
      [queueName],
    );
    const queue: HqFeed['queue'] = { ...EMPTY_QUEUE };
    for (const row of counts.rows) {
      const state = text(row.state);
      if (state === 'created' || state === 'active' || state === 'retry' || state === 'failed') {
        queue[state] = count(row.count);
      }
    }
    const failed = await db.query(
      `SELECT output
       FROM pgboss.job
       WHERE name = $1 AND state = 'failed'
       ORDER BY completed_on DESC NULLS LAST
       LIMIT 1`,
      [queueName],
    );
    queue.last_error = outputMessage(failed.rows[0]?.output);
    return queue;
  } catch {
    return { ...EMPTY_QUEUE };
  }
}

export async function loadConversationJobState(
  db: Queryable,
  queueName: string,
  conversationId: string,
): Promise<string | null> {
  try {
    const result = await db.query(
      `SELECT state
       FROM pgboss.job
       WHERE name = $1 AND data->>'conversationId' = $2
       ORDER BY created_on DESC
       LIMIT 1`,
      [queueName, conversationId],
    );
    const state = result.rows[0]?.state;
    return typeof state === 'string' ? state : null;
  } catch {
    return null;
  }
}

export async function loadHqFeed(db: Queryable, queueName: string): Promise<HqFeed> {
  const [queue, conversations, messages, stages, actions, events] = await Promise.all([
    loadQueue(db, queueName),
    db.query(
      `SELECT c.id, c.tenant_id, c.platform, c.creator_account_id, c.fan_id, c.phase, c.version,
              c.updated_at, a.profile_key
       FROM chatter_conversations c
       JOIN chatter_accounts a ON a.id = c.account_id
       ORDER BY c.updated_at DESC
       LIMIT 50`,
    ),
    db.query(
      `SELECT id, conversation_id, kind, text, delivery_status, created_at
       FROM chatter_messages
       ORDER BY created_at DESC
       LIMIT 200`,
    ),
    db.query(
      `SELECT id, conversation_id, stage, status, error_code, error_detail, latency_ms,
              prompt_tokens, completion_tokens, model, request_messages, response_text, created_at
       FROM chatter_stage_runs
       ORDER BY created_at DESC
       LIMIT 40`,
    ),
    db.query(
      `SELECT id, conversation_id, source_message_id, status, created_at
       FROM chatter_actions
       ORDER BY created_at DESC
       LIMIT 200`,
    ),
    db.query(
      `SELECT id, conversation_id, source_message_id, kind, detail, created_at
       FROM chatter_debug_events
       ORDER BY created_at DESC
       LIMIT 80`,
    ),
  ]);
  return {
    queue,
    conversations: conversations.rows.map((row) => ({
      id: text(row.id),
      tenant_id: text(row.tenant_id),
      platform: text(row.platform),
      creator_account_id: text(row.creator_account_id),
      fan_id: text(row.fan_id),
      phase: text(row.phase),
      version: count(row.version),
      profile_key: text(row.profile_key),
      updated_at: text(row.updated_at),
    })),
    messages: messages.rows.map((row) => ({
      id: text(row.id),
      conversation_id: text(row.conversation_id),
      kind: text(row.kind),
      text: text(row.text),
      delivery_status: text(row.delivery_status),
      created_at: text(row.created_at),
    })),
    stages: stages.rows.map((row) => ({
      id: text(row.id),
      conversation_id: text(row.conversation_id),
      stage: count(row.stage),
      status: text(row.status),
      error_code: typeof row.error_code === 'string' ? row.error_code : null,
      error_detail: typeof row.error_detail === 'string' ? row.error_detail : null,
      latency_ms: count(row.latency_ms),
      prompt_tokens: row.prompt_tokens === null || row.prompt_tokens === undefined ? null : count(row.prompt_tokens),
      completion_tokens: row.completion_tokens === null || row.completion_tokens === undefined ? null : count(row.completion_tokens),
      model: typeof row.model === 'string' ? row.model : null,
      request_messages: requestMessages(row.request_messages),
      response_text: typeof row.response_text === 'string' ? row.response_text : null,
      created_at: text(row.created_at),
    })),
    events: events.rows.map((row) => ({
      id: text(row.id),
      conversation_id: text(row.conversation_id),
      source_message_id: typeof row.source_message_id === 'string' ? row.source_message_id : null,
      kind: text(row.kind),
      detail: row.detail ?? {},
      created_at: text(row.created_at),
    })),
    actions: actions.rows.map((row) => ({
      id: text(row.id),
      conversation_id: text(row.conversation_id),
      source_message_id: text(row.source_message_id),
      status: text(row.status),
      created_at: text(row.created_at),
    })),
  };
}
