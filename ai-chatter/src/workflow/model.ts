export type ModelUsage = {
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost: number | null;
};

export type ModelClient = (request: {
  stage: 1 | 2 | 3;
  messages: Array<{ role: 'system' | 'user'; content: string }>;
  maxTokens: number;
}) => Promise<{ outputText: string; usage: ModelUsage | null }>;
