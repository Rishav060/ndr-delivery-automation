/**
 * The only code that talks to the TMS.
 * - GET is safe to repeat, so it is retried.
 * - POST is sent once. A timeout or 5xx means "uncertain", not "failed".
 */
import { log } from '../log.ts';
import { RateLimiter } from './limiter.ts';

export class TmsError extends Error {
  status: number; // 0 = network failure or timeout
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export type PostResult =
  | { outcome: 'confirmed'; status: number; body: unknown }
  | { outcome: 'rejected'; status: number; body: unknown }
  | { outcome: 'uncertain'; status: number; body?: unknown };

export interface ClientOptions {
  baseUrl: string;
  apiKey?: string;
  limiter?: RateLimiter;
  timeoutMs?: number;
  backoffMs?: number;
  fetchFn?: typeof fetch;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Path without ids, safe for logs. */
const label = (path: string) => path.split('?')[0].replace(/(shipments|pincodes)\/[^/]+/, '$1/:id');

export class TmsClient {
  private o: Required<ClientOptions>;

  constructor(options: ClientOptions) {
    const url = new URL(options.baseUrl);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      throw new Error('TMS_BASE_URL must use https');
    }
    this.o = { apiKey: '', limiter: new RateLimiter(), timeoutMs: 30_000, backoffMs: 1000, fetchFn: fetch,
      ...options, baseUrl: options.baseUrl.replace(/\/$/, '') };
  }

  private async send(method: string, path: string, priority: 'high' | 'low', body?: unknown, idempotencyKey?: string) {
    await this.o.limiter.acquire(priority);
    const headers: Record<string, string> = { 'User-Agent': 'ndr-probe' };
    if (this.o.apiKey) headers.Authorization = `Bearer ${this.o.apiKey}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    try {
      const res = await this.o.fetchFn(this.o.baseUrl + path, {
        method, headers, redirect: 'manual', // never forward the key to another host
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
      const text = await res.text();
      let data: unknown = null;
      let isJson = true;
      try { data = JSON.parse(text); } catch { isJson = false; }
      log('tms_call', { method, path: label(path), status: res.status });
      return { status: res.status, data, isJson, retryAfter: Number(res.headers.get('retry-after')) || 0 };
    } catch {
      log('tms_call', { method, path: label(path), status: 0 });
      return { status: 0, data: null, isJson: false, retryAfter: 0 };
    }
  }

  async get(path: string, opts: { priority?: 'high' | 'low'; maxAttempts?: number } = {}): Promise<unknown> {
    const max = opts.maxAttempts ?? 6;
    for (let attempt = 1; ; attempt++) {
      const r = await this.send('GET', path, opts.priority ?? 'low');
      if (r.status >= 200 && r.status < 300 && r.isJson) return r.data;
      const retryable = r.status === 0 || r.status === 429 || r.status >= 500 || (r.status < 300 && !r.isJson);
      if (!retryable || attempt >= max) {
        throw new TmsError(`GET ${label(path)} failed (status ${r.status}, attempt ${attempt})`, r.status);
      }
      const backoff = this.o.backoffMs * 2 ** (attempt - 1) * (1 + Math.random() / 4);
      await sleep(Math.max(backoff, r.retryAfter * 1000));
    }
  }

  async post(path: string, body: unknown, idempotencyKey?: string): Promise<PostResult> {
    const r = await this.send('POST', path, 'high', body, idempotencyKey);
    // An HTML page with status 200 (a proxy or CDN error page) is not a confirmation.
    if (r.status >= 200 && r.status < 300 && r.isJson) return { outcome: 'confirmed', status: r.status, body: r.data };
    // 408 and 409 may mean the request was, or is being, applied.
    if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 409) return { outcome: 'rejected', status: r.status, body: r.data };
    return { outcome: 'uncertain', status: r.status, body: r.data };
  }
}
