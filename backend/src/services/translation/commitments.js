const HEDGE = /\b(can check|i can check|i'll check|i will check|maybe|might|whether|mal schauen|kann schauen|schauen,\s*ob|ob ich|ob du|if i have)\b/i;
const GUARANTEE = /\b(auf jeden fall(?!\s+nicht)|garantiert|versprochen|definitiv(?!\s+nicht)|ganz sicher(?!\s+nicht)|i promise|guaranteed|definitely(?!\s+not)|for sure)\b/i;
const CONFIRMED = /\b(i have time|i'm free|i am free|i will send|i'll send|booked|confirmed|du bekommst|ich schicke|hab ich zeit|habe ich zeit|ich habe zeit|morgen hab ich zeit)\b/i;
const CONDITIONAL = /\b(if you|if i|when you|falls|wenn|sofern|nur wenn|only if)\b/i;
const INTENTION = /\b(i want to|i'd like|i would like|i'll try|i will try|ich würde|ich wuerde|ich versuch)\b/i;

const TOPICS = [
  { id: 'video_call', re: /\b(video\s*calls?|videocalls?|videoanruf|videoanrufe|videocall)\b/i },
  { id: 'voice_call', re: /\b(voice\s*calls?|phone\s*calls?|sprachanruf|telefonat|anrufen|ruf mich)\b/i },
  { id: 'refund', re: /\b(refunds?|erstatt\w*|geld zurück|geld zurueck)\b/i },
  { id: 'discount', re: /\b(discounts?|rabatt|rabatte)\b/i },
  { id: 'appointment', re: /\b(appointments?|termine|termin)\b/i },
  { id: 'custom_content', re: /\b(custom video|custom content|maßanfertigung|massanfertigung|extra video für dich|extra video fuer dich)\b/i },
];

function commitmentLevel(text) {
  const source = String(text || '');
  let level = 0;
  if (INTENTION.test(source)) level = 2;
  if (CONDITIONAL.test(source)) level = Math.max(level, 3);
  if (CONFIRMED.test(source)) level = 4;
  if (GUARANTEE.test(source)) level = 5;
  if (HEDGE.test(source)) level = Math.min(level, 1);
  if (/\b(can check|kann schauen|mal schauen|ob ich)\b/i.test(source)) {
    level = Math.max(level, 1);
    level = Math.min(level, 1);
  }
  return level;
}

function topicsIn(text) {
  const source = String(text || '');
  return TOPICS.filter((topic) => topic.re.test(source)).map((topic) => topic.id);
}

function compareCommitments(source, translation) {
  const sourceLevel = commitmentLevel(source);
  const outputLevel = commitmentLevel(translation);
  const sourceTopics = new Set(topicsIn(source));
  const introduced = topicsIn(translation).filter((topic) => !sourceTopics.has(topic));
  const strengthened = outputLevel > sourceLevel;
  if (!strengthened && introduced.length === 0) {
    const applicable = sourceLevel > 0 || outputLevel > 0 || sourceTopics.size > 0;
    return {
      status: applicable ? 'PASS' : 'NOT_APPLICABLE',
      sourceLevel,
      outputLevel,
      introduced,
      reason: null,
    };
  }
  const reason = [
    strengthened ? `commitment rose from ${sourceLevel} to ${outputLevel}` : '',
    introduced.length ? `introduced ${introduced.join(', ')}` : '',
  ].filter(Boolean).join('; ');
  return {
    status: 'FAIL',
    sourceLevel,
    outputLevel,
    introduced,
    reason,
  };
}

module.exports = {
  commitmentLevel,
  compareCommitments,
};
