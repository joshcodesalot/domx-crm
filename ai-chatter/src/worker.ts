import PgBoss from 'pg-boss';
import { redactSecrets } from './redact.js';
import { requireEnv } from './env.js';
import { nudgeDelayMs } from './workflow/nudge.js';
import { needsReply, runNudge, runTurn, store } from './turn.js';

export const QUEUE = 'conversation-turn';
const QUEUE_OPTIONS = {
  name: QUEUE,
  policy: 'stately' as const,
  retryLimit: 2,
  retryDelay: 5,
  expireInSeconds: 480,
};

function queueErrorText(error: unknown): string {
  if (error instanceof Error) return redactSecrets(error.message);
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return redactSecrets(error.message);
  }
  return 'queue error';
}

type TurnJob = { conversationId: string; operatorChannel?: boolean; nudge?: boolean };

async function enqueue(boss: PgBoss, conversationId: string, operatorChannel = false): Promise<void> {
  const jobId = await boss.send(QUEUE, { conversationId, operatorChannel }, { singletonKey: conversationId });
  if (!jobId) console.error('ai-chatter job not queued', { conversation_id: conversationId });
}

async function enqueueNudge(
  boss: PgBoss,
  conversationId: string,
  fanMessageId: string,
  operatorChannel: boolean,
): Promise<void> {
  const jobId = await boss.send(
    QUEUE,
    { conversationId, operatorChannel, nudge: true },
    {
      singletonKey: `${conversationId}:nudge:${fanMessageId}`,
      startAfter: new Date(Date.now() + nudgeDelayMs()),
    },
  );
  if (!jobId) console.error('ai-chatter nudge not queued', { conversation_id: conversationId });
}

export async function startBoss(): Promise<PgBoss> {
  const boss = new PgBoss(requireEnv('DATABASE_URL'));
  boss.on('error', (error) => {
    console.error('ai-chatter queue error', queueErrorText(error));
  });
  await boss.start();
  const existing = await boss.getQueue(QUEUE);
  if (!existing) await boss.createQueue(QUEUE, QUEUE_OPTIONS);
  await boss.updateQueue(QUEUE, QUEUE_OPTIONS);
  await boss.work<TurnJob>(QUEUE, async (jobs) => {
    const batch = Array.isArray(jobs) ? jobs : [jobs];
    for (const job of batch) {
      const conversationId = job.data?.conversationId;
      if (!conversationId) continue;
      const operatorChannel = job.data?.operatorChannel === true;
      if (job.data?.nudge === true) {
        await runNudge(conversationId, operatorChannel);
        continue;
      }
      const result = await runTurn(conversationId, operatorChannel);
      if (result === 'sent') {
        const state = await store.getState(conversationId);
        if (state?.latestFanMessageId) {
          await enqueueNudge(boss, conversationId, state.latestFanMessageId, operatorChannel);
        }
      }
      if (result === 'stale' || (result === 'done' && (await needsReply(conversationId)))) {
        await enqueue(boss, conversationId, operatorChannel);
      }
    }
  });
  return boss;
}

export async function enqueueTurn(boss: PgBoss, conversationId: string, operatorChannel = false): Promise<void> {
  await enqueue(boss, conversationId, operatorChannel);
}
