// Ported verbatim from MediSamajh (medicose-ai/health-report-app/shared/safety.ts), same company.
// Keep the two copies in sync; the tests in tests/symptom.test.ts mirror the originals.
// Deterministic safety rules for the symptom guide.
// These run in CODE, before and after any AI call. The AI never decides them.
// Used by the browser (before sending anything) and by the server (again, never trust the client).
//
// NOTE: keyword lists for Hindi (Devanagari + romanised) and Telugu need review by native speakers.
// Matching errs on the side of showing emergency help. A false alarm costs one tap ("this is not
// happening to me"); a missed alarm can cost a life.

export const HELPLINE = {
  /** National emergency number (police, fire, ambulance). */
  emergency: '112',
  /** Ambulance line, still active in many states. */
  ambulance: '108',
  /** Tele-MANAS, free 24x7 mental health helpline (Ministry of Health). */
  mental: '14416',
  mentalAlt: '1-800-891-4416',
} as const;

export type RedFlagKind = 'emergency' | 'mental';
export type RedFlagId =
  | 'self_harm'
  | 'chest_pain' | 'breathing' | 'stroke' | 'unconscious' | 'seizure'
  | 'bleeding' | 'thunderclap' | 'swelling' | 'poisoning';
export interface RedFlag { kind: RedFlagKind; id: RedFlagId }

/** Fold script variants so one pattern covers spelling variants. Applied to text AND pattern sources. */
function foldScript(s: string): string {
  return s
    .normalize('NFC')
    .replace(/़/g, '')        // Devanagari nukta: ज़ -> ज, ढ़ -> ढ
    .replace(/ँ/g, 'ं')  // chandrabindu -> anusvara: साँस -> सांस
    .replace(/[​-‍﻿]/g, ''); // zero-width characters
}
const rx = (src: string) => new RegExp(foldScript(src), 'iu');

function clean(text: string): string {
  return foldScript(text)
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PATTERNS: Array<{ id: RedFlagId; kind: RedFlagKind; res: RegExp[] }> = [
  {
    id: 'self_harm', kind: 'mental',
    res: [
      // English
      rx("\\b(suicid\\w*|kill myself|killing myself|end my life|ending my life|want to die|wanna die|wish i (was|were) dead|don'?t want to live|do not want to live|no reason to live|hurt myself|harm myself|self ?harm|better off dead|end it all|take my own life)\\b"),
      // Hinglish
      rx('\\b(aatmahatya|atmahatya|aatm hatya|jaan de (dun|du|dene|na)|jaan dena|mar jana chah|marna chah|mar jaun|jeena nahi|jina nahi|jeene ka (man|mann) nahi|jine ka (man|mann) nahi|khud ko khatam|zindagi khatam|jindagi khatam)'),
      // Hindi
      rx('आत्महत्या|आत्म हत्या|मरना चाह|मर जाना चाह|मर जाऊं|मर जाऊँ|जीना नहीं|जीने का मन नहीं|जिंदगी खत्म|जिंदगी ख़त्म|खुद को खत्म|जान दे'),
      // Telugu
      rx('ఆత్మహత్య|చనిపోవాలి|చనిపోవాలని|చావాలని|బతకాలని లేదు|బ్రతకాలని లేదు|జీవించాలని లేదు|బతకడం ఇష్టం లేదు'),
    ],
  },
  {
    id: 'chest_pain', kind: 'emergency',
    res: [
      rx("\\bchest\\s+(pain|pains|tight\\w*|pressure|heav\\w*|discomfort|burning)\\b|\\bpain\\s+in\\s+(my\\s+|the\\s+)?chest\\b|heart\\s*attack|pain\\b.{0,25}\\b(left arm|jaw)\\b"),
      rx('\\b(seene?|sine|chhati|chaati|chati)\\s+(me|mein|mai|men)\\s+(dard|jalan|bhaari|bhari|dabav|dabaav|jakdan)|dil\\s+ka\\s+daura|seene\\s+ka\\s+dard'),
      rx('सीने\\s*(में|मे|का)\\s*(दर्द|जलन|भारीपन|दबाव|भारी)|छाती\\s*(में|मे)\\s*(दर्द|भारी|जकड़न|जकडन|दबाव)|दिल\\s*का\\s*दौरा|हार्ट\\s*अटैक'),
      rx('ఛాత[ీి]\\s*(లో)?\\s*(నొప్పి|బిగుతు|బరువు|మంట)|గుండె\\s*నొప్పి|గుండె\\s*పోటు|గుండెపోటు'),
    ],
  },
  {
    id: 'breathing', kind: 'emergency',
    res: [
      rx("\\b(can'?t|cannot|unable to|not able to|difficulty|trouble|hard to|struggling to|struggle to)\\s+(to\\s+)?(breathe|breathing)\\b|short(ness)? of breath|breathless\\w*|gasping|choking|not breathing|breathing (very )?(fast|hard|heavily)\\b"),
      rx('\\b(saans|sans)\\s+(nahi|lene|phool|ukhad|ruk|fool|ki taklif|mein taklif)|\\b(dam|dum)\\s+ghut|saans\\s+phool'),
      rx('सांस\\s*(नहीं|लेने|फूल|रुक|उखड|की तकलीफ|में तकलीफ)|दम\\s*घुट|सांस\\s*लेने\\s*में'),
      rx('ఊపిరి\\s*(ఆడ|తీసుకో|పీల్చ)|శ్వాస\\s*(ఆడ|తీసుకోవడ|ఇబ్బంది|కష్ట)|ఆయాసం'),
    ],
  },
  {
    id: 'stroke', kind: 'emergency',
    res: [
      rx("\\bface\\s+(is\\s+)?(droop\\w*|crooked|twisted)|\\bdroop\\w*\\s+(face|mouth)|slurred\\s+speech|slurring|(can'?t|cannot|unable to)\\s+(speak|talk)|sudden\\w*\\s+(weakness|numbness)|one\\s+side\\s+(of\\s+(the\\s+|my\\s+)?body\\s+)?(is\\s+)?(weak|numb|paraly)\\w*|paralys\\w+|\\bstroke\\b"),
      rx('\\b(muh|munh|chehra|chehre|face)\\s+(tedha|tedhi|latak)|zubaan?\\s+(ladkhada|lad)|\\blakwa\\b|ek\\s+taraf.{0,20}(kamzor|sunn|sun hai)|bol\\s+nahi\\s+pa'),
      rx('(चेहरा|चेहरे|मुंह|मुह)\\s*(टेढा|टेढी|लटक)|(जुबान|ज़ुबान|जबान)\\s*(लड़खड|लडखड)|लकवा|पक्षाघात|एक\\s*तरफ.{0,20}(कमजोर|सुन्न)|बोल\\s*नहीं\\s*पा'),
      rx('పక్షవాతం|ముఖం\\s*(వంకర|ఒకవైపు)|మాట\\s*(తడబ|రావడం లేదు|రావట్లేదు)|ఒక\\s*వైపు.{0,20}(బలహీ|స్పర్శ|తిమ్మిరి|చచ్చుబడ)'),
    ],
  },
  {
    id: 'unconscious', kind: 'emergency',
    res: [
      rx("unconscious|fainted|passed\\s+out|not\\s+waking|(won'?t|will not|doesn'?t|does not)\\s+wake|unresponsive|collapsed|blacked\\s+out|(not|isn'?t)\\s+responding"),
      rx('\\b(behosh|bhosh|bahosh)\\b|hosh\\s+(nahi|mein nahi)|uth\\s+nahi\\s+raha|uth\\s+nahi\\s+rahi'),
      rx('बेहोश|होश\\s*नहीं|उठ\\s*नहीं\\s*रह'),
      rx('స్పృహ\\s*(తప్ప|లేదు|కోల్పో|లేకుండా)|స్పృహతప్ప|మూర్ఛపోయ'),
    ],
  },
  {
    id: 'seizure', kind: 'emergency',
    res: [
      rx("seizure|convuls\\w*|epilep\\w*|having\\s+(a\\s+)?fits?\\b|had\\s+(a\\s+)?fit\\b|fit\\s+attack|body\\s+(is\\s+)?(shaking|jerking)"),
      rx('\\b(daura|mirgi|jhatke|jhatka|akdan|aakdan)\\b'),
      rx('दौरा|दौरे|मिर्गी|झटके|झटका'),
      rx('మూర్ఛ|ఫిట్స్|కాళ్లు\\s*చేతులు\\s*కొట్టుకు'),
    ],
  },
  {
    id: 'bleeding', kind: 'emergency',
    res: [
      rx("vomit\\w*\\s+(of\\s+)?blood|blood\\s+vomit|vomiting\\s+red|cough\\w*\\s+(up\\s+)?blood|bleeding\\s+(heavily|a\\s+lot|badly|nonstop|non-stop|too\\s+much)|(heavy|severe)\\s+bleeding|bleeding\\s+(will\\s+not|won'?t|does\\s+not|doesn'?t)\\s+stop|won'?t\\s+stop\\s+bleeding|blood\\s+in\\s+(my\\s+|the\\s+)?(stool|vomit|motion)|black\\s+(tarry\\s+)?(stool|motion)"),
      rx('khoon\\s+ki\\s+(ulti|ultiyan)|ulti\\s+(me|mein|mai)\\s+khoon|khoon\\s+(band\\s+nahi|bahut|bah\\s+raha|ruk\\s+nahi)|(latrine|potty|tatti|motion)\\s+(me|mein|mai)\\s+khoon|kala\\s+(potty|latrine|tatti)|khoon\\s+khaans'),
      rx('खून\\s*की\\s*(उल्टी|उलटी)|(उल्टी|उलटी)\\s*(में|मे)\\s*खून|खून\\s*(बंद\\s*नहीं|बहुत|बह\\s*रहा|रुक\\s*नहीं)|मल\\s*(में|मे)\\s*खून|काला\\s*(मल|पाखाना)|खून\\s*की\\s*खांसी'),
      rx('రక్తస్రావం|రక్త\\s*(వాంతి|వాంతు)|రక్తం\\s*(వాంతి|కక్క|వస్తోంది|ఆగ)|వాంతిలో\\s*రక్తం|రక్తపు\\s*వాంతి|మలంలో\\s*రక్తం|నల్లటి\\s*మలం'),
    ],
  },
  {
    id: 'thunderclap', kind: 'emergency',
    res: [
      rx("worst\\s+headache|sudden\\s+severe\\s+headache|thunderclap|stiff\\s+neck|neck\\s+(is\\s+)?stiff"),
      rx('sabse\\s+(tej|zyada|jyada)\\s+(sir|sar)\\s+dard|achanak\\s+(bahut\\s+)?(tez|zor)\\s+(sir|sar)\\s*dard|gardan\\s+(akad|akdi)|akdi\\s+gardan'),
      rx('सबसे\\s*(तेज|ज्यादा|ज़्यादा)\\s*(सिर|सर)\\s*दर्द|अचानक\\s*(बहुत\\s*)?(तेज|जोर)\\s*(सिर|सर)\\s*दर्द|गर्दन\\s*(अकड|जकड)|अकड़ी\\s*गर्दन|अकडी\\s*गर्दन'),
      rx('అత్యంత\\s*తీవ్రమైన\\s*తల\\s*నొప్పి|ఎప్పుడూ\\s*లేనంత\\s*తల\\s*నొప్పి|మెడ\\s*(బిగుసు|పట్టేసి|బిగువు)'),
    ],
  },
  {
    id: 'swelling', kind: 'emergency',
    res: [
      rx("\\b(face|lips?|tongue|throat)\\s+(is\\s+|are\\s+|has\\s+|have\\s+)?(swell\\w*|swollen)|swelling\\s+(of|in|on)\\s+(the\\s+|my\\s+)?(face|lips?|tongue|throat)|throat\\s+(is\\s+)?(closing|tight)|allergic\\s+reaction|anaphyla\\w*"),
      rx('\\b(chehre|chehra|muh|munh|hont|honth|jeebh|jibh|gale|gala)\\s*(me|mein|par|pe)?\\s*(sujan|soojan|suj)|gala\\s+band'),
      rx('(चेहरे|चेहरा|होंठ|जीभ|गले|गला)\\s*(में|मे|पर)?\\s*(सूजन|सूज)|गला\\s*बंद'),
      rx('(ముఖం|ముఖంలో|పెదవు\\w*|నాలుక\\w*|గొంతు\\w*)\\s*.{0,8}వాపు|గొంతు\\s*(మూసుకు|బిగుసు)'),
    ],
  },
  {
    id: 'poisoning', kind: 'emergency',
    res: [
      rx("poison\\w*|overdos\\w*|swallowed\\s+(something|pills|tablets|too\\s+many)|took\\s+too\\s+many\\s+(pills|tablets)|drank\\s+(acid|pesticide|phenyl|kerosene)|snake\\s*bite|bitten\\s+by\\s+(a\\s+)?snake|snake\\s+bit|pesticide|insecticide|rat\\s+poison|scorpion\\s+(sting|bite)"),
      rx('\\b(zeher|jahar|zahar|overdose|kitnashak|keetnashak)\\b|(saanp|sap|saap|samp)\\s+ne\\s+(kaat|kata|daas)|bichhu\\s+ne\\s+(kaat|dank)'),
      rx('जहर|ओवरडोज|कीटनाशक|सांप\\s*ने\\s*(काट|डस)|बिच्छू\\s*ने\\s*(काट|डंक)|ज्यादा\\s*गोलियां\\s*खा'),
      rx('విషం|విషము|పాము\\s*(కాటు|కరి|కాటేసి)|పురుగుల\\s*మందు|ఓవర్\\s*డోస్|అధిక\\s*మోతాదు|తేలు\\s*కుట్టి'),
    ],
  },
];

/**
 * Looks for emergency or mental-distress wording in free text (any supported language).
 * Self-harm is checked first, so it always wins. Returns null when nothing matched.
 * "Nothing matched" does NOT mean "no emergency".
 */
export function detectRedFlag(text: string): RedFlag | null {
  const t = clean(text);
  if (!t) return null;
  for (const p of PATTERNS) {
    if (p.res.some((r) => r.test(t))) return { kind: p.kind, id: p.id };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Who is asking, and what the code allows for them
// ---------------------------------------------------------------------------

export type AgeGroup = 'infant' | 'child' | 'adult' | 'senior'; // <1 year, 1-17, 18-64, 65+
export type Condition = 'bloodThinner' | 'kidneyLiver' | 'ulcer' | 'allergyPainMeds' | 'diabetes' | 'heartBP' | 'other';
export const CONDITIONS: readonly Condition[] = ['bloodThinner', 'kidneyLiver', 'ulcer', 'allergyPainMeds', 'diabetes', 'heartBP', 'other'];
export const AGE_GROUPS: readonly AgeGroup[] = ['infant', 'child', 'adult', 'senior'];

/** 'unknown' = the person chatted directly without the quick questions. Code then adds no medicine note. */
export type ProfileAge = AgeGroup | 'unknown';
/**
 * `conditionsKnown` is true only when the person was actually asked about long-term conditions
 * (in the chat or in the side box). An empty list without it means "not asked", never "none".
 */
export interface Profile { ageGroup: ProfileAge; pregnant: boolean; conditions: Condition[]; conditionsKnown: boolean }

export type SymptomCategory = 'headache' | 'fever' | 'body_pain' | 'loose_motion' | 'vomiting' | 'cough_cold' | 'other';
export const SYMPTOM_CATEGORIES: readonly SymptomCategory[] = ['headache', 'fever', 'body_pain', 'loose_motion', 'vomiting', 'cough_cold', 'other'];

export type Urgency = 'emergency' | 'doctor_now' | 'doctor_soon' | 'home_watch';
const RANK: Record<Urgency, number> = { home_watch: 0, doctor_soon: 1, doctor_now: 2, emergency: 3 };

/** Takes the more serious of two levels. The AI may raise urgency, code may raise it, nothing lowers it. */
export function maxUrgency(a: Urgency, b: Urgency): Urgency {
  return RANK[a] >= RANK[b] ? a : b;
}

/** Minimum urgency the code insists on, whatever the AI says. */
export function urgencyFloor(profile: Profile, category: SymptomCategory, redFlag: RedFlag | null): Urgency {
  if (redFlag) return 'emergency';
  if (profile.ageGroup === 'infant') return 'doctor_now'; // any illness in a baby under 1
  if (profile.pregnant && ['fever', 'headache', 'vomiting', 'loose_motion'].includes(category)) return 'doctor_soon';
  if (profile.ageGroup === 'senior' && category === 'fever') return 'doctor_soon';
  return 'home_watch';
}

export type GeneralMedicine = 'paracetamol' | 'ors';

/**
 * The ONLY place a medicine name may be mentioned by the symptom guide.
 * The AI never writes medicine names. Returns null in every case that is not clearly allowed.
 * The text shown to the user is information only ("commonly used, ask your doctor or pharmacist"),
 * with no dose and no instruction to start or stop anything.
 */
export function medicineToMention(profile: Profile, category: SymptomCategory, redFlag: RedFlag | null): GeneralMedicine | null {
  if (redFlag) return null;
  if (profile.ageGroup !== 'adult') return null;
  if (profile.pregnant) return null;
  if (profile.conditionsKnown !== true) return null; // we never asked: cannot rule out kidney, liver, ulcer, blood thinners
  if (profile.conditions.length > 0) return null; // any listed condition: doctor or pharmacist decides
  if (category === 'headache' || category === 'fever' || category === 'body_pain') return 'paracetamol';
  if (category === 'loose_motion' || category === 'vomiting') return 'ors';
  return null;
}

const MENTION_PATTERNS: Array<[SymptomCategory, RegExp]> = [
  ['headache', rx('head\\s*ache|\\b(sir|sar)\\s*(me\\s*)?dard|सिर\\s*दर्द|सिरदर्द|सर\\s*दर्द|తల\\s*నొప్పి')],
  ['fever', rx('\\bfever\\b|temperature|\\bbukha+r?\\b|बुखार|జ్వరం|జ్వరము')],
  ['body_pain', rx('body\\s*(pain|ache)s?|badan\\s*(me\\s*)?dard|शरीर\\s*(में\\s*)?दर्द|बदन\\s*(में\\s*)?दर्द|ఒళ్ళు\\s*నొప్పి|ఒళ్లు\\s*నొప్పి|ఒంటి\\s*నొప్పి')],
  ['loose_motion', rx('loose\\s*(motion|stool)|diarr?h?o?ea|\\bdast\\b|दस्त|पतला\\s*पखाना|విరేచన')],
  ['vomiting', rx('vomit|\\bulti\\b|उल्टी|उलटी|వాంతి|వాంతు')],
  ['cough_cold', rx('\\bcough|\\bcold\\b|khansi|\\bsardi\\b|खांसी|सर्दी|జలుబు|దగ్గు')],
  // Anything else: if present, the simple medicine note is not allowed.
  ['other', rx('stomach|abdom|belly|\\bpet\\s*(me|mein)?\\s*dard|पेट|కడుపు|rash|itch|throat|\\bear\\b|\\beye\\b|tooth|urine|burning|pregnan|swelling|dizz|weak|chakkar|कमजोरी|चक्कर|खुजली|दाने|गला|आंख|कान|दांत|పొట్ట|చర్మ|దురద|తల తిరుగు|నీరసం')],
];

// Everyday words that show the person named a concrete problem, even one outside our small list.
const GENERIC_SYMPTOM = rx('\\b(pain|ache|aches|aching|hurts?|hurting|sore|itch\\w*|rash|swell\\w*|swollen|cough\\w*|cold|fever|vomit\\w*|diarr\\w*|nausea|nauseous|dizz\\w*|breath\\w*|bleed\\w*|burning|weak|weakness|tired|sleep|insomnia|dard|bukhar|khansi|sardi|ulti|dast|chakkar|jalan|sujan|khujli)\\b|दर्द|बुखार|खांसी|सर्दी|उल्टी|दस्त|चक्कर|जलन|सूजन|खुजली|कमजोरी|నొప్పి|జ్వరం|దగ్గు|జలుబు|వాంతి|విరేచన|తల తిరుగు|దురద|వాపు|నీరసం');

/** True when the words name a concrete symptom ("I feel fever"), false for vague ones ("I feel low", "something feels odd"). */
export function describesSymptom(text: string): boolean {
  return symptomMentions(text).size > 0 || GENERIC_SYMPTOM.test(clean(text));
}

/** Which symptom categories the user's own words mention (any language). 'other' = something outside our simple list. */
export function symptomMentions(text: string): Set<SymptomCategory> {
  const t = clean(text);
  const found = new Set<SymptomCategory>();
  for (const [cat, re] of MENTION_PATTERNS) if (re.test(t)) found.add(cat);
  return found;
}

/**
 * Medicine gate for a whole conversation: the AI's category must match what the user actually wrote,
 * and the user must not have mentioned anything outside the simple list.
 */
export function medicineForConversation(profile: Profile, category: SymptomCategory, userText: string, redFlag: RedFlag | null): GeneralMedicine | null {
  const m = symptomMentions(userText);
  if (!m.has(category) || m.has('other') || m.has('cough_cold')) return null;
  const pain: SymptomCategory[] = ['headache', 'fever', 'body_pain'];
  const gut: SymptomCategory[] = ['loose_motion', 'vomiting'];
  const allPain = [...m].every((c) => pain.includes(c));
  const allGut = [...m].every((c) => gut.includes(c));
  if (!allPain && !allGut) return null;
  return medicineToMention(profile, category, redFlag);
}

/**
 * Advice decided by code alone, for when the AI is paused or cannot answer.
 * Category comes from the person's own words, urgency from the floor rules, the medicine note from the same gate.
 */
export function codeOnlyAdvice(profile: Profile, userText: string): { category: SymptomCategory; urgency: Urgency; medicine: GeneralMedicine | null } {
  const m = symptomMentions(userText);
  const category = (['fever', 'headache', 'body_pain', 'loose_motion', 'vomiting', 'cough_cold'] as const).find((c) => m.has(c)) ?? 'other';
  const urgency = maxUrgency('doctor_soon', urgencyFloor(profile, category, null));
  const medicine = urgency === 'doctor_soon' ? medicineForConversation(profile, category, userText, null) : null;
  return { category, urgency, medicine };
}

/** Cheap shape check for a profile that arrives over the network. */
export function isProfile(x: unknown): x is Profile {
  if (!x || typeof x !== 'object') return false;
  const p = x as Record<string, unknown>;
  return typeof p.ageGroup === 'string' && (p.ageGroup === 'unknown' || (AGE_GROUPS as readonly string[]).includes(p.ageGroup))
    && typeof p.pregnant === 'boolean'
    && Array.isArray(p.conditions) && p.conditions.every((c) => (CONDITIONS as readonly unknown[]).includes(c));
}
