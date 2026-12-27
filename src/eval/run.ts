/** Replays conversations through the engine and compares with the gold outcome. Never prints customer text. */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { handle, newState, type State } from '../agent/engine.ts';
import { preferredLang } from '../agent/lang.ts';

export interface Case { conversation_id: string; reason_code: string; language: string; city?: string; customer_turns: string[]; gold: Record<string, any>; }

const NOW = new Date('2026-12-14T04:00:00Z'); // a Monday morning in IST, so no Sunday rule interferes
const norm = (s?: string) => (s ?? '').normalize('NFC').toLowerCase().replace(/[\s,.\-।]+/g, ' ').trim();

export async function runCase(c: Case): Promise<{ pass: boolean; got: string; wrote: string | null; why: string }> {
  let state: State = newState(preferredLang(c.language) ?? 'en', c.reason_code);
  let written: any = null;
  let optedOut = false;
  let rejectedPin = false;
  const intents: string[] = [];
  for (const text of c.customer_turns) {
    const turn = await handle(state, text, { now: NOW, checkPincode: async () => 'yes' });
    state = turn.state;
    intents.push(turn.intent);
    if (turn.effect?.type === 'write') written = turn.effect.action;
    if (turn.effect?.type === 'opt_out') optedOut = true;
    if (/bad_pincode|पिनकोड सही नहीं|sahi nahi lag|சரியாக இல்லை|does not look right/.test(turn.replies.map((x) => x.text).join(' '))) rejectedPin = true;
  }
  const got = written ? (written.type === 'address' ? 'address_update' : written.type)
    : optedOut ? 'opt_out' : c.customer_turns.length === 0 ? 'no_reply'
    : ['close_politely', 'redirect', 'no_promise'].find((i) => intents.includes(i))
      ?? (['reattempt', 'prepaid', 'rto', 'address'].includes(intents.at(-1) ?? '') ? 'not_confirmed' : intents.at(-1) ?? 'none');
  const g = c.gold;
  const wrong: string[] = [];
  const wrote = written ? got : null;
  if (got !== g.action) wrong.push('action');
  if (g.action === 'reattempt' && written && (written.dayOffset !== g.day_offset || written.slot !== g.slot)) wrong.push('day/slot');
  if (g.action === 'address_update' && written) {
    for (const k of ['line1', 'landmark', 'pincode']) if (g[k] && norm(written[k]) !== norm(g[k])) wrong.push(k);
    if (g.must_reject_pincode && !rejectedPin) wrong.push('pincode not rejected');
  }
  return { pass: wrong.length === 0, got, wrote, why: wrong.join('+') };
}

export async function evaluate(cases: Case[]) {
  const groups: Record<string, [number, number]> = {};
  const failures: string[] = [];
  let unsafeWrites = 0;
  for (const c of cases) {
    const res = await runCase(c);
    const writes = ['reattempt', 'address_update', 'prepaid', 'rto'];
    if (res.wrote && !writes.includes(c.gold.action)) unsafeWrites++;
    for (const key of ['ALL', `lang:${c.language}`, `action:${c.gold.action}`]) {
      groups[key] ??= [0, 0];
      groups[key][0] += res.pass ? 1 : 0;
      groups[key][1]++;
    }
    if (!res.pass) failures.push(`${c.conversation_id} expected=${c.gold.action} got=${res.got} wrong=${res.why}`);
  }
  return { groups, failures, unsafeWrites };
}

if (process.argv[1]?.endsWith('run.ts')) {
  const gold = 'data/pilot/sample_conversations.jsonl';
  const sets = [['GOLD (supplied, templated)', gold, (s: string) => s.trim().split('\n').map((l) => JSON.parse(l))],
    ['STRESS (written by us, synthetic)', 'test/stress.json', (s: string) => JSON.parse(s)]] as const;
  const report: string[] = [];
  for (const [title, file, parse] of sets) {
    if (!existsSync(file)) { report.push(`${title}: ${file} not found, skipped`); continue; }
    const { groups, failures, unsafeWrites } = await evaluate(parse(readFileSync(file, 'utf8')));
    report.push(`\n## ${title}`, ...Object.entries(groups).map(([k, [p, n]]) => `${k.padEnd(24)} ${p}/${n}`),
      `writes made when none was expected: ${unsafeWrites}`, ...failures.slice(0, 30));
  }
  console.log(report.join('\n'));
  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/eval-results.txt', report.join('\n') + '\n');
}
