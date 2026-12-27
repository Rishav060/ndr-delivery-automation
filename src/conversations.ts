/** Connects the engine to the database and the TMS. One message at a time per conversation. */
import { createHash } from 'node:crypto';
import { event, submit, type Ndr } from './actions.ts';
import { currentPrompt, handle, newState, type Deps, type State } from './agent/engine.ts';
import { preferredLang } from './agent/lang.ts';
import { dateAt } from './agent/dates.ts';
import { makeInterpreter } from './agent/llm.ts';
import { openingQuestion, say } from './agent/templates.ts';
import { understand } from './agent/understand.ts';
import type { Db } from './db.ts';
import { mayContainAddress } from './redact.ts';
import { log } from './log.ts';
import { TmsError, type TmsClient } from './tms/client.ts';

export const phoneHash = (phone: string | null) => createHash('sha256').update(phone ?? '').digest('hex');

/** 'unset' until the customer picks one. */
const langColumn = (s: State) => (s.chosen === false ? 'unset' : s.lang);

export class Conversations {
  private locks = new Map<string, Promise<unknown>>();
  private db: Db;
  private tms: TmsClient;
  private clock: () => Date;

  constructor(db: Db, tms: TmsClient, clock: () => Date = () => new Date()) {
    this.db = db; this.tms = tms; this.clock = clock;
  }

  private lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.locks.get(id) ?? Promise.resolve()).then(fn, fn);
    const settled = run.catch(() => {}).finally(() => { if (this.locks.get(id) === settled) this.locks.delete(id); });
    this.locks.set(id, settled);
    return run;
  }

  private async ndr(id: string) {
    const [row] = await this.db.query<any>('SELECT * FROM ndrs WHERE ndr_id=$1', [id]);
    return row as (Ndr & { phone: string | null; brand: string | null; reason_code: string | null; preferred_language: string | null; customer_name: string | null; tms_status: string }) | undefined;
  }

  private async optedOut(phone: string | null) {
    return (await this.db.query('SELECT 1 FROM optouts WHERE phone_hash=$1', [phoneHash(phone)])).length > 0;
  }

  private say(id: string, sender: 'customer' | 'agent' | 'ops', body: string, sensitive = false) {
    return this.db.query('INSERT INTO messages (ndr_id, sender, body, sensitive) VALUES ($1,$2,$3,$4)', [id, sender, body, sensitive]);
  }

  private save(id: string, state: State, extra = '') {
    return this.db.query(`UPDATE conversations SET state=$2, status=$3, lang=$4, updated_at=now()${extra} WHERE ndr_id=$1`,
      [id, JSON.stringify(state), state.status, langColumn(state)]);
  }

  private async load(id: string): Promise<State | null> {
    const [c] = await this.db.query<{ state: State }>('SELECT state FROM conversations WHERE ndr_id=$1', [id]);
    return c?.state ?? null;
  }

  start(id: string): Promise<'started' | 'exists' | 'opted_out' | 'closed' | 'not_found'> {
    return this.lock(id, async () => {
      const n = await this.ndr(id);
      if (!n) return 'not_found';
      if (await this.load(id)) return 'exists';
      if (n.tms_status === 'closed') return 'closed';
      if (await this.optedOut(n.phone)) return 'opted_out';
      const state = newState(preferredLang(n.preferred_language), n.reason_code);
      await this.db.query('INSERT INTO conversations (ndr_id, state, status, lang) VALUES ($1,$2,$3,$4)',
        [id, JSON.stringify(state), state.status, langColumn(state)]);
      await this.say(id, 'agent', state.chosen
        ? say('open', state.lang, { brand: n.brand ?? '', awb: n.awb, question: openingQuestion(n.reason_code, state.lang) })
        : say('open_menu', state.lang, { brand: n.brand ?? '', awb: n.awb }));
      await event(this.db, id, 'contacted', `opening message sent (${langColumn(state)}, simulated channel)`);
      return 'started';
    });
  }

  /** Starts chats for open NDRs that have none. Returns how many were started. */
  async startPending(limit = 100): Promise<number> {
    const rows = await this.db.query<{ ndr_id: string }>(
      `SELECT n.ndr_id FROM ndrs n LEFT JOIN conversations c USING (ndr_id)
       WHERE c.ndr_id IS NULL AND n.tms_status='open' ORDER BY n.attempt_no DESC NULLS LAST, n.attempted_at DESC LIMIT $1`, [limit]);
    let started = 0;
    for (const r of rows) if ((await this.start(r.ndr_id)) === 'started') started++;
    return started;
  }

  private async pincode(pincode: string): Promise<'yes' | 'no' | 'unknown'> {
    try {
      const body = (await this.tms.get(`/v1/pincodes/${pincode}`, { priority: 'high', maxAttempts: 3 })) as any;
      // Probe: the response reports validity and serviceability. Exact field names are assumed, so
      // only explicit booleans count and anything else goes to the desk.
      if (body?.serviceable === false || body?.valid === false) return 'no';
      return body?.serviceable === true ? 'yes' : 'unknown';
    } catch (e) {
      return e instanceof TmsError && e.status === 404 ? 'no' : 'unknown';
    }
  }

  customerMessage(id: string, text: string): Promise<'ok' | 'not_found'> {
    return this.lock(id, async () => {
      const n = await this.ndr(id);
      const prev = await this.load(id);
      if (!n || !prev) return 'not_found';
      const deps: Deps = {
        now: this.clock(), checkPincode: (p) => this.pincode(p),
        interpret: makeInterpreter(process.env, fetch, [n.customer_name ?? '']),
      };
      // STOP on any shipment silences every chat for that phone number.
      if (prev.status !== 'opted_out' && await this.optedOut(n.phone)) {
        await this.say(id, 'customer', text, true);
        return 'ok';
      }
      // 4. The TMS has closed this shipment: offer nothing more, and let the desk know.
      if (n.tms_status === 'closed' && ['active', 'confirming'].includes(prev.status) && !understand(text).stop) {
        const state: State = { ...prev, status: 'handoff', note: 'shipment closed in the TMS', pending: undefined };
        await this.say(id, 'customer', text, mayContainAddress(text, prev.awaiting));
        await this.save(id, state, ', engaged=true');
        await this.say(id, 'agent', say('handoff', state.lang));
        await event(this.db, id, 'escalated', 'shipment closed in the TMS');
        return 'ok';
      }
      const turn = await handle(prev, text, deps);
      const state = turn.state;
      // Hide only messages that carry (or probably carry) address or phone details.
      const extracted = JSON.stringify(state.address) !== JSON.stringify(prev.address);
      const sensitive = extracted || mayContainAddress(text, prev.awaiting);
      await this.say(id, 'customer', text, sensitive);
      const effect = turn.effect;
      // While a write is in flight the chat stays "confirming": it is not resolved until the TMS says so.
      const shown: State = effect?.type === 'write' ? { ...state, status: 'confirming', pending: effect.action } : state;
      await this.save(id, shown, ', engaged=true');
      if (shown.status !== prev.status) await event(this.db, id, 'status', `${prev.status} -> ${shown.status}${shown.note ? ` (${shown.note})` : ''}`);
      for (const r of turn.replies) await this.say(id, 'agent', r.text, r.sensitive);

      if (effect?.type === 'escalate') await event(this.db, id, 'escalated', effect.why);
      if (effect?.type === 'opt_out') { // suppress locally first, then tell the TMS
        await this.db.query('INSERT INTO optouts (phone_hash) VALUES ($1) ON CONFLICT DO NOTHING', [phoneHash(n.phone)]);
        await event(this.db, id, 'opted_out', 'customer sent STOP; no further messages');
        await submit(this.db, this.tms, n, { type: 'opt_out' });
      }
      if (effect?.type === 'write') {
        await this.db.query('UPDATE conversations SET confirmed=true WHERE ndr_id=$1', [id]);
        await event(this.db, id, 'customer_confirmed', effect.action.type);
        const result = await submit(this.db, this.tms, n, effect.action, dateAt(this.clock(), 0));
        const a = effect.action;
        const values: Record<string, string> = a.type === 'reattempt' ? { date: a.date, slot: a.slot } : {};
        // Success wording only after the TMS answered 2xx.
        const key = result === 'confirmed' ? (`done_${a.type}` as const) : result === 'uncertain' ? 'pending' : result === 'rejected' ? 'failed' : 'handoff';
        await this.say(id, 'agent', say(key, state.lang, values));
        if (result !== 'confirmed') Object.assign(state, { status: 'handoff', note: `write ${result}` });
        await this.save(id, state);
        await event(this.db, id, 'status', `confirming -> ${state.status}${state.note ? ` (${state.note})` : ''}`);
      }
      return 'ok';
    });
  }

  opsAction(id: string, action: 'takeover' | 'release' | 'close' | 'message', text = ''): Promise<'ok' | 'not_found' | 'opted_out' | 'take_over_first'> {
    return this.lock(id, async () => {
      const n = await this.ndr(id);
      const state = await this.load(id);
      if (!n || !state) return 'not_found';
      if (state.status === 'opted_out' || await this.optedOut(n.phone)) return 'opted_out';
      if (action === 'message') {
        if (state.status !== 'human') return 'take_over_first';
        await this.say(id, 'ops', text);
        return 'ok';
      }
      Object.assign(state, { status: action === 'takeover' ? 'human' : action === 'release' ? 'active' : 'closed', pending: undefined, confused: 0 });
      await this.save(id, state);
      await event(this.db, id, `ops_${action}`, 'by operations desk');
      return 'ok';
    });
  }

  /** One reminder after silence, then hand to the desk. Opted-out and answered chats are left alone. */
  async sweep(minutes: number, onlyId?: string): Promise<{ reminded: number; escalated: number }> {
    const out = { reminded: 0, escalated: 0 };
    const rows = await this.db.query<{ ndr_id: string }>(
      `SELECT ndr_id FROM conversations WHERE status='active' AND engaged=false
       AND updated_at <= now() - ($1 * interval '1 minute') AND ($2::text IS NULL OR ndr_id=$2)
       AND ndr_id NOT IN (SELECT ndr_id FROM ndrs WHERE tms_status='closed') LIMIT 200`,
      [minutes, onlyId ?? null]);
    for (const { ndr_id } of rows) {
      await this.lock(ndr_id, async () => {
        const state = await this.load(ndr_id);
        const n = await this.ndr(ndr_id);
        if (!state || !n || state.status !== 'active' || await this.optedOut(n.phone)) return;
        if (state.reminders === 0) {
          state.reminders = 1;
          await this.say(ndr_id, 'agent', state.chosen === false
            ? say('language_menu', state.lang) : say('reminder', state.lang, { question: currentPrompt(state).text }));
          await event(this.db, ndr_id, 'reminder', 'one reminder sent');
          out.reminded++;
        } else {
          Object.assign(state, { status: 'handoff', note: 'no reply after reminder' });
          await event(this.db, ndr_id, 'escalated', 'no reply after reminder');
          out.escalated++;
        }
        await this.save(ndr_id, state);
      });
    }
    log('sweep', out);
    return out;
  }
}
