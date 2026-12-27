/** Every word the agent can say. Fixed text means it cannot invent a discount or a delivery promise. */
import type { Lang } from './lang.ts';

type Key = 'open' | 'ask_day' | 'ask_slot' | 'ask_line1' | 'ask_landmark' | 'ask_pincode' | 'bad_pincode' | 'no_service'
  | 'confirm_reattempt' | 'confirm_address' | 'confirm_prepaid' | 'confirm_rto' | 'sunday' | 'too_far'
  | 'done_reattempt' | 'done_address' | 'done_prepaid' | 'done_rto' | 'pending' | 'failed' | 'opted_out'
  | 'abuse' | 'offtopic' | 'open_menu' | 'language_menu' | 'language_set' | 'switch_hint' | 'no_promise' | 'what_instead' | 'clarify' | 'handoff' | 'closed' | 'reminder';

const MENU = 'Choose your language · अपनी भाषा चुनें · உங்கள் மொழியைத் தேர்வு செய்யுங்கள்\n'
  + 'Reply with a number:\n1 - English\n2 - हिन्दी\n3 - Hinglish\n4 - தமிழ்';
const all = (s: string) => ({ en: s, hi: s, hinglish: s, ta: s });

const T: Record<Key, Record<Lang, string>> = {
  open_menu: all('Dellivery: your {brand} order (tracking {awb}) could not be delivered.\n' + MENU + '\nSTOP = no more messages'),
  language_menu: all(MENU),
  language_set: {
    en: 'We will continue in English. Send "language" to change.',
    hi: 'अब हम हिन्दी में बात करेंगे। बदलने के लिए "भाषा" लिखें।',
    hinglish: 'Ab hum Hinglish mein baat karenge. Badalne ke liye "language" likhein.',
    ta: 'இனி தமிழில் தொடர்வோம். மாற்ற "மொழி" என அனுப்புங்கள்.',
  },
  switch_hint: {
    en: 'To continue in English, reply "English".',
    hi: 'हिन्दी में बात करने के लिए "हिन्दी" लिखें।',
    hinglish: 'Hinglish mein baat karne ke liye "Hinglish" likhein.',
    ta: 'தமிழில் தொடர "தமிழ்" என அனுப்புங்கள்.',
  },
  open: {
    en: 'Hello, this is Dellivery about your {brand} order (tracking {awb}). Today\'s delivery did not go through. {question} Reply STOP to stop messages.',
    hi: 'नमस्ते, Dellivery से आपके {brand} ऑर्डर (ट्रैकिंग {awb}) के बारे में। डिलीवरी नहीं हो पाई। {question} संदेश बंद करने के लिए STOP लिखें।',
    hinglish: 'Namaste, Dellivery se aapke {brand} order (tracking {awb}) ke baare mein. Delivery nahi ho payi. {question} Messages band karne ke liye STOP likhein.',
    ta: 'வணக்கம், உங்கள் {brand} ஆர்டர் (எண் {awb}) பற்றி Dellivery இலிருந்து. டெலிவரி செய்ய முடியவில்லை. {question} செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
  },
  ask_day: {
    en: 'Which day should we try again: today, tomorrow or the day after?',
    hi: 'हम किस दिन दोबारा आएँ: आज, कल या परसों?',
    hinglish: 'Kis din dobara aayein: aaj, kal ya parso?',
    ta: 'மீண்டும் எந்த நாளில் வரலாம்: இன்று, நாளை அல்லது நாளை மறுநாள்?',
  },
  ask_slot: {
    en: 'Which time suits you: morning, afternoon or evening?',
    hi: 'कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    hinglish: 'Kaunsa time theek rahega: subah, dopahar ya shaam?',
    ta: 'எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  },
  ask_line1: {
    en: 'Please send your house number and street.',
    hi: 'कृपया अपना घर नंबर और गली लिखें।',
    hinglish: 'Please apna ghar number aur street bhejiye.',
    ta: 'உங்கள் வீட்டு எண் மற்றும் தெருவை அனுப்புங்கள்.',
  },
  ask_landmark: {
    en: 'Please send a nearby landmark.',
    hi: 'कृपया पास का कोई लैंडमार्क लिखें।',
    hinglish: 'Paas ka koi landmark bataiye.',
    ta: 'அருகிலுள்ள ஒரு அடையாள இடத்தை அனுப்புங்கள்.',
  },
  ask_pincode: {
    en: 'Please send your 6-digit pincode.',
    hi: 'कृपया अपना 6 अंकों का पिनकोड भेजें।',
    hinglish: 'Apna 6 digit pincode bhejiye.',
    ta: 'உங்கள் 6 இலக்க பின்கோடை அனுப்புங்கள்.',
  },
  bad_pincode: {
    en: 'That pincode does not look right. It should have 6 digits. Please send it again.',
    hi: 'यह पिनकोड सही नहीं लग रहा। इसमें 6 अंक होने चाहिए। कृपया दोबारा भेजें।',
    hinglish: 'Yeh pincode sahi nahi lag raha. 6 digit hona chahiye. Dobara bhejiye.',
    ta: 'பின்கோடு சரியாக இல்லை. 6 இலக்கங்கள் இருக்க வேண்டும். மீண்டும் அனுப்புங்கள்.',
  },
  no_service: {
    en: 'We do not deliver to that pincode. Please send another pincode.',
    hi: 'इस पिनकोड पर हमारी डिलीवरी नहीं है। कृपया दूसरा पिनकोड भेजें।',
    hinglish: 'Is pincode par delivery nahi hoti. Doosra pincode bhejiye.',
    ta: 'அந்த பின்கோடில் டெலிவரி இல்லை. வேறு பின்கோடை அனுப்புங்கள்.',
  },
  confirm_reattempt: {
    en: 'Please confirm: try delivery on {date}, {slot}. Reply YES to confirm.',
    hi: 'कृपया पुष्टि करें: {date}, {slot} को डिलीवरी की कोशिश। पुष्टि के लिए हाँ लिखें।',
    hinglish: 'Confirm karein: {date}, {slot} ko delivery try karein? Confirm ke liye HAAN likhein.',
    ta: 'உறுதிப்படுத்துங்கள்: {date}, {slot} டெலிவரி முயற்சி. உறுதிக்கு ஆம் என அனுப்புங்கள்.',
  },
  confirm_address: {
    en: 'Please confirm your address: {line1}, landmark {landmark}, {pincode}. Reply YES to confirm.',
    hi: 'कृपया पता जाँचें: {line1}, लैंडमार्क {landmark}, {pincode}। पुष्टि के लिए हाँ लिखें।',
    hinglish: 'Address confirm karein: {line1}, landmark {landmark}, {pincode}. Confirm ke liye HAAN likhein.',
    ta: 'முகவரியை உறுதிப்படுத்துங்கள்: {line1}, அடையாளம் {landmark}, {pincode}. ஆம் என அனுப்புங்கள்.',
  },
  confirm_prepaid: {
    en: 'Change this order from cash to online payment? Reply YES to confirm.',
    hi: 'क्या इस ऑर्डर को नकद से ऑनलाइन भुगतान में बदलें? पुष्टि के लिए हाँ लिखें।',
    hinglish: 'Is order ko cash se online payment mein badlein? Confirm ke liye HAAN likhein.',
    ta: 'பணத்திற்கு பதிலாக ஆன்லைன் கட்டணமாக மாற்றவா? ஆம் என அனுப்புங்கள்.',
  },
  confirm_rto: {
    en: 'You want this order returned and not delivered. Reply YES to confirm.',
    hi: 'आप चाहते हैं कि ऑर्डर वापस भेजा जाए। पुष्टि के लिए हाँ लिखें।',
    hinglish: 'Aap chahte hain ki order wapas bhej diya jaye. Confirm ke liye HAAN likhein.',
    ta: 'ஆர்டரை திருப்பி அனுப்ப வேண்டுமா? ஆம் என அனுப்புங்கள்.',
  },
  sunday: {
    en: 'We do not deliver on Sunday.', hi: 'रविवार को डिलीवरी नहीं होती।',
    hinglish: 'Sunday ko delivery nahi hoti.', ta: 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.',
  },
  too_far: {
    en: 'We can only book within the next 3 days, not Sunday.',
    hi: 'हम केवल अगले 3 दिनों में बुक कर सकते हैं, रविवार नहीं।',
    hinglish: 'Sirf agle 3 din mein book ho sakta hai, Sunday nahi.',
    ta: 'அடுத்த 3 நாட்களுக்குள் மட்டுமே பதிவு செய்ய முடியும், ஞாயிறு தவிர.',
  },
  done_reattempt: {
    en: 'Your request is recorded: delivery attempt on {date}, {slot}.',
    hi: 'आपका अनुरोध दर्ज हो गया: {date}, {slot} को डिलीवरी की कोशिश।',
    hinglish: 'Aapki request record ho gayi: {date}, {slot} ko delivery try.',
    ta: 'உங்கள் கோரிக்கை பதிவானது: {date}, {slot} டெலிவரி முயற்சி.',
  },
  done_address: {
    en: 'Your new address is updated.', hi: 'आपका नया पता अपडेट हो गया है।',
    hinglish: 'Aapka naya address update ho gaya hai.', ta: 'உங்கள் புதிய முகவரி புதுப்பிக்கப்பட்டது.',
  },
  done_prepaid: {
    en: 'The order is marked for online payment. A payment link will come from our system. It is not paid yet.',
    hi: 'ऑर्डर ऑनलाइन भुगतान के लिए दर्ज है। भुगतान लिंक हमारे सिस्टम से आएगा। भुगतान अभी बाकी है।',
    hinglish: 'Order online payment ke liye mark ho gaya. Payment link system se aayega. Payment abhi baaki hai.',
    ta: 'ஆர்டர் ஆன்லைன் கட்டணமாக குறிக்கப்பட்டது. கட்டண இணைப்பு வரும். இன்னும் செலுத்தப்படவில்லை.',
  },
  done_rto: {
    en: 'The return is recorded.', hi: 'वापसी दर्ज हो गई है।', hinglish: 'Return record ho gaya hai.', ta: 'திருப்பி அனுப்புதல் பதிவானது.',
  },
  pending: {
    en: 'We have your request but it is not confirmed yet. Our team will check it.',
    hi: 'आपका अनुरोध मिल गया है, पर अभी पक्का नहीं हुआ। हमारी टीम जाँचेगी।',
    hinglish: 'Aapki request mil gayi hai, par abhi confirm nahi hui. Team check karegi.',
    ta: 'உங்கள் கோரிக்கை கிடைத்தது, இன்னும் உறுதியாகவில்லை. எங்கள் குழு சரிபார்க்கும்.',
  },
  failed: {
    en: 'We could not record that change. Our team will help you.',
    hi: 'यह बदलाव दर्ज नहीं हो सका। हमारी टीम मदद करेगी।',
    hinglish: 'Yeh change record nahi ho paya. Team aapki madad karegi.',
    ta: 'அந்த மாற்றத்தை பதிவு செய்ய முடியவில்லை. எங்கள் குழு உதவும்.',
  },
  opted_out: {
    en: 'You will not get any more messages from us.', hi: 'अब आपको हमारी ओर से कोई संदेश नहीं आएगा।',
    hinglish: 'Ab aapko hamari taraf se koi message nahi aayega.', ta: 'இனி எங்களிடமிருந்து செய்திகள் வராது.',
  },
  abuse: {
    en: 'Sorry for the trouble. We will leave it here. You can contact our operations team any time.',
    hi: 'परेशानी के लिए माफ़ी। हम यहीं रुकते हैं। आप कभी भी हमारी ऑपरेशंस टीम से संपर्क कर सकते हैं।',
    hinglish: 'Pareshani ke liye sorry. Hum yahin rukte hain. Aap kabhi bhi operations team se contact kar sakte hain.',
    ta: 'சிரமத்திற்கு மன்னிக்கவும். இத்துடன் முடிக்கிறோம். எப்போது வேண்டுமானாலும் எங்கள் குழுவை தொடர்பு கொள்ளலாம்.',
  },
  offtopic: {
    en: 'I can only help with this delivery. Should we try again, or return the order?',
    hi: 'मैं केवल इस डिलीवरी में मदद कर सकता हूँ। दोबारा डिलीवरी करें या ऑर्डर वापस भेजें?',
    hinglish: 'Main sirf is delivery mein help kar sakta hoon. Dobara delivery karein ya order return?',
    ta: 'இந்த டெலிவரி பற்றி மட்டுமே உதவ முடியும். மீண்டும் முயற்சிக்கவா அல்லது திருப்பி அனுப்பவா?',
  },
  no_promise: {
    en: 'I cannot offer discounts, refunds or free delivery. I can book another delivery attempt or return the order.',
    hi: 'मैं छूट, रिफंड या मुफ़्त डिलीवरी नहीं दे सकता। दोबारा डिलीवरी बुक कर सकता हूँ या ऑर्डर वापस भेज सकता हूँ।',
    hinglish: 'Discount, refund ya free delivery nahi de sakte. Dobara delivery book kar sakte hain ya order return.',
    ta: 'தள்ளுபடி, பணத்திரும்பம் அல்லது இலவச டெலிவரி வழங்க முடியாது. மீண்டும் டெலிவரி பதிவு செய்யலாம் அல்லது திருப்பி அனுப்பலாம்.',
  },
  what_instead: {
    en: 'No problem. What would you like instead?', hi: 'कोई बात नहीं। आप क्या चाहेंगे?',
    hinglish: 'Koi baat nahi. Aap kya chahenge?', ta: 'பரவாயில்லை. என்ன செய்ய வேண்டும்?',
  },
  clarify: {
    en: 'Sorry, I did not understand. Do you want another delivery attempt, or a return?',
    hi: 'माफ़ कीजिए, समझ नहीं पाया। दोबारा डिलीवरी चाहिए या वापसी?',
    hinglish: 'Sorry, samajh nahi aaya. Dobara delivery chahiye ya return?',
    ta: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் டெலிவரி வேண்டுமா அல்லது திருப்பி அனுப்பவா?',
  },
  handoff: {
    en: 'Our team will take this up with you.', hi: 'हमारी टीम आपसे इस बारे में बात करेगी।',
    hinglish: 'Hamari team aapse is baare mein baat karegi.', ta: 'எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.',
  },
  closed: {
    en: 'Thank you.', hi: 'धन्यवाद।', hinglish: 'Dhanyavaad.', ta: 'நன்றி.',
  },
  reminder: {
    en: 'A reminder about your delivery. {question}', hi: 'आपकी डिलीवरी के बारे में याद दिला रहे हैं। {question}',
    hinglish: 'Aapki delivery ke baare mein reminder. {question}', ta: 'உங்கள் டெலிவரி பற்றிய நினைவூட்டல். {question}',
  },
};

const SLOTS: Record<Lang, Record<string, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};

export function say(key: Key, lang: Lang, values: Record<string, string> = {}): string {
  return T[key][lang].replace(/\{(\w+)\}/g, (_, k) => (k === 'slot' ? SLOTS[lang][values.slot] : values[k]) ?? '');
}

export function openingQuestion(reason: string | null, lang: Lang): string {
  if (reason === 'ADDRESS_ISSUE') return `${say('ask_line1', lang)} ${say('ask_landmark', lang)} ${say('ask_pincode', lang)}`;
  return say('ask_day', lang);
}
export type { Key };
