/** HTTP API and static console. */
import { evalRouter } from './evalHooks.ts';
import { timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { resolveUncertain } from './actions.ts';
import { analytics } from './analytics.ts';
import type { Conversations } from './conversations.ts';
import type { Db } from './db.ts';
import { syncNdrs, type SyncResult } from './ingest.ts';
import { log } from './log.ts';
import { maskName, maskPhone, redact } from './redact.ts';
import type { TmsClient } from './tms/client.ts';

export interface AppOptions { password?: string; mock?: boolean; autoStart?: number; evalTmsUrl?: string; }

export function createApp(db: Db, tms: TmsClient, chats: Conversations, opts: AppOptions = {}) {
  const password = opts.password ?? '';
  const app = express();
  const sync = { running: false, result: null as SyncResult | null, error: '', finishedAt: '' };
  const hash = (s: string) => createHash('sha256').update(s).digest();

  // For the host's health check: before login, and says nothing about data or configuration.
  app.get('/healthz', (_req, res) => { res.json({ status: 'ok' }); });
  // The problem statement's test hooks. Before the login on purpose: the caller authenticates with their own TMS key.
  if (opts.evalTmsUrl) app.use('/api/eval', evalRouter(db, opts.evalTmsUrl));

  app.use((req, res, next) => {
    res.set({ 'Content-Security-Policy': "default-src 'self'", 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    if (!password) {
      // Local mode: refuse other Host names, so a web page cannot reach this via DNS tricks.
      if (!['localhost', '127.0.0.1'].includes(req.hostname)) return void res.status(403).send('Local access only');
      return next();
    }
    const [, encoded = ''] = (req.headers.authorization ?? '').split(' ');
    const given = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
    if (timingSafeEqual(hash(given), hash(password))) return next();
    res.set('WWW-Authenticate', 'Basic realm="ops"').status(401).send('Password required');
  });

  app.get('/api/summary', async (_req, res) => {
    const by = (col: string) => db.query(`SELECT ${col} AS key, count(*)::int AS n FROM ndrs GROUP BY 1 ORDER BY 2 DESC`);
    const [total] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM ndrs');
    res.json({ total: total.n, reasons: await by('reason_code'), statuses: await by('tms_status'), sync, mock: !!opts.mock });
  });

  const runSync = () => {
    if (sync.running) return Promise.resolve();
    Object.assign(sync, { running: true, error: '', result: null });
    return syncNdrs(tms, db, (r) => { sync.result = { ...r }; })
      .then(async (r) => { sync.result = r; if (opts.autoStart) await chats.startPending(opts.autoStart); })
      .catch((e) => { sync.error = e instanceof Error ? e.message : 'sync failed'; log('sync_failed', { error: sync.error }); })
      .finally(() => { sync.running = false; sync.finishedAt = new Date().toISOString(); });
  };

  app.use(express.json({ limit: '10kb' }));
  // Browsers cannot add this header from another site without permission, which blocks forged requests.
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.get('x-console') !== '1') return void res.status(403).json({ error: 'forbidden' });
    next();
  });

  app.post('/api/sync', (_req, res) => { void runSync(); res.status(202).json(sync); });
  app.get('/api/analytics', async (_req, res) => res.json(await analytics(db)));

  app.post('/api/conversations/start', async (_req, res) => res.json({ started: await chats.startPending(100) }));
  app.post('/api/conversations/:id/start', async (req, res) => res.json({ result: await chats.start(req.params.id) }));

  app.get('/api/conversations/:id', async (req, res) => {
    const [c] = await db.query('SELECT status, lang, state, updated_at FROM conversations WHERE ndr_id=$1', [req.params.id]);
    const messages = await db.query('SELECT sender, body, sensitive, at FROM messages WHERE ndr_id=$1 ORDER BY id', [req.params.id]);
    const actions = await db.query('SELECT id, type, status, http_status, updated_at FROM actions WHERE ndr_id=$1 ORDER BY id', [req.params.id]);
    // view=customer is the chat simulator (the customer's own phone). The desk view hides addresses and numbers.
    const desk = req.query.view !== 'customer';
    res.json({
      conversation: c ? { status: c.status, lang: c.lang, note: c.state.note ?? null } : null,
      messages: messages.map((m) => ({ sender: m.sender, at: m.at,
        body: !desk ? m.body : m.sensitive ? '[address details hidden]' : m.body.replace(/\+?\d[\d\s-]{4,}\d(?!-)/g, (x: string) => (/^\d{4}-\d{2}-\d{2}/.test(x) ? x : '<number>')) })),
      actions,
    });
  });

  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 1000) : '');
  app.post('/api/conversations/:id/customer', async (req, res) => {
    const body = text(req.body?.text);
    if (!body) return void res.status(400).json({ error: 'empty message' });
    res.json({ result: await chats.customerMessage(req.params.id, body) });
  });
  app.post('/api/conversations/:id/ops', async (req, res) => {
    const action = req.body?.action;
    if (!['takeover', 'release', 'close', 'message'].includes(action) || (action === 'message' && !text(req.body.text))) {
      return void res.status(400).json({ error: 'bad action' });
    }
    res.json({ result: await chats.opsAction(req.params.id, action, text(req.body.text)) });
  });
  app.post('/api/conversations/:id/nudge', async (req, res) => res.json(await chats.sweep(0, req.params.id)));
  app.post('/api/actions/:id', async (req, res) => {
    const how = req.body?.how;
    if (!['check', 'resend', 'mark_applied', 'mark_failed'].includes(how)) return void res.status(400).json({ error: 'bad request' });
    const status = await resolveUncertain(db, tms, Number(req.params.id) || 0, how);
    if (status === null) return void res.status(409).json({ error: 'not an uncertain write' });
    if (status === 'not_resendable') return void res.status(409).json({ error: 'Resend is not verified as safe for this type. Use check or mark.' });
    if (status === 'slot_passed') return void res.status(409).json({ error: 'That slot has passed. Use check, or mark not applied.' });
    if (status === 'shipment_closed') return void res.status(409).json({ error: 'The TMS has closed this shipment. Use check or mark.' });
    res.json({ status });
  });

  app.get('/api/ndrs', async (req, res) => {
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, v: string) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)); };
    if (text(req.query.q)) add('(strpos(lower(awb), lower(?)) > 0 OR strpos(lower(n.ndr_id), lower(?)) > 0)', text(req.query.q));
    if (text(req.query.reason)) add('reason_code = ?', text(req.query.reason));
    if (text(req.query.status)) add('tms_status = ?', text(req.query.status));
    if (text(req.query.chat) === 'none') where.push('c.ndr_id IS NULL');
    else if (text(req.query.chat) === 'uncertain') where.push("EXISTS (SELECT 1 FROM actions a WHERE a.ndr_id=n.ndr_id AND a.status='uncertain')");
    else if (text(req.query.chat)) add('c.status = ?', text(req.query.chat));
    const from = 'FROM ndrs n LEFT JOIN conversations c ON c.ndr_id = n.ndr_id';
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from} ${clause}`, params);
    // Priority: desk attention first, then last-chance attempts, higher order value, newest.
    const rows = await db.query(
      `SELECT n.ndr_id, awb, brand, reason_code, attempt_no, attempted_at, city, tms_status, cod_amount, c.status AS chat,
         (CASE WHEN c.status='handoff' THEN 100 ELSE 0 END + CASE WHEN attempt_no >= 2 THEN 50 ELSE 0 END
          + LEAST(COALESCE(cod_amount,0)/100, 30) + CASE WHEN reason_code <> 'CUSTOMER_REFUSED' THEN 10 ELSE 0 END)::int AS priority
       ${from} ${clause} ORDER BY priority DESC, attempted_at DESC, n.ndr_id
       LIMIT 50 OFFSET ${(page - 1) * 50}`, params);
    res.json({ total: n, page, rows });
  });

  app.get('/api/ndrs/:id', async (req, res) => {
    const [r] = await db.query('SELECT * FROM ndrs WHERE ndr_id = $1', [req.params.id]);
    if (!r) return void res.status(404).json({ error: 'not found' });
    const { customer_name, phone, line1: _line1, pincode: _pincode, ...rest } = r;
    const events = await db.query('SELECT kind, detail, at FROM timeline_events WHERE ndr_id = $1 ORDER BY id', [req.params.id]);
    res.json({ ndr: { ...rest, customer: maskName(customer_name), phone: maskPhone(phone) }, events });
  });

  app.get('/api/ndrs/:id/tms', async (req, res) => {
    const [r] = await db.query<{ awb: string }>('SELECT awb FROM ndrs WHERE ndr_id = $1', [req.params.id]);
    if (!r) return void res.status(404).json({ error: 'not found' });
    try {
      const body = await tms.get(`/v1/shipments/${encodeURIComponent(r.awb)}`, { priority: 'high', maxAttempts: 3 });
      res.json({ shipment: redact(body) });
    } catch {
      res.status(502).json({ error: 'The TMS did not answer. Try again.' });
    }
  });

  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ((err as { type?: string } | null)?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'invalid JSON' });
    log('server_error', { type: err instanceof Error ? err.name : 'unknown' });
    res.status(500).json({ error: 'internal error' });
  });
  return Object.assign(app, { runSync });
}
