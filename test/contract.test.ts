/** Mocked HTTP responses shaped on the real sandbox probe. Inner field names not reported by the probe are assumptions. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasUpcomingAttempt, resolveUncertain, shipmentShows, submit } from '../src/actions.ts';
import { openDb } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { syntheticNdrs } from '../src/mock/tms.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';
import { findKey } from '../src/tms/tenantKey.ts';

process.env.LOG_SILENT = '1';
type Call = { method: string; url: string; headers: Record<string, string>; body: any };

function stub(answer: (c: Call) => [number, unknown]) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: any) => {
    const c = { method: init.method, url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    const [status, body] = answer(c);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  const tms = new TmsClient({ baseUrl: 'https://tms.example', apiKey: 'k', fetchFn, backoffMs: 1, limiter: new RateLimiter(1000, 10) });
  return { tms, calls };
}
const shipment = (over = {}) => ({ status: 'ndr', address: {}, next_attempt: null, opted_out: false, timeline: [], ...over });
const booking = { type: 'reattempt', date: '2026-12-28', slot: 'evening', dayOffset: 2 } as const;

async function setup(answer: (c: Call) => [number, unknown]) {
  const rows = syntheticNdrs(1);
  const s = stub((c) => (c.url.includes('/v1/ndr') ? [200, { data: c.url.includes('open') ? rows : [], next_page: null }] : answer(c)));
  const db = await openDb('', 'memory://');
  await syncNdrs(s.tms, db);
  const [ndr] = await db.query<any>('SELECT * FROM ndrs');
  s.calls.length = 0;
  return { ...s, db, ndr };
}

test('tenant: 201 with tenant_id, api_key and ndr_events; one POST only', async () => {
  const s = stub(() => [201, { tenant_id: 't', api_key: 'sk_test_abcdef123456', ndr_events: 2000 }]);
  const res = await s.tms.post('/v1/sandbox/tenants', { name: 'ndr-probe' });
  assert.equal(res.outcome, 'confirmed');
  assert.equal(findKey(res.outcome === 'confirmed' && res.body), 'sk_test_abcdef123456');
  const failed = stub(() => [500, { error: 'x' }]);
  await failed.tms.post('/v1/sandbox/tenants', {});
  assert.equal(failed.calls.length, 1);
});

test('reattempt: reads first, sends the exact body with a key, once', async () => {
  const s = await setup((c) => [200, c.method === 'GET' ? shipment() : { ok: true }]);
  assert.equal(await submit(s.db, s.tms, s.ndr, booking, '2026-12-26'), 'confirmed');
  assert.deepEqual(s.calls.map((c) => c.method), ['GET', 'POST']);
  assert.deepEqual(s.calls[1].body, { date: '2026-12-28', slot: 'evening', note: 'Confirmed by customer on chat' });
  assert.ok(s.calls[1].headers['Idempotency-Key']);
  assert.equal(await submit(s.db, s.tms, s.ndr, booking, '2026-12-26'), 'duplicate');
  await s.db.close();
});

test('nothing is sent if the TMS shows a booking or opt-out, or cannot be read', async () => {
  for (const [status, body] of [[200, shipment({ next_attempt: { date: '2026-12-28', slot: 'morning' } })],
    [200, shipment({ opted_out: true })], [500, {}]] as [number, unknown][]) {
    const s = await setup(() => [status, body]);
    assert.equal(await submit(s.db, s.tms, s.ndr, booking, '2026-12-26'), 'blocked');
    assert.ok(s.calls.every((c) => c.method === 'GET'));
    await s.db.close();
  }
  assert.equal(hasUpcomingAttempt(shipment({ next_attempt: { date: '2026-12-20' } }), '2026-12-26'), false);
});

test('409, 500 and a non-JSON 200 are uncertain, never confirmed; resend is limited', async () => {
  for (const [status, body] of [[409, {}], [500, {}], [200, '<html>oops</html>']] as [number, unknown][]) {
    const s = await setup((c) => (c.method === 'GET' ? [200, shipment()] : [status, body]));
    assert.equal(await submit(s.db, s.tms, s.ndr, { type: 'rto', reason: 'x' }), 'uncertain');
    assert.equal(s.calls.filter((c) => c.method === 'POST').length, 1);
    const [a] = await s.db.query('SELECT id FROM actions');
    assert.equal(await resolveUncertain(s.db, s.tms, a.id, 'resend'), 'not_resendable');
    assert.equal(await resolveUncertain(s.db, s.tms, a.id, 'check'), 'uncertain');
    await s.db.close();
  }
});

test('reconciliation needs positive evidence', () => {
  assert.ok(shipmentShows(shipment({ next_attempt: { date: '2026-12-28', slot: 'evening' } }), 'reattempt', booking));
  assert.ok(!shipmentShows(shipment({ timeline: [booking] }), 'reattempt', booking));
  assert.ok(shipmentShows(shipment({ opted_out: true }), 'opt_out', {}));
  assert.ok(shipmentShows(shipment({ address: { line1: 'a', pincode: '411021' } }), 'address', { line1: 'a', pincode: '411021' }));
});
