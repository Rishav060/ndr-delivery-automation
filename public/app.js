let page = 1;
let selected = null;
const guard = (fn) => async (...args) => { try { await fn(...args); } catch (e) { $('syncState').textContent = e.message; } };

async function loadSummary() {
  const s = await api('/api/summary');
  $('mock').hidden = !s.mock;
  $('summary').textContent = `${s.total} NDRs. ` + s.reasons.map((r) => `${r.key}: ${r.n}`).join(' | ');
  if ($('reason').options.length === 1) for (const r of s.reasons) if (r.key) $('reason').add(new Option(r.key, r.key));
  const r = s.sync.result;
  $('syncState').textContent = s.sync.error ? `Sync failed: ${s.sync.error}`
    : s.sync.running ? `Syncing... ${r ? `${r.fetched} fetched` : ''}`
    : r ? `Last sync: ${r.fetched} fetched, ${r.inserted} new, ${r.updated} changed` : '';
  $('sync').disabled = s.sync.running;
  return s.sync.running;
}

async function loadRows() {
  const params = new URLSearchParams({ page, q: $('q').value, reason: $('reason').value, chat: $('chat').value });
  const data = await api(`/api/ndrs?${params}`);
  $('rows').replaceChildren(...data.rows.map((r) => {
    const tr = el('tr');
    const first = el('td');
    first.append(button(r.awb, guard(() => show(r.ndr_id, true))));
    tr.append(first);
    for (const v of [r.brand, r.reason_code, r.attempt_no, r.cod_amount, r.city, r.chat ?? 'not contacted', r.priority]) tr.append(el('td', v ?? '-'));
    return tr;
  }));
  const pages = Math.max(1, Math.ceil(data.total / 50));
  $('pageInfo').textContent = `Page ${page} of ${pages} (${data.total} matching)`;
  $('prev').disabled = page <= 1;
  $('next').disabled = page >= pages;
}

async function show(id, scroll) {
  selected = id;
  const key = encodeURIComponent(id);
  const [{ ndr, events }, chat] = await Promise.all([api(`/api/ndrs/${key}`), api(`/api/conversations/${key}`)]);
  if (selected !== id) return;
  const act = (body, path = `/api/conversations/${key}/ops`) => guard(async () => {
    const out = await api(path, body);
    await show(id); await loadRows();
    if (out.result && out.result !== 'ok') $('syncState').textContent = `Not done: ${out.result}`;
  });
  const box = $('detail');
  const bar = el('p');
  bar.append(button('Close panel', () => { selected = null; box.hidden = true; }), ' ',
    button('Refresh', guard(() => show(id))), ' ');
  const link = el('a', 'Open customer chat (simulator)');
  link.href = `chat.html?ndr=${key}`; link.target = '_blank';
  bar.append(link);

  const status = chat.conversation ? `${chat.conversation.status}${chat.conversation.note ? ` (${chat.conversation.note})` : ''}, ${chat.conversation.lang}` : 'not contacted';
  const controls = el('p');
  if (chat.conversation && chat.conversation.status !== 'opted_out') {
    controls.append(button('Take over', act({ action: 'takeover' })), ' ', button('Return to agent', act({ action: 'release' })), ' ',
      button('Close chat', act({ action: 'close' })), ' ', button('Simulate no reply', act({}, `/api/conversations/${key}/nudge`)));
  }
  const reply = el('p');
  if (chat.conversation?.status === 'human') {
    const input = el('input'); input.placeholder = 'Message as the desk';
    reply.append(input, ' ', button('Send', () => act({ action: 'message', text: input.value })()));
  }

  const writes = el('ul');
  for (const a of chat.actions) {
    const li = el('li', `${a.type}: ${a.status}${a.http_status ? ` (HTTP ${a.http_status})` : ''} `, a.status);
    if (a.status === 'uncertain') {
      for (const [label, how] of [['Check TMS', 'check'], ['Resend same request', 'resend'], ['Mark applied', 'mark_applied'], ['Mark failed', 'mark_failed']]) {
        li.append(button(label, act({ how }, `/api/actions/${a.id}`)), ' ');
      }
    }
    writes.append(li);
  }
  if (!chat.actions.length) writes.append(el('li', 'none'));

  const facts = el('p', [`${ndr.brand}`, ndr.courier_remark, `attempt ${ndr.attempt_no}`, `COD ₹${ndr.cod_amount}`, ndr.city,
    `customer ${ndr.customer ?? '-'} ${ndr.phone ?? ''}`, `attempted ${when(ndr.attempted_at)}`].join(' · '));
  const timeline = el('ul');
  for (const e of events) timeline.append(el('li', `${when(e.at)}: ${e.kind}, ${e.detail}`));
  const tms = el('pre', 'Not loaded');
  const loadTms = button('Load live TMS shipment', guard(async () => {
    tms.textContent = 'Asking the TMS...';
    try { tms.textContent = JSON.stringify((await api(`/api/ndrs/${key}/tms`)).shipment, null, 2); } catch (e) { tms.textContent = e.message; }
  }));
  const talk = el('div', undefined, 'messages');
  talk.append(...bubbles(chat.messages));

  box.replaceChildren(bar, el('h2', `${ndr.awb}: ${status}`), facts, controls, el('h3', 'Conversation'), talk, reply,
    el('h3', 'Write-back to TMS'), writes, el('h3', 'Timeline'), timeline, loadTms, tms);
  box.hidden = false;
  if (scroll) box.scrollIntoView();
}

async function loadInsights() {
  const a = await api('/api/analytics');
  const table = (title, head, rows) => {
    const t = el('table'); const h = el('tr'); head.forEach((x) => h.append(el('th', x))); t.append(h);
    for (const r of rows) { const tr = el('tr'); r.forEach((x) => tr.append(el('td', x ?? '-'))); t.append(tr); }
    const s = el('section'); s.append(el('h3', title), t); return s;
  };
  const f = a.funnel;
  const list = el('ul'); a.insights.forEach((i) => list.append(el('li', i)));
  $('insights').replaceChildren(
    table('Rescue funnel', ['NDRs', 'Contacted', 'Engaged', 'Confirmed', 'Rescue booked in TMS', 'Returns recorded'],
      [[f.ndrs, f.contacted, f.engaged, f.confirmed, f.rescueBooked, f.returnsRecorded]]),
    el('p', `Median minutes from first message to booking: ${a.medianMinutesToBooking ?? 'no bookings yet'}`),
    el('p', `Freight potentially saved: ₹${a.estimate.lowInr} to ₹${a.estimate.highInr}. ${a.estimate.note}`),
    el('h3', 'Recommendations'), list,
    table('Write-back status', ['Status', 'Count'], a.writes.map((r) => [r.key, r.n])),
    table('Failure reasons', ['Reason', 'Count'], a.reasons.map((r) => [r.key, r.n])),
    table('Courier remarks', ['Remark', 'Count'], a.remarks.map((r) => [r.key, r.n])),
    table('By city', ['City', 'NDRs', 'Address problems', 'Unreachable'], a.cities.map((r) => [r.key, r.n, r.address, r.unreachable])),
    table('Recurring pincodes with address problems (3 or more)', ['Pincode', 'Count'], a.pincodes.map((r) => [r.key, r.n])));
}

async function poll() {
  const running = await loadSummary();
  await loadRows();
  if (running) setTimeout(guard(poll), 2000);
}

$('sync').onclick = guard(async () => { await api('/api/sync', {}); page = 1; await poll(); });
$('startChats').onclick = guard(async () => { const r = await api('/api/conversations/start', {}); await loadRows(); $('syncState').textContent = `${r.started} chats started`; });
$('tabQueue').onclick = () => { $('queue').hidden = false; $('insights').hidden = true; };
$('tabInsights').onclick = guard(async () => { await loadInsights(); $('queue').hidden = true; $('insights').hidden = false; });
for (const i of ['q', 'reason', 'chat']) $(i).oninput = guard(async () => { page = 1; await loadRows(); });
$('prev').onclick = guard(async () => { page--; await loadRows(); });
$('next').onclick = guard(async () => { page++; await loadRows(); });
guard(poll)();
