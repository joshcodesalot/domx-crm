import OpenAI from 'openai';
import { requireEnv } from './env.js';
import type { ModelClient, ModelUsage } from './workflow/model.js';

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_OPENROUTER_MODEL = 'cognitivecomputations/dolphin-mistral-24b-venice-edition';

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    client = new OpenAI({
      apiKey: requireEnv('OPENROUTER_API_KEY'),
      baseURL: OPENROUTER_BASE_URL,
      timeout: 90_000,
    });
  }
  return client;
}

function readOutputText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
        return part.text;
      }
      return '';
    })
    .join('');
}

export function readUsage(usage: unknown): ModelUsage | null {
  if (!usage || typeof usage !== 'object') return null;
  const record = usage as Record<string, unknown>;
  const cost = typeof record.cost === 'number' ? record.cost : null;
  return {
    prompt_tokens: typeof record.prompt_tokens === 'number' ? record.prompt_tokens : null,
    completion_tokens: typeof record.completion_tokens === 'number' ? record.completion_tokens : null,
    total_tokens: typeof record.total_tokens === 'number' ? record.total_tokens : null,
    cost,
  };
}

export async function createResponse({
  input,
  model,
  maxTokens,
}: {
  input: Array<{ role: 'system' | 'user'; content: string }>;
  model?: string;
  maxTokens?: number;
}): Promise<{ outputText: string; usage: ModelUsage | null }> {
  const response = await getClient().chat.completions.create({
    model: model || process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL,
    messages: input,
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
  });
  return {
    outputText: readOutputText(response.choices[0]?.message?.content),
    usage: readUsage(response.usage),
  };
}

export function activeModelName(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
}

export function createModelClient(): ModelClient {
  const maxTokens = Number(process.env.OPENROUTER_MAX_OUTPUT_TOKENS ?? 800);
  return async ({ messages, maxTokens: requested }) =>
    createResponse({
      input: messages,
      maxTokens: requested || (Number.isFinite(maxTokens) ? maxTokens : 800),
    });
}
