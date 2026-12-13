const CONDITION = /\b(if|unless|only if|maybe|might|falls|sofern|nur wenn|wenn|ob)\b/i;

function parseAmount(raw) {
  const value = String(raw || '').trim();
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value)) {
    return Number(value.replace(/\./g, '').replace(',', '.'));
  }
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(value)) {
    return Number(value.replace(/,/g, ''));
  }
  if (/^\d+,\d{1,2}$/.test(value)) return Number(value.replace(',', '.'));
  if (/^\d+\.\d{1,2}$/.test(value)) return Number(value);
  if (/^\d+$/.test(value)) return Number(value);
  return Number.NaN;
}

function cents(amount) {
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

function blankSpans(text, spans) {
  const chars = String(text || '').split('');
  for (const span of spans) {
    for (let i = span.start; i < span.end && i < chars.length; i += 1) chars[i] = ' ';
  }
  return chars.join('');
}

function collect(text, patterns) {
  const found = [];
  for (const pattern of patterns) {
    const flags = pattern.re.flags.includes('g') ? pattern.re.flags : `${pattern.re.flags}g`;
    const re = new RegExp(pattern.re.source, flags);
    let match = re.exec(text);
    while (match) {
      const built = pattern.build(match);
      if (built) {
        found.push({
          start: match.index,
          end: match.index + match[0].length,
          key: built,
        });
      }
      if (match[0].length === 0) re.lastIndex += 1;
      match = re.exec(text);
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  let cursor = -1;
  for (const item of found) {
    if (item.start < cursor) continue;
    kept.push(item);
    cursor = item.end;
  }
  return kept;
}

function amountFrom(match) {
  const amount = parseAmount(match[1]);
  const value = cents(amount);
  return Number.isFinite(value) ? value : null;
}

const MONEY_PATTERNS = [
  { re: /€\s*(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)/g, currency: 'EUR' },
  { re: /(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*€/g, currency: 'EUR' },
  { re: /(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*euros?\b/gi, currency: 'EUR' },
  { re: /\bEUR\s*(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)/gi, currency: 'EUR' },
  { re: /(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*EUR\b/gi, currency: 'EUR' },
  { re: /\$\s*(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)/g, currency: 'USD' },
  { re: /(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*USD\b/gi, currency: 'USD' },
  { re: /\bUSD\s*(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)/gi, currency: 'USD' },
].map((pattern) => ({
  re: pattern.re,
  build(match) {
    const value = amountFrom(match);
    if (value == null) return null;
    return `${pattern.currency}:${value}`;
  },
}));

function durationKey(amount, unit) {
  const value = Number(String(amount).replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const name = unit.toLowerCase();
  if (/^(minuten|minutes|minute|mins|min)$/.test(name)) return `${value}:min`;
  if (/^(stunden|stunde|hours|hour|std)$/.test(name)) return `${value}:hour`;
  if (/^(sekunden|sekunde|seconds|second|secs|sec)$/.test(name)) return `${value}:sec`;
  return null;
}

const DURATION_PATTERNS = [
  {
    re: /(\d+(?:[.,]\d+)?)\s*(minuten|minutes|minute|mins|min|stunden|stunde|hours|hour|std|sekunden|sekunde|seconds|second|secs|sec)\b/gi,
    build(match) {
      return durationKey(match[1], match[2]);
    },
  },
];

const PERCENT_PATTERNS = [
  {
    re: /(\d+(?:[.,]\d+)?)\s*(?:%|prozent|percent)\b/gi,
    build(match) {
      const value = Number(String(match[1]).replace(',', '.'));
      return Number.isFinite(value) ? `${value}:pct` : null;
    },
  },
];

function hour24(hour, suffix) {
  let value = Number(hour);
  if (!Number.isFinite(value)) return null;
  const mark = String(suffix || '').toLowerCase();
  if (mark === 'pm' && value < 12) value += 12;
  if (mark === 'am' && value === 12) value = 0;
  if (value > 23) return null;
  return String(value).padStart(2, '0');
}

const TIME_PATTERNS = [
  {
    re: /\b([01]?\d|2[0-3]):([0-5]\d)\b/g,
    build(match) {
      return `${hour24(match[1])}:${match[2]}`;
    },
  },
  {
    re: /\b([01]?\d|2[0-3])\s*uhr\b/gi,
    build(match) {
      return `${hour24(match[1])}:00`;
    },
  },
  {
    re: /\b(\d{1,2})\s*(am|pm)\b/gi,
    build(match) {
      const hour = hour24(match[1], match[2]);
      return hour == null ? null : `${hour}:00`;
    },
  },
];

const DATE_PATTERNS = [
  {
    re: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    build(match) {
      return `${match[1]}-${match[2]}-${match[3]}`;
    },
  },
  {
    re: /\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/g,
    build(match) {
      const year = match[3] ? `:${match[3]}` : '';
      return `${Number(match[1])}.${Number(match[2])}${year}`;
    },
  },
];

const QUANTITY_PATTERNS = [
  {
    re: /\b(\d+)\s*(videos?|bilder|bildern|photos?|pics?|nachrichten|messages?)\b/gi,
    build(match) {
      const unit = /^(videos?|bilder|bildern|photos?|pics?)$/i.test(match[2])
        ? 'media'
        : 'message';
      return `${Number(match[1])}:${unit}`;
    },
  },
];

function multiset(items) {
  const map = new Map();
  for (const item of items) {
    map.set(item.key, (map.get(item.key) || 0) + 1);
  }
  return map;
}

function sameMultiset(left, right) {
  if (left.size !== right.size) return false;
  for (const [key, count] of left) {
    if (right.get(key) !== count) return false;
  }
  return true;
}

function currencyOf(key) {
  return String(key).split(':')[0];
}

function extractFacts(text) {
  const money = collect(text, MONEY_PATTERNS);
  let rest = blankSpans(text, money);
  const durations = collect(rest, DURATION_PATTERNS);
  rest = blankSpans(rest, durations);
  const percents = collect(rest, PERCENT_PATTERNS);
  rest = blankSpans(rest, percents);
  const times = collect(rest, TIME_PATTERNS);
  rest = blankSpans(rest, times);
  const dates = collect(rest, DATE_PATTERNS);
  rest = blankSpans(rest, dates);
  const quantities = collect(rest, QUANTITY_PATTERNS);
  return { money, durations, percents, times, dates, quantities };
}

function compareCommercial(source, translation) {
  const left = extractFacts(source);
  const right = extractFacts(translation);
  const details = [];

  const moneySame = sameMultiset(multiset(left.money), multiset(right.money));
  const leftCurrencies = multiset(left.money.map((item) => ({ key: currencyOf(item.key) })));
  const rightCurrencies = multiset(right.money.map((item) => ({ key: currencyOf(item.key) })));
  const currencySame = sameMultiset(leftCurrencies, rightCurrencies);
  if (!moneySame) {
    details.push(
      `prices ${left.money.map((item) => item.key).join(', ') || 'none'} vs ${right.money.map((item) => item.key).join(', ') || 'none'}`
    );
  }

  const groups = [
    ['durations', left.durations, right.durations],
    ['percents', left.percents, right.percents],
    ['times', left.times, right.times],
    ['dates', left.dates, right.dates],
    ['quantities', left.quantities, right.quantities],
  ];
  let otherSame = true;
  let otherPresent = false;
  for (const [name, sourceItems, translatedItems] of groups) {
    if (sourceItems.length || translatedItems.length) otherPresent = true;
    if (!sameMultiset(multiset(sourceItems), multiset(translatedItems))) {
      otherSame = false;
      details.push(
        `${name} ${sourceItems.map((item) => item.key).join(', ') || 'none'} vs ${translatedItems.map((item) => item.key).join(', ') || 'none'}`
      );
    }
  }

  const sourceHasPrice = left.money.length > 0;
  const conditionDropped = sourceHasPrice
    && CONDITION.test(source)
    && !CONDITION.test(translation);
  if (conditionDropped) {
    details.push('conditional offer became unconditional');
  }

  const moneyPresent = left.money.length > 0 || right.money.length > 0;
  const numbersPresent = moneyPresent || otherPresent;
  let numerical = 'NOT_APPLICABLE';
  if (numbersPresent) numerical = moneySame && otherSame && !conditionDropped ? 'PASS' : 'FAIL';
  let currency = 'NOT_APPLICABLE';
  if (moneyPresent) currency = currencySame && !conditionDropped ? 'PASS' : 'FAIL';

  return {
    numerical,
    currency,
    details,
    conditionDropped,
  };
}

module.exports = {
  parseAmount,
  extractFacts,
  compareCommercial,
};
