export type Lang = 'en' | 'hi' | 'hinglish' | 'ta';

/** Only an explicit TMS preference counts. Location is never used. */
export function preferredLang(value: string | null | undefined): Lang | null {
  const v = value?.trim().toLowerCase();
  return v === 'en' || v === 'hi' || v === 'ta' || v === 'hinglish' ? v : null;
}

const NAMES: [Lang, string][] = [
  ['hinglish', 'hinglish'], ['en', 'english|angrezi|अंग्रेज़ी|अंग्रेजी|ஆங்கிலம்'],
  ['hi', 'hindi|हिंदी|हिन्दी|ஹிந்தி|இந்தி'], ['ta', 'tamil|तमिल|தமிழ்|தமிழில்'],
];
const FILLER = /^(?:please|pls|plz|in|mein|me|में|baat|karo|karein|kijiye|बात|करो|करें|कीजिए|speak|talk|reply|change|switch|to|language|bhasha|भाषा|bolo|chahiye|चाहिए|i|want|prefer|பேசுங்கள்|வேண்டும்|[\s.,!।])*$/iu;
const tidy = (text: string) => text.normalize('NFC').trim().toLowerCase();

/** A message that does nothing but name a language, such as "Hindi" or "English please". */
export function namedLang(text: string): Lang | null {
  const t = tidy(text);
  for (const [lang, names] of NAMES) {
    const match = t.match(new RegExp(`(?:${names})`, 'u'));
    if (match && FILLER.test(t.replace(match[0], ' '))) return lang;
  }
  return null;
}

/** 1-4 or a language name. Only used while the language menu is open. */
export function menuChoice(text: string): Lang | null {
  const n = tidy(text).replace(/[.)\s]+$/, '');
  const byNumber: Record<string, Lang> = { '1': 'en', '2': 'hi', '3': 'hinglish', '4': 'ta', '१': 'en', '२': 'hi', '३': 'hinglish', '४': 'ta' };
  return byNumber[n] ?? namedLang(text);
}

export const asksForMenu = (text: string) =>
  /^(change )?(language|lang|bhasha|भाषा( बदलें| बदलो)?|மொழி( மாற்று)?)[\s?.!]*$/iu.test(tidy(text));

const HINGLISH = /\b(hai|hain|nahi|nahin|haan|kal|parso|aao|jao|bhej|karo|chahiye|mein|tha|kyun|kya|bhaiya|lunga|toh|galat|sahi|theek|paas|aaj|mera|maine|batao)\b/i;

/** Used only to OFFER a switch, never to switch. */
export function looksLike(text: string): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (HINGLISH.test(text)) return 'hinglish';
  return /^[a-z\s,.'!?]+$/i.test(text.trim()) && text.trim().split(/\s+/).length >= 4 ? 'en' : null;
}
