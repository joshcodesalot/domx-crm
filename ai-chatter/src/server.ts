import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type PgBoss from 'pg-boss';
import { authorizeServiceToken } from './auth.js';
import { pool } from './db/pool.js';
import { serviceRoot } from './env.js';
import { ConfigurationError } from './errors.js';
import { loadConversationJobState, loadHqFeed } from './hq/feed.js';
import { store } from './turn.js';
import { productionDeps } from './turn.js';
import { ingestInboundEvent } from './workflow/run.js';
import { enqueueTurn, QUEUE } from './worker.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isPublic(url: string): boolean {
  const pathname = url.split('?')[0];
  return pathname === '/health' || pathname === '/hq';
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

export function buildServer(boss: PgBoss) {
  return createApp(boss);
}

async function createApp(boss: PgBoss) {
  const { default: Fastify } = await import('fastify');
  const app = Fastify({ logger: true });
  const deps = productionDeps();

  app.get('/health', async () => ({ ok: true }));

  app.get('/hq', async (_request, reply) => {
    const html = fs.readFileSync(path.join(serviceRoot, 'src', 'hq', 'index.html'), 'utf8');
    return reply.type('text/html').send(html);
  });

  app.addHook('onRequest', async (request, reply) => {
    if (isPublic(request.url)) return;
    const decision = authorizeServiceToken(request.headers.authorization, process.env.AI_CHATTER_SERVICE_TOKEN);
    if (decision === 'missing') {
      return reply.code(503).send({ error: 'configuration_error', code: 'MISSING_SERVICE_TOKEN' });
    }
    if (decision === 'rejected') {
      return reply.code(401).send({ error: 'Authentication required' });
    }
  });

  app.post<{
    Body: {
      text?: string;
      event_id?: string;
      tenant_id?: string;
      platform?: string;
      creator_account_id?: string;
      fan_id?: string;
      display_name?: string;
      proposed_draft?: string;
      profile_key?: string;
      profile_approval?: string;
      profile_version?: string;
      capabilities?: unknown;
      catalog?: unknown;
      adult_access_status?: string;
      eligibility_conflict?: boolean;
      trusted?: unknown;
      operator_channel?: boolean;
    };
  }>('/v1/events', async (request, reply) => {
    const eventId = request.body?.event_id?.trim() || `evt_${randomUUID()}`;
    if (eventId.length > 200) {
      return reply.code(400).send({ error: 'configuration_error', code: 'INVALID_EVENT_ID' });
    }
    try {
      const ingested = await ingestInboundEvent(
        store,
        {
          eventId,
          text: request.body?.text ?? '',
          tenantId: request.body?.tenant_id ?? '',
          platform: request.body?.platform ?? '',
          creatorAccountId: request.body?.creator_account_id ?? '',
          fanId: request.body?.fan_id ?? '',
          displayName: request.body?.display_name,
          proposedDraft: request.body?.proposed_draft,
          profileKey: request.body?.profile_key ?? '',
          profileApproval: request.body?.profile_approval ?? '',
          profileVersion: request.body?.profile_version,
          capabilities: request.body?.capabilities,
          catalog: request.body?.catalog,
          adultAccessStatus: request.body?.adult_access_status,
          eligibilityConflict: request.body?.eligibility_conflict,
          trusted: request.body?.trusted,
        },
        deps,
      );
      if (!ingested.duplicate) {
        await enqueueTurn(boss, ingested.conversationId, request.body?.operator_channel === true);
      }
      return reply.code(202).send({
        event_id: eventId,
        conversation_id: ingested.conversationId,
        message_id: ingested.messageId,
        status: 'queued',
        duplicate: ingested.duplicate,
      });
    } catch (error) {
      if (error instanceof ConfigurationError) {
        return reply.code(400).send({ error: 'configuration_error', code: error.code });
      }
      if (isUniqueViolation(error)) {
        const prior = await pool.query<{ conversation_id: string; message_id: string }>(
          'SELECT conversation_id, message_id FROM chatter_events WHERE id = $1',
          [eventId],
        );
        if (prior.rows[0]) {
          return reply.code(202).send({
            event_id: eventId,
            conversation_id: prior.rows[0].conversation_id,
            message_id: prior.rows[0].message_id,
            status: 'queued',
            duplicate: true,
          });
        }
      }
      throw error;
    }
  });

  app.get<{ Params: { id: string } }>('/v1/conversations/:id', async (request, reply) => {
    if (!UUID_RE.test(request.params.id)) {
      return reply.code(400).send({ error: 'Invalid conversation id' });
    }
    const conversation = await store.getState(request.params.id);
    if (!conversation) return reply.code(404).send({ error: 'Conversation not found' });
    const [messages, notes, stages, actions, jobState] = await Promise.all([
      store.listMessages(request.params.id),
      store.listMemory(request.params.id),
      store.listStages(request.params.id),
      store.listActions(request.params.id),
      loadConversationJobState(pool, QUEUE, request.params.id),
    ]);
    return {
      conversation_id: conversation.id,
      tenant_id: conversation.tenantId,
      platform: conversation.platform,
      creator_account_id: conversation.creatorAccountId,
      fan_id: conversation.fanId,
      phase: conversation.phase,
      version: conversation.version,
      profile_key: conversation.account.profileKey,
      messages: messages.map((message) => ({
        id: message.id,
        kind: message.kind,
        text: message.text,
        delivery_status: message.deliveryStatus,
        created_at: message.createdAt,
      })),
      notes: notes.map((note) => ({
        field: note.field,
        value: note.value,
        source: note.source,
        verification: note.verification,
        source_message_id: note.sourceMessageId,
        observed_at: note.observedAt,
      })),
      stages: stages.map((stage) => ({
        id: stage.id,
        stage: stage.stage,
        status: stage.status,
        error_code: stage.errorCode,
        error_detail: stage.errorDetail,
        latency_ms: stage.latencyMs,
        prompt_tokens: stage.promptTokens,
        completion_tokens: stage.completionTokens,
        estimated_prompt_tokens: stage.estimatedPromptTokens,
        created_at: stage.createdAt,
      })),
      actions: actions.map((action) => ({
        id: action.id,
        source_message_id: action.sourceMessageId,
        status: action.status,
        created_at: action.createdAt,
      })),
      job_state: jobState,
    };
  });

  app.get('/v1/hq', async () => loadHqFeed(pool, QUEUE));

  return app;
}
