import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { handle, newState, type State } from '../src/agent/engine.ts';
import { preferredLang } from '../src/agent/lang.ts';
import { Conversations } from '../src/conversations.ts';
import { openDb, type Db } from '../src/db.ts';
import { syncNdrs } from '../src/ingest.ts';
import { startMockTms } from '../src/mock/tms.ts';
import { TmsClient } from '../src/tms/client.ts';
import { RateLimiter } from '../src/tms/limiter.ts';

process.env.LOG_SILENT = '1';
const deps = { now: new Date('2026-12-14T04:00:00Z'), checkPincode: async () => 'yes' as const };
const run = async (state: State, ...turns: string[]) => {
  let replies: string[] = [];
  for (const t of turns) { const out = await handle(state, t, deps); state = out.state; replies = out.replies.map((r) => r.text); }
  return { state, replies, last: replies.at(-1) ?? '' };
};

let mock: Awaited<ReturnType<typeof startMockTms>>, db: Db, tms: TmsClient;
before(async () => {
  mock = await startMockTms({ count: 12 });
  mock.ndrs[1].customer.preferred_language = 'fr' as never;
  mock.ndrs[2].address.city = 'Chennai'; mock.ndrs[2].customer.preferred_language = null;
  tms = new TmsClient({ baseUrl: mock.url, apiKey: 'k', backoffMs: 1, limiter: new RateLimiter(1000, 10) });
  db = await openDb('', 'memory://');
  await syncNdrs(tms, db);
});
after(async () => { mock.close(); await db.close(); });

const opening = async (i: number) => {
  const chats = new Conversations(db, tms);
  await chats.start(mock.ndrs[i].ndr_id);
  const [c] = await db.query('SELECT lang FROM conversations WHERE ndr_id=$1', [mock.ndrs[i].ndr_id]);
  const [m] = await db.query('SELECT body FROM messages WHERE ndr_id=$1 ORDER BY id LIMIT 1', [mock.ndrs[i].ndr_id]);
  return { lang: c.lang, body: m.body as string };
};

test('a stored preference is used; missing or invalid ones ask, whatever the city', async () => {
  assert.equal((await opening(0)).lang, 'hi');
  for (const i of [1, 2, 3]) { // invalid, missing in Chennai, missing in Mumbai
    const o = await opening(i);
    assert.equal(o.lang, 'unset');
    for (const part of ['1 - English', '2 - हिन्दी', '3 - Hinglish', '4 - தமிழ்', 'STOP']) assert.ok(o.body.includes(part), part);
  }
  assert.equal(preferredLang('TA'), 'ta');
  assert.equal(preferredLang('Chennai'), null);
});

test('choosing by number or name; no action before a language is chosen', async () => {
  for (const [input, lang] of [['1', 'en'], ['2', 'hi'], ['3', 'hinglish'], ['4', 'ta'], ['Hinglish', 'hinglish'], ['தமிழ்', 'ta'], ['हिंदी', 'hi']]) {
    assert.equal((await run(newState(null, 'CUSTOMER_NOT_REACHABLE'), input)).state.lang, lang, input);
  }
  const unsure = await run(newState(null, 'CUSTOMER_REFUSED'), 'cancel it');
  assert.equal(unsure.state.pending, undefined);
  assert.equal((await run(unsure.state, 'huh', 'what')).state.status, 'handoff');
  assert.equal((await run(newState(null, null), 'STOP')).state.status, 'opted_out');
  assert.equal((await run(newState(null, null), 'you useless idiots')).state.status, 'closed');
});

test('no silent switch; explicit switch keeps the pending confirmation', async () => {
  const start = await run(newState('en', 'CUSTOMER_NOT_REACHABLE'), 'कल शाम को भेज दीजिए');
  assert.equal(start.state.lang, 'en');
  assert.match(start.replies[0], /हिन्दी/); // offer only
  assert.match(start.last, /Please confirm/);
  const switched = await run(start.state, 'हिन्दी');
  assert.equal(switched.state.lang, 'hi');
  assert.equal(switched.state.status, 'confirming');
  assert.match(switched.last, /पुष्टि/);
  const menu = await run(switched.state, 'language', '4');
  assert.equal(menu.state.lang, 'ta');
  assert.equal(menu.state.pending?.type, 'reattempt');
});

test('the choice persists across a restart and reminders', async () => {
  const id = mock.ndrs[2].ndr_id;
  await new Conversations(db, tms).customerMessage(id, '4');
  const fresh = new Conversations(db, tms); // as after a server restart
  await db.query('UPDATE conversations SET engaged=false WHERE ndr_id=$1', [id]);
  await fresh.sweep(0, id);
  const [last] = await db.query('SELECT body FROM messages WHERE ndr_id=$1 ORDER BY id DESC LIMIT 1', [id]);
  assert.match(last.body, /நினைவூட்டல்/);
  const [c] = await db.query('SELECT lang FROM conversations WHERE ndr_id=$1', [id]);
  assert.equal(c.lang, 'ta');
});
