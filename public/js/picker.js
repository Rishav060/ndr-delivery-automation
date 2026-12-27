// Left-hand shipment list used by the chat and desk screens.
import { api, CHAT, el, empty, failure, id, label, loading, pill } from './core.js';

export function picker({ view, selected, tabs, alive }) {
  let chat = tabs[0][0];
  let q = '';
  let request = 0;
  let debounce;
  let last = '';
  const list = el('ul', { class: 'picker-list' });
  const tabBar = el('div', { class: 'tabs', role: 'tablist' });

  const load = async (quiet = false) => {
    const mine = ++request;
    if (!quiet) { last = ''; list.replaceChildren(el('li', {}, loading())); }
    try {
      const data = await api(`/api/ndrs?${new URLSearchParams({ q, chat, page: 1 })}`);
      if (!alive() || mine !== request) return;
      const key = JSON.stringify(data);
      if (key === last) return;
      last = key;
      list.replaceChildren(...(data.rows.length ? data.rows.map((r) => el('li', {},
        el('a', { href: `#/${view}/${id(r.ndr_id)}`, class: r.ndr_id === selected ? 'current' : '' },
          el('strong', {}, r.awb), el('small', {}, `${label(r.reason_code)} · ${r.city ?? ''}`), pill(CHAT, r.chat))))
        : [el('li', {}, empty('Nothing here.'))]));
      if (data.total > data.rows.length) list.append(el('li', {}, empty(`Showing ${data.rows.length} of ${data.total}. Search to narrow.`)));
    } catch (e) { if (alive() && mine === request) list.replaceChildren(el('li', {}, failure(e, () => load()))); }
  };

  const drawTabs = () => tabBar.replaceChildren(...tabs.map(([value, text]) => el('button', { type: 'button', role: 'tab',
    'aria-selected': String(value === chat), onclick: () => { chat = value; drawTabs(); load(); } }, text)));
  drawTabs();
  const node = el('section', { class: 'card picker' },
    el('input', { type: 'search', placeholder: 'Search AWB or NDR id', 'aria-label': 'Search shipments',
      oninput: (e) => { clearTimeout(debounce); debounce = setTimeout(() => { q = e.target.value; load(); }, 300); } }),
    tabs.length > 1 ? tabBar : null, list);
  load();
  return { node, refresh: () => load(true) };
}
