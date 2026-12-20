export const WAIT_MS = 360_000;

const TERMINAL_WITHOUT_REPLY = new Set(['failed', 'blocked', 'configuration_error']);

export type WaitStage = {
  id: string;
  stage: number;
  status: string;
  error_code: string | null;
  error_detail: string | null;
  created_at: string;
};

export type WaitAction = {
  source_message_id: string;
  status: string;
};

export type WaitSnapshot = {
  messages: Array<{ id?: string; kind: string }>;
  stages: WaitStage[];
  actions: WaitAction[];
  job_state: string | null;
};

export type WaitAssessment = {
  lines: string[];
  outcome: 'reply' | 'failed' | 'wait';
  detail: string | null;
};

function replyCount(messages: Array<{ kind: string }>): number {
  return messages.filter((message) => message.kind !== 'fan').length;
}

function latestFanMessageId(messages: Array<{ id?: string; kind: string }>): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].kind === 'fan' && messages[index].id) return messages[index].id ?? null;
  }
  return null;
}

function stageLine(stage: WaitStage): string {
  if (stage.status === 'running') return `stage ${stage.stage} running`;
  if (stage.status === 'failed') {
    const detail = stage.error_detail ? ` ${stage.error_detail}` : '';
    return `stage ${stage.stage} failed: ${stage.error_code ?? 'failed'}${detail}`;
  }
  return `stage ${stage.stage} ok`;
}

export function assessWait(
  beforeReplies: number,
  snapshot: WaitSnapshot,
  seenStageIds: ReadonlySet<string>,
): WaitAssessment {
  const lines = snapshot.stages
    .filter((stage) => !seenStageIds.has(stage.id))
    .sort((left, right) => left.created_at.localeCompare(right.created_at))
    .map(stageLine);
  if (replyCount(snapshot.messages) > beforeReplies) {
    return { lines, outcome: 'reply', detail: null };
  }
  const fanId = latestFanMessageId(snapshot.messages);
  const action = snapshot.actions.find(
    (row) => row.source_message_id === fanId && TERMINAL_WITHOUT_REPLY.has(row.status),
  );
  if (action) return { lines, outcome: 'failed', detail: `turn ${action.status}` };
  if (snapshot.job_state === 'failed') {
    const failed = [...snapshot.stages].reverse().find((stage) => stage.status === 'failed');
    const detail = failed?.error_detail ? ` ${failed.error_detail}` : '';
    return { lines, outcome: 'failed', detail: `turn failed: ${failed?.error_code ?? 'failed'}${detail}` };
  }
  return { lines, outcome: 'wait', detail: null };
}
