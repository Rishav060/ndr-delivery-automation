// All data is inserted as text, never as HTML.
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
const when = (s) => (s ? new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-');
const button = (label, onclick) => { const b = el('button', label); b.type = 'button'; b.onclick = onclick; return b; };
async function api(path, body) {
  const res = await fetch(path, body === undefined ? undefined
    : { method: 'POST', headers: { 'x-console': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.status);
  return data;
}
const bubbles = (messages) => messages.map((m) => {
  const b = el('div', undefined, `msg ${m.sender}`);
  b.append(el('small', `${m.sender}, ${when(m.at)}`), el('div', m.body));
  return b;
});
