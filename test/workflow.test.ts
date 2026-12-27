/** End to end against the MOCK TMS: chat -> confirmation -> write -> timeline. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { recoverInterrupted, resolveUncertain } from '../src/actions.ts';
import { redactForLlm } from '../src/agent/llm.ts';
import { handle, newState } from '../src/agent/engine.ts';
import { analytics } from '../src/analytics.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb, type Db } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { startMockTms } from '../src/mock/tms.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';

process.env.LOG_SILENT = '1';
const monday = () => new Date('2026-12-14T04:00:00Z');
let mock: Awaited<ReturnType<typeof startMockTms>>, db: Db, tms: TmsClient, chats: Conversations;

before(async () => {
  mock = await startMockTms({ count: 30 });
  tms = new TmsClient({ baseUrl: mock.url, apiKey: 'k', backoffMs: 1, limiter: new RateLimiter(1000, 10) });
  db = await openDb('', 'memory://');
  await syncNdrs(tms, db);
  chats = new Conversations(db, tms, monday);
});
after(async () => { mock.close(); await db.close(); });

const talk = async (i: number, ...turns: string[]) => {
  const id = mock.ndrs[i].ndr_id;
  await chats.start(id);
  for (const t of turns) await chats.customerMessage(id, t);
  const [c] = await db.query('SELECT status FROM conversations WHERE ndr_id=$1', [id]);
  const actions = await db.query('SELECT id, type, status FROM actions WHERE ndr_id=$1 ORDER BY id', [id]);
  const messages = await db.query('SELECT sender, body FROM messages WHERE ndr_id=$1 ORDER BY id', [id]);
  return { id, status: c.status, actions, messages };
};
const postsFor = (i: number) => mock.posts.filter((p) => p.path.includes(mock.ndrs[i].awb));

test('nothing is written before the customer confirms; all five outcomes write once', async () => {
  await talk(0, 'tomorrow evening');
  assert.equal(postsFor(0).length, 0);
  assert.equal((await talk(0, 'yes')).actions[0].status, 'confirmed');
  assert.deepEqual([postsFor(0)[0].body.date, postsFor(0)[0].body.slot], ['2026-12-15', 'evening']);

  await talk(1, 'House no is missing. Full address: 12, Test Street, landmark Blue Gate, 411021', 'Yes, correct');
  assert.deepEqual(postsFor(1)[0].body, { line1: '12, Test Street', landmark: 'Blue Gate', city: 'Pune', pincode: '411021' });
  await talk(4, 'Can I pay online instead?', 'yes');
  assert.deepEqual(postsFor(4)[0].body, { mode: 'prepaid' });
  await talk(3, '1', "I don't want it, return it", 'yes');
  assert.ok(postsFor(3)[0].path.endsWith('/rto'));
  const stopped = await talk(5, 'STOP');
  assert.ok(postsFor(5)[0].path.endsWith('/opt-out'));
  assert.equal(stopped.status, 'opted_out');
  for (const i of [0, 1, 3, 4, 5]) assert.equal(postsFor(i).length, 1);
});

test('after STOP nobody can message the customer', async () => {
  const id = mock.ndrs[5].ndr_id;
  const before = (await talk(5, 'hello')).messages.filter((m) => m.sender !== 'customer').length;
  assert.equal(await chats.opsAction(id, 'takeover'), 'opted_out');
  await chats.sweep(0, id);
  assert.equal((await talk(5)).messages.filter((m) => m.sender !== 'customer').length, before);
});

test('rejected confirmation and a change after booking do not write', async () => {
  const declined = await talk(10, 'tomorrow evening', 'no');
  assert.equal(declined.actions.length, 0);
  const changed = await talk(0, 'make it day after tomorrow morning');
  assert.equal(changed.status, 'handoff');
  assert.equal(postsFor(0).length, 1);
});

test('two confirmations at the same moment still book once', async () => {
  const { id } = await talk(15, '1', 'tomorrow evening');
  await Promise.all([chats.customerMessage(id, 'yes'), chats.customerMessage(id, 'yes')]);
  assert.equal(postsFor(15).length, 1);
});

test('a lost response is "uncertain", claims no success, and is reconciled from the shipment', async () => {
  mock.failPosts.push(500);
  const lost = await talk(20, 'tomorrow evening', 'yes');
  assert.equal(lost.actions[0].status, 'uncertain');
  assert.equal(lost.status, 'handoff');
  assert.ok(!lost.messages.some((m) => m.body.includes('request is recorded')));
  assert.equal(await resolveUncertain(db, tms, lost.actions[0].id, 'check'), 'confirmed');
  assert.equal(postsFor(20).length, 1);
});

test('resend reuses the key; interrupted writes are recovered as uncertain', async () => {
  mock.failPosts.push(500);
  const lost = await talk(25, 'tomorrow evening', 'yes');
  assert.equal(await resolveUncertain(db, tms, lost.actions[0].id, 'resend', monday()), 'confirmed');
  const [a, b] = postsFor(25);
  assert.equal(a.key, b.key);
  assert.equal(mock.timeline[mock.ndrs[25].awb].length, 2); // the ndr plus ONE booking
  await db.query(`UPDATE actions SET status='pending' WHERE id=$1`, [lost.actions[0].id]);
  assert.equal((await recoverInterrupted(db)).length, 1);
});

test('unserviceable pincode is refused; silence gets one reminder, then the desk', async () => {
  const bad = await talk(6, 'Address is wrong. 4, Test Road, landmark Park, 999999');
  assert.equal(bad.actions.length, 0);
  assert.match(bad.messages.at(-1)!.body, /பின்கோ|pincode/i);
  const { id } = await talk(8);
  assert.deepEqual(await chats.sweep(0, id), { reminded: 1, escalated: 0 });
  assert.deepEqual(await chats.sweep(0, id), { reminded: 0, escalated: 1 });
  assert.deepEqual(await chats.sweep(0, id), { reminded: 0, escalated: 0 });
});

test('Sunday is refused and Monday offered', async () => {
  const saturday = new Date('2026-12-26T04:00:00Z');
  const turn = await handle(newState('en', 'CUSTOMER_NOT_REACHABLE'), 'deliver tomorrow evening', { now: saturday, checkPincode: async () => 'yes' });
  assert.equal(turn.state.pending?.type === 'reattempt' && turn.state.pending.date, '2026-12-28');
  assert.match(turn.replies[0].text, /Sunday/);
});

test('funnel counts and LLM redaction', async () => {
  const a = await analytics(db);
  assert.ok(a.funnel.contacted >= a.funnel.engaged && a.funnel.engaged >= a.funnel.confirmed);
  assert.equal(redactForLlm('my address is 12 Test Street near park'), null);
  assert.equal(redactForLlm('12, MG, Pune'), null);
  assert.equal(redactForLlm('Ravi here, ring 9876543210', ['Ravi Kumar']), '<name> here, ring ##########');
});
