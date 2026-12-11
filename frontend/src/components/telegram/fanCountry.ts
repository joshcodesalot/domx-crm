import type { TelegramFan } from '@/lib/api';

export function countryFlagEmoji(countryCode: string): string {
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return [...code]
    .map((char) => String.fromCodePoint(127397 + char.charCodeAt(0)))
    .join('');
}

export function fanCountry(fan: Pick<TelegramFan, 'kind' | 'countryCode' | 'countryName'> | null | undefined) {
  if (!fan || fan.kind === 'group' || fan.kind === 'channel') return null;
  const countryCode = fan.countryCode?.trim().toUpperCase() || '';
  const countryName = fan.countryName?.trim() || '';
  if (!/^[A-Z]{2}$/.test(countryCode) || !countryName) return null;
  return {
    countryCode,
    countryName,
    flag: countryFlagEmoji(countryCode),
  };
}
