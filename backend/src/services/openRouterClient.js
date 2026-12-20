const OpenAI = require('openai');

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_OPENROUTER_MODEL = 'cognitivecomputations/dolphin-mistral-24b-venice-edition';

let client = null;

function getClient() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not set');
  }
  if (!client) {
    client = new OpenAI({
      apiKey,
      baseURL: OPENROUTER_BASE_URL,
    });
  }
  return client;
}

function readOutputText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      return '';
    })
    .join('');
}

async function createResponse({ input, model, temperature, top_p, timeoutMs } = {}) {
  const resolvedModel = model || process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL;
  const request = {
    model: resolvedModel,
    messages: input,
  };
  if (typeof temperature === 'number') request.temperature = temperature;
  if (typeof top_p === 'number') request.top_p = top_p;
  const options = {};
  if (timeoutMs) {
    options.timeout = timeoutMs;
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      options.signal = AbortSignal.timeout(timeoutMs);
    }
  }

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await getClient().chat.completions.create(request, options);
      const outputText = readOutputText(response.choices?.[0]?.message?.content);
      return {
        outputText,
        usage: response.usage || null,
        model: resolvedModel,
      };
    } catch (error) {
      lastError = error;
      const status = error?.status || error?.statusCode;
      if (status === 429 && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

module.exports = {
  OPENROUTER_BASE_URL,
  DEFAULT_OPENROUTER_MODEL,
  createResponse,
};
