import { action, api, card, el, empty, every, failure, loading, num, pill, toast, WRITE } from './core.js';

export async function overview(root, alive) {
  root.replaceChildren(loading());
  let last = '';
  const load = async () => {
    const [summary, a] = await Promise.all([api('/api/summary'), api('/api/analytics')]);
    if (!alive()) return;
    const key = JSON.stringify([summary, a]);
    if (key === last) return;
    last = key;
    render(root, summary, a, () => { last = ''; return load(); });
  };
  try { await load(); } catch (e) { if (alive()) root.replaceChildren(failure(e, () => overview(root, alive))); }
  every(5000, alive, load);
}

function render(root, summary, a, reload) {
  const f = a.funnel;
  const count = (list, key) => list.find((r) => r.key === key)?.n ?? 0;
  const waiting = count(a.conversations, 'active') + count(a.conversations, 'confirming');
  const desk = count(a.conversations, 'handoff') + count(a.conversations, 'human');
  const uncertain = count(a.writes, 'uncertain');
  const s = summary.sync;
  const syncText = s.error ? `Last sync failed: ${s.error}` : s.running ? `Syncing… ${s.result ? `${num(s.result.fetched)} fetched` : ''}`
    : s.result ? `Last sync: ${num(s.result.fetched)} fetched, ${num(s.result.inserted)} new, ${num(s.result.updated)} changed` : 'No sync since the server started.';

  const stage = (name, value, note, href, tone = '') => {
    const fill = el('span', { class: 'fill' });
    fill.style.width = `${f.ndrs ? Math.max(value ? 2 : 0, (value / f.ndrs) * 100) : 0}%`;
    return el('li', { class: tone }, el(href ? 'a' : 'div', { href },
      el('span', { class: 'metric-name' }, name), el('strong', {}, num(value)), el('span', { class: 'track' }, fill), el('small', {}, note)));
  };
  const alert = (name, value, note, href, tone = '') => el('li', {}, el('a', { href, class: value && tone ? tone : '' },
    el('strong', {}, num(value)), el('span', {}, name, el('small', {}, note))));

  root.replaceChildren(
    card('Rescue pipeline', el('ol', { class: 'pipeline' },
      stage('NDRs received', f.ndrs, 'Failed deliveries', '#/queue'),
      stage('Contacted', f.contacted, 'First message sent (simulated)'),
      stage('Engaged', f.engaged, 'Customer replied'),
      stage('Confirmed an action', f.confirmed, 'Customer said yes'),
      stage('Rescues booked', f.rescueBooked, 'TMS confirmed; delivery not yet known', null, 'good')),
      f.ndrs ? null : empty('No NDRs yet. Start with a sync.')),
    el('div', { class: 'grid two' },
      card('Needs attention', el('ul', { class: 'attention' },
        alert('Uncertain writes', uncertain, 'Check before doing anything else', '#/desk', 'bad'),
        alert('Needs the desk', desk, 'Handed off or taken over', '#/desk', 'warn'),
        alert('Waiting on customer', waiting, 'Open conversations', '#/queue'))),
      card('Operational insights', a.insights.length ? el('ul', { class: 'insights' }, a.insights.map((i) => el('li', {}, i))) : empty('No insights yet.')),
      card('Returns and write-backs',
        el('dl', { class: 'facts' },
          el('dt', {}, 'Refused at the door (from NDRs)'), el('dd', {}, num(count(a.reasons, 'CUSTOMER_REFUSED'))),
          el('dt', {}, 'Returns confirmed by customer and TMS'), el('dd', {}, num(f.returnsRecorded)),
          el('dt', {}, 'Actual RTO rate'), el('dd', {}, 'Not measured: delivery outcomes are not available')),
        el('h3', {}, 'Write-back status'),
        a.writes.length ? el('p', { class: 'chips' }, a.writes.map((w) => el('span', {}, pill(WRITE, w.key), ` ${num(w.n)}`))) : empty('No write-backs yet.')),
      card('Data sync', el('p', { class: s.error ? 'text-bad' : '' }, syncText),
        el('div', { class: 'row' },
          action('Sync from TMS', async () => { await api('/api/sync', {}); toast('Sync started'); await reload(); }, { class: 'primary', disabled: s.running }),
          action('Start next 100 chats', async () => { const r = await api('/api/conversations/start', {}); toast(`${r.started} chats started`); await reload(); })))));
}
