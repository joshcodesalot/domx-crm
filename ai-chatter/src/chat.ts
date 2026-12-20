import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { serviceRoot } from './env.js';
import { assessWait, WAIT_MS, type WaitSnapshot } from './wait.js';

type Note = { field: string; value: string; verification?: string };
type Conversation = {
  conversation_id: string;
  phase: string;
  version: number;
  messages: Array<{ id: string; kind: string; text: string; delivery_status?: string }>;
  notes: Note[];
  stages: WaitSnapshot['stages'];
  actions: WaitSnapshot['actions'];
  job_state: string | null;
};

const sessionPath = path.join(serviceRoot, '.chat-session.json');
const baseUrl = `http://127.0.0.1:${process.env.PORT || 4100}`;

function readSession(): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(sessionPath, 'utf8')) as { conversationId?: string };
    return parsed.conversationId || null;
  } catch {
    return null;
  }
}

function writeSession(conversationId: string) {
  fs.writeFileSync(sessionPath, JSON.stringify({ conversationId }));
}

function clearSession() {
  fs.rmSync(sessionPath, { force: true });
}

function serviceToken(): string {
  const token = process.env.AI_CHATTER_SERVICE_TOKEN?.trim();
  if (!token) throw new Error('AI_CHATTER_SERVICE_TOKEN is not set');
  return token;
}

async function api<T>(pathname: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${pathname}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${serviceToken()}`,
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new Error(`Cannot reach ${baseUrl}. Start the API with npm run dev.`);
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!response.ok) {
    throw new Error(body.code || body.error || `Request failed (${response.status})`);
  }
  return body;
}

async function getConversation(id: string): Promise<Conversation> {
  return api<Conversation>(`/v1/conversations/${id}`);
}

function replyCount(conversation: Conversation | null): number {
  return conversation?.messages.filter((message) => message.kind !== 'fan').length ?? 0;
}

function printReply(before: Conversation | null, after: Conversation) {
  const previousReplies = replyCount(before);
  const reply = after.messages.filter((message) => message.kind !== 'fan').slice(previousReplies).at(-1);
  const phaseBefore = before?.phase ?? 'Connect';
  const phaseLabel = phaseBefore === after.phase ? after.phase : `${phaseBefore} → ${after.phase}`;
  const delivery = reply?.delivery_status && reply.delivery_status !== 'confirmed' ? ` ${reply.delivery_status}` : '';
  console.log(`bot [${phaseLabel}]${delivery} ${reply?.text ?? '(no reply text)'}`);

  const previousNotes = new Map((before?.notes ?? []).map((note) => [note.field, note.value]));
  for (const note of after.notes) {
    if (previousNotes.get(note.field) !== note.value) {
      console.log(`note: ${note.field} = ${note.value} (${note.verification ?? 'unknown'})`);
    }
  }
}

async function waitForReply(conversationId: string, before: Conversation | null): Promise<Conversation> {
  const started = Date.now();
  const baseline = replyCount(before);
  const seen = new Set((before?.stages ?? []).map((stage) => stage.id));
  while (Date.now() - started < WAIT_MS) {
    const current = await getConversation(conversationId);
    const assessment = assessWait(baseline, {
      messages: current.messages ?? [],
      stages: current.stages ?? [],
      actions: current.actions ?? [],
      job_state: current.job_state ?? null,
    }, seen);
    for (const stage of current.stages ?? []) seen.add(stage.id);
    for (const line of assessment.lines) console.log(line);
    if (assessment.outcome === 'reply') return current;
    if (assessment.outcome === 'failed') throw new Error(assessment.detail ?? 'turn failed');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for a reply');
}

async function sendLine(text: string) {
  const conversationId = readSession();
  const before = conversationId ? await getConversation(conversationId) : null;
  const queued = await api<{ conversation_id: string }>('/v1/events', {
    method: 'POST',
    body: JSON.stringify({
      text,
      tenant_id: process.env.AI_CHATTER_TENANT_ID,
      platform: process.env.AI_CHATTER_PLATFORM,
      creator_account_id: process.env.AI_CHATTER_CREATOR_ACCOUNT_ID,
      fan_id: process.env.AI_CHATTER_FAN_ID,
      profile_key: process.env.AI_CHATTER_PROFILE_KEY,
      profile_approval: process.env.AI_CHATTER_PROFILE_APPROVAL,
      capabilities: { send_reply: true },
      operator_channel: true,
    }),
  });
  writeSession(queued.conversation_id);
  const after = await waitForReply(queued.conversation_id, before);
  printReply(before, after);
}

async function showNotes() {
  const conversationId = readSession();
  if (!conversationId) {
    console.log('(none)');
    return;
  }
  const conversation = await getConversation(conversationId);
  if (!conversation.notes.length) {
    console.log('(none)');
    return;
  }
  for (const note of conversation.notes) {
    console.log(`${note.field} = ${note.value}`);
  }
}

async function showState() {
  const conversationId = readSession();
  if (!conversationId) {
    console.log('phase: kyc');
    console.log('no conversation yet');
    return;
  }
  const conversation = await getConversation(conversationId);
  console.log(`phase: ${conversation.phase}`);
  console.log(`version: ${conversation.version}`);
}

function explainPayment() {
  console.log('A fan payment claim is not verification. Confirmed payment has to come from a trusted account record.');
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'you> ' });
console.log('AI chatter tester. Commands: /notes /state /buy /reset /quit');
console.log(`Operator page: ${baseUrl}/hq`);
console.log('Set AI_CHATTER_SERVICE_TOKEN and the account fields in .env.example before sending.');
rl.prompt();

rl.on('line', (line) => {
  const text = line.trim();
  rl.pause();
  const run = (async () => {
    if (!text) return;
    if (text === '/quit') {
      rl.close();
      return;
    }
    if (text === '/reset') {
      clearSession();
      console.log('new conversation');
      return;
    }
    if (text === '/notes') {
      await showNotes();
      return;
    }
    if (text === '/state') {
      await showState();
      return;
    }
    if (text === '/buy') {
      explainPayment();
      return;
    }
    await sendLine(text);
  })();

  run
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
    })
    .finally(() => {
      if (text === '/quit') return;
      rl.resume();
      rl.prompt();
    });
});

rl.on('close', () => {
  process.exit(0);
});
