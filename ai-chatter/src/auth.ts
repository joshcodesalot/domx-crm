import { timingSafeEqual } from 'node:crypto';

export function authorizeServiceToken(
  header: string | undefined,
  expected: string | undefined,
): 'ok' | 'missing' | 'rejected' {
  const token = expected?.trim() ?? '';
  if (!token) return 'missing';
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  if (!match) return 'rejected';
  const got = Buffer.from(match[1]);
  const exp = Buffer.from(token);
  if (got.length !== exp.length) return 'rejected';
  return timingSafeEqual(got, exp) ? 'ok' : 'rejected';
}
