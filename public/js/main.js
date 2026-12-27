import { api } from './core.js';
import { chat } from './chat.js';
import { desk } from './desk.js';
import { insights } from './insights.js';
import { overview } from './overview.js';
import { queue } from './queue.js';

const VIEWS = { overview: ['Operations overview', overview], queue: ['NDR priority queue', queue], chat: ['Customer conversation simulator', chat],
  desk: ['Operations desk', desk], insights: ['Root cause intelligence', insights] };
const root = document.getElementById('view');
let generation = 0;

function route() {
  const [, name = 'overview', param] = location.hash.split('/');
  const view = VIEWS[name] ? name : 'overview';
  const mine = ++generation;
  const [title, render] = VIEWS[view];
  document.getElementById('title').textContent = title;
  document.title = `${title} · NDR Rescue`;
  for (const link of document.querySelectorAll('#nav a')) link.toggleAttribute('data-current', link.dataset.view === view);
  // A fresh container per visit: a late reply from an old screen lands in a detached node.
  const container = document.createElement('div');
  root.replaceChildren(container);
  render(container, () => mine === generation, param ? decodeURIComponent(param) : null);
  window.scrollTo(0, 0);
}

async function mode() {
  const badge = document.getElementById('mode');
  try {
    const { mock } = await api('/api/summary');
    badge.textContent = mock ? 'DEMO · Mock TMS · synthetic data' : 'TMS sandbox mode';
    badge.className = `mode ${mock ? 'mock' : 'real'}`;
  } catch {
    badge.textContent = 'Mode unknown: server not reachable';
    badge.className = 'mode';
    setTimeout(mode, 5000);
  }
}

window.addEventListener('hashchange', route);
route();
mode();
