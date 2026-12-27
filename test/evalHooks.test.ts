/** The problem statement's test hooks, against the mock TMS. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import { createApp } from '../src/app.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb, type Db } from '../src/db.ts';
import { evalRouter } from '../src/evalHooks.ts';
import { startMockTms } from '../src/mock/tms.ts';
import { TmsClient } from '../src/tms/client.ts';

process.env.LOG_SILENT = '1';
let mock: Awaited<ReturnType<typeof startMockTms>>, db: Db, url: string, server: ReturnType<express.Express['listen']>;

before(async () => {
  mock = await startMockTms({ count: 120 });
  db = await openDb('', 'memory://');
  const app = express();
  app.use('/api/eval', evalRouter(db, mock.url, () => new Date('2026-12-14T09:30:00+05:30')));
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/eval`;
});
after(async () => { server.close(); mock.close(); await db.close(); });

const post = async (path: string, body: unknown) => {
  const res = await fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};
const start = (awb: string) => post('/conversations', { awb, tms_api_key: 'test-key-123' });
const say = (id: string, text: string) => post(`/conversations/${id}/messages`, { text });
const writes = (awb: string) => mock.posts.filter((p) => p.path.includes(awb));

test('start opens a chat for that AWB (found on a later page), and messages write back after yes', async () => {
  const { awb } = mock.ndrs[110];
  const opened = await start(awb);
  assert.equal(opened.status, 200);
  assert.ok(opened.body.conversation_id);
  assert.equal(opened.body.messages.length, 1);
  assert.match(opened.body.messages[0].text, new RegExp(awb));
  assert.equal((await start(awb)).body.conversation_id, opened.body.conversation_id);

  const asked = await say(opened.body.conversation_id, 'tomorrow evening');
  assert.equal(asked.body.messages.length, 1);
  assert.equal(writes(awb).length, 0);
  assert.equal((await say(opened.body.conversation_id, 'yes')).body.messages.length, 1);
  assert.equal(writes(awb).length, 1);
});

test('a lost response is not retried, and STOP reaches the TMS', async () => {
  const lost = (await start(mock.ndrs[0].awb)).body.conversation_id;
  mock.failPosts.push(503);
  await say(lost, 'tomorrow evening');
  await say(lost, 'yes');
  await say(lost, 'yes');
  assert.equal(writes(mock.ndrs[0].awb).length, 1);

  const stopped = (await start(mock.ndrs[5].awb)).body.conversation_id;
  await say(stopped, 'STOP');
  assert.ok(writes(mock.ndrs[5].awb)[0].path.endsWith('/opt-out'));
});

test('bad input is refused', async () => {
  assert.equal((await post('/conversations', { awb: 'x' })).status, 400);
  assert.equal((await start('NOPE')).status, 404);
  assert.equal((await say('MOCKNDR1119', 'hello')).status, 404);
});

test('the hooks exist only when switched on, and need no console login', async () => {
  const tms = new TmsClient({ baseUrl: mock.url, apiKey: 'k' });
  for (const [evalTmsUrl, expected] of [[mock.url, 400], [undefined, 401]] as const) {
    const s = createApp(db, tms, new Conversations(db, tms), { password: 'a-long-test-password', evalTmsUrl }).listen(0, '127.0.0.1');
    await new Promise((r) => s.once('listening', r));
    const res = await fetch(`http://127.0.0.1:${(s.address() as { port: number }).port}/api/eval/conversations`, { method: 'POST' });
    s.close();
    assert.equal(res.status, expected);
  }
});
