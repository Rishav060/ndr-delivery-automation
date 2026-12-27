// Shared helpers. Server data is only ever inserted as text.
export const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return node;
};

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const MESSAGES = {
  400: 'The request was not accepted.', 401: 'Sign-in required. Reload the page to sign in.', 403: 'Access refused.',
  404: 'Not found.', 409: 'That action is not allowed right now.', 500: 'The server had an error.', 502: 'The TMS did not answer. Try again.',
};

export async function api(path, body) {
  let res;
  try {
    res = await fetch(path, body === undefined ? undefined
      : { method: 'POST', headers: { 'x-console': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError('Cannot reach the server.', 0); }
  const text = await res.text(); // 401 and some 403 replies are plain text
  let data = null;
  try { data = JSON.parse(text); } catch { /* handled below */ }
  if (!res.ok || data === null) {
    const detail = res.status === 409 && data?.error ? data.error : MESSAGES[res.status] ?? 'Unexpected response from the server.';
    throw new ApiError(detail, res.status);
  }
  return data;
}

export const id = (value) => encodeURIComponent(value);
export const num = (n) => new Intl.NumberFormat('en-IN').format(n ?? 0);
export const inr = (n) => '₹' + num(n);
export const when = (s) => (s ? new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const WORDS = { COD_NOT_READY: 'Cash not ready', reattempt: 'Re-attempt', address: 'Address change', prepaid: 'Switch to prepaid',
  rto: 'Return to origin', opt_out: 'Opt-out', handoff: 'With the desk', human: 'Desk has taken over', active: 'Waiting for customer', confirming: 'Awaiting confirmation' };
const sentence = (s) => s.replace(/^./, (c) => c.toUpperCase());
export const label = (s) => (s ? WORDS[s] ?? sentence(String(s).replace(/_/g, ' ').toLowerCase()) : '—');

export const CHAT = {
  active: ['Waiting for customer', 'info'], confirming: ['Awaiting confirmation', 'info'], resolved: ['Resolved', 'neutral'],
  handoff: ['Needs desk', 'warn'], closed: ['Closed', 'neutral'], opted_out: ['Opted out', 'neutral'], human: ['Desk has taken over', 'accent'],
};
export const WRITE = { pending: ['Sending', 'info'], confirmed: ['Confirmed by TMS', 'good'], rejected: ['Not applied', 'bad'], uncertain: ['Uncertain', 'warn'] };
export const LANG = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', ta: 'Tamil', unset: 'Not chosen' };

export const reasonNote = (note) => (/^write /.test(note) ? `TMS write-back ${note.slice(6)}` : sentence(note));

const EVENT = { ndr_received: 'Delivery failed', ndr_updated: 'Updated by the TMS', contacted: 'First message sent', status: 'Conversation status',
  escalated: 'Handed to the desk', reminder: 'Reminder sent', customer_confirmed: 'Customer confirmed', write_confirmed: 'TMS confirmed the write',
  write_rejected: 'TMS rejected the write', write_uncertain: 'Write result unknown', write_blocked: 'Write not sent', opted_out: 'Customer opted out',
  reconcile: 'Desk checked the write', ops_takeover: 'Desk took over', ops_release: 'Released to the agent', ops_close: 'Conversation closed' };
const HOW = { check: 'checked the TMS', resend: 'resent', mark_applied: 'marked applied', mark_failed: 'marked not applied' };

/** Rewords the stored detail for reading. Anything unrecognised is shown exactly as recorded. */
function eventDetail({ kind, detail }) {
  let m;
  if (kind === 'ndr_received' && (m = detail.match(/^(\w+) \(attempt (.+)\)$/))) return `${label(m[1])}, attempt ${m[2]}`;
  if (kind === 'contacted' && (m = detail.match(/\((\w+), simulated channel\)$/))) return `${m[1] === 'unset' ? 'Asked for a language' : LANG[m[1]] ?? m[1]}, simulated channel`;
  if (kind === 'status' && (m = detail.match(/^(\w+) -> (\w+)(?: \((.+)\))?$/))) return `${label(m[1])} → ${label(m[2])}${m[3] ? `: ${reasonNote(m[3])}` : ''}`;
  if (kind === 'customer_confirmed') return label(detail);
  if (/^write_|^reconcile$/.test(kind) && (m = detail.match(/^(\w+)(?:: | )(.+)$/))) {
    const rest = kind === 'reconcile' ? m[2].replace(/^(\w+) -> (\w+)$/, (_, how, to) => `${HOW[how] ?? how}, now ${to}`) : m[2].replace(/^\((.+)\)$/, '$1');
    return `${label(m[1])}: ${rest}`;
  }
  return sentence(detail);
}

export const timeline = (events) => el('ol', { class: 'timeline' }, events.map((e) => el('li', { class: e.kind },
  el('strong', {}, EVENT[e.kind] ?? label(e.kind)), el('span', {}, eventDetail(e)), el('small', {}, when(e.at)))));

/** What happened to one write-back, without implying a request that was never sent. */
export const httpNote = (a) => (a.http_status ? `HTTP ${a.http_status}` : a.status === 'pending' ? 'Sending' : a.status === 'rejected' && a.http_status === null ? 'Not sent' : 'No response');

export const pill = (map, key, fallback = 'Not contacted') => {
  const [text, tone] = map[key] ?? [key ? label(key) : fallback, 'neutral'];
  return el('span', { class: `pill ${tone}` }, text);
};

export const card = (title, ...children) => el('section', { class: 'card' }, title ? el('h2', {}, title) : null, ...children);
export const empty = (text) => el('p', { class: 'empty' }, text);
export const loading = () => el('p', { class: 'loading', role: 'status' }, 'Loading…');
export const failure = (error, retry) => el('div', { class: 'error', role: 'alert' }, el('span', {}, error.message),
  retry ? el('button', { type: 'button', onclick: retry }, 'Try again') : null);

let toastTimer;
export function toast(message, tone = 'neutral') {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.className = `toast ${tone}`;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

/** A button that is disabled while its request runs, so nothing is sent twice. */
export function action(text, run, props = {}) {
  const button = el('button', { type: 'button', ...props }, text);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await run(); } catch (e) { toast(e.message, 'bad'); } finally { button.disabled = false; }
  });
  return button;
}

export const table = (head, rows, kind = '') => el('div', { class: 'table-wrap' }, el('table', { class: kind },
  el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))),
  el('tbody', {}, rows.map((r) => el('tr', {}, r.map((cell, i) => el('td', { 'data-label': head[i] }, cell ?? '—')))))));

/** Horizontal bar chart. Widths are set through the DOM, which the Content-Security-Policy allows. */
export function bars(items, { format = num, tone = '' } = {}) {
  if (!items.length) return empty('No data yet.');
  const max = Math.max(1, ...items.map(([, v]) => v));
  return el('ul', { class: 'bars' }, items.map(([name, value]) => {
    const fill = el('span', { class: `fill ${tone}` });
    fill.style.width = `${Math.max(value ? 2 : 0, (value / max) * 100)}%`;
    return el('li', {}, el('span', { class: 'bar-name' }, name), el('span', { class: 'track' }, fill), el('span', { class: 'bar-value' }, format(value)));
  }));
}

const clock = (s) => new Date(s).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const day = (s) => new Date(s).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' });
const who = (sender) => (sender === 'ops' ? 'Desk' : label(sender));

/** `mine` lists the senders drawn on the right. `phone` is the customer's own view. */
export const thread = (messages, mine, phone = false) => {
  let last = '';
  const items = messages.flatMap((m) => {
    const date = day(m.at);
    const chip = phone && date !== last ? el('p', { class: 'day' }, date) : null;
    last = date;
    const name = el('span', { class: phone && m.sender !== 'ops' ? 'sr-only' : 'who' }, phone ? (m.sender === 'ops' ? 'Desk team' : who(m.sender)) : `${who(m.sender)} · ${when(m.at)}`);
    return [chip, el('div', { class: `bubble ${m.sender} ${mine.includes(m.sender) ? 'mine' : ''}` }, name,
      el('span', { class: 'body' }, m.body), phone ? el('time', {}, clock(m.at)) : null)];
  });
  const box = el('div', { class: 'thread' }, messages.length ? items : empty('No messages yet.'));
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  return box;
};

/**
 * Runs `load` every `ms` while the view is on screen. `alive()` turns false after navigation,
 * so a slow reply can never paint over another screen.
 */
export function every(ms, alive, load) {
  const tick = async () => {
    if (!alive()) return;
    if (!document.hidden) { try { await load(); } catch { /* next tick retries */ } }
    setTimeout(tick, ms);
  };
  setTimeout(tick, ms);
}
