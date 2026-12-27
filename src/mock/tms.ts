/**
 * A MOCK of the TMS for demos and tests while the sandbox is unavailable. Synthetic data only.
 * Its response shapes are our own assumptions and prove nothing about the real TMS.
 */
import { createServer } from 'node:http';

const REASONS = [['CUSTOMER_NOT_REACHABLE', 'Phone switched off, no answer at door'], ['ADDRESS_ISSUE', 'Address incomplete, house number missing'],
  ['FUTURE_DELIVERY_REQUESTED', 'Customer asked to come later'], ['CUSTOMER_REFUSED', 'Refused at door'], ['COD_NOT_READY', 'Customer did not have cash']];
const CITIES = [['Delhi', '110016', 'hi'], ['Pune', '411021', 'en'], ['Chennai', '600020', 'ta'], ['Mumbai', '400021', null]] as const;

export function syntheticNdrs(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const [reason_code, courier_remark] = REASONS[i % REASONS.length];
    const [city, pincode, lang] = CITIES[i % CITIES.length];
    return { ndr_id: `MOCKNDR${1000 + i}`, awb: `MOCKAWB${1000 + i}`, brand: 'Demo Brand', reason_code, courier_remark,
      attempt_no: 1 + (i % 2), attempted_at: new Date(Date.now() - i * 600_000).toISOString(), payment_mode: 'COD', cod_amount: 300 + (i % 10) * 100,
      customer: { name: 'Demo Customer', phone: String(9000000000 + i), preferred_language: lang },
      address: { line1: 'Demo address', city, pincode } };
  });
}

export async function startMockTms(o: { count?: number; port?: number; failPosts?: number[] } = {}) {
  const ndrs = syntheticNdrs(o.count ?? 60);
  const timeline: Record<string, object[]> = {};
  const seen = new Set<string>();
  const state: Record<string, { address?: unknown; next_attempt: unknown; opted_out: boolean }> = {};
  const posts: { path: string; key: string; body: any }[] = [];
  const failPosts = o.failPosts ?? [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const send = (code: number, body: unknown) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const url = new URL(req.url!, 'http://mock');
    const [, , resource, id, action] = url.pathname.split('/');
    if (url.pathname === '/v1/ndr') {
      const all = url.searchParams.get('status') === 'closed' ? [] : ndrs;
      const page = Number(url.searchParams.get('page') ?? 1);
      return send(200, { data: all.slice((page - 1) * 50, page * 50), next_page: page * 50 < all.length ? page + 1 : null });
    }
    if (resource === 'pincodes') return send(200, { pincode: id, valid: true, serviceable: !id.startsWith('999') });
    if (resource !== 'shipments') return send(404, { error: 'not found' });
    timeline[id] ??= [{ type: 'ndr' }];
    state[id] ??= { next_attempt: null, opted_out: false };
    if (req.method === 'GET') return send(200, { awb: id, status: 'ndr', ...state[id], timeline: timeline[id] });
    const key = String(req.headers['idempotency-key'] ?? '');
    const body = JSON.parse(raw || '{}');
    posts.push({ path: url.pathname, key, body });
    if (!key || !seen.has(key)) {
      seen.add(key);
      timeline[id].push({ type: action, ...body });
      if (action === 'reattempt') state[id].next_attempt = { date: body.date, slot: body.slot };
      if (action === 'address') state[id].address = body;
      if (action === 'opt-out') state[id].opted_out = true;
    }
    const fail = failPosts.shift(); // recorded, but the answer is lost: the hard case
    return fail ? send(fail, { error: 'mock failure' }) : send(200, { ok: true });
  });
  await new Promise<void>((resolve) => server.listen(o.port ?? 0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { url, ndrs, timeline, state, posts, failPosts, close: () => server.close() };
}
