/**
 * Test hooks required by the problem statement, on only when EVAL_HOOKS=1.
 * The caller brings their own TMS key: it is used for that conversation's TMS calls, kept in memory only,
 * and never logged or stored. These routes need no console login, so automated tests can call them.
 */
import express, { Router } from 'express';
import { Conversations } from './conversations.ts';
import type { Db } from './db.ts';
import { savePage } from './ingest.ts';
import { TmsClient, TmsError } from './tms/client.ts';
import { parsePage, type NdrRecord } from './tms/page.ts';

const MAX_KEYS = 20;

interface Session {
  chats: Conversations; tms: TmsClient;
  found: Map<string, { record: NdrRecord; status: string }>;
  next: { status: 'open' | 'closed'; page: number } | null;
  queue: Promise<unknown>;
}

/** Reads NDR pages only until the AWB turns up, and remembers where it stopped. */
async function lookup(s: Session, awb: string) {
  while (!s.found.has(awb) && s.next) {
    const { status, page }: { status: 'open' | 'closed'; page: number } = s.next;
    const parsed: ReturnType<typeof parsePage> = parsePage(await s.tms.get(`/v1/ndr?status=${status}&page=${page}&per_page=50`, { priority: 'high' }));
    for (const record of parsed.records) s.found.set(record.awb, { record, status });
    if (parsed.nextPage !== null && parsed.nextPage <= page) throw new Error('next_page did not advance');
    s.next = parsed.nextPage !== null ? { status, page: parsed.nextPage } : status === 'open' ? { status: 'closed', page: 1 } : null;
  }
  return s.found.get(awb);
}

export function evalRouter(db: Db, tmsBaseUrl: string, clock?: () => Date) {
  const router = Router();
  const sessions = new Map<string, Session>();
  const byConversation = new Map<string, Session>();

  const session = (key: string) => {
    let s = sessions.get(key);
    if (!s) {
      if (sessions.size >= MAX_KEYS) sessions.delete(sessions.keys().next().value!);
      const tms = new TmsClient({ baseUrl: tmsBaseUrl, apiKey: key });
      s = { tms, chats: new Conversations(db, tms, clock), found: new Map(), next: { status: 'open', page: 1 }, queue: Promise.resolve() };
      sessions.set(key, s);
    }
    return s;
  };
  const agentMessages = async (id: string, after = 0) => (await db.query<{ body: string }>(
    `SELECT body FROM messages WHERE ndr_id=$1 AND sender='agent' AND id > $2 ORDER BY id`, [id, after])).map((m) => ({ text: m.body }));
  const tmsFailure = (e: unknown, res: express.Response) => {
    if (!(e instanceof TmsError)) throw e;
    const refused = e.status === 401 || e.status === 403;
    res.status(refused ? 401 : 502).json({ error: refused ? 'the TMS refused that key' : 'the TMS did not answer, try again' });
  };

  router.use(express.json({ limit: '10kb' }));

  router.post('/conversations', async (req, res) => {
    const awb = typeof req.body?.awb === 'string' ? req.body.awb.trim() : '';
    const key = typeof req.body?.tms_api_key === 'string' ? req.body.tms_api_key.trim() : '';
    if (!awb || awb.length > 100 || !/^[\x21-\x7e]{4,512}$/.test(key)) return void res.status(400).json({ error: 'awb and tms_api_key are required' });
    const s = session(key);
    try {
      const run = s.queue.then(() => lookup(s, awb), () => lookup(s, awb)); // one page scan at a time per key
      s.queue = run.catch(() => {});
      const hit = await run;
      if (!hit) return void res.status(404).json({ error: 'no NDR for that awb' });
      const id = hit.record.ndr_id;
      await savePage(db, [hit.record], hit.status, { pages: 0, fetched: 0, inserted: 0, updated: 0, unchanged: 0 });
      await s.chats.start(id);
      byConversation.set(id, s);
      res.json({ conversation_id: id, messages: await agentMessages(id) });
    } catch (e) { tmsFailure(e, res); }
  });

  router.post('/conversations/:id/messages', async (req, res) => {
    const id = String(req.params.id);
    const s = byConversation.get(id);
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1000) : '';
    if (!s) return void res.status(404).json({ error: 'unknown conversation, start it first' });
    if (!text) return void res.status(400).json({ error: 'empty message' });
    const [{ last }] = await db.query<{ last: number }>('SELECT COALESCE(max(id),0)::int AS last FROM messages WHERE ndr_id=$1', [id]);
    try {
      await s.chats.customerMessage(id, text); // returns after any TMS write-back has finished
      res.json({ messages: await agentMessages(id, last) });
    } catch (e) { tmsFailure(e, res); }
  });

  return router;
}
