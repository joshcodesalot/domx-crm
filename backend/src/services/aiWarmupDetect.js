const { keywordMatches } = require('./contentModeration');
const { looksGerman } = require('./suggestReply');

const BOT_WORDS = ['bot', 'bots', 'KI', 'AI', 'chatgpt', 'gpt'];
const BOT_PHRASES = [
  'a.i.',
  'k.i.',
  'are you real',
  'are you a bot',
  'are you ai',
  'are you an ai',
  'are you a real person',
  'is this a bot',
  'is this ai',
  'bist du echt',
  'bist du ein bot',
  'bist du eine ki',
  'bist du ki',
  'bist du ai',
  'bist du real',
  'bist du ein mensch',
];

const ESCALATION_PHRASES = [
  'refund',
  'chargeback',
  'rückerstattung',
  'geld zurück',
  'rueckerstattung',
  'meet up',
  'meetup',
  'meet in person',
  'in person',
  'real life',
  'treffen wir uns',
  'persönlich treffen',
  'police',
  'lawyer',
  'anwalt',
  'klage',
  'i will kill',
  'kill you',
  'underage',
  'minderjährig',
  'minderjaehrig',
  'i am 15',
  'i am 16',
  'i am 17',
  "i'm 15",
  "i'm 16",
  "i'm 17",
  'ich bin 15',
  'ich bin 16',
  'ich bin 17',
];

const UPSELL_PHRASES = [
  'unlock',
  'ppv',
  'how much',
  'what does it cost',
  'price',
  'buy',
  'purchase',
  'custom video',
  'custom pic',
  'kaufen',
  'freischalten',
  'preis',
  'wie viel kostet',
  'was kostet',
  'kostenpflichtig',
];

function normalizeText(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsPhrase(text, phrase) {
  const haystack = normalizeText(text).toLowerCase();
  const needle = String(phrase || '')
    .trim()
    .toLowerCase();
  if (!haystack || !needle) return false;
  if (needle.includes(' ') || needle.includes('.') || needle.includes("'")) {
    return haystack.includes(needle);
  }
  return keywordMatches(haystack, needle, 'whole_word', false);
}

function detectBotCheck(text) {
  const value = normalizeText(text);
  if (!value) return false;
  for (const phrase of BOT_PHRASES) {
    if (containsPhrase(value, phrase)) return true;
  }
  for (const word of BOT_WORDS) {
    if (keywordMatches(value, word, 'whole_word', false)) return true;
  }
  return false;
}

function detectEscalation(text) {
  const value = normalizeText(text);
  if (!value) return null;
  for (const phrase of ESCALATION_PHRASES) {
    if (containsPhrase(value, phrase)) return phrase;
  }
  return null;
}

function detectReadyToUpsell(text) {
  const value = normalizeText(text);
  if (!value) return false;
  for (const phrase of UPSELL_PHRASES) {
    if (containsPhrase(value, phrase)) return true;
  }
  return false;
}

function presetLanguage(text, platform) {
  const lookupPlatform = platform === '4based' ? 'maloum' : platform;
  if (looksGerman(text, lookupPlatform)) return 'de';
  if (platform === 'fansly') return 'en';
  const source = normalizeText(text);
  if (!source) return platform === 'fansly' ? 'en' : 'de';
  return looksGerman(source, lookupPlatform) ? 'de' : 'en';
}

function presetReply(text, platform) {
  return presetLanguage(text, platform) === 'de'
    ? "haha nein, ich bin's wirklich was machst du so?"
    : "haha no it's really me what are you up to?";
}

function replyDelayMs(text, random = Math.random) {
  const length = normalizeText(text).length;
  const base = 12000 + Math.floor(random() * 18000);
  const extra = Math.min(15000, Math.floor(length / 8) * 1000);
  return Math.min(45000, Math.max(12000, base + extra));
}

function followUpDelayMs(random = Math.random) {
  return 4000 + Math.floor(random() * 8000);
}

function latestUnrepliedFanTurn(messages) {
  const rows = Array.isArray(messages) ? messages.filter(Boolean) : [];
  if (rows.length === 0) return null;
  const last = rows[rows.length - 1];
  if (!last || last.role !== 'user') return null;

  const fanMessages = [];
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (!row || row.role !== 'user') break;
    fanMessages.unshift(row);
  }
  return {
    last,
    fanMessages,
    text: fanMessages
      .map((row) => String(row.content || '').trim())
      .filter(Boolean)
      .join('\n'),
    inboundId: last.id ? String(last.id) : '',
  };
}

module.exports = {
  BOT_WORDS,
  BOT_PHRASES,
  detectBotCheck,
  detectEscalation,
  detectReadyToUpsell,
  presetLanguage,
  presetReply,
  replyDelayMs,
  followUpDelayMs,
  latestUnrepliedFanTurn,
  containsPhrase,
};
