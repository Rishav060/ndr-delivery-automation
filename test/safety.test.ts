/** Regressions for the failures reproduced in the final audit, each with the messages that must still get through. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { resolveUncertain, submit } from '../src/actions.ts';
import { handle, newState, type State } from '../src/agent/engine.ts';
import { understand } from '../src/agent/understand.ts';
import { createApp } from '../src/app.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb, type Db } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { startMockTms } from '../src/mock/tms.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';

process.env.LOG_SILENT = '1';
const at = (time: string) => new Date(`2026-12-14T${time}:00+05:30`); // a Monday
let mock: Awaited<ReturnType<typeof startMockTms>>, db: Db, tms: TmsClient, chats: Conversations;
let now = at('09:30');

before(async () => {
  mock = await startMockTms({ count: 200 });
  tms = new TmsClient({ baseUrl: mock.url, apiKey: 'k', backoffMs: 1, limiter: new RateLimiter(10_000, 10) });
  db = await openDb('', 'memory://');
  await syncNdrs(tms, db);
  chats = new Conversations(db, tms, () => now);
});
after(async () => { mock.close(); await db.close(); });

// Index 0, 5, 10... are CUSTOMER_NOT_REACHABLE cases.
let nextCase = 0;
const fresh = async () => {
  const ndr = mock.ndrs[nextCase]; nextCase += 5;
  await chats.start(ndr.ndr_id);
  await db.query(`UPDATE conversations SET state = state || '{"lang":"en","chosen":true,"choosing":false}'::jsonb WHERE ndr_id=$1`, [ndr.ndr_id]);
  return ndr;
};
const say = async (id: string, ...turns: string[]) => { for (const t of turns) await chats.customerMessage(id, t); };
const chat = async (id: string) => (await db.query<any>('SELECT status, state FROM conversations WHERE ndr_id=$1', [id]))[0];
const writes = (awb: string) => mock.posts.filter((p) => p.path.includes(awb));
const events = async (id: string) => (await db.query<any>('SELECT kind, detail FROM timeline_events WHERE ndr_id=$1 ORDER BY id', [id])).map((e) => `${e.kind}: ${e.detail}`);
const closeInTms = (id: string) => db.query(`UPDATE ndrs SET tms_status='closed' WHERE ndr_id=$1`, [id]);

const pinned = async () => 'yes' as const;
const turn = (state: State, text: string, time = '09:30') => handle(state, text, { now: at(time), checkPincode: pinned });
const booking = async (text = 'tomorrow evening', time = '09:30') => (await turn(newState('en', 'CUSTOMER_NOT_REACHABLE'), text, time)).state;

// 1. explicit confirmation
test('fillers and questions never confirm; the question is simply asked again', async () => {
  const pending = await booking();
  for (const text of ['please', 'hai', 'ha ha', 'ji', 'है', 'जी', 'ha ji', 'y', 'ok?', 'sahi?', 'hmm', 'thanks']) {
    const t = await turn(pending, text);
    assert.equal(t.effect, undefined, text);
    assert.equal(t.state.status, 'confirming', text);
    assert.deepEqual(t.state.pending, pending.pending, text);
  }
});

test('clear yes answers still confirm, with or without fillers', async () => {
  const pending = await booking();
  for (const text of ['yes', 'YES.', 'yes please', 'haan', 'haan ji', 'ji haan', 'ok', 'okay', 'theek hai', 'sahi hai', 'confirm', "that's right", 'हाँ', 'जी हाँ', 'ठीक है', 'ஆம்', 'சரி']) {
    assert.equal((await turn(pending, text)).effect?.type, 'write', text);
  }
});

test('a filler sends no write; repeated non-answers go to the desk', async () => {
  const n = await fresh();
  await say(n.ndr_id, 'tomorrow evening', 'please', 'ha ha');
  assert.equal(writes(n.awb).length, 0);
  await say(n.ndr_id, 'ji');
  assert.equal((await chat(n.ndr_id)).status, 'handoff');
  assert.equal(writes(n.awb).length, 0);
});

// 2. opt-out
test('every listed opt-out phrase is recognised', () => {
  for (const text of ['STOP', 'STOP please', 'stop it', 'band karo', 'mat bhejo', 'dont call me', "Don't call me.", 'unsubscribe me', 'leave me alone',
    'no more messages', 'please stop', 'bas band karo', 'मत भेजो', 'band karo yaar', 'message mat karo', 'messages band karo', 'रुको', 'mat bhejo mujhe message', 'band karo ye messages', 'ab mat bhejna', 'அனுப்பாதீர்கள்']) {
    assert.ok(understand(text).stop, text);
  }
});

test('ordinary delivery messages are not opt-outs', () => {
  for (const text of ['kal mat bhejo', 'aaj mat bhejo, kal bhejo', 'gate band karo', 'phone band tha', 'stop the delivery today, come tomorrow',
    'Near the bus stop, send it tomorrow', 'bus stop ke paas call karna', 'aapka message mila, gate band hai', "don't call me before 5",
    "don't message me until tomorrow", 'call me when you arrive', 'do not leave it at the door', 'I will stop by the shop tomorrow']) {
    assert.ok(!understand(text).stop, text);
  }
});

test('a listed phrase opts the customer out and is told to the TMS', async () => {
  const n = await fresh();
  await say(n.ndr_id, 'mat bhejo');
  assert.equal((await chat(n.ndr_id)).status, 'opted_out');
  assert.ok(writes(n.awb)[0].path.endsWith('/opt-out'));
});

// 3. closed conversations
for (const [name, close] of [['the desk', async (id: string) => { await chats.opsAction(id, 'close'); }],
  ['abuse', async (id: string) => { await say(id, 'you are useless idiot'); }]] as const) {
  test(`a chat closed by ${name} stays closed and does nothing`, async () => {
    const n = await fresh();
    await close(n.ndr_id);
    const agent = async () => (await db.query(`SELECT 1 FROM messages WHERE ndr_id=$1 AND sender='agent'`, [n.ndr_id])).length;
    const [repliesBefore, eventsBefore] = [await agent(), (await events(n.ndr_id)).length];
    await say(n.ndr_id, 'tomorrow evening', 'yes', 'language', 'call me');
    assert.equal((await chat(n.ndr_id)).status, 'closed');
    assert.equal(writes(n.awb).length, 0);
    assert.equal(await agent(), repliesBefore);
    assert.equal((await events(n.ndr_id)).length, eventsBefore);
    assert.deepEqual(await chats.sweep(0, n.ndr_id), { reminded: 0, escalated: 0 });
  });
}

test('STOP is still honoured on a closed chat, and only the desk can reopen one', async () => {
  const stopped = await fresh();
  await chats.opsAction(stopped.ndr_id, 'close');
  await say(stopped.ndr_id, 'STOP');
  assert.equal((await chat(stopped.ndr_id)).status, 'opted_out');

  const reopened = await fresh();
  await chats.opsAction(reopened.ndr_id, 'close');
  await chats.opsAction(reopened.ndr_id, 'release');
  await say(reopened.ndr_id, 'tomorrow evening', 'yes');
  assert.equal(writes(reopened.awb).length, 1);
});

// 4. shipment closed in the TMS
test('a closed shipment is not booked, reminded or contacted; the desk is told', async () => {
  const replying = await fresh();
  await say(replying.ndr_id, 'tomorrow evening');
  await closeInTms(replying.ndr_id);
  await say(replying.ndr_id, 'yes');
  assert.equal(writes(replying.awb).length, 0);
  assert.equal((await chat(replying.ndr_id)).status, 'handoff');

  const silent = await fresh();
  await closeInTms(silent.ndr_id);
  assert.deepEqual(await chats.sweep(0, silent.ndr_id), { reminded: 0, escalated: 0 });

  const uncontacted = mock.ndrs[nextCase]; nextCase += 5;
  await closeInTms(uncontacted.ndr_id);
  assert.equal(await chats.start(uncontacted.ndr_id), 'closed');
});

test('the write itself refuses a closed shipment, but still records an opt-out', async () => {
  const n = await fresh();
  await closeInTms(n.ndr_id);
  const [row] = await db.query<any>('SELECT * FROM ndrs WHERE ndr_id=$1', [n.ndr_id]);
  assert.equal(await submit(db, tms, row, { type: 'reattempt', date: '2026-12-15', slot: 'evening', dayOffset: 1 }, '2026-12-14'), 'blocked');
  assert.equal(writes(n.awb).length, 0);
  assert.equal(await submit(db, tms, row, { type: 'opt_out' }), 'confirmed');
});

// 5. past slots
test('a slot that passed while waiting for yes is not booked', async () => {
  const morning = await booking('today morning', '09:30');
  const late = await turn(morning, 'yes', '12:00');
  assert.equal(late.effect, undefined);
  assert.deepEqual([late.state.pending, late.state.day, late.state.awaiting], [undefined, 0, 'slot']);
  assert.equal((await turn(late.state, 'evening', '12:00')).state.pending?.type, 'reattempt');

  const evening = await booking('today evening', '17:00');
  const after = await turn(evening, 'yes', '18:30');
  assert.equal(after.effect, undefined);
  assert.equal(after.state.awaiting, 'day');

  assert.equal((await turn(morning, 'yes', '10:30')).effect?.type, 'write'); // still in time
  assert.equal((await turn(await booking('tomorrow morning', '17:30'), 'yes', '17:30')).effect?.type, 'write');
});

test('with no slot left today the agent asks for another day instead of looping', async () => {
  const t = await turn(newState('en', 'CUSTOMER_NOT_REACHABLE'), 'today', '19:00');
  assert.equal(t.state.awaiting, 'day');
  assert.equal(t.state.day, undefined);
});

test('a passed slot cannot be resent from the desk', async () => {
  const n = await fresh();
  mock.failPosts.push(503);
  await say(n.ndr_id, 'today evening', 'yes');
  const [a] = await db.query<any>('SELECT id FROM actions WHERE ndr_id=$1', [n.ndr_id]);
  assert.equal(await resolveUncertain(db, tms, a.id, 'resend', at('19:00')), 'slot_passed');
  await closeInTms(n.ndr_id);
  assert.equal(await resolveUncertain(db, tms, a.id, 'resend', at('10:00')), 'shipment_closed');
  assert.equal(writes(n.awb).length, 1);
  assert.equal(await resolveUncertain(db, tms, a.id, 'check'), 'confirmed');
});

// 6. negation
test('a ruled-out day or slot is never offered back', async () => {
  for (const text of ['not tomorrow', 'kal nahi', 'कल नहीं', 'நாளை வேண்டாம்', 'tomorrow not possible', "don't come tomorrow", 'I am not at home tomorrow',
    'kal ghar pe nahi', 'not tomorrow evening',
    'tomorrow no', 'kal main nahi hoon', 'i am out of town tomorrow', 'tomorrow I am busy', "I don't want it today"]) {
    const t = await turn(newState('en', 'CUSTOMER_NOT_REACHABLE'), text);
    assert.equal(t.state.pending, undefined, text);
    assert.equal(t.state.day, undefined, text);
    assert.equal(t.effect, undefined, text);
  }
});

test('"not X" after a proposal drops it; the replacement is understood', async () => {
  const pending = await booking('tomorrow evening');
  const day = await turn(pending, 'not tomorrow');
  assert.deepEqual([day.state.pending, day.state.awaiting, day.state.slot], [undefined, 'day', 'evening']);
  const slot = await turn(pending, 'not evening');
  assert.deepEqual([slot.state.pending, slot.state.awaiting, slot.state.day], [undefined, 'slot', 1]);
  for (const [text, date] of [['not tomorrow, day after tomorrow', '2026-12-16'], ['kal nahi parso', '2026-12-16'], ['not today, tomorrow', '2026-12-15']]) {
    const p = (await turn(pending, text)).state.pending;
    assert.equal(p?.type === 'reattempt' && p.date, date, text);
  }
});

test('phrases that only look negative still work', async () => {
  for (const [text, date] of [['why not tomorrow evening', '2026-12-15'], ['nahi kal shaam ko aana', '2026-12-15'], ['no, tomorrow evening', '2026-12-15'],
    ['I was not home today, come tomorrow evening', '2026-12-15'], ['tomorrow evening, not before 5', '2026-12-15'], ['aaj nahi kal shaam', '2026-12-15'],
    ['tomorrow evening, no problem', '2026-12-15'], ['I am busy till 5, come tomorrow evening', '2026-12-15'], ['I was out of town, come tomorrow evening', '2026-12-15']]) {
    const p = (await turn(newState('en', 'CUSTOMER_NOT_REACHABLE'), text)).state.pending;
    assert.equal(p?.type === 'reattempt' && p.date, date, text);
  }
  assert.equal((await turn(newState('en', 'CUSTOMER_REFUSED'), "I don't want it")).state.pending?.type, 'rto');
});

// 7. resolution only after the TMS confirms
test('"resolved" is recorded only after the TMS confirmation', async () => {
  const n = await fresh();
  await say(n.ndr_id, 'tomorrow evening', 'yes');
  const log = await events(n.ndr_id);
  const resolved = log.findIndex((e) => e.includes('-> resolved'));
  assert.ok(resolved > log.findIndex((e) => e.startsWith('write_confirmed')) && resolved >= 0);
});

test('a failed or uncertain write never shows "resolved", in the timeline or in flight', async () => {
  for (const code of [503, 400]) {
    const n = await fresh();
    mock.failPosts.push(code);
    await say(n.ndr_id, 'tomorrow evening', 'yes');
    assert.ok(!(await events(n.ndr_id)).some((e) => e.includes('resolved')), String(code));
    assert.equal((await chat(n.ndr_id)).status, 'handoff');
  }
  const n = await fresh();
  await say(n.ndr_id, 'tomorrow evening');
  let during = '';
  const spy = new Conversations(db, new Proxy(tms, { get: (target, key) => key === 'post'
    ? async (...args: Parameters<TmsClient['post']>) => { during = (await chat(n.ndr_id)).status; return target.post(...args); }
    : typeof target[key as keyof TmsClient] === 'function' ? (target[key as keyof TmsClient] as Function).bind(target) : target[key as keyof TmsClient] }), () => now);
  await spy.customerMessage(n.ndr_id, 'yes');
  assert.equal(during, 'confirming');
  assert.equal((await chat(n.ndr_id)).status, 'resolved');
});

test('the console API explains a refused resend', async () => {
  const n = await fresh();
  mock.failPosts.push(503);
  await say(n.ndr_id, 'tomorrow evening', 'yes'); // dated 2026, so it has passed for the real clock or will
  await closeInTms(n.ndr_id);
  const [a] = await db.query<any>('SELECT id FROM actions WHERE ndr_id=$1', [n.ndr_id]);
  const server = createApp(db, tms, chats).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/actions/${a.id}`,
    { method: 'POST', headers: { 'x-console': '1', 'Content-Type': 'application/json' }, body: '{"how":"resend"}' });
  server.close();
  assert.equal(res.status, 409);
  assert.match(((await res.json()) as any).error, /passed|closed/);
  assert.equal(writes(n.awb).length, 1);
});
