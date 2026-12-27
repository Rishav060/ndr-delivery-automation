/**
 * Write-back ("outbox"). The intent and its idempotency key are saved BEFORE the request is sent,
 * so a crash or timeout can never turn into a second, different booking.
 */
import { randomUUID } from 'node:crypto';
import { dateAt, slotPassed } from './agent/dates.ts';
import type { Action } from './agent/engine.ts';
import type { Db } from './db.ts';
import { log } from './log.ts';
import { TmsError, type TmsClient } from './tms/client.ts';

export type WriteAction = Action | { type: 'opt_out' };
export type WriteStatus = 'pending' | 'confirmed' | 'rejected' | 'uncertain';
export interface Ndr { ndr_id: string; awb: string; attempt_no: number | null; city: string | null; }

export const event = (db: Db, ndrId: string, kind: string, detail: string) =>
  db.query('INSERT INTO timeline_events (ndr_id, kind, detail) VALUES ($1,$2,$3)', [ndrId, kind, detail]);

function request(type: string, p: any): { path: string; body: Record<string, unknown> } {
  switch (type) { // request fields as listed on the TMS docs page
    case 'reattempt': return { path: 'reattempt', body: { date: p.date, slot: p.slot, note: 'Confirmed by customer on chat' } };
    case 'address': return { path: 'address', body: { line1: p.line1, landmark: p.landmark, city: p.city, pincode: p.pincode } };
    case 'prepaid': return { path: 'payment-mode', body: { mode: 'prepaid' } };
    case 'rto': return { path: 'rto', body: { reason: p.reason } };
    case 'opt_out': return { path: 'opt-out', body: {} };
    default: throw new Error(`unknown action ${type}`);
  }
}

async function send(db: Db, tms: TmsClient, row: any): Promise<WriteStatus> {
  const { path, body } = request(row.type, row.payload);
  const result = await tms.post(`/v1/shipments/${encodeURIComponent(row.awb)}/${path}`, body, row.idem_key);
  const status: WriteStatus = result.outcome;
  await db.query('UPDATE actions SET status=$2, http_status=$3, updated_at=now() WHERE id=$1', [row.id, status, result.status]);
  await event(db, row.ndr_id, `write_${status}`, `${row.type} (HTTP ${result.status || 'no response'})`);
  log('write', { actionId: row.id, type: row.type, status, http: result.status });
  return status;
}

/**
 * GET /v1/shipments/{awb} was probed: status, address, next_attempt, opted_out, timeline.
 * The fields INSIDE next_attempt and address were not reported, so we match conservatively.
 */
const getShipment = async (tms: TmsClient, awb: string) =>
  (await tms.get(`/v1/shipments/${encodeURIComponent(awb)}`, { priority: 'high', maxAttempts: 3 })) as Record<string, any>;

/** True only for positive evidence that the shipment already reflects this request. */
export function shipmentShows(shipment: any, type: string, p: any): boolean {
  if (!shipment || typeof shipment !== 'object') return false;
  if (type === 'reattempt') return shipment.next_attempt?.date === p.date && shipment.next_attempt?.slot === p.slot;
  if (type === 'address') return shipment.address?.line1 === p.line1 && shipment.address?.pincode === p.pincode;
  if (type === 'opt_out') return shipment.opted_out === true;
  return false; // prepaid and rto: no verified field to check
}

/** A booking from today onwards already exists (for example made by the desk). */
export function hasUpcomingAttempt(shipment: any, today: string): boolean {
  const next = shipment?.next_attempt;
  const date = typeof next === 'string' ? next : next?.date;
  return typeof date === 'string' && date.slice(0, 10) >= today;
}

export type SubmitResult = WriteStatus | 'duplicate' | 'blocked';

/**
 * 'duplicate': a resolution already exists for this delivery attempt, nothing sent.
 * 'blocked': the TMS shows we must not write (opted out, already booked, or unreadable), nothing sent.
 */
export async function submit(db: Db, tms: TmsClient, ndr: Ndr, action: WriteAction, today = dateAt(new Date(), 0)): Promise<SubmitResult> {
  const payload = action.type === 'address' ? { ...action, city: ndr.city ?? '' } : action;
  const [row] = await db.query(
    `INSERT INTO actions (ndr_id, awb, attempt_no, type, payload, idem_key, status)
     VALUES ($1,$2,$3,$4,$5,$6,'pending') ON CONFLICT DO NOTHING RETURNING *`,
    [ndr.ndr_id, ndr.awb, ndr.attempt_no ?? 0, action.type, JSON.stringify(payload), randomUUID()]);
  if (!row) {
    await event(db, ndr.ndr_id, 'write_blocked', `${action.type}: a resolution already exists`);
    return 'duplicate';
  }
  if (action.type !== 'opt_out') { // look before writing
    const [current] = await db.query<{ tms_status: string }>('SELECT tms_status FROM ndrs WHERE ndr_id=$1', [ndr.ndr_id]);
    let why = current?.tms_status === 'closed' ? 'the shipment is closed in the TMS' : '';
    if (!why) try {
      const shipment = await getShipment(tms, ndr.awb);
      if (shipment?.opted_out === true) why = 'TMS shows the customer opted out';
      else if (action.type === 'reattempt' && hasUpcomingAttempt(shipment, today)) why = 'TMS already has an upcoming attempt';
    } catch (e) {
      if (!(e instanceof TmsError)) throw e;
      why = 'could not read the shipment first';
    }
    if (why) {
      await db.query(`UPDATE actions SET status='rejected', updated_at=now() WHERE id=$1`, [row.id]);
      await event(db, ndr.ndr_id, 'write_blocked', `${action.type}: ${why}; nothing sent`);
      return 'blocked';
    }
  }
  return send(db, tms, row);
}

/** Resending relies on de-duplication. Verified for reattempt only; opting out twice is harmless. */
export const RESENDABLE = new Set(['reattempt', 'opt_out']);

/** Operator actions on an uncertain write. Only positive evidence marks it confirmed. */
export async function resolveUncertain(db: Db, tms: TmsClient, id: number, how: 'check' | 'resend' | 'mark_applied' | 'mark_failed', now = new Date()) {
  const [row] = await db.query<any>(`SELECT * FROM actions WHERE id=$1 AND status='uncertain'`, [id]);
  if (!row) return null;
  if (how === 'resend') { // same key and same body
    if (!RESENDABLE.has(row.type)) return 'not_resendable' as const;
    if (row.type === 'reattempt') { // never resend a booking that no longer makes sense
      const today = dateAt(now, 0);
      if (row.payload.date < today || (row.payload.date === today && slotPassed(now, row.payload.slot))) return 'slot_passed' as const;
      const [current] = await db.query<{ tms_status: string }>('SELECT tms_status FROM ndrs WHERE ndr_id=$1', [row.ndr_id]);
      if (current?.tms_status === 'closed') return 'shipment_closed' as const;
    }
    const [claimed] = await db.query(`UPDATE actions SET status='pending' WHERE id=$1 AND status='uncertain' RETURNING id`, [id]);
    return claimed ? send(db, tms, row) : null;
  }
  let status: WriteStatus = how === 'mark_applied' ? 'confirmed' : how === 'mark_failed' ? 'rejected' : 'uncertain';
  if (how === 'check') {
    try {
      if (shipmentShows(await getShipment(tms, row.awb), row.type, row.payload)) status = 'confirmed';
    } catch (e) { if (!(e instanceof TmsError)) throw e; }
  }
  if (status !== 'uncertain') await db.query('UPDATE actions SET status=$2, updated_at=now() WHERE id=$1', [id, status]);
  await event(db, row.ndr_id, 'reconcile', `${row.type}: ${how} -> ${status}`);
  return status;
}

/** A write still "pending" at startup was interrupted: we do not know whether the TMS got it. */
export const recoverInterrupted = (db: Db) => db.query(`UPDATE actions SET status='uncertain' WHERE status='pending' RETURNING id`);
