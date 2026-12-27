import { action, api, card, CHAT, el, empty, every, failure, id, httpNote, label, LANG, loading, pill, thread, timeline, toast, when, WRITE } from './core.js';
import { picker } from './picker.js';

export async function chat(root, alive, ndrId) {
  const list = picker({ view: 'chat', selected: ndrId, tabs: [['', 'All'], ['active', 'Waiting'], ['none', 'Not contacted']], alive });
  const stage = el('section', { class: 'card phone' });
  const behind = el('section', { class: 'card behind', 'aria-label': 'Behind the chat' });
  root.replaceChildren(el('div', { class: `split ${ndrId ? 'has-selection' : ''}` }, list.node,
    ndrId ? el('div', { class: 'chat-stage' }, stage, behind) : stage));
  if (!ndrId) return void stage.replaceChildren(empty('Pick a shipment to play its customer.'));

  const url = `/api/conversations/${id(ndrId)}`;
  const head = el('div', { class: 'phone-head' });
  const body = el('div', { class: 'phone-body' }, loading());
  const quick = el('div', { class: 'quick' });
  const input = el('input', { placeholder: 'Type as the customer', 'aria-label': 'Customer message', autocomplete: 'off', maxLength: 1000 });
  const sendButton = el('button', { type: 'submit', class: 'primary' }, 'Send');
  let last = '';
  let busy = false;

  const send = async (text) => {
    if (busy || !text.trim()) return false;
    busy = true; sendButton.disabled = true; sendButton.textContent = 'Sending…';
    try {
      await api(`${url}/customer`, { text: text.trim() });
      await load(); list.refresh();
      return true;
    } catch (e) { toast(e.message, 'bad'); return false; }
    finally { busy = false; sendButton.disabled = false; sendButton.textContent = 'Send'; }
  };
  const form = el('form', { class: 'composer', onsubmit: async (e) => {
    e.preventDefault();
    const text = input.value;
    if (await send(text) && input.value === text) input.value = '';
  } }, input, sendButton);

  const load = async () => {
    const [data, { ndr, events }] = await Promise.all([api(`${url}?view=customer`), api(`/api/ndrs/${id(ndrId)}`)]);
    if (!alive()) return;
    const key = JSON.stringify([data, events]);
    if (key === last) return;
    last = key;
    const c = data.conversation;
    head.replaceChildren(
      el('a', { class: 'back', href: '#/chat' }, '‹ All chats'),
      el('span', { class: 'avatar', 'aria-hidden': 'true' }, (ndr.brand ?? '?').slice(0, 1)),
      el('div', {}, el('strong', {}, ndr.brand ?? 'Delivery update'), el('small', {}, `${ndr.awb} · simulated WhatsApp`)));
    behind.replaceChildren(
      el('div', { class: 'row between' }, el('h2', {}, 'Behind the chat'), el('a', { href: `#/desk/${id(ndrId)}` }, 'Desk view')),
      el('p', { class: 'row' }, c ? pill(CHAT, c.status) : pill(CHAT, null), c ? el('span', { class: 'pill neutral' }, LANG[c.lang] ?? c.lang) : null),
      el('h3', {}, 'TMS write-back'),
      data.actions.length ? el('ul', { class: 'receipts' }, data.actions.map((a) => el('li', { class: a.status },
        el('div', { class: 'row between' }, el('strong', {}, label(a.type)), pill(WRITE, a.status)),
        el('small', {}, `${httpNote(a)} · ${when(a.updated_at)}`)))) : empty('Nothing has been written to the TMS.'),
      el('h3', {}, 'Audit timeline'), timeline(events));
    if (!c) {
      body.replaceChildren(el('div', { class: 'start' }, empty('This customer has not been contacted yet.'),
        action('Send first message', async () => {
          const { result } = await api(`${url}/start`, {});
          if (result !== 'started') toast(result === 'opted_out' ? 'This customer opted out.' : `Not started: ${result}`, 'warn');
          await load(); list.refresh();
        }, { class: 'primary' })));
      quick.replaceChildren(); form.hidden = true;
      return;
    }
    form.hidden = false;
    body.replaceChildren(thread(data.messages, ['customer'], true));
    const chips = c.lang === 'unset' ? [['1', 'English'], ['2', 'हिन्दी'], ['3', 'Hinglish'], ['4', 'தமிழ்']]
      : c.status === 'opted_out' ? [] : [...(c.status === 'confirming' ? [['yes', 'Yes'], ['no', 'No']] : []), ['language', 'Change language'], ['STOP', 'STOP']];
    quick.replaceChildren(...chips.map(([value, text]) => el('button', { type: 'button', onclick: () => send(value) }, text)));
  };

  stage.replaceChildren(head, body, quick, form);
  try { await load(); } catch (e) { if (alive()) body.replaceChildren(failure(e, () => chat(root, alive, ndrId))); }
  every(4000, alive, load);
}
