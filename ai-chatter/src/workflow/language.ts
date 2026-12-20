export type ReplyLanguage = 'en' | 'de' | 'other' | 'unknown';

export type LanguageDecision = {
  replyLanguage: ReplyLanguage;
  reason: string;
  preferredLanguage: string | null;
  currentConversationLanguage: ReplyLanguage;
  explicit: boolean;
};

const BORROWED = new Set([
  'okay',
  'ok',
  'k',
  'hey',
  'hi',
  'hello',
  'lol',
  'lmao',
  'wow',
  'yes',
  'no',
  'yeah',
  'yep',
  'nah',
  'thanks',
  'thank',
  'you',
  'thx',
  'cool',
  'nice',
  'please',
  'pls',
  'sorry',
  'bye',
  'hmm',
  'hm',
  'haha',
  'hahaha',
  'omg',
  'btw',
  'idk',
  'imo',
]);

const GERMAN_WORDS = new Set([
  'ich',
  'und',
  'das',
  'die',
  'der',
  'den',
  'dem',
  'nicht',
  'ein',
  'eine',
  'ist',
  'du',
  'mir',
  'mich',
  'dich',
  'dir',
  'bitte',
  'danke',
  'kann',
  'kannst',
  'was',
  'wie',
  'wir',
  'auch',
  'mit',
  'auf',
  'fuer',
  'für',
  'dass',
  'mein',
  'deine',
  'hallo',
  'ja',
  'nein',
  'oder',
  'aber',
  'wenn',
  'dann',
  'schon',
  'noch',
  'mal',
  'jetzt',
  'heute',
  'morgen',
  'den',
  'unterschied',
  'erklaeren',
  'erklären',
]);

const ENGLISH_WORDS = new Set([
  'the',
  'and',
  'you',
  'your',
  'what',
  'how',
  'this',
  'that',
  'please',
  'can',
  'would',
  'have',
  'with',
  'for',
  'just',
  'like',
  'want',
  'are',
  'was',
  'were',
  'explain',
  'english',
  'about',
  'from',
  'they',
  'them',
  'my',
  'me',
  'it',
  'is',
  'to',
  'of',
  'in',
  'on',
  'do',
  'did',
  'not',
]);

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "'").trim();
}

function tokens(text: string): string[] {
  return normalize(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function explicitLanguage(text: string): { language: 'en' | 'de'; standing: boolean } | null {
  const value = normalize(text);
  const standing = /\b(always|immer|only|nur|from now on)\b/.test(value);
  if (
    /\b(reply|respond|talk|answer|write|explain|erklaer\w*|erklär\w*|antworte\w*)\b[\s\S]{0,40}\b(in english|auf englisch)\b/.test(value) ||
    /\b(in english|auf englisch)\b/.test(value) ||
    /\b(only|always|immer) english\b/.test(value)
  ) {
    if (/\bgerman\b|\bdeutsch\b/.test(value) && !/\benglish\b|\benglisch\b/.test(value)) {
      return { language: 'de', standing };
    }
    return { language: 'en', standing };
  }
  if (
    /\b(auf deutsch|in german|auf deutsch bitte)\b/.test(value) ||
    /\b(antworte\w*|reply|respond|write)\b[\s\S]{0,40}\b(auf deutsch|in german|deutsch)\b/.test(value) ||
    /\b(nur|immer|always|only) deutsch\b/.test(value)
  ) {
    return { language: 'de', standing };
  }
  return null;
}

function isBorrowedOnly(text: string): boolean {
  const words = tokens(text);
  if (!words.length) return false;
  return words.every((word) => BORROWED.has(word));
}

function scoreLanguage(text: string): { de: number; en: number } {
  let de = 0;
  let en = 0;
  if (/[äöüÄÖÜß]/.test(text)) de += 2;
  for (const word of tokens(text)) {
    if (GERMAN_WORDS.has(word)) de += 1;
    if (ENGLISH_WORDS.has(word)) en += 1;
  }
  return { de, en };
}

function asLanguage(value: string | null | undefined): ReplyLanguage {
  if (value === 'en' || value === 'de' || value === 'other' || value === 'unknown') return value;
  return 'unknown';
}

export function selectReplyLanguage(input: {
  latestMessage: string;
  preferredLanguage: string | null;
  currentConversationLanguage: string | null;
}): LanguageDecision {
  const established = asLanguage(input.currentConversationLanguage ?? input.preferredLanguage);
  const explicit = explicitLanguage(input.latestMessage);
  if (explicit) {
    return {
      replyLanguage: explicit.language,
      reason: explicit.standing ? 'explicit standing language request' : 'explicit language request',
      preferredLanguage: explicit.standing ? explicit.language : null,
      currentConversationLanguage: explicit.language,
      explicit: true,
    };
  }
  if (isBorrowedOnly(input.latestMessage)) {
    const kept = established === 'unknown' ? 'unknown' : established;
    return {
      replyLanguage: kept,
      reason: 'borrowed word does not switch language',
      preferredLanguage: null,
      currentConversationLanguage: kept,
      explicit: false,
    };
  }
  const words = tokens(input.latestMessage);
  const score = scoreLanguage(input.latestMessage);
  const clearGerman = (score.de >= 2 && score.de > score.en) || (words.length <= 2 && score.de > score.en && score.de > 0);
  const clearEnglish = (score.en >= 2 && score.en > score.de) || (words.length <= 2 && score.en > score.de && score.en > 0);
  if (clearGerman) {
    return {
      replyLanguage: 'de',
      reason: 'latest clear conversation language is German',
      preferredLanguage: null,
      currentConversationLanguage: 'de',
      explicit: false,
    };
  }
  if (clearEnglish) {
    return {
      replyLanguage: 'en',
      reason: 'latest clear conversation language is English',
      preferredLanguage: null,
      currentConversationLanguage: 'en',
      explicit: false,
    };
  }
  const kept = established === 'unknown' ? 'unknown' : established;
  return {
    replyLanguage: kept,
    reason: kept === 'unknown' ? 'language unknown' : 'kept established conversation language',
    preferredLanguage: null,
    currentConversationLanguage: kept,
    explicit: false,
  };
}
