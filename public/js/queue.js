import { action, api, card, CHAT, el, empty, failure, id, inr, label, loading, num, pill, table, timeline, when } from './core.js';

const filters = { q: '', reason: '', chat: '', status: '', page: 1 };
const level = (p) => (p >= 100 ? ['Urgent', 'bad'] : p >= 60 ? ['High', 'warn'] : ['Normal', 'neutral']);

export async function queue(root, alive) {
  const results = el('div');
  const drawer = el('aside', { class: 'drawer', hidden: true, 'aria-label': 'Shipment details' });
  let request = 0;
  let debounce;

  const load = async () => {
    const mine = ++request;
    results.replaceChildren(loading());
    try {
      const data = await api(`/api/ndrs?${new URLSearchParams(filters)}`);
      if (!alive() || mine !== request) return;
      const pages = Math.max(1, Math.ceil(data.total / 50));
      if (filters.page > pages) { filters.page = pages; return load(); }
      const move = (step) => () => { filters.page += step; load(); };
      results.replaceChildren(
        data.rows.length ? table(['Priority', 'Shipment', 'Reason', 'Attempt', 'COD', 'City', 'Conversation'], data.rows.map((r) => {
          const [text, tone] = level(r.priority);
          return [el('span', { class: `priority ${tone}`, title: `Score ${r.priority}` }, text),
            el('button', { type: 'button', class: 'link', onclick: () => open(r.ndr_id) }, r.awb, el('small', {}, r.brand ?? '')),
            label(r.reason_code), r.attempt_no, r.cod_amount === null ? '—' : inr(r.cod_amount), r.city, pill(CHAT, r.chat)];
        }), 'queue') : empty('No shipments match these filters.'),
        el('div', { class: 'pager' },
          el('button', { type: 'button', onclick: move(-1), disabled: filters.page <= 1 }, 'Previous'),
          el('span', {}, `Page ${filters.page} of ${pages} · ${num(data.total)} shipments`),
          el('button', { type: 'button', onclick: move(1), disabled: filters.page >= pages }, 'Next')));
    } catch (e) { if (alive() && mine === request) results.replaceChildren(failure(e, load)); }
  };

  let opened = 0;
  const close = () => { opened++; drawer.hidden = true; };
  const open = async (ndrId) => {
    const mine = ++opened;
    drawer.hidden = false;
    drawer.replaceChildren(loading());
    try {
      const { ndr, events } = await api(`/api/ndrs/${id(ndrId)}`);
      if (mine !== opened) return;
      const live = el('pre', { hidden: true });
      const facts = [['Brand', ndr.brand], ['Reason', label(ndr.reason_code)], ['Courier remark', ndr.courier_remark], ['Attempt', ndr.attempt_no],
        ['Attempted', when(ndr.attempted_at)], ['COD', ndr.cod_amount === null ? '—' : inr(ndr.cod_amount)], ['City', ndr.city],
        ['Customer', `${ndr.customer ?? '—'} ${ndr.phone ?? ''}`], ['TMS status', label(ndr.tms_status)]];
      drawer.replaceChildren(
        el('div', { class: 'row between' }, el('h2', {}, ndr.awb), el('button', { type: 'button', onclick: close }, 'Close')),
        el('div', { class: 'row' }, el('a', { class: 'button primary', href: `#/chat/${id(ndrId)}` }, 'Customer chat'), el('a', { class: 'button', href: `#/desk/${id(ndrId)}` }, 'Open on desk')),
        el('dl', { class: 'facts' }, facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v ?? '—')])),
        el('h3', {}, 'Timeline'),
        timeline(events),
        action('Load shipment from TMS', async () => {
          const { shipment } = await api(`/api/ndrs/${id(ndrId)}/tms`);
          live.textContent = JSON.stringify(shipment, null, 2);
          live.hidden = false;
        }), live);
    } catch (e) { if (mine === opened) drawer.replaceChildren(failure(e, () => open(ndrId)), el('button', { type: 'button', onclick: close }, 'Close')); }
  };

  const select = (name, title, options) => el('select', { 'aria-label': title, onchange: (e) => { filters[name] = e.target.value; filters.page = 1; load(); } },
    el('option', { value: '' }, title), options.map(([value, text]) => el('option', { value, selected: filters[name] === value }, text)));

  root.replaceChildren(loading());
  let reasons = [];
  try { reasons = (await api('/api/summary')).reasons.filter((r) => r.key); } catch { /* the table shows the error */ }
  if (!alive()) return;
  root.replaceChildren(card(null,
    el('div', { class: 'filters' },
      el('input', { type: 'search', placeholder: 'Search AWB or NDR id', 'aria-label': 'Search', value: filters.q,
        oninput: (e) => { clearTimeout(debounce); debounce = setTimeout(() => { filters.q = e.target.value; filters.page = 1; load(); }, 300); } }),
      select('reason', 'All reasons', reasons.map((r) => [r.key, label(r.key)])),
      select('chat', 'All conversations', [...Object.entries(CHAT).map(([k, v]) => [k, v[0]]), ['uncertain', 'Uncertain write'], ['none', 'Not contacted']]),
      select('status', 'Any TMS status', [['open', 'Open'], ['closed', 'Closed']]),
      el('button', { type: 'button', onclick: load }, 'Refresh')),
    results), drawer);
  await load();
}
