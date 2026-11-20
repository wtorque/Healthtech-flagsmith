// Offline demo explanations (LLM_PROVIDER=mock). No AI call, no cost.
// Used for local development, automated tests and demos without credits.
// The UI always shows a "Demo mode" banner for these responses.
import type { ExplainBody, ExplainResponse } from '../shared/schema';

const TEXT = {
  en: {
    summary: (n: number, out: number) => n
      ? `Demo mode: this is a fixed sample, not an AI explanation. We found ${n} test results in your report; ${out} of them are outside the normal range shown on the report.`
      : 'Demo mode: this is a fixed sample, not an AI explanation. Ask your doctor or pharmacist to explain this document.',
    meaning: 'Demo mode: ask your doctor what this result means for you.',
    urgency: { abnormal: 'Some results are outside the normal range. Show this report to a doctor soon.', normal: 'Discuss this report at your next routine doctor visit.' },
    questions: ['What do these results mean for me?', 'Do I need any more tests?', 'When should I come back for a check-up?'],
    note: 'Demo mode: ask your pharmacist what this medicine is for.',
    notProvided: 'Not provided',
  },
  hi: {
    summary: (n: number, out: number) => n
      ? `डेमो मोड: यह एक तय नमूना है, AI की व्याख्या नहीं। आपकी रिपोर्ट में ${n} जाँच के नतीजे मिले; इनमें से ${out} रिपोर्ट में दी गई सामान्य सीमा से बाहर हैं।`
      : 'डेमो मोड: यह एक तय नमूना है, AI की व्याख्या नहीं। इस कागज़ को समझने के लिए अपने डॉक्टर या फ़ार्मासिस्ट से पूछें।',
    meaning: 'डेमो मोड: डॉक्टर से पूछें कि इस नतीजे का आपके लिए क्या मतलब है।',
    urgency: { abnormal: 'कुछ नतीजे सामान्य सीमा से बाहर हैं। यह रिपोर्ट जल्दी डॉक्टर को दिखाएँ।', normal: 'अगली सामान्य जाँच में यह रिपोर्ट डॉक्टर को दिखाएँ।' },
    questions: ['इन नतीजों का मेरे लिए क्या मतलब है?', 'क्या मुझे और जाँच करानी चाहिए?', 'मुझे दोबारा जाँच के लिए कब आना चाहिए?'],
    note: 'डेमो मोड: फ़ार्मासिस्ट से पूछें कि यह दवा किसलिए है।',
    notProvided: 'नहीं दिया गया',
  },
  te: {
    summary: (n: number, out: number) => n
      ? `డెమో మోడ్: ఇది ఒక స్థిర నమూనా, AI వివరణ కాదు. మీ రిపోర్ట్‌లో ${n} పరీక్ష ఫలితాలు ఉన్నాయి; వాటిలో ${out} రిపోర్ట్‌లో ఇచ్చిన సాధారణ పరిధికి బయట ఉన్నాయి.`
      : 'డెమో మోడ్: ఇది ఒక స్థిర నమూనా, AI వివరణ కాదు. ఈ పత్రాన్ని అర్థం చేసుకోవడానికి మీ డాక్టర్ లేదా ఫార్మసిస్ట్‌ను అడగండి.',
    meaning: 'డెమో మోడ్: ఈ ఫలితం మీకు ఏమిటో డాక్టర్‌ను అడగండి.',
    urgency: { abnormal: 'కొన్ని ఫలితాలు సాధారణ పరిధికి బయట ఉన్నాయి. ఈ రిపోర్ట్‌ను త్వరలో డాక్టర్‌కు చూపించండి.', normal: 'తదుపరి సాధారణ తనిఖీలో ఈ రిపోర్ట్‌ను డాక్టర్‌కు చూపించండి.' },
    questions: ['ఈ ఫలితాలు నాకు ఏమి సూచిస్తాయి?', 'నాకు ఇంకా ఏమైనా పరీక్షలు అవసరమా?', 'మళ్లీ తనిఖీకి ఎప్పుడు రావాలి?'],
    note: 'డెమో మోడ్: ఈ మందు దేనికో మీ ఫార్మసిస్ట్‌ను అడగండి.',
    notProvided: 'ఇవ్వలేదు',
  },
} as const;

// "Haemoglobin: 9.1 g/dL (13.0-17.0) LOW"
const LINE = /^([A-Za-z][A-Za-z0-9 .\/-]*?)\s*:\s*([\d.,]+(?:\s*(?:lakh|[a-zA-Z%\/µ]+))?)\s*(?:\(([^)]*)\))?\s*(low|high|normal)?\s*$/i;

export function demoOutput(input: ExplainBody): ExplainResponse {
  const t = TEXT[input.language];
  const isPrescription = input.medicines.length > 0 && !/lab\s*report/i.test(input.maskedText);
  const findings = isPrescription ? [] : input.maskedText.split('\n').flatMap(line => {
    const m = LINE.exec(line.trim());
    if (!m || /^(age|phone|pin)$/i.test(m[1]!.trim())) return [];
    const flag = (m[4] || 'normal').toLowerCase() as 'low' | 'normal' | 'high';
    return [{ test: m[1]!.trim(), value: m[2]!.trim(), range: m[3]?.trim() || t.notProvided, status: flag, meaning: t.meaning }];
  });
  const outOfRange = findings.filter(f => f.status !== 'normal').length;
  return {
    mode: 'demo',
    summary: t.summary(findings.length, outOfRange),
    findings,
    urgency: outOfRange
      ? { level: 'yellow', reason: t.urgency.abnormal }
      : { level: 'green', reason: t.urgency.normal },
    questions_for_doctor: [...t.questions],
    medicine_notes: input.medicines.map(m => ({ name: m.name, note: t.note })),
    // Empty text: the browser already shows the fixed, file-based warning text.
    interaction_explanations: input.interactions.map(i => ({ id: i.id, severity: i.severity, explanation: '', advice: '' })),
  };
}
