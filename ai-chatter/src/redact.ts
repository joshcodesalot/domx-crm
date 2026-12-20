const SECRET = /sk-or-[A-Za-z0-9_-]+|Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;

export function redactText(value: string): string {
  return value.replace(SECRET, '[redacted]');
}

export function redactSecrets(value: string): string {
  return redactText(value).slice(0, 500);
}

export function providerErrorDetail(error: unknown): string {
  if (!error || typeof error !== 'object') return 'model request failed';
  const record = error as { status?: unknown; message?: unknown; error?: { message?: unknown } };
  const status = typeof record.status === 'number' ? String(record.status) : '';
  const nested = typeof record.error?.message === 'string' ? record.error.message : '';
  const message = typeof record.message === 'string' ? record.message : nested;
  const text = [status, message].filter(Boolean).join(' ').trim();
  return redactSecrets(text || 'model request failed');
}
