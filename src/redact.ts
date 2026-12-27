/** What the console may show. Default is hidden: a field appears only if we know it is safe. */
const SAFE_TEXT = new Set(['status', 'type', 'event', 'state', 'brand', 'city', 'reason_code', 'slot', 'payment_mode', 'mode']);
const SAFE_ID = new Set(['awb', 'ndr_id']);
const SAFE_TIME = new Set(['date', 'at', 'ts', 'time', 'timestamp', 'created_at', 'updated_at', 'attempted_at']);
const SAFE_NUMBER = new Set(['attempt_no', 'cod_amount', 'attempts']);

export function redact(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((v) => redact(v, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.replace(/\d{5,}/g, '*'), redact(v, k)]));
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return SAFE_NUMBER.has(key) ? value : '[hidden]';
  const s = String(value);
  if (SAFE_ID.has(key) && /^[A-Za-z0-9-]{1,30}$/.test(s)) return s;
  if (SAFE_TIME.has(key) && /^\d{4}-\d{2}-\d{2}([T ][\d:.+Z-]*)?$/.test(s)) return s;
  if (SAFE_TEXT.has(key) && /^[A-Za-z][A-Za-z_ .-]{0,40}$/.test(s)) return s;
  return '[hidden]';
}

/**
 * Should this customer message be hidden from the desk view? Errs towards hiding.
 * Free text with no digits, commas or address words cannot be recognised as an address.
 */
const ADDRESS_WORDS = /address|pin ?code|\bpin\b|landmark|\bnear\b|opposite|behind|beside|next to|\b(flat|house|ghar|door|plot|block|floor|sector|phase|road|street|lane|gali|nagar|colony|society|apartment|tower|building|bhavan|chowk|market|station|temple|mandir|masjid|church|school|college|hospital|park|gate|bus stop|paas|samne|peeche)\b|पता|पिन|लैंडमार्क|मकान|घर नंबर|गली|सड़क|नगर|कॉलोनी|मंदिर|के पास|के सामने|के पीछे|முகவரி|பின்கோடு|தெரு|சாலை|நகர்|அருகில்|எதிரில்|கோவில்|வீட்டு/i;

export function mayContainAddress(text: string, awaiting?: string): boolean {
  const digits = text.match(/\p{Nd}/gu)?.length ?? 0;
  if (/\p{Nd}{3,}/u.test(text) || digits >= 6 || (digits > 0 && /[,/#]/.test(text))) return true;
  if (ADDRESS_WORDS.test(text) || (text.match(/,/g)?.length ?? 0) >= 2) return true;
  // We just asked for a street or landmark, so a plain statement is probably the answer.
  return (awaiting === 'line1' || awaiting === 'landmark') && !/[?？]\s*$/.test(text);
}

export const maskName = (n: string | null) => (n ? n.trim().slice(0, 1) + '***' : null);
export const maskPhone = (p: string | null) => (p ? '******' + p.slice(-2) : null);
