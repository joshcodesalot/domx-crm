const FORMAL = new Set(['sie', 'ihnen', 'ihr', 'ihre', 'ihren', 'ihrem', 'ihrer']);

const SINGULAR_VERBS = new Set([
  'ist', 'hat', 'war', 'kommt', 'kam', 'arbeitet', 'sagt', 'sagte', 'meint', 'macht',
  'geht', 'ging', 'will', 'mag', 'kann', 'möchte', 'moechte', 'muss', 'darf', 'wird',
  'sieht', 'sah', 'weiß', 'weiss', 'wusste', 'bleibt', 'nimmt', 'nahm', 'gibt', 'gab',
  'liegt', 'steht', 'heißt', 'heisst', 'wohnt', 'schläft', 'schlaeft', 'schreibt',
  'ruft', 'fragt', 'antwortet', 'lacht', 'denkt', 'dachte', 'glaubt', 'findet',
  'braucht', 'verdient', 'kommt', 'hieß', 'hiess',
]);

const PLURAL_VERBS = new Set([
  'sind', 'haben', 'waren', 'kommen', 'kamen', 'arbeiten', 'sagen', 'sagten',
  'können', 'koennen', 'möchten', 'moechten', 'müssen', 'muessen', 'dürfen',
  'duerfen', 'werden', 'sehen', 'wissen', 'bleiben', 'nehmen', 'geben', 'wollen',
  'machen', 'gehen', 'gingen', 'seid',
]);

const GROUP_CUES = /\b(beide|zusammen|zu zweit|zu dritt|zu viert|alle|die leute|die zwei|die drei|miteinander|die beiden)\b/i;

function sentencesOf(text) {
  return String(text || '')
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function wordsOf(sentence) {
  const words = [];
  const re = /[A-Za-zÄÖÜäöüß]+/g;
  let match = re.exec(sentence);
  while (match) {
    words.push({ word: match[0], index: match.index });
    match = re.exec(sentence);
  }
  return words;
}

function isCapitalized(word) {
  const first = word[0];
  return first === first.toUpperCase() && first !== first.toLowerCase();
}

function isSentenceInitial(sentence, index) {
  return sentence.slice(0, index).trim() === '';
}

function checkInformalPronouns(text) {
  const failures = [];
  for (const sentence of sentencesOf(text)) {
    const words = wordsOf(sentence);
    for (let i = 0; i < words.length; i += 1) {
      const { word, index } = words[i];
      const lower = word.toLowerCase();
      if (!FORMAL.has(lower) || !isCapitalized(word)) continue;

      const initial = isSentenceInitial(sentence, index);
      if (lower === 'ihnen') {
        failures.push(word);
        continue;
      }

      if (!initial) {
        failures.push(word);
        continue;
      }

      const next = words[i + 1]?.word || '';
      const nextLower = next.toLowerCase();
      if (lower === 'sie') {
        if (SINGULAR_VERBS.has(nextLower) || GROUP_CUES.test(sentence)) continue;
        failures.push(word);
        continue;
      }

      const nextIsNoun = next && isCapitalized(next);
      if (nextIsNoun) {
        const later = words.slice(i + 2).map((entry) => entry.word.toLowerCase());
        if (later.some((verb) => SINGULAR_VERBS.has(verb)) || GROUP_CUES.test(sentence)) {
          continue;
        }
      }
      if (PLURAL_VERBS.has(nextLower) && GROUP_CUES.test(sentence)) continue;
      failures.push(word);
    }
  }

  return {
    status: failures.length ? 'FAIL' : 'PASS',
    matches: failures,
  };
}

module.exports = {
  checkInformalPronouns,
};
