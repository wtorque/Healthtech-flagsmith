// Offline demo for the symptom guide (LLM_PROVIDER=mock). No AI call, no cost.
// Returns the same shape the model would, so it goes through the same safety checks.
import type { ChatBody, ChatModelOutput } from '../shared/chat';
import { symptomMentions, type SymptomCategory } from '../shared/safety';

const TEXT = {
  en: {
    q: 'For how many days have you had this?',
    opts: ['Since today', '1 to 3 days', 'More than 3 days'],
    msg: 'Demo mode: this is a fixed sample, not an AI answer. You told us about your symptoms. We cannot say what is causing them.',
    cause: 'Many common, mild things can be linked to these symptoms. Only a doctor can tell which one.',
    watch: ['The problem gets worse', 'It does not improve in 2 to 3 days', 'A new serious symptom appears'],
    ask: ['What could be causing this?', 'Do I need any tests?', 'When should I come back?'],
  },
  hi: {
    q: 'यह तकलीफ कितने दिनों से है?',
    opts: ['आज से', '1 से 3 दिन', '3 दिन से ज़्यादा'],
    msg: 'डेमो मोड: यह एक तय नमूना है, AI का जवाब नहीं। आपने अपनी तकलीफ बताई। इसका कारण हम नहीं बता सकते।',
    cause: 'इन लक्षणों से कई आम और हल्की बातें जुड़ी हो सकती हैं। कौन सी, यह सिर्फ डॉक्टर बता सकते हैं।',
    watch: ['तकलीफ बढ़ जाए', '2 से 3 दिन में आराम न मिले', 'कोई नया गंभीर लक्षण दिखे'],
    ask: ['इसका कारण क्या हो सकता है?', 'क्या कोई जाँच करानी होगी?', 'मुझे दोबारा कब आना चाहिए?'],
  },
  te: {
    q: 'ఈ సమస్య ఎన్ని రోజులుగా ఉంది?',
    opts: ['ఈ రోజు నుంచి', '1 నుంచి 3 రోజులు', '3 రోజులకు మించి'],
    msg: 'డెమో మోడ్: ఇది ఒక స్థిర నమూనా, AI సమాధానం కాదు. మీ లక్షణాలను చెప్పారు. కారణం ఏమిటో మేము చెప్పలేము.',
    cause: 'ఈ లక్షణాలకు చాలా సాధారణ, తేలికపాటి విషయాలు సంబంధం కలిగి ఉండవచ్చు. ఏది అనేది డాక్టర్ మాత్రమే చెప్పగలరు.',
    watch: ['సమస్య పెరిగితే', '2 నుంచి 3 రోజుల్లో తగ్గకపోతే', 'కొత్త తీవ్రమైన లక్షణం కనిపిస్తే'],
    ask: ['దీనికి కారణం ఏమై ఉండవచ్చు?', 'ఏమైనా పరీక్షలు అవసరమా?', 'నేను మళ్లీ ఎప్పుడు రావాలి?'],
  },
} as const;

export function chatDemo(input: ChatBody): ChatModelOutput {
  const t = TEXT[input.language];
  const asked = input.messages.some((m) => m.role === 'bot');
  const mentions = symptomMentions(input.messages.filter((m) => m.role === 'user').map((m) => m.text).join('\n'));
  const category: SymptomCategory = (['fever', 'headache', 'body_pain', 'loose_motion', 'vomiting', 'cough_cold'] as const)
    .find((c) => mentions.has(c)) ?? 'other';
  if (!asked) {
    return { type: 'question', category, message: t.q, options: [...t.opts], urgency: 'home_watch', possible_causes: [], doctor: 'general', watch_for: [], ask_doctor: [] };
  }
  return { type: 'guidance', category, message: t.msg, options: [], urgency: 'home_watch', possible_causes: [t.cause], doctor: 'general', watch_for: [...t.watch], ask_doctor: [...t.ask] };
}
