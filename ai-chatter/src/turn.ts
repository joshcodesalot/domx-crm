import path from 'node:path';
import { pool } from './db/pool.js';
import { serviceRoot } from './env.js';
import { PgStore } from './store/pgStore.js';
import { createModelClient } from './openrouter.js';
import { runConversation, type RunDeps } from './workflow/run.js';

const store = new PgStore(pool);

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function productionDeps(): RunDeps {
  return {
    model: createModelClient(),
    profileRoot: path.join(serviceRoot, 'content', 'profiles'),
    contextLimit: numberFromEnv('OPENROUTER_CONTEXT_LIMIT', 32768),
    maxOutputTokens: numberFromEnv('OPENROUTER_MAX_OUTPUT_TOKENS', 800),
  };
}

export type TurnTick = 'skip' | 'done' | 'stale' | 'sent';

export async function runTurn(conversationId: string, operatorChannel = false): Promise<TurnTick> {
  const deps = productionDeps();
  if (operatorChannel) deps.operatorChannel = true;
  const result = await runConversation(store, conversationId, deps);
  if (result.status === 'failed' && result.retryable) {
    throw new Error(`AI chatter stage failed: ${result.code ?? 'failed'}`);
  }
  if (result.status === 'stale' || result.needsReply) return 'stale';
  if (result.status === 'done' && result.sent) return 'sent';
  if (result.status === 'done') return 'done';
  return 'skip';
}

export async function runNudge(conversationId: string, operatorChannel = false): Promise<void> {
  const deps = productionDeps();
  deps.nudge = true;
  if (operatorChannel) deps.operatorChannel = true;
  const result = await runConversation(store, conversationId, deps);
  if (result.status === 'failed' && result.retryable) {
    throw new Error(`AI chatter stage failed: ${result.code ?? 'failed'}`);
  }
}

export async function needsReply(conversationId: string): Promise<boolean> {
  const state = await store.getState(conversationId);
  if (!state?.latestFanMessageId) return false;
  const acted = await store.hasAction(conversationId, state.latestFanMessageId);
  return !acted;
}

export { store };
