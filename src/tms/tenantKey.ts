/** Helpers for the one-time tenant call. Nothing here prints a key. */
const KEY_FIELDS = ['api_key', 'apikey', 'key', 'token'];

/** First non-empty string under a known field name, at any depth. */
export function findKey(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  if (!Array.isArray(body)) {
    for (const [k, v] of Object.entries(body)) {
      if (KEY_FIELDS.includes(k.toLowerCase()) && typeof v === 'string' && v) return v;
    }
  }
  for (const v of Object.values(body)) {
    const found = findKey(v);
    if (found) return found;
  }
  return null;
}

/** Must be safe to send as a header and to write on one .env line. The exact format is not documented. */
export function isValidKey(key: string): boolean {
  return /^[A-Za-z0-9._~+/=-]{8,512}$/.test(key);
}

export function scrub(text: string): string {
  return text
    .replace(/(bearer\s+)\S+/gi, '$1<redacted>')
    .replace(/\S+@\S+/g, '<email>')
    .replace(/\+?\d[\d\s-]{3,}\d/g, '<num>')
    .replace(/\b(?=[A-Za-z0-9._-]*\d)[A-Za-z0-9._-]{12,}/g, '<redacted>')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '<redacted>')
    .slice(0, 200);
}

/** Safe summary of an error body: field names, plus scrubbed text of the usual error fields. */
export function describeError(body: unknown): string {
  if (!body || typeof body !== 'object') return 'no JSON body';
  const b = body as Record<string, unknown>;
  const parts = [`fields: ${Object.keys(b).map(scrub).join(', ') || 'none'}`];
  for (const k of ['error', 'message', 'code', 'detail']) {
    const v = b[k];
    if (typeof v === 'string') parts.push(`${k}: ${scrub(v)}`);
  }
  return parts.join('; ');
}
