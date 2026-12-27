/** Pulls every NDR page from the TMS into our database. Running it again is safe. */
import type { Db } from './db.ts';
import { log } from './log.ts';
import type { TmsClient } from './tms/client.ts';
import { parsePage, type NdrRecord } from './tms/page.ts';

export interface SyncResult { pages: number; fetched: number; inserted: number; updated: number; unchanged: number; }

const COLUMNS = ['ndr_id', 'awb', 'brand', 'reason_code', 'courier_remark', 'attempt_no', 'attempted_at', 'payment_mode',
  'cod_amount', 'preferred_language', 'customer_name', 'phone', 'city', 'pincode', 'line1'] as const;
const DATA = COLUMNS.slice(1);

export async function savePage(db: Db, records: NdrRecord[], status: string, result: SyncResult) {
  const counts = { inserted: 0, updated: 0, unchanged: 0 };
  await db.tx(async (q) => { // row and timeline event are saved together, or not at all
    for (const r of records) {
      const values = [...COLUMNS.map((c) => r[c]), status];
      const added = await q(
        `INSERT INTO ndrs (${COLUMNS.join(',')}, tms_status) VALUES (${values.map((_, i) => `$${i + 1}`).join(',')})
         ON CONFLICT (ndr_id) DO NOTHING RETURNING ndr_id`, values);
      if (added.length) {
        counts.inserted++;
        await q(`INSERT INTO timeline_events (ndr_id, kind, detail) VALUES ($1, 'ndr_received', $2)`,
          [r.ndr_id, `${r.reason_code ?? 'UNKNOWN'} (attempt ${r.attempt_no ?? '?'})`]);
        continue;
      }
      const cols = [...DATA, 'tms_status'];
      const changed = await q(
        `UPDATE ndrs SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}, last_seen_at=now()
         WHERE ndr_id=$1 AND (${cols.map((c, i) => `${c} IS DISTINCT FROM $${i + 2}`).join(' OR ')})
         RETURNING ndr_id`, values);
      if (changed.length) {
        counts.updated++;
        await q(`INSERT INTO timeline_events (ndr_id, kind, detail) VALUES ($1, 'ndr_updated', $2)`,
          [r.ndr_id, `TMS record changed; status ${status}`]);
      } else {
        counts.unchanged++;
        await q(`UPDATE ndrs SET last_seen_at=now() WHERE ndr_id=$1`, [r.ndr_id]);
      }
    }
  });
  result.fetched += records.length;
  result.inserted += counts.inserted;
  result.updated += counts.updated;
  result.unchanged += counts.unchanged;
}

export async function syncNdrs(tms: TmsClient, db: Db, onProgress: (r: SyncResult) => void = () => {}): Promise<SyncResult> {
  const result: SyncResult = { pages: 0, fetched: 0, inserted: 0, updated: 0, unchanged: 0 };
  for (const status of ['open', 'closed']) {
    let page: number | null = 1;
    while (page !== null) {
      const parsed: ReturnType<typeof parsePage> = parsePage(await tms.get(`/v1/ndr?status=${status}&page=${page}&per_page=50`));
      if (parsed.nextPage !== null && parsed.nextPage <= page) throw new Error('next_page did not advance');
      await savePage(db, parsed.records, status, result);
      result.pages++;
      onProgress(result);
      page = parsed.nextPage;
    }
  }
  log('sync_done', { ...result });
  return result;
}
