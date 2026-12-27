/** Runs against a FAKE TMS with made-up records. It proves our logic, not the real TMS behaviour. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';
import { parsePage } from '../src/tms/page.ts';

process.env.LOG_SILENT = '1';

const record = (i: number) => ({
  ndr_id: `NDR${i}`, awb: `AWB${i}`, brand: 'TestBrand', reason_code: 'ADDRESS_ISSUE', attempt_no: 1,
  attempted_at: '2026-01-01T00:00:00Z', customer: { name: 'Zed Person', phone: '9000000000' },
  address: { line1: '1 Fake Street', city: 'Pune', pincode: '411000' },
});

/** `script` lists failures to return before answering normally. */
async function fakeTms(total: number, script: number[] = []) {
  const state = { calls: [] as string[], records: Array.from({ length: total }, (_, i) => record(i)) };
  const server = createServer((req, res) => {
    state.calls.push(`${req.method} ${req.url}`);
    const send = (code: number, body: unknown, headers = {}) => res.writeHead(code, headers).end(JSON.stringify(body));
    const fail = script.shift();
    if (fail) return void send(fail, { error: 'x' }, fail === 429 ? { 'Retry-After': '0' } : {});
    const url = new URL(req.url!, 'http://x');
    if (url.pathname.startsWith('/v1/shipments/')) {
      return void send(200, { awb: 'AWB1', status: 'ndr', consignee: 'Zed Person 9000000000', timeline: [{ event: 'ndr', at: '2026-01-01' }] });
    }
    const all = url.searchParams.get('status') === 'open' ? state.records : [];
    const page = Number(url.searchParams.get('page'));
    send(200, { rows_of_unknown_name: all.slice((page - 1) * 50, page * 50), next_page: page * 50 < all.length ? page + 1 : null });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new TmsClient({ baseUrl, apiKey: 'test-key', backoffMs: 1, limiter: new RateLimiter(1000, 10) });
  return { state, client, close: () => server.close() };
}

test('syncs every page and a second sync adds nothing', async () => {
  const tms = await fakeTms(120);
  const db = await openDb('', 'memory://');
  const first = await syncNdrs(tms.client, db);
  assert.equal(first.inserted, 120);
  assert.equal(first.pages, 4); // 3 open + 1 empty closed
  const second = await syncNdrs(tms.client, db);
  assert.deepEqual([second.inserted, second.updated, second.unchanged], [0, 0, 120]);
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM timeline_events');
  assert.equal(n, 120);

  tms.state.records[0] = { ...tms.state.records[0], attempt_no: 2 };
  assert.equal((await syncNdrs(tms.client, db)).updated, 1);
  tms.close(); await db.close();
});

test('retries GET after 429 and 500', async () => {
  const tms = await fakeTms(1, [429, 500, 503]);
  await tms.client.get('/v1/ndr?status=open&page=1');
  assert.equal(tms.state.calls.length, 4);
  tms.close();
});

test('does not retry a 4xx GET, and never retries a POST', async () => {
  const tms = await fakeTms(1, [404, 500, 400]);
  await assert.rejects(tms.client.get('/v1/shipments/NOPE'));
  const failed = await tms.client.post('/v1/x', {});
  assert.deepEqual([failed.outcome, failed.status], ['uncertain', 500]);
  assert.equal((await tms.client.post('/v1/x', {})).outcome, 'rejected');
  assert.equal(tms.state.calls.length, 3);
  tms.close();
});

test('rate limiter holds requests beyond the window and serves high priority first', async () => {
  const limiter = new RateLimiter(2, 150);
  const start = Date.now();
  await limiter.acquire(); await limiter.acquire();
  const order: string[] = [];
  await Promise.all([limiter.acquire('low').then(() => order.push('low')), limiter.acquire('high').then(() => order.push('high'))]);
  assert.ok(Date.now() - start >= 150);
  assert.deepEqual(order, ['high', 'low']);
});

test('unrecognised responses fail loudly', () => {
  assert.throws(() => parsePage({ data: [] }), /next_page/);
  assert.throws(() => parsePage({ data: [{ id: 1 }], next_page: null }), /Cannot identify/);
});

test('console API masks customer data', async () => {
  const tms = await fakeTms(3);
  const db = await openDb('', 'memory://');
  await syncNdrs(tms.client, db);
  const server = createApp(db, tms.client, new Conversations(db, tms.client)).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let all = '';
  for (const path of ['/api/summary', '/api/ndrs', '/api/ndrs/NDR1', '/api/ndrs/NDR1/tms']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    all += await res.text();
  }
  for (const secret of ['Zed Person', '9000000000', 'Fake Street', '411000', 'test-key']) assert.ok(!all.includes(secret), secret);
  assert.equal((await fetch(base + '/api/sync', { method: 'POST' })).status, 403);
  server.close(); tms.close(); await db.close();
});
