export type BudgetInput = {
  instructions: string;
  pinned: string;
  history: string;
  prior: string;
  contextLimit: number;
  maxCompletion: number;
};

export type BudgetFit = {
  userData: string;
  estimatedPromptTokens: number;
  historyKept: string;
};

const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function fitPromptBudget(input: BudgetInput): BudgetFit {
  const completionReserve = Math.max(1, input.maxCompletion);
  const available = input.contextLimit - completionReserve;
  const fixed = `${input.instructions}\n${input.pinned}\n${input.prior}`;
  if (estimateTokens(fixed) > available) {
    throw new Error('instruction budget exceeded');
  }
  const historyBlocks = input.history
    ? input.history.split('\n---\n').filter((block) => block.trim())
    : [];
  const kept: string[] = [];
  for (let i = historyBlocks.length - 1; i >= 0; i -= 1) {
    const next = [historyBlocks[i], ...kept].join('\n---\n');
    const candidate = `${fixed}\n${next}`;
    if (estimateTokens(candidate) > available && kept.length) break;
    if (estimateTokens(candidate) > available) break;
    kept.unshift(historyBlocks[i]);
  }
  const historyKept = kept.join('\n---\n');
  const userData = [input.pinned, historyKept, input.prior].filter((part) => part.trim()).join('\n\n');
  return {
    userData,
    estimatedPromptTokens: estimateTokens(`${input.instructions}\n${userData}`),
    historyKept,
  };
}
