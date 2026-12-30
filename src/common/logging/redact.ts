const SENSITIVE_KEYS = ['password', 'token', 'accesstoken', 'authorization', 'cookie', 'secret', 'jwt'];
const MAX_DEPTH = 8;

export const REDACTED = '[REDACTED]';

const isSensitive = (key: string) => {
  const lower = key.toLowerCase();
  return SENSITIVE_KEYS.some((k) => lower.includes(k));
};

/** Returns a copy of `value` with sensitive keys replaced by "[REDACTED]". */
export function redact<T>(value: T, depth = 0): T {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[Truncated]' as T;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;

  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitive(key) ? REDACTED : redact(v, depth + 1);
  }
  return out as T;
}
