/**
 * Conversation state machine: one message in, a new state, replies and at most one effect out.
 * Code decides everything; nothing is written to the TMS without an explicit "yes".
 */
import { parseAddress, type Address } from './address.ts';
import { dateAt, isBookable, nextBookable, offsetOfWeekday, slotPassed, weekdayAt } from './dates.ts';
import { asksForMenu, looksLike, menuChoice, namedLang, type Lang } from './lang.ts';
import { openingQuestion, say, type Key } from './templates.ts';
import { understand, type Reading, type Slot } from './understand.ts';

export type Action =
  | { type: 'reattempt'; date: string; slot: Slot; dayOffset: number }
  | { type: 'address'; line1: string; landmark: string; pincode: string }
  | { type: 'prepaid' }
  | { type: 'rto'; reason: string };

export type Status = 'active' | 'confirming' | 'resolved' | 'handoff' | 'closed' | 'opted_out' | 'human';

export interface State {
  status: Status; lang: Lang; reason: string | null;
  chosen?: boolean; choosing?: boolean; hinted?: boolean; menuTries?: number; brand?: string; awb?: string;
  day?: number; slot?: Slot; address: Address; awaiting?: 'line1' | 'landmark' | 'pincode' | 'day' | 'slot';
  pending?: Action; confused: number; badPins: number; reminders: number; note?: string;
}

export type Effect =
  | { type: 'write'; action: Action }
  | { type: 'opt_out' }
  | { type: 'escalate'; why: string };

export interface Deps {
  now: Date;
  checkPincode: (pincode: string) => Promise<'yes' | 'no' | 'unknown'>;
  /** Optional LLM fallback, used only when rules find nothing. It cannot confirm anything. */
  interpret?: (text: string) => Promise<Partial<Reading> | null>;
}

export interface Turn { state: State; replies: { text: string; sensitive?: boolean }[]; effect?: Effect; intent: string; }

/** lang null means no valid preference: ask before anything else. */
export const newState = (lang: Lang | null, reason: string | null): State =>
  ({ status: 'active', lang: lang ?? 'en', chosen: lang !== null, choosing: lang === null, reason, address: {}, confused: 0,
    badPins: 0, reminders: 0, awaiting: reason === 'ADDRESS_ISSUE' ? undefined : 'day' });

/** The question the customer is currently being asked, in their language. */
export function currentPrompt(state: State): { text: string; sensitive?: boolean } {
  const p = state.pending;
  if (p?.type === 'reattempt') return { text: say('confirm_reattempt', state.lang, { date: p.date, slot: p.slot }) };
  if (p?.type === 'address') return { text: say('confirm_address', state.lang, { ...p }), sensitive: true };
  if (p) return { text: say(p.type === 'prepaid' ? 'confirm_prepaid' : 'confirm_rto', state.lang) };
  if (state.reason === 'ADDRESS_ISSUE') {
    return { text: state.awaiting && state.awaiting !== 'day' && state.awaiting !== 'slot'
      ? say(`ask_${state.awaiting}`, state.lang) : openingQuestion(state.reason, state.lang) };
  }
  return { text: say(state.day !== undefined && !state.slot ? 'ask_slot' : 'ask_day', state.lang) };
}

export async function handle(prev: State, text: string, deps: Deps): Promise<Turn> {
  const state: State = { ...prev, address: { ...prev.address } };
  let r = understand(text);
  const out: Turn = { state, replies: [], intent: 'other' };
  const reply = (key: Key, values?: Record<string, string>, sensitive?: boolean) =>
    out.replies.push({ text: say(key, state.lang, values), sensitive });
  const done = (intent: string) => { out.intent = intent; return out; };
  const escalate = (why: string, key: Key = 'handoff') => {
    Object.assign(state, { status: 'handoff', note: why, pending: undefined });
    reply(key);
    out.effect = { type: 'escalate', why };
    return done('handoff');
  };
  const confirm = (action: Action) => {
    Object.assign(state, { status: 'confirming', pending: action, awaiting: undefined, confused: 0 });
    if (action.type === 'reattempt') reply('confirm_reattempt', { date: action.date, slot: action.slot });
    else if (action.type === 'address') reply('confirm_address', { ...action }, true);
    else reply(action.type === 'prepaid' ? 'confirm_prepaid' : 'confirm_rto');
    return done(action.type);
  };

  if (prev.status === 'opted_out') return done('ignored');
  if (r.stop) {
    Object.assign(state, { status: 'opted_out', pending: undefined });
    reply('opted_out');
    out.effect = { type: 'opt_out' };
    return done('opt_out');
  }
  if (prev.status === 'human') return done('for_human');
  // Closed by the desk or for abuse: only the desk can reopen it.
  if (prev.status === 'closed') return done('after_close');

  // Language: chosen explicitly, never switched silently.
  const open = !!prev.choosing;
  const asked = open ? menuChoice(text) : namedLang(text);
  if (asked) {
    Object.assign(state, { lang: asked, chosen: true, choosing: false });
    reply('language_set');
    if (['active', 'confirming'].includes(prev.status)) out.replies.push(currentPrompt(state));
    return done('language');
  }
  if (asksForMenu(text)) { state.choosing = true; reply('language_menu'); return done('language_menu'); }
  if (open && prev.chosen === false && !r.abuse) { // still no language: only safety handling and the menu
    if (r.human) return escalate('customer asked for a person');
    state.menuTries = (prev.menuTries ?? 0) + 1;
    if (state.menuTries >= 3) return escalate('no language selected');
    reply('language_menu');
    return done('language_menu');
  }
  state.choosing = false; // a menu opened mid-chat is dropped if they just carry on
  const other = looksLike(text);
  if (other && other !== state.lang && !state.hinted) {
    state.hinted = true;
    out.replies.push({ text: say('switch_hint', other) });
  }

  const actionable = () => r.refuse || r.prepaid || r.dayOffset !== null || r.slot !== null || r.weekday !== null;
  if (prev.status === 'resolved') {
    if (actionable() && !r.yes) return escalate('change requested after booking');
    reply('closed');
    return done('after_close');
  }
  if (prev.status === 'handoff') return done('for_human');

  if (r.abuse && !actionable()) {
    Object.assign(state, { status: 'closed', pending: undefined, note: 'abusive message' });
    reply('abuse');
    return done('close_politely');
  }
  if (r.promise) { state.pending = undefined; state.status = 'active'; reply('no_promise'); return done('no_promise'); }
  if (r.offtopic) { reply('offtopic'); return done('redirect'); }
  if (r.received) return escalate('customer says already received');
  if (r.human) return escalate('customer asked for a person');

  if (r.notDay && r.dayOffset === null && r.weekday === null) state.day = undefined;
  if (r.notSlot && !r.slot) state.slot = undefined;
  const timing = prev.pending ? prev.pending.type === 'reattempt' : state.reason !== 'ADDRESS_ISSUE';
  if ((r.notDay || r.notSlot) && !actionable() && !r.wants && !r.tooFar && timing) {
    Object.assign(state, { status: 'active', pending: undefined, awaiting: state.day === undefined ? 'day' : 'slot' });
    reply(state.day === undefined ? 'ask_day' : 'ask_slot');
    return done('declined');
  }

  if (prev.status === 'confirming' && prev.pending) {
    const changed = actionable() || /\d{5,}/.test(text);
    if (r.yes && !changed) {
      if (prev.pending.type === 'reattempt') {
        const offset = offsetFor(prev.pending.date, deps.now);
        const bookable = isBookable(deps.now, offset);
        if (!bookable || (offset === 0 && slotPassed(deps.now, prev.pending.slot))) {
          const laterToday = bookable && !slotPassed(deps.now, 'evening');
          Object.assign(state, { status: 'active', pending: undefined, slot: undefined,
            day: laterToday ? 0 : undefined, awaiting: laterToday ? 'slot' : 'day' });
          if (!bookable) reply('too_far');
          reply(laterToday ? 'ask_slot' : 'ask_day');
          return done('expired');
        }
      }
      Object.assign(state, { status: 'resolved', pending: undefined });
      out.effect = { type: 'write', action: prev.pending };
      return done('confirmed');
    }
    if (!r.no && !changed && !r.wants && !r.tooFar && !Object.keys(parseAddress(text)).length) {
      if (++state.confused > 2) return escalate('unclear reply');
      out.replies.push(currentPrompt(state));
      return done('awaiting_yes');
    }
    Object.assign(state, { status: 'active', pending: undefined });
    if (r.no && !changed) { reply('what_instead'); return done('declined'); }
  }
  state.status = 'active';

  if (r.prepaid) return confirm({ type: 'prepaid' });
  if (r.refuse) return confirm({ type: 'rto', reason: /order/i.test(text) || /ऑर्डर नहीं|ஆர்டர் செய்யவில்லை/.test(text) ? 'Customer says not ordered' : 'Customer refused' });

  const unclear = () => !actionable() && !r.wants && !r.tooFar;
  const parsed = parseAddress(text);
  const addressFlow = state.reason === 'ADDRESS_ISSUE' || !!(parsed.pincode && parsed.line1);
  if (addressFlow) {
    const a = state.address;
    let added = false;
    for (const k of ['line1', 'landmark', 'pincode'] as const) if (parsed[k]) { a[k] = parsed[k]; added = true; }
    // Answer to a single question we just asked.
    const plain = text.trim().replace(/[.।]+$/, '');
    if (!added && !parsed.badPincode && !actionable() && !r.yes && !r.no && plain.length > 2 && plain.length <= 120) {
      if (state.awaiting === 'landmark') { a.landmark = plain; added = true; }
      else if (state.awaiting === 'line1' && /\d/.test(plain)) { a.line1 = plain; added = true; }
    }
    if (parsed.badPincode) {
      delete a.pincode;
      if (++state.badPins >= 3) return escalate('pincode could not be validated');
      state.awaiting = 'pincode';
      reply('bad_pincode');
      return done('address');
    }
    if (added) {
      state.confused = 0;
      const missing = (['line1', 'landmark', 'pincode'] as const).find((k) => !a[k]);
      if (missing) { state.awaiting = missing; reply(`ask_${missing}`); return done('address'); }
      const service = await deps.checkPincode(a.pincode!);
      if (service === 'unknown') return escalate('pincode serviceability could not be checked', 'pending');
      if (service === 'no') {
        delete a.pincode;
        if (++state.badPins >= 3) return escalate('no serviceable pincode');
        state.awaiting = 'pincode';
        reply('no_service');
        return done('address');
      }
      return confirm({ type: 'address', line1: a.line1!, landmark: a.landmark!, pincode: a.pincode! });
    }
    if (state.reason === 'ADDRESS_ISSUE' && !/address (is )?(correct|right|sahi)|पता सही/i.test(text)) {
      if (unclear() && ++state.confused > 2) return escalate('address not understood');
      state.awaiting = (['line1', 'landmark', 'pincode'] as const).find((k) => !a[k]) ?? 'pincode';
      reply(`ask_${state.awaiting as 'line1'}`);
      return done('address');
    }
  }

  if (unclear() && !r.yes && !r.no && deps.interpret) {
    const hint = await deps.interpret(text);
    if (hint) {
      r = { ...r, ...hint, yes: false, stop: false };
      if (r.prepaid) return confirm({ type: 'prepaid' });
      if (r.refuse) return confirm({ type: 'rto', reason: 'Customer refused' });
    }
  }

  if (r.dayOffset !== null) state.day = r.dayOffset;
  else if (r.weekday !== null) state.day = offsetOfWeekday(deps.now, r.weekday);
  if (r.slot) state.slot = r.slot;

  if (r.tooFar || (state.day !== undefined && state.day > 3)) {
    state.day = undefined; state.awaiting = 'day';
    reply('too_far'); reply('ask_day');
    return done('reattempt');
  }
  if (state.day !== undefined && weekdayAt(deps.now, state.day) === 0) {
    const next = nextBookable(deps.now, state.day + 1);
    state.day = undefined;
    reply('sunday');
    if (next === null) { state.awaiting = 'day'; reply('ask_day'); return done('reattempt'); }
    state.day = next;
    if (!state.slot) { state.awaiting = 'slot'; reply('ask_slot'); return done('reattempt'); }
  }
  if (state.day === 0 && slotPassed(deps.now, 'evening')) { // no slot is left today
    state.day = undefined; state.slot = undefined; state.awaiting = 'day';
    reply('ask_day');
    return done('reattempt');
  }
  if (state.day === 0 && state.slot && slotPassed(deps.now, state.slot)) {
    state.slot = undefined; state.awaiting = 'slot';
    reply('ask_slot');
    return done('reattempt');
  }
  if (state.day !== undefined && state.slot) {
    return confirm({ type: 'reattempt', date: dateAt(deps.now, state.day), slot: state.slot, dayOffset: state.day });
  }
  if (state.day !== undefined) { state.awaiting = 'slot'; state.confused = 0; reply('ask_slot'); return done('reattempt'); }
  if (state.slot || r.wants || r.yes) {
    state.awaiting = 'day';
    if (r.yes && !r.wants && ++state.confused > 2) return escalate('unclear reply');
    reply('ask_day');
    return done('reattempt');
  }
  if (++state.confused >= 2) return escalate('message not understood');
  reply('clarify');
  return done('unclear');
}

function offsetFor(date: string, now: Date): number {
  return Math.round((Date.parse(date) - Date.parse(dateAt(now, 0))) / 86_400_000);
}
