import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { AdultAccess } from '../workflow/safety.js';
import type {
  AccountConfig,
  ChatterStore,
  ClaimInput,
  ConversationState,
  FinalizeInput,
  IngestEvent,
  MemoryDraft,
  MemoryRecord,
  DebugEvent,
  StageRun,
  StoredAction,
  StoredMessage,
  StoredStage,
} from './types.js';

type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

function mapMessage(row: {
  id: string;
  conversation_id: string;
  kind: StoredMessage['kind'];
  text: string;
  delivery_status: StoredMessage['deliveryStatus'];
  provider_message_id: string | null;
  idempotency_key: string | null;
  created_at: Date;
}): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    text: row.text,
    deliveryStatus: row.delivery_status,
    providerMessageId: row.provider_message_id,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at.toISOString(),
  };
}

function mapStage(row: {
  id: string;
  conversation_id: string;
  source_message_id: string | null;
  stage: number;
  sop_version: string;
  profile_key: string;
  profile_version: string | null;
  latency_ms: number;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  provider_cost: string | number | null;
  estimated_prompt_tokens: number;
  status: StoredStage['status'];
  error_code: string | null;
  error_detail: string | null;
  model?: string | null;
  request_messages?: unknown;
  response_text?: string | null;
  created_at: Date;
}): StoredStage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    sourceMessageId: row.source_message_id,
    stage: row.stage,
    sopVersion: row.sop_version,
    profileKey: row.profile_key,
    profileVersion: row.profile_version,
    latencyMs: row.latency_ms,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    providerCost: row.provider_cost === null ? null : Number(row.provider_cost),
    estimatedPromptTokens: row.estimated_prompt_tokens,
    status: row.status,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    model: row.model ?? null,
    requestMessages: Array.isArray(row.request_messages)
      ? row.request_messages.flatMap((item) => {
          if (!item || typeof item !== 'object') return [];
          const record = item as { role?: unknown; content?: unknown };
          if (typeof record.role !== 'string' || typeof record.content !== 'string') return [];
          return [{ role: record.role, content: record.content }];
        })
      : null,
    responseText: row.response_text ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

export class PgStore implements ChatterStore {
  constructor(private readonly db: pg.Pool) {}

  async ingest(event: IngestEvent): Promise<{ duplicate: boolean; conversationId: string; messageId: string }> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const prior = await client.query<{ conversation_id: string; message_id: string }>(
        'SELECT conversation_id, message_id FROM chatter_events WHERE id = $1',
        [event.eventId],
      );
      if (prior.rows[0]) {
        await client.query('COMMIT');
        return {
          duplicate: true,
          conversationId: prior.rows[0].conversation_id,
          messageId: prior.rows[0].message_id,
        };
      }
      const accountId = await this.upsertAccount(client, event.account);
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM chatter_conversations
         WHERE tenant_id = $1 AND platform = $2 AND creator_account_id = $3 AND fan_id = $4
         FOR UPDATE`,
        [event.account.tenantId, event.account.platform, event.account.creatorAccountId, event.fanId],
      );
      let conversationId = existing.rows[0]?.id;
      if (!conversationId) {
        conversationId = randomUUID();
        await client.query(
          `INSERT INTO chatter_conversations (
             id, account_id, tenant_id, platform, creator_account_id, fan_id, display_name, proposed_draft
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            conversationId,
            accountId,
            event.account.tenantId,
            event.account.platform,
            event.account.creatorAccountId,
            event.fanId,
            event.displayName,
            event.proposedDraft,
          ],
        );
      } else {
        await client.query(
          `UPDATE chatter_conversations
           SET account_id = $2, display_name = COALESCE($3, display_name), proposed_draft = $4, updated_at = NOW()
           WHERE id = $1`,
          [conversationId, accountId, event.displayName, event.proposedDraft],
        );
      }
      const messageId = randomUUID();
      await client.query(
        `INSERT INTO chatter_messages (id, conversation_id, kind, text, delivery_status)
         VALUES ($1, $2, 'fan', $3, 'received')`,
        [messageId, conversationId, event.text],
      );
      await client.query(
        `UPDATE chatter_conversations SET version = version + 1, updated_at = NOW() WHERE id = $1`,
        [conversationId],
      );
      await client.query(
        `INSERT INTO chatter_events (id, conversation_id, message_id) VALUES ($1, $2, $3)`,
        [event.eventId, conversationId, messageId],
      );
      await client.query('COMMIT');
      return { duplicate: false, conversationId, messageId };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getState(conversationId: string): Promise<ConversationState | null> {
    const result = await this.db.query<{
      id: string;
      version: number;
      tenant_id: string;
      platform: string;
      creator_account_id: string;
      fan_id: string;
      display_name: string | null;
      phase: string;
      proposed_draft: string | null;
      profile_key: string;
      profile_approval: string;
      profile_version: string | null;
      capabilities: AccountConfig['capabilities'];
      catalog: Array<{ id: string; priceId: string; title: string; amountCents: number; currency: string }>;
      adult_access_status: AdultAccess;
      eligibility_conflict: boolean;
      trusted: AccountConfig['trusted'];
    }>(
      `SELECT c.id, c.version, c.tenant_id, c.platform, c.creator_account_id, c.fan_id, c.display_name,
              c.phase, c.proposed_draft, a.profile_key, a.profile_approval, a.profile_version,
              a.capabilities, a.catalog, a.adult_access_status, a.eligibility_conflict, a.trusted
       FROM chatter_conversations c
       JOIN chatter_accounts a ON a.id = c.account_id
       WHERE c.id = $1`,
      [conversationId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const latest = await this.db.query<{ id: string }>(
      `SELECT id FROM chatter_messages
       WHERE conversation_id = $1 AND kind = 'fan'
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [conversationId],
    );
    return {
      id: row.id,
      version: row.version,
      tenantId: row.tenant_id,
      platform: row.platform,
      creatorAccountId: row.creator_account_id,
      fanId: row.fan_id,
      displayName: row.display_name,
      phase: row.phase,
      latestFanMessageId: latest.rows[0]?.id ?? null,
      proposedDraft: row.proposed_draft,
      account: {
        tenantId: row.tenant_id,
        platform: row.platform,
        creatorAccountId: row.creator_account_id,
        profileKey: row.profile_key,
        profileApproval: row.profile_approval,
        profileVersion: row.profile_version,
        capabilities: row.capabilities,
        catalog: row.catalog ?? [],
        adultAccessStatus: row.adult_access_status,
        eligibilityConflict: row.eligibility_conflict,
        trusted: row.trusted ?? { vip: null, payments: [], deliveries: [], ownership: [] },
      },
    };
  }

  async listMessages(conversationId: string): Promise<StoredMessage[]> {
    const result = await this.db.query(
      `SELECT id, conversation_id, kind, text, delivery_status, provider_message_id, idempotency_key, created_at
       FROM chatter_messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC, id ASC`,
      [conversationId],
    );
    return result.rows.map((row) => mapMessage(row));
  }

  async listMemory(conversationId: string): Promise<MemoryRecord[]> {
    const result = await this.db.query(
      `SELECT m.tenant_id, m.platform, m.creator_account_id, m.fan_id, m.field, m.value, m.source,
              m.verification_status, m.source_message_id, m.observed_at
       FROM chatter_memory m
       JOIN chatter_conversations c
         ON c.tenant_id = m.tenant_id
        AND c.platform = m.platform
        AND c.creator_account_id = m.creator_account_id
        AND c.fan_id = m.fan_id
       WHERE c.id = $1`,
      [conversationId],
    );
    return result.rows.map((row) => ({
      tenantId: row.tenant_id,
      platform: row.platform,
      creatorAccountId: row.creator_account_id,
      fanId: row.fan_id,
      field: row.field,
      value: row.value,
      source: row.source,
      verification: row.verification_status,
      sourceMessageId: row.source_message_id,
      observedAt: row.observed_at.toISOString(),
    }));
  }

  async insertFanMessage(conversationId: string, text: string): Promise<StoredMessage> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM chatter_conversations WHERE id = $1 FOR UPDATE', [conversationId]);
      const messageId = randomUUID();
      const inserted = await client.query(
        `INSERT INTO chatter_messages (id, conversation_id, kind, text, delivery_status)
         VALUES ($1, $2, 'fan', $3, 'received')
         RETURNING id, conversation_id, kind, text, delivery_status, provider_message_id, idempotency_key, created_at`,
        [messageId, conversationId, text],
      );
      await client.query('UPDATE chatter_conversations SET version = version + 1, updated_at = NOW() WHERE id = $1', [
        conversationId,
      ]);
      await client.query('COMMIT');
      return mapMessage(inserted.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async hasAction(conversationId: string, sourceMessageId: string): Promise<boolean> {
    const result = await this.db.query(
      'SELECT 1 FROM chatter_actions WHERE conversation_id = $1 AND source_message_id = $2',
      [conversationId, sourceMessageId],
    );
    return Boolean(result.rowCount);
  }

  async recheckAndClaim(input: ClaimInput): Promise<'stale' | 'owned' | 'duplicate'> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query<{ version: number }>(
        'SELECT version FROM chatter_conversations WHERE id = $1 FOR UPDATE',
        [input.conversationId],
      );
      const latest = await client.query<{ id: string }>(
        `SELECT id FROM chatter_messages
         WHERE conversation_id = $1 AND kind = 'fan'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [input.conversationId],
      );
      if (locked.rows[0]?.version !== input.expectedVersion || latest.rows[0]?.id !== input.sourceMessageId) {
        await client.query('ROLLBACK');
        return 'stale';
      }
      const inserted = await client.query(
        `INSERT INTO chatter_actions (id, conversation_id, source_message_id, idempotency_key, proposed, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, 'attempted')
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [randomUUID(), input.conversationId, input.sourceMessageId, input.idempotencyKey, JSON.stringify(input.proposed)],
      );
      await client.query('COMMIT');
      return inserted.rowCount ? 'owned' : 'duplicate';
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async finalize(input: FinalizeInput): Promise<void> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE chatter_actions
         SET status = $2, attempted = $3::jsonb, confirmed = $4::jsonb
         WHERE idempotency_key = $1`,
        [input.idempotencyKey, input.status, JSON.stringify(input.attempted), JSON.stringify(input.confirmed)],
      );
      const bubbles = input.bubbles?.length
        ? input.bubbles
        : [{
            text: input.replyText,
            idempotencyKey: input.idempotencyKey,
            deliveryStatus: input.deliveryStatus,
            providerMessageId: input.providerMessageId,
            kind: input.kind,
          }];
      for (let index = 0; index < bubbles.length; index += 1) {
        const bubble = bubbles[index];
        await client.query(
          `INSERT INTO chatter_messages (
             id, conversation_id, kind, text, delivery_status, provider_message_id, idempotency_key, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + ($8::int * interval '1 second'))`,
          [
            randomUUID(),
            input.conversationId,
            bubble.kind,
            bubble.text,
            bubble.deliveryStatus,
            bubble.providerMessageId,
            bubble.idempotencyKey,
            index * 2,
          ],
        );
      }
      const conversation = await client.query<{
        tenant_id: string;
        platform: string;
        creator_account_id: string;
        fan_id: string;
        account_id: string;
      }>('SELECT tenant_id, platform, creator_account_id, fan_id, account_id FROM chatter_conversations WHERE id = $1', [
        input.conversationId,
      ]);
      const scope = conversation.rows[0];
      if (scope) {
        await this.writeMemory(client, scope, input.memory);
        await client.query(
          `UPDATE chatter_accounts
           SET adult_access_status = $2, eligibility_conflict = $3, updated_at = NOW()
           WHERE id = $1`,
          [scope.account_id, input.adultAccessStatus, input.eligibilityConflict],
        );
      }
      await client.query(
        `UPDATE chatter_conversations SET phase = $2, version = version + 1, updated_at = NOW() WHERE id = $1`,
        [input.conversationId, input.phase],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listStages(conversationId: string): Promise<StoredStage[]> {
    const result = await this.db.query(
      `SELECT id, conversation_id, source_message_id, stage, sop_version, profile_key, profile_version,
              latency_ms, prompt_tokens, completion_tokens, provider_cost, estimated_prompt_tokens,
              status, error_code, error_detail, created_at
       FROM chatter_stage_runs
       WHERE conversation_id = $1
       ORDER BY created_at ASC, id ASC`,
      [conversationId],
    );
    return result.rows.map((row) => mapStage(row));
  }

  async listActions(conversationId: string): Promise<StoredAction[]> {
    const result = await this.db.query(
      `SELECT id, conversation_id, source_message_id, status, created_at
       FROM chatter_actions
       WHERE conversation_id = $1
       ORDER BY created_at ASC, id ASC`,
      [conversationId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      conversationId: row.conversation_id,
      sourceMessageId: row.source_message_id,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async recordStage(run: StageRun): Promise<void> {
    await this.db.query(
      `INSERT INTO chatter_stage_runs (
         id, conversation_id, source_message_id, stage, sop_version, profile_key, profile_version,
         latency_ms, prompt_tokens, completion_tokens, provider_cost, estimated_prompt_tokens,
         status, error_code, error_detail, model, request_messages, response_text
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18)`,
      [
        randomUUID(),
        run.conversationId,
        run.sourceMessageId,
        run.stage,
        run.sopVersion,
        run.profileKey,
        run.profileVersion,
        run.latencyMs,
        run.promptTokens,
        run.completionTokens,
        run.providerCost,
        run.estimatedPromptTokens,
        run.status,
        run.errorCode,
        run.errorDetail,
        run.model,
        run.requestMessages ? JSON.stringify(run.requestMessages) : null,
        run.responseText,
      ],
    );
  }

  async recordDebug(event: DebugEvent): Promise<void> {
    await this.db.query(
      `INSERT INTO chatter_debug_events (id, conversation_id, source_message_id, kind, detail)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [randomUUID(), event.conversationId, event.sourceMessageId, event.kind, JSON.stringify(event.detail ?? {})],
    );
  }

  async recordTerminal(input: {
    conversationId: string;
    sourceMessageId: string;
    idempotencyKey: string;
    status: string;
    proposed: unknown;
    adultAccessStatus?: AdultAccess;
    eligibilityConflict?: boolean;
    memory?: MemoryDraft[];
  }): Promise<void> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO chatter_actions (id, conversation_id, source_message_id, idempotency_key, proposed, confirmed, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, '{"sent":false}'::jsonb, $6)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          randomUUID(),
          input.conversationId,
          input.sourceMessageId,
          input.idempotencyKey,
          JSON.stringify(input.proposed),
          input.status,
        ],
      );
      if (input.memory || input.adultAccessStatus) {
        const conversation = await client.query<{
          tenant_id: string;
          platform: string;
          creator_account_id: string;
          fan_id: string;
          account_id: string;
        }>('SELECT tenant_id, platform, creator_account_id, fan_id, account_id FROM chatter_conversations WHERE id = $1', [
          input.conversationId,
        ]);
        const scope = conversation.rows[0];
        if (scope && input.memory) await this.writeMemory(client, scope, input.memory);
        if (scope && input.adultAccessStatus) {
          await client.query(
            `UPDATE chatter_accounts
             SET adult_access_status = $2, eligibility_conflict = $3, updated_at = NOW()
             WHERE id = $1`,
            [scope.account_id, input.adultAccessStatus, input.eligibilityConflict ?? false],
          );
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async upsertAccount(client: Queryable, account: AccountConfig): Promise<string> {
    const id = randomUUID();
    const result = await client.query<{ id: string }>(
      `INSERT INTO chatter_accounts (
         id, tenant_id, platform, creator_account_id, profile_key, profile_approval, profile_version,
         capabilities, catalog, adult_access_status, eligibility_conflict, trusted
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12::jsonb)
       ON CONFLICT (tenant_id, platform, creator_account_id)
       DO UPDATE SET profile_key = EXCLUDED.profile_key,
                     profile_approval = EXCLUDED.profile_approval,
                     profile_version = EXCLUDED.profile_version,
                     capabilities = EXCLUDED.capabilities,
                     catalog = EXCLUDED.catalog,
                     adult_access_status = EXCLUDED.adult_access_status,
                     eligibility_conflict = EXCLUDED.eligibility_conflict,
                     trusted = EXCLUDED.trusted,
                     updated_at = NOW()
       RETURNING id`,
      [
        id,
        account.tenantId,
        account.platform,
        account.creatorAccountId,
        account.profileKey,
        account.profileApproval,
        account.profileVersion,
        JSON.stringify(account.capabilities),
        JSON.stringify(account.catalog),
        account.adultAccessStatus,
        account.eligibilityConflict,
        JSON.stringify(account.trusted),
      ],
    );
    return result.rows[0].id;
  }

  private async writeMemory(
    client: Queryable,
    scope: { tenant_id: string; platform: string; creator_account_id: string; fan_id: string },
    drafts: MemoryDraft[],
  ) {
    for (const draft of drafts) {
      await client.query(
        `INSERT INTO chatter_memory (
           id, tenant_id, platform, creator_account_id, fan_id, field, value, source, verification_status, source_message_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (tenant_id, platform, creator_account_id, fan_id, field)
         DO UPDATE SET value = EXCLUDED.value,
                       source = EXCLUDED.source,
                       verification_status = EXCLUDED.verification_status,
                       source_message_id = EXCLUDED.source_message_id,
                       observed_at = NOW()`,
        [
          randomUUID(),
          scope.tenant_id,
          scope.platform,
          scope.creator_account_id,
          scope.fan_id,
          draft.field,
          draft.value,
          draft.source,
          draft.verification,
          draft.sourceMessageId,
        ],
      );
    }
  }
}
