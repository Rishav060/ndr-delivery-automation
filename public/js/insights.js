import { api, bars, card, el, empty, failure, inr, label, loading, num, table } from './core.js';

export async function insights(root, alive) {
  root.replaceChildren(loading());
  try {
    const a = await api('/api/analytics');
    if (!alive()) return;
    if (!a.funnel.ndrs) return void root.replaceChildren(card(null, empty('No NDRs yet. Run a sync from the Overview.')));
    const total = a.funnel.ndrs;
    const share = (key) => { const n = a.reasons.find((r) => r.key === key)?.n ?? 0; return [n, `${Math.round((100 * n) / total)}% of all NDRs`]; };
    const metric = (name, value, note, tone = '') => el('div', { class: `metric ${tone}` }, el('span', { class: 'metric-name' }, name), el('strong', {}, value), el('small', {}, note));
    const [address, addressNote] = share('ADDRESS_ISSUE');
    const [unreachable, unreachableNote] = share('CUSTOMER_NOT_REACHABLE');
    const estimate = a.estimate.note.replace(/^ESTIMATE:\s*/, '').replace(/^./, (c) => c.toUpperCase());
    root.replaceChildren(
      el('div', { class: 'metrics' },
        metric('Address failures', num(address), addressNote),
        metric('Unreachable customers', num(unreachable), unreachableNote),
        metric('Potential freight saved (estimate)', `${inr(a.estimate.lowInr)} – ${inr(a.estimate.highInr)}`, 'Only if every booked rescue is delivered'),
        metric('Actual freight saved', 'Not measured', 'Needs delivery outcomes from the TMS', 'unmeasured')),
      el('p', { class: 'note' }, el('strong', {}, 'About the estimate. '), estimate),
      card('Recommended actions', a.insights.length ? el('ul', { class: 'insights actions' }, a.insights.map((i) => el('li', {}, i))) : empty('No recommendations yet.')),
      el('div', { class: 'grid two' },
        card('Failure reasons', bars(a.reasons.map((r) => [label(r.key), r.n]))),
        card('Courier remarks', bars(a.remarks.map((r) => [r.key ?? 'No remark', r.n]), { tone: 'alt' })),
        card('Cities', table(['City', 'NDRs', 'Address', 'Unreachable'], a.cities.map((r) => [r.key, num(r.n), num(r.address), num(r.unreachable)]), 'figures')),
        card('Recurring pincodes with address failures', a.pincodes.length ? bars(a.pincodes.map((r) => [r.key, r.n]), { tone: 'alt' }) : empty('No pincode has 3 or more address failures.'))));
  } catch (e) { if (alive()) root.replaceChildren(failure(e, () => insights(root, alive))); }
}
