/** Operational numbers from our own database. Estimates are labelled as estimates. */
import type { Db } from './db.ts';

export async function analytics(db: Db) {
  const q = <T = any>(sql: string) => db.query<T>(sql);
  const one = async (sql: string) => (await q<{ n: number }>(sql))[0].n;
  const total = await one('SELECT count(*)::int n FROM ndrs');
  const funnel = {
    ndrs: total,
    contacted: await one('SELECT count(*)::int n FROM conversations'),
    engaged: await one('SELECT count(*)::int n FROM conversations WHERE engaged'),
    confirmed: await one('SELECT count(*)::int n FROM conversations WHERE confirmed'),
    rescueBooked: await one(`SELECT count(DISTINCT ndr_id)::int n FROM actions WHERE status='confirmed' AND type IN ('reattempt','address','prepaid')`),
    returnsRecorded: await one(`SELECT count(*)::int n FROM actions WHERE status='confirmed' AND type='rto'`),
  };
  const writes = await q(`SELECT status AS key, count(*)::int n FROM actions GROUP BY 1 ORDER BY 1`);
  const conversations = await q(`SELECT status AS key, count(*)::int n FROM conversations GROUP BY 1 ORDER BY 2 DESC`);
  const reasons = await q(`SELECT reason_code AS key, count(*)::int n FROM ndrs GROUP BY 1 ORDER BY 2 DESC`);
  const remarks = await q(`SELECT courier_remark AS key, count(*)::int n FROM ndrs GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  const cities = await q(`SELECT city AS key, count(*)::int n,
      count(*) FILTER (WHERE reason_code='ADDRESS_ISSUE')::int AS address,
      count(*) FILTER (WHERE reason_code='CUSTOMER_NOT_REACHABLE')::int AS unreachable
    FROM ndrs GROUP BY 1 ORDER BY 2 DESC LIMIT 10`);
  const pincodes = await q(`SELECT pincode AS key, count(*)::int n FROM ndrs WHERE reason_code='ADDRESS_ISSUE' AND pincode IS NOT NULL
    GROUP BY 1 HAVING count(*) >= 3 ORDER BY 2 DESC LIMIT 5`);
  const minutes = (await q<{ m: number | null }>(`SELECT percentile_cont(0.5) WITHIN GROUP
    (ORDER BY extract(epoch FROM a.updated_at - c.started_at)/60)::float m
    FROM actions a JOIN conversations c USING (ndr_id) WHERE a.status='confirmed' AND a.type <> 'opt_out'`))[0].m;

  const insights: string[] = [];
  const share = (key: string) => Math.round(100 * (reasons.find((r: any) => r.key === key)?.n ?? 0) / Math.max(1, total));
  if (share('CUSTOMER_NOT_REACHABLE') >= 25) insights.push(`${share('CUSTOMER_NOT_REACHABLE')}% are unreachable calls: chat first, and test sending a pre-delivery slot message.`);
  if (share('ADDRESS_ISSUE') >= 15) insights.push(`${share('ADDRESS_ISSUE')}% are address problems: ask brands to require house number and landmark at checkout.`);
  if (share('COD_NOT_READY') >= 8) insights.push(`${share('COD_NOT_READY')}% had no cash: offer online payment before dispatch.`);
  const open = conversations.find((c: any) => c.key === 'handoff')?.n ?? 0;
  if (open) insights.push(`${open} conversations wait for the desk.`);

  return {
    funnel, writes, conversations, reasons, remarks, cities, pincodes, insights,
    medianMinutesToBooking: minutes === null ? null : Math.round(minutes * 10) / 10,
    estimate: {
      note: 'ESTIMATE: freight avoided only if every booked rescue is delivered (INR 150-200 per RTO, client brief). Delivery results are not known here.',
      lowInr: funnel.rescueBooked * 150, highInr: funnel.rescueBooked * 200,
    },
  };
}
