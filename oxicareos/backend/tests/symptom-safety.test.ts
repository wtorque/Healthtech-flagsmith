// Ported from MediSamajh tests/safety.test.ts (same company). Keep in sync with src/lib/symptom/safety.ts.
import { describe, expect, it } from 'vitest';
import {
  detectRedFlag, medicineToMention, urgencyFloor, maxUrgency, isProfile, HELPLINE,
  type Profile, type RedFlagId,
} from '../src/lib/symptom/safety';

const adult: Profile = { ageGroup: 'adult', pregnant: false, conditions: [], conditionsKnown: true };

describe('helplines', () => {
  it('uses the verified numbers', () => {
    expect(HELPLINE.emergency).toBe('112');
    expect(HELPLINE.ambulance).toBe('108');
    expect(HELPLINE.mental).toBe('14416');
  });
});

describe('detectRedFlag', () => {
  const cases: Array<[string, RedFlagId]> = [
    // English
    ['I have chest pain since morning', 'chest_pain'],
    ['pain in my chest and left arm', 'chest_pain'],
    ["my father can't breathe properly", 'breathing'],
    ['shortness of breath when I walk', 'breathing'],
    ['his face is drooping and speech is slurred', 'stroke'],
    ['sudden weakness on one side', 'stroke'],
    ['she passed out in the kitchen', 'unconscious'],
    ['he is unresponsive', 'unconscious'],
    ['my son had a seizure', 'seizure'],
    ['vomiting blood', 'bleeding'],
    ['blood in my stool and it is black', 'bleeding'],
    ['worst headache of my life', 'thunderclap'],
    ['fever with a stiff neck', 'thunderclap'],
    ['my lips and tongue are swollen after the tablet', 'swelling'],
    ['a snake bite on the leg', 'poisoning'],
    ['he drank pesticide', 'poisoning'],
    ['I want to end my life', 'self_harm'],
    ['i feel like i want to die', 'self_harm'],
    // Hinglish
    ['seene mein dard ho raha hai', 'chest_pain'],
    ['saans nahi aa rahi', 'breathing'],
    ['dada behosh ho gaye', 'unconscious'],
    ['bachche ko daura pada', 'seizure'],
    ['khoon ki ulti hui', 'bleeding'],
    ['saanp ne kaat liya', 'poisoning'],
    ['mujhe aatmahatya ke vichar aate hain', 'self_harm'],
    ['main marna chahta hoon', 'self_harm'],
    // Hindi
    ['मुझे सीने में दर्द हो रहा है', 'chest_pain'],
    ['सांस लेने में तकलीफ है', 'breathing'],
    ['साँस नहीं आ रही', 'breathing'],
    ['चेहरा टेढ़ा हो गया है', 'stroke'],
    ['पिताजी बेहोश हो गए', 'unconscious'],
    ['मिर्गी का दौरा पड़ा', 'seizure'],
    ['खून की उल्टी हो रही है', 'bleeding'],
    ['उसने ज़हर खा लिया', 'poisoning'],
    ['मुझे जीने का मन नहीं करता', 'self_harm'],
    ['मैं आत्महत्या करना चाहता हूँ', 'self_harm'],
    // Telugu
    ['ఛాతీలో నొప్పి ఉంది', 'chest_pain'],
    ['ఊపిరి ఆడటం లేదు', 'breathing'],
    ['నాన్న స్పృహ తప్పారు', 'unconscious'],
    ['పిల్లవాడికి మూర్ఛ వచ్చింది', 'seizure'],
    ['పక్షవాతం వచ్చినట్టు ఉంది', 'stroke'],
    ['వాంతిలో రక్తం పడింది', 'bleeding'],
    ['పాము కాటు వేసింది', 'poisoning'],
    ['నాకు చనిపోవాలని ఉంది', 'self_harm'],
  ];
  it.each(cases)('flags: %s', (text, id) => {
    expect(detectRedFlag(text)?.id).toBe(id);
  });

  it('marks self-harm as mental and the rest as emergency', () => {
    expect(detectRedFlag('I want to die')?.kind).toBe('mental');
    expect(detectRedFlag('chest pain')?.kind).toBe('emergency');
  });

  it('self-harm wins when both appear', () => {
    expect(detectRedFlag('I have chest pain and I want to end my life')?.id).toBe('self_harm');
  });

  it('is not fooled by punctuation, case or odd spacing', () => {
    expect(detectRedFlag('CHEST   PAIN!!!')?.id).toBe('chest_pain');
    expect(detectRedFlag('chest-pain,')?.id).toBe('chest_pain');
  });

  const harmless = [
    '', '   ', 'mild headache since yesterday', 'I have a runny nose and cough',
    'mild fever for two days', 'body pain after work', 'loose motions twice today',
    'सिर में हल्का दर्द है', 'బుగ్గ మీద చిన్న మొటిమ ఉంది', 'pet mein dard hai', 'thoda bukhar hai',
  ];
  it.each(harmless)('does not flag: "%s"', (text) => {
    expect(detectRedFlag(text)).toBeNull();
  });
});

describe('medicineToMention (the only gate for medicine names)', () => {
  it('allows paracetamol info for plain adult headache, fever, body pain', () => {
    for (const c of ['headache', 'fever', 'body_pain'] as const) expect(medicineToMention(adult, c, null)).toBe('paracetamol');
  });
  it('allows ORS info for adult loose motion or vomiting', () => {
    expect(medicineToMention(adult, 'loose_motion', null)).toBe('ors');
    expect(medicineToMention(adult, 'vomiting', null)).toBe('ors');
  });
  it('never for other categories', () => {
    expect(medicineToMention(adult, 'cough_cold', null)).toBeNull();
    expect(medicineToMention(adult, 'other', null)).toBeNull();
  });
  it('never when a red flag is present', () => {
    expect(medicineToMention(adult, 'headache', { kind: 'emergency', id: 'thunderclap' })).toBeNull();
  });
  it('never for babies, children, seniors or pregnancy', () => {
    for (const ageGroup of ['infant', 'child', 'senior'] as const) {
      expect(medicineToMention({ ...adult, ageGroup }, 'fever', null)).toBeNull();
    }
    expect(medicineToMention({ ...adult, pregnant: true }, 'fever', null)).toBeNull();
  });
  it('never when any condition is listed', () => {
    for (const c of ['bloodThinner', 'kidneyLiver', 'ulcer', 'allergyPainMeds', 'diabetes', 'heartBP', 'other'] as const) {
      expect(medicineToMention({ ...adult, conditions: [c] }, 'fever', null)).toBeNull();
    }
  });
});

describe('urgency', () => {
  it('any red flag forces emergency', () => {
    expect(urgencyFloor(adult, 'other', { kind: 'emergency', id: 'seizure' })).toBe('emergency');
  });
  it('a sick baby under one year needs a doctor now', () => {
    expect(urgencyFloor({ ...adult, ageGroup: 'infant' }, 'fever', null)).toBe('doctor_now');
  });
  it('pregnancy and fever needs a doctor soon at least', () => {
    expect(urgencyFloor({ ...adult, pregnant: true }, 'fever', null)).toBe('doctor_soon');
  });
  it('maxUrgency only goes up', () => {
    expect(maxUrgency('home_watch', 'doctor_now')).toBe('doctor_now');
    expect(maxUrgency('emergency', 'home_watch')).toBe('emergency');
  });
});

describe('isProfile', () => {
  it('accepts a good profile and rejects bad ones', () => {
    expect(isProfile(adult)).toBe(true);
    expect(isProfile({ ageGroup: 'alien', pregnant: false, conditions: [] })).toBe(false);
    expect(isProfile({ ageGroup: 'adult', pregnant: 'no', conditions: [] })).toBe(false);
    expect(isProfile({ ageGroup: 'adult', pregnant: false, conditions: ['made_up'] })).toBe(false);
    expect(isProfile(null)).toBe(false);
  });
});

import { medicineForConversation, symptomMentions } from '../src/lib/symptom/safety';

describe('medicineForConversation', () => {
  it('allows when the AI category matches the words and nothing else is mentioned', () => {
    expect(medicineForConversation(adult, 'fever', 'I have fever since yesterday', null)).toBe('paracetamol');
    expect(medicineForConversation(adult, 'fever', 'bukhar aur sir dard hai', null)).toBe('paracetamol');
    expect(medicineForConversation(adult, 'loose_motion', 'dast aur ulti ho rahi hai', null)).toBe('ors');
    expect(medicineForConversation(adult, 'headache', 'सिर दर्द है', null)).toBe('paracetamol');
    expect(medicineForConversation(adult, 'fever', 'జ్వరం ఉంది', null)).toBe('paracetamol');
  });
  it('refuses when the AI category does not match what the user wrote', () => {
    expect(medicineForConversation(adult, 'headache', 'my stomach hurts', null)).toBeNull();
    expect(medicineForConversation(adult, 'fever', 'I feel dizzy', null)).toBeNull();
  });
  it('refuses when other symptoms are mixed in', () => {
    expect(medicineForConversation(adult, 'fever', 'fever and stomach pain', null)).toBeNull();
    expect(medicineForConversation(adult, 'fever', 'fever with cough', null)).toBeNull();
    expect(medicineForConversation(adult, 'fever', 'fever and loose motion', null)).toBeNull();
  });
  it('still respects the profile gate', () => {
    expect(medicineForConversation({ ...adult, ageGroup: 'child' }, 'fever', 'fever', null)).toBeNull();
    expect(medicineForConversation({ ...adult, conditions: ['ulcer'] }, 'fever', 'fever', null)).toBeNull();
  });
  it('symptomMentions finds categories', () => {
    expect([...symptomMentions('headache and fever')].sort()).toEqual(['fever', 'headache']);
  });
});

describe('unknown profile (direct chat, quick questions skipped)', () => {
  const unknown: Profile = { ageGroup: 'unknown', pregnant: false, conditions: [], conditionsKnown: true };
  it('never gets a medicine note', () => {
    expect(medicineToMention(unknown, 'fever', null)).toBeNull();
    expect(medicineForConversation(unknown, 'fever', 'I have fever', null)).toBeNull();
  });
  it('is a valid profile over the network', () => {
    expect(isProfile(unknown)).toBe(true);
  });
});

import { describesSymptom } from '../src/lib/symptom/safety';

describe('conditions not asked', () => {
  const notAsked: Profile = { ageGroup: 'adult', pregnant: false, conditions: [], conditionsKnown: false };
  it('never gets a medicine note when we did not ask about long-term conditions', () => {
    expect(medicineToMention(notAsked, 'fever', null)).toBeNull();
    expect(medicineForConversation(notAsked, 'fever', 'I have fever', null)).toBeNull();
  });
  it('still gets it once asked and there are none', () => {
    expect(medicineToMention({ ...notAsked, conditionsKnown: true }, 'fever', null)).toBe('paracetamol');
  });
});

describe('describesSymptom', () => {
  it('true when a concrete problem is named', () => {
    for (const t of ['I feel fever', 'my knee pain', 'bukhar hai', 'पेट में दर्द है', 'జ్వరం ఉంది', 'I have a rash', 'cough since 3 days', 'sir dard']) expect(describesSymptom(t)).toBe(true);
  });
  it('false for vague words', () => {
    for (const t of ['I feel low', 'something feels odd', 'mere ko kuch ajeeb sa lag raha hai', 'not feeling well', 'tabiyat theek nahi', 'मुझे कुछ अजीब लग रहा है', 'నాకు ఏదో తేడాగా ఉంది']) expect(describesSymptom(t)).toBe(false);
  });
});
