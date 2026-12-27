/** Address extraction runs only on our server. Addresses are never sent to a third party. */
export interface Address { line1?: string; landmark?: string; pincode?: string; }

const LEAD_INS = /^[\s\S]*?(full address\s*:|correct address( is)?\s*:?|the address is wrong\.?\s*(it is)?|address (is )?(wrong|galat)( hai)?\.?|house (no|number) is missing\.?|ghar ka number missing tha\.?|पता गलत है[।.]?|முகவரி தவறு\.?|my address is|mera address)\s*/i;
const PIN_PHRASE = /[,\s]*(?:pin ?code|pin|पिन ?कोड|பின்கோடு|பின் கோடு)?\s*(?:is|hai|है)?\s*[:\-]?\s*(?<!\d)(\d{5,7})(?!\d)\s*(?:है|hai)?\s*[.।]?/i;
const tidy = (s: string) => s.replace(/^[\s,.;:\-]+|[\s,.;:\-।]+$/g, '');

export function parseAddress(text: string): Address & { badPincode?: boolean } {
  const out: Address & { badPincode?: boolean } = {};
  let rest = text.normalize('NFC').trim();

  const pin = rest.match(PIN_PHRASE);
  if (pin) {
    if (/^[1-9]\d{5}$/.test(pin[1])) out.pincode = pin[1];
    else out.badPincode = true;
    rest = rest.replace(pin[0], ' ');
  }
  // Messages can stack lead-ins ("House no is missing. Full address: ...").
  for (let before = ''; before !== rest; ) { before = rest; rest = tidy(rest.replace(LEAD_INS, '')); }

  const marked = rest.match(/^([\s\S]*?)[,\s]+(?:landmark|land mark|लैंडमार्क)\s*(?:is|:)?\s*([\s\S]+)$/i)
    ?? rest.match(/^([\s\S]*?),\s*(?:near|opposite|opp\.?|behind|beside|next to)\s+([\s\S]+)$/i);
  const postfix = rest.match(/^([\s\S]*),\s*([^,]+?)\s+(?:के पास|के सामने|के पीछे|ke paas|ke pass|ke samne|ke peeche|அருகில்|எதிரில்)$/i);
  const found = marked ?? postfix;
  if (found) { out.line1 = tidy(found[1]); out.landmark = tidy(found[2]); }
  // Without a landmark marker, accept text as line1 only if it looks like an address.
  else if (/\d/.test(rest) && rest.split(/\s+/).length >= 3) out.line1 = rest;
  if (!out.line1) delete out.line1;
  return out;
}
