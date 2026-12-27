/**
 * Reads one page of GET /v1/ndr.
 * Verified: `next_page` is null on the last page; records carry ndr_id and awb (pilot pack).
 * Not verified: the name of the field holding the list. So we find it by content and fail if unsure.
 */
export interface NdrRecord {
  ndr_id: string; awb: string; brand: string | null; reason_code: string | null; courier_remark: string | null;
  attempt_no: number | null; attempted_at: string | null; payment_mode: string | null; cod_amount: number | null;
  preferred_language: string | null; customer_name: string | null; phone: string | null;
  city: string | null; pincode: string | null; line1: string | null;
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const isNdr = (v: unknown) => obj(v) && !!str(v.ndr_id) && !!str(v.awb);

export function parsePage(body: unknown): { records: NdrRecord[]; nextPage: number | null } {
  if (!obj(body)) throw new Error('NDR response is not a JSON object');
  const fields = Object.keys(body).join(', ');
  if (!('next_page' in body)) throw new Error(`NDR response has no next_page. Fields: ${fields}`);

  const next = body.next_page === null ? null : Number(body.next_page);
  if (next !== null && !(Number.isInteger(next) && next > 0)) throw new Error('next_page is not a page number');

  const arrays = Object.values(body).filter(Array.isArray) as unknown[][];
  const matches = arrays.filter((a) => a.length > 0 && a.some(isNdr));
  const empty = arrays.length > 0 && arrays.every((a) => a.length === 0);
  if (matches.length !== 1 && !(empty && next === null)) {
    throw new Error(`Cannot identify the NDR list. Response fields: ${fields}`);
  }

  const records = (matches[0] ?? []).map((raw) => {
    if (!isNdr(raw)) throw new Error('An NDR record is missing ndr_id or awb');
    const r = raw as Record<string, unknown>;
    const c = obj(r.customer) ? r.customer : {};
    const a = obj(r.address) ? r.address : {};
    return {
      ndr_id: r.ndr_id as string, awb: r.awb as string, brand: str(r.brand), reason_code: str(r.reason_code),
      courier_remark: str(r.courier_remark), attempt_no: num(r.attempt_no), attempted_at: str(r.attempted_at),
      payment_mode: str(r.payment_mode), cod_amount: num(r.cod_amount),
      preferred_language: str(c.preferred_language), customer_name: str(c.name), phone: str(c.phone),
      city: str(a.city), pincode: str(a.pincode), line1: str(a.line1),
    };
  });
  return { records, nextPage: next };
}
