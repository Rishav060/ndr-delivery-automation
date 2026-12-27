/** Deterministic reading of one customer message. Safety decisions never depend on an LLM. */
export type Slot = 'morning' | 'afternoon' | 'evening';

export interface Reading {
  stop: boolean; abuse: boolean; promise: boolean; offtopic: boolean; human: boolean;
  refuse: boolean; prepaid: boolean; yes: boolean; no: boolean; wants: boolean; received: boolean;
  dayOffset: number | null; weekday: number | null; tooFar: boolean; slot: Slot | null;
  /** The customer ruled out a day or a slot ("not tomorrow"). */
  notDay: boolean; notSlot: boolean;
}

/** Whole-word match that also works for Devanagari, where \b does not. */
const word = (alternatives: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${alternatives})(?![\\p{L}\\p{M}])`, 'iu');

const STOP = [
  /(quit|stop) (texting|messaging)/i,
  /(संदेश|மெசேஜ்|செய்தி).{0,25}(मत|बंद|वेज|அனுப்பா|வேண்டாம்)/i,
  /^\s*(please\s+)?(stop|unsubscribe|रुको|बंद करो|நிறுத்து|நிறுத்துங்கள்)[\s.!]*$/i,
  /(?<!bus )\bstop\b.{0,20}(messag|msg|bhej|send|contact|call|text|whatsapp)/i,
  /(messag\w*|msg|मैसेज|மெசேஜ்).{0,25}(\bmat (bhej|kar)|\bband (kar|ho)|मत (भेज|कर)|बंद (कर|हो)|வேண்டாம்|அனுப்பாதீர்)/i,
  // "don't message me before 5" is a timing request, not an opt-out.
  /(do ?n'?t|do not|never|\bmat|मत).{0,10}(messag|msg|text me|contact me|मैसेज)(?!.*\b(before|after|till|until|between)\b)/i,
  /\bmat bhej\w*\s+(?:(?:mujhe|ye|yeh|koi|aur)\s+)*(?:messages?|msg)\b|\bband (?:karo|kar do|kijiye)\s+(?:(?:ye|yeh)\s+)?(?:messages?|msg)\b/i,
  /\bunsubscribe me\b|\bleave me alone\b|\bno more (messages|msgs|texts|calls)\b/i,
  // Short commands count only when they are the whole message: "kal mat bhejo" is about the parcel.
  /^\s*(?:(?:please|pls|plz|just|bas|ab|ye sab|yeh sab)\s+)*(?:stop(?:\s+(?:it|this|now|all))*|unsubscribe|band (?:karo|kar do|kijiye)|mat bhejo|mat bhejiye|mat bhejna|அனுப்பாதீர்கள்|call mat karo|do ?n'?t call(?: me)?(?: again)?|do not call(?: me)?(?: again)?|मत भेजो|मत भेजिए)(?:\s+(?:please|pls|plz|now|na|bhai|yaar|ji))*[\s.!।]*$/i,
];
const RECEIVED = /already (received|got|delivered)|mil (gaya|chuka)|मिल (गया|चुका)|கிடைத்துவிட்டது/i;
const ABUSE = /useless|idiot|stupid|worst|go to hell|bakwas|bekaa?r|pagal|dimaag mat|बेकार|परेशान मत|बकवास|பயனற்ற|தொல்லை/i;
const PROMISE = /(rupees|rs\.?|₹|%|percent|money) ?\d* off|discount|refund|cash ?back|free delivery|compensation|छूट|रिफंड|मुफ़?्त|தள்ளுபடி|பணத்தைத் திரும்ப/i;
const OFFTOPIC = /cricket|match|score|recommend|weather|movie|joke|phone batao|मैच|क्रिकेट|மேட்ச்|கிரிக்கெட்/i;
const HUMAN = /human|real person|talk to (a |some)|call me|customer care|agent se|baat karni|किसी से बात|மனிதர்|ஒருவருடன் பேச/i;
const REFUSE = /do ?n'?t want|do not want|not interested|cancel|return (it|the)|never ordered|(didn'?t|did not) order|not ordered|nahi+n? chahiye|order (hi )?(nahi|nahin)|wapas le|नहीं चाहिए|ऑर्डर नहीं|रद्द|वापस (ले|कर)|வேண்டாம்|ஆர்டர் செய்யவில்லை|ரத்து|திருப்பி அனுப்பு|not (taking|accepting)|send it back|(nahi|nahin) (lena|chahta|chahti)|नहीं लेना|வாங்க மாட்டேன்/i;
const KEEP = /(do ?n'?t|do not|never|mat|मत)\s+(cancel|return)|cancel mat/i;
const PREPAID = /pay(ing)? (it )?online|online (pay|payment)|\bupi\b|prepaid|payment link|pay now|g ?pay|phone ?pe|paytm|ऑनलाइन|ஆன்லைன/i;
const NO_PREPAID = /(no|don'?t have|not) upi|upi (nahi|nahin|नहीं)|(can'?t|cannot|don'?t want to) pay online/i;
const WANTS = /deliver|i want it|chahiye|bhej do|aa ?jao|come (again|later|tomorrow)|reschedule|चाहिए|भेज|आ जाइए|வேண்டும்|வாருங்கள்|அனுப்புங்கள்/i;

const DAY_AFTER = /day after( tomorrow)?|\bparso+n?\b|परसों|நாளை மறுநாள்|நாளன்றைக்கு/i;
const TOMORROW = [/tomorrow|tmrw|\btmr\b/i, word('kal|कल'), /நாளை/];
const TODAY = [/\btoday\b/i, word('aaj|आज'), /இன்று|இன்னைக்கு/];
const TOO_FAR = /next week|agle (hafte|week)|अगले (हफ्ते|सप्ताह)|அடுத்த வாரம்|next month/i;
const WEEKDAYS = [/sunday|ravivar|रविवार|ஞாயிறு/i, /monday|somvar|सोमवार|திங்கள்/i, /tuesday|mangalvar|मंगलवार|செவ்வாய்/i,
  /wednesday|budhvar|बुधवार|புதன்/i, /thursday|guruvar|गुरुवार|வியாழன்/i, /friday|shukravar|शुक्रवार|வெள்ளி/i, /saturday|shanivar|शनिवार|சனிக்கிழமை/i];

// A booking needs at least one clear yes. Fillers may accompany it but never stand in for it.
const CLEAR = "yes|yeah|yep|haan|haanji|han|ok|okay|sure|correct|confirm|confirmed|sahi|theek|thik|that'?s right|हाँ|हां|सही|ठीक|ஆம்|ஆமாம்|சரி";
const FILLER = "y|ha|ji|hai|hain|please|pls|जी|है";
const YES = new RegExp(`^(?:(?:${CLEAR}|${FILLER})(?:\\s+|$))+$`, 'iu');
const HAS_CLEAR = new RegExp(`(?:^|\\s)(?:${CLEAR})(?=\\s|$)`, 'iu');
const NO = /^(no|nope|nahi|nahin|wrong|galat|not correct|नहीं|गलत|இல்லை|தவறு)(?![\p{L}\p{M}])/iu;

const DAYS = 'day after tomorrow|day after|tomorrow|tmrw|tmr|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday|parso+n?|kal|aaj|परसों|कल|आज|நாளை மறுநாள்|நாளை(?:க்கு)?|இன்று|இன்னைக்கு';
const SLOTS = 'morning|after ?noon|evening|subah|dopah?ar|dopehar|sha+m|सुबह|दोपहर|शाम|காலை(?:யில்)?|மதியம்|பிற்பகல்|மாலை(?:யில்)?|சாயங்காலம்';
const EDGE = '(?<![\\p{L}\\p{M}])', END = '(?![\\p{L}\\p{M}])';
const TIME = `${EDGE}(?:(?:${DAYS})(?:\\s+(?:ko\\s+|को\\s+)?(?:in the\\s+|the\\s+)?(?:${SLOTS}))?|(?:${SLOTS}))${END}`;
const AWAY = "(?:(?:not|won'?t be|will not be)\\s+(?:be\\s+)?(?:at\\s+)?(?:home|available|there|in town)|out of (?:town|station|the city))";
const REJECTED = [
  // "not home today", "today I will not be home", "kal ghar pe nahi"
  `${EDGE}${AWAY}\\s+(?:on\\s+)?${TIME}`,
  `${TIME}\\s+(?:i am\\s+|i'm\\s+|i will\\s+|i'll\\s+)?${AWAY}`,
  `${TIME}\\s+(?:main\\s+|mein\\s+|मैं\\s+)?(?:ghar|घर)\\s+(?:(?:par|pe|पर|पे)\\s+)?(?:nahi|nahin|नहीं)${END}`,
  // "tomorrow I am busy", "kal main nahi hoon"
  `${TIME}\\s+(?:i am|i'm|i will be|i'll be)\\s+busy${END}(?!\\s+(?:till|until|before|after))`,
  `${EDGE}busy\\s+(?:on\\s+)?${TIME}`,
  `${TIME}\\s+(?:(?:main|mai|hum|मैं)\\s+)?(?:nahi|nahin|नहीं)\\s+(?:hoon|hu|hun|rahunga|rahungi|hounga|हूं|हूँ)${END}`,
  // "not tomorrow", "don't come today" (but "why not tomorrow" asks for it)
  `(?<!why )${EDGE}(?:not|don'?t (?:come|deliver|send it|want it)|do not (?:come|deliver|send it)|can'?t(?: do| make it)?|cannot(?: do| make it)?)\\s+(?:(?:on|for|this|the|in the)\\s+)*${TIME}`,
  // "tomorrow not possible", "kal nahi", "நாளை வேண்டாம்"
  `${TIME}\\s*(?:(?:ko|को)\\s+)?(?:(?:is|will)\\s+)?(?:not\\s+(?:possible|ok(?:ay)?|good|working|available)|not(?=\\s*(?:[,.!?]|$))|no good|no(?=\\s*(?:[.!]|$))|won'?t work|doesn'?t work|nahi|nahin|mat|नहीं|வேண்டாம்)${END}`,
].map((p) => new RegExp(p, 'giu'));

export function understand(raw: string): Reading {
  const text = raw.normalize('NFC').trim();
  const bare = text.replace(/[.,!?।]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Take out what the customer ruled out, then read the rest.
  const rejected: string[] = [];
  const wanted = REJECTED.reduce((t, r) => t.replace(r, (m) => { rejected.push(m); return ' , '; }), text);
  const noGreeting = wanted.replace(/good (morning|afternoon|evening)/gi, '');
  // "kal subah nahi, parso shaam": ignore the day and time the customer rejected.
  const clauses = noGreeting.split(/,|\bbut\b|\blekin\b|लेकिन/i);
  const positive = clauses.filter((c) => !/\b(not|no|nahi|nahin)\b|नहीं|வேண்டாம்/i.test(c));
  const timing = positive.length && positive.length < clauses.length ? positive.join(', ') : noGreeting;
  const stop = STOP.some((r) => r.test(text));
  const offtopic = OFFTOPIC.test(text);
  const prepaid = PREPAID.test(text) && !NO_PREPAID.test(text);
  const refuse = !prepaid && REFUSE.test(wanted) && !KEEP.test(text);
  const tooFar = TOO_FAR.test(text) || Number(text.match(/(?:after|in) (\d+) days|(\d+) (?:din|दिन) (?:baad|बाद)/i)?.slice(1).find(Boolean) ?? 0) > 3;

  let dayOffset: number | null = null;
  if (!offtopic) {
    if (DAY_AFTER.test(timing)) dayOffset = 2;
    else if (TOMORROW.some((r) => r.test(timing))) dayOffset = 1;
    else if (TODAY.some((r) => r.test(timing))) dayOffset = 0;
  }
  const weekday = WEEKDAYS.findIndex((r) => r.test(timing));
  const slot: Slot | null =
    /morning|\bsubah\b|सुबह|காலை/i.test(timing) ? 'morning'
    : /after ?noon|dopahar|dopehar|दोपहर|மதியம்|பிற்பகல்/i.test(timing) ? 'afternoon'
    : /evening|\bsha+m\b|शाम|மாலை|சாயங்காலம்|சாயந்திரம்/i.test(timing) ? 'evening' : null;

  const ruledOut = (words: string) => rejected.some((m) => new RegExp(`${EDGE}(?:${words})${END}`, 'iu').test(m));

  return {
    notDay: ruledOut(DAYS), notSlot: ruledOut(SLOTS),
    stop, offtopic, prepaid, refuse, tooFar, slot, dayOffset, weekday: weekday < 0 ? null : weekday,
    abuse: ABUSE.test(text), received: RECEIVED.test(text), promise: PROMISE.test(text), human: HUMAN.test(text),
    yes: YES.test(bare) && HAS_CLEAR.test(bare) && !/[?？]/.test(text), no: NO.test(bare), wants: WANTS.test(wanted) && !refuse,
  };
}
