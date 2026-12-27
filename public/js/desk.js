import { action, api, card, CHAT, el, empty, every, failure, id, label, LANG, loading, pill, httpNote, reasonNote, thread, timeline, toast, when, WRITE } from './core.js';
import { picker } from './picker.js';

const OUTCOME = { opted_out: 'Not sent: this customer opted out.', take_over_first: 'Take over the chat before sending.', not_found: 'No conversation yet.' };

export async function desk(root, alive, ndrId) {
  const list = picker({ view: 'desk', selected: ndrId, alive,
    tabs: [['handoff', 'Needs desk'], ['uncertain', 'Uncertain'], ['human', 'Mine'], ['', 'All']] });
  const stage = el('div', { class: 'stack' });
  root.replaceChildren(el('div', { class: `split ${ndrId ? 'has-selection' : ''}` }, list.node, stage));
  every(5000, alive, list.refresh);
  if (!ndrId) return void stage.replaceChildren(card(null, empty('Pick a conversation from the list.')));

  const url = `/api/conversations/${id(ndrId)}`;
  const head = el('section', { class: 'card' }, loading());
  const talk = el('div');
  const input = el('input', { placeholder: 'Message the customer as the desk', 'aria-label': 'Desk message', maxLength: 1000 });
  const composer = el('form', { class: 'composer', hidden: true }, input, el('button', { type: 'submit', class: 'primary' }, 'Send'));
  const writes = el('section', { class: 'card' });
  const history = el('section', { class: 'card' });
  let last = '';

  const ops = async (body) => {
    const { result } = await api(`${url}/ops`, body);
    if (result !== 'ok') toast(OUTCOME[result] ?? result, 'warn');
    await load(); list.refresh();
    return result === 'ok';
  };
  composer.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const button = composer.querySelector('button');
    button.disabled = true;
    try { if (await ops({ action: 'message', text })) input.value = ''; } catch (error) { toast(error.message, 'bad'); }
    finally { button.disabled = false; }
  });

  const resolve = (a, how, text, confirmText) => action(text, async () => {
    if (confirmText && !window.confirm(confirmText)) return;
    const { status } = await api(`/api/actions/${a.id}`, { how });
    toast(status === 'confirmed' ? 'Confirmed by the TMS or marked applied.' : status === 'rejected' ? 'Marked as not applied.' : 'Still uncertain: no proof yet.',
      status === 'confirmed' ? 'good' : 'warn');
    await load(); list.refresh();
  });

  const load = async () => {
    const [data, { ndr, events }] = await Promise.all([api(url), api(`/api/ndrs/${id(ndrId)}`)]);
    if (!alive()) return;
    const key = JSON.stringify([data, events]);
    if (key === last) return;
    last = key;
    const c = data.conversation;
    const controls = !c ? [action('Contact customer', async () => { await api(`${url}/start`, {}); await load(); }, { class: 'primary' })]
      : c.status === 'opted_out' ? [el('span', {}, 'Customer opted out. No messages can be sent.')]
      : [c.status === 'human' ? action('Release to agent', () => ops({ action: 'release' }), { class: 'primary' }) : action('Take over', () => ops({ action: 'takeover' }), { class: 'primary' }),
        action('Close conversation', async () => { if (window.confirm('Close this conversation?')) await ops({ action: 'close' }); }, { class: 'danger' })];
    const demo = !c || c.status === 'opted_out' ? null : el('div', { class: 'demo-tool' }, el('span', {}, 'Demo tool'),
      action('Simulate no reply', async () => { const r = await api(`${url}/nudge`, {}); toast(r.reminded ? 'Reminder sent' : r.escalated ? 'Handed to the desk' : 'Nothing to do: the customer already replied or the chat is not waiting.'); await load(); }));
    head.replaceChildren(
      el('a', { class: 'back', href: '#/desk' }, '‹ All conversations'),
      el('div', { class: 'row between' }, el('h2', {}, ndr.awb), el('div', { class: 'row' }, pill(CHAT, c?.status), c ? el('span', { class: 'pill neutral' }, LANG[c.lang] ?? c.lang) : null)),
      el('p', { class: 'muted' }, `${ndr.brand ?? ''} · ${label(ndr.reason_code)} · attempt ${ndr.attempt_no ?? '—'} · ${ndr.city ?? ''} · ${ndr.customer ?? ''} ${ndr.phone ?? ''}`),
      el('p', { class: 'note', hidden: !c?.note }, `Why: ${c?.note ? reasonNote(c.note) : ''}`),
      el('div', { class: 'row' }, controls, el('a', { class: 'button', href: `#/chat/${id(ndrId)}` }, 'Customer view'), demo));
    composer.hidden = c?.status !== 'human';
    talk.replaceChildren(thread(data.messages, ['agent', 'ops']));
    writes.replaceChildren(el('h2', {}, 'Write-back history'), data.actions.length ? el('ul', { class: 'writes' }, data.actions.map((a) => el('li', {},
      el('div', { class: 'row between' }, el('strong', {}, label(a.type)), pill(WRITE, a.status)),
      el('small', {}, `${httpNote(a)} · ${when(a.updated_at)}`),
      a.status === 'uncertain' ? el('div', { class: 'row' },
        resolve(a, 'check', 'Check TMS'),
        ['reattempt', 'opt_out'].includes(a.type) ? resolve(a, 'resend', 'Resend same request', 'Send the same request again with the same key?') : null,
        resolve(a, 'mark_applied', 'Mark applied', 'Only continue if you have seen it in the TMS. Mark as applied?'),
        resolve(a, 'mark_failed', 'Mark not applied', 'Only continue if the TMS does NOT show it. Mark as not applied?')) : null)))
      : empty('Nothing has been written to the TMS.'));
    history.replaceChildren(el('h2', {}, 'Audit timeline'), timeline(events));
  };

  stage.replaceChildren(head, el('div', { class: 'grid desk-grid' }, card('Conversation', el('p', { class: 'muted' }, 'Address details and numbers are hidden on the desk.'), talk, composer),
    el('div', { class: 'stack' }, writes, history)));
  try { await load(); } catch (e) { if (alive()) head.replaceChildren(failure(e, () => desk(root, alive, ndrId))); }
  every(4000, alive, load);
}
