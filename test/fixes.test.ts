import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb, type Db } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { startMockTms } from '../src/mock/tms.ts';
import { mayContainAddress } from '../src/redact.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';

process.env.LOG_SILENT = '1';
let mock: Awaited<ReturnType<typeof startMockTms>>, db: Db, chats: Conversations;
let server: ReturnType<ReturnType<typeof createApp>['listen']>, base = '';
const id = () => mock.ndrs[1].ndr_id; // an ADDRESS_ISSUE case with a stored language

before(async () => {
  mock = await startMockTms({ count: 6 });
  const tms = new TmsClient({ baseUrl: mock.url, apiKey: 'k', backoffMs: 1, limiter: new RateLimiter(1000, 10) });
  db = await openDb('', 'memory://');
  await syncNdrs(tms, db);
  chats = new Conversations(db, tms);
  server = createApp(db, tms, chats, { password: 'test-password' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(async () => { server.close(); mock.close(); await db.close(); });

const auth = { Authorization: 'Basic ' + Buffer.from('ops:test-password').toString('base64') };
const desk = async () => ((await (await fetch(`${base}/api/conversations/${id()}`, { headers: auth })).json()) as any)
  .messages.filter((m: any) => m.sender === 'customer').at(-1).body as string;

test('desk can read ordinary messages in an address case, not address or phone details', async () => {
  await chats.start(id());
  await chats.opsAction(id(), 'takeover');
  await chats.customerMessage(id(), 'Why has nobody come yet?');
  assert.equal(await desk(), 'Why has nobody come yet?');
  for (const secret of ['12, Test Road, near Blue Gate, 411021', 'flat 4 second floor', 'मंदिर के पास', '98765 43210', 'call 9876543210']) {
    await chats.customerMessage(id(), secret);
    assert.equal(await desk(), '[address details hidden]', secret);
  }
  assert.ok(mayContainAddress('Sharma bhavan wali line', 'landmark'));
  assert.ok(!mayContainAddress('kal shaam ko aana'));
});

test('/healthz needs no login and says only ok; everything else still does', async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
  for (const path of ['/', '/api/summary']) assert.equal((await fetch(base + path)).status, 401);
});

test('malformed JSON is 400', async () => {
  const res = await fetch(`${base}/api/conversations/${id()}/customer`,
    { method: 'POST', headers: { ...auth, 'x-console': '1', 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid JSON' });
});

test('the local database starts when its parent folder does not exist (fresh clone)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ndr-fresh-'));
  try {
    const dir = join(root, 'data', 'demo-db');
    const fresh = await openDb('', dir);
    await fresh.close();
    assert.ok(existsSync(dir));
    await (await openDb('', dir)).close(); // and again, when it already exists
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
