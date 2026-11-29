import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, FileText, Info, MapPin, Phone, RotateCcw, ShieldCheck, Send } from 'lucide-react';
import { useFlags, useFlagsmith } from '@flagsmith/flagsmith/react';
import type { ChatMessage, ChatResponse, DoctorType } from '../../shared/chat';
import { AGE_GROUPS, CONDITIONS, HELPLINE, codeOnlyAdvice, describesSymptom, medicineForConversation, detectRedFlag, type AgeGroup, type Condition, type Profile, type RedFlag, type Urgency } from '../../shared/safety';
import { dictionaries, type Lang, type ErrorKey } from '@/lib/i18n';
import { protectText } from '@/lib/privacy';
import { ApiError, sendChat } from '@/lib/api';
import { FLAG, EVENT } from '@/lib/flags';
import { takePendingChat } from '@/lib/chat-handoff';
import { BookDoctorButton } from '@/components/book-doctor-button';
import { isEmbedded } from '@/hooks/useOxiCareBridge';
import { APP_NAME } from '@/lib/brand';

const card = 'rounded-3xl border border-border bg-card shadow-[0_24px_60px_-36px_rgba(37,88,216,.45)]';
const btnPrimary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-primary px-7 text-lg font-semibold text-primary-foreground transition-transform active:scale-[.98] hover:brightness-110 disabled:opacity-50';
const btnSecondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-input bg-card px-5 text-base font-semibold text-foreground hover:bg-muted disabled:opacity-50';
const btnCall = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-[#9B1C14] px-7 text-lg font-bold text-white transition-transform active:scale-[.98] hover:brightness-110';
const kicker = 'text-xs font-bold uppercase tracking-wider text-primary';

type Guidance = Extract<ChatResponse, { kind: 'guidance' }>;
type Step = 'conditions' | 'age' | 'pregnant' | 'done';
const QUICK = ['headache', 'fever', 'body_pain', 'loose_motion', 'vomiting', 'cough_cold', 'stomach'] as const;

// English search words for the map link (not shown to the user).
const MAPS_QUERY: Record<DoctorType, string> = {
  general: 'general physician', pediatrician: 'pediatrician', gynecologist: 'gynecologist', ent: 'ENT doctor', skin: 'dermatologist',
  eye: 'eye doctor', orthopedic: 'orthopedic doctor', dentist: 'dentist', psychiatrist: 'psychiatrist',
  cardiologist: 'cardiologist', gastro: 'gastroenterologist', neurologist: 'neurologist',
};

const URGENCY_STYLE: Record<Urgency, string> = {
  emergency: 'border-[#9B1C14] bg-[#FBE0DE] text-[#5E110C]',
  doctor_now: 'border-[#C2561A] bg-[#FDE8D8] text-[#6B2A08]',
  doctor_soon: 'border-[#E9C27A] bg-[#FFF1D6] text-[#7A4E00]',
  home_watch: 'border-[#9CC9B0] bg-[#E2F1E6] text-[#14513F]',
};

const lastUserText = (m: ChatMessage[]) => [...m].reverse().find((x) => x.role === 'user')?.text ?? '';

function errorKeyFor(e: unknown): ErrorKey {
  if (!(e instanceof ApiError)) return 'generic';
  switch (e.code) {
    case 'NETWORK': return 'network';
    case 'TIMEOUT': return 'timeout';
    case 'BUSY': case 'RATE_LIMITED': return 'busy';
    case 'AI_NOT_CONFIGURED': return 'notConfigured';
    case 'AI_PAUSED': return 'aiPaused';
    default: return 'generic';
  }
}

export default function ChatPage() {
  const [lang, setLang] = useState<Lang>('en');
  const t = dictionaries[lang];
  const c = t.chat;
  const flagsmith = useFlagsmith();
  const flags = useFlags([FLAG.chat, FLAG.aiPaused]);
  const available = flags[FLAG.chat]?.enabled === true;
  // Only an explicit ON pauses the AI. Emergency checks and fixed advice keep working either way.
  const aiPaused = flags[FLAG.aiPaused]?.enabled === true;

  // What was typed in the home page chat box (if anything) is sent as the first message.
  const handoff = useRef<ReturnType<typeof takePendingChat> | undefined>(undefined);
  if (handoff.current === undefined) handoff.current = takePendingChat();
  const typedAtHome = handoff.current?.text.trim() ?? '';
  // Quick safety questions are asked inside the chat, after the first message: age, pregnancy, health conditions.
  const [step, setStep] = useState<Step>('age');
  // The side box can start the questions before any message is typed.
  const [boxStarted, setBoxStarted] = useState(false);
  const [conditionsKnown, setConditionsKnown] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches === true);
  const [age, setAge] = useState<AgeGroup | null>(null);
  const [pregnant, setPregnant] = useState(false);
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  // An emergency typed at home is shown at once, before anything else.
  const [redFlag, setRedFlag] = useState<RedFlag | null>(() => (typedAtHome ? detectRedFlag(typedAtHome) : null));
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const reqId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const queued = useRef(redFlag ? '' : typedAtHome);
  const askAfterScreening = useRef(false);
  useEffect(() => {
    if (queued.current) { const q = queued.current; queued.current = ''; void send(q); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The questions about the person are answered: now ask the AI, using the first message.
    if (step === 'done' && askAfterScreening.current) { askAfterScreening.current = false; void run(messages, []); }
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [messages, options, guidance, redFlag, busy, step]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const profile: Profile = { ageGroup: age ?? 'unknown', pregnant: age === 'adult' && pregnant, conditions, conditionsKnown };

  const reset = () => {
    abortRef.current?.abort(); reqId.current++;
    setStep('age'); setBoxStarted(false); setConditionsKnown(false); setAge(null); setPregnant(false); setConditions([]); setMessages([]); setOptions([]);
    setDraft(''); setBusy(false); setError(null); setRedFlag(null); setGuidance(null); started.current = false; askAfterScreening.current = false;
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    setError(null); setDraft('');
    // 1. Emergency and distress wording is checked here first, on this device, before anything is sent.
    //    The flagged message is not kept, so "this is not happening to me" can continue cleanly.
    const flag = detectRedFlag(text);
    if (flag) { setRedFlag(flag); setOptions([]); return; }
    const masked = protectText(text).maskedText;
    const next: ChatMessage[] = [...messages, { role: 'user', text: masked }];
    setMessages(next); setOptions([]);
    if (!started.current) { started.current = true; flagsmith.trackEvent(EVENT.chatStarted); }
    // 2. Nothing goes to the AI until age, pregnancy and health conditions are known (they decide what code allows).
    if (step !== 'done') {
      askAfterScreening.current = true;
      // A concrete problem ("I feel fever"): only age (and pregnancy for adults). A vague one ("I feel low"): ask about long-term conditions too.
      if (messages.length === 0 && !boxStarted) setStep(conditionsKnown || describesSymptom(text) ? 'age' : 'conditions');
      return;
    }
    await run(next, messages);
  };

  // Sends the conversation. `previous` is restored if something goes wrong, so the person can try again.
  const run = async (next: ChatMessage[], previous: ChatMessage[]) => {
    if (aiPaused) { setGuidance(codeOnlyGuidance(profile, next)); return; }
    abortRef.current?.abort();
    const ctrl = new AbortController(); abortRef.current = ctrl;
    const id = ++reqId.current;
    setBusy(true);
    try {
      const res = await sendChat({ language: lang, profile, messages: next }, ctrl.signal);
      if (id !== reqId.current) return;
      if (res.kind === 'redflag') { setRedFlag(res.redFlag); setMessages(previous); return; }
      if (res.kind === 'question') {
        setMessages([...next, { role: 'bot', text: res.message }]);
        setOptions(res.options);
      } else setGuidance(res);
    } catch (e) {
      if (id !== reqId.current || ctrl.signal.aborted) return;
      // Paused on the server before this browser saw the flag: give the code-only advice.
      if (e instanceof ApiError && e.code === 'AI_PAUSED') { setGuidance(codeOnlyGuidance(profile, next)); return; }
      setError(errorKeyFor(e)); setMessages(previous); setDraft(lastUserText(next)); // keep their words so they can try again
    } finally { if (id === reqId.current) setBusy(false); }
  };

  const header = (
    <header className="sticky top-0 z-20 bg-background/80 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8">
        <a href="#" className={`flex items-center gap-2.5 ${isEmbedded() ? 'invisible' : ''}`} data-testid="link-home">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_20px_-8px_rgba(37,88,216,.7)]"><ShieldCheck className="h-6 w-6" /></span>
            <div className="font-display text-[1.5rem] font-bold leading-none">{APP_NAME}</div>
        </a>
        <div role="radiogroup" aria-label={t.languageLabel} className="flex gap-0.5 rounded-full bg-muted p-1">
          {(['en', 'hi', 'te'] as Lang[]).map((l) => (
            <button key={l} role="radio" aria-checked={lang === l} onClick={() => setLang(l)} data-testid={`button-lang-${l}`}
              className={`min-h-11 rounded-full px-4 text-base font-semibold ${lang === l ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-card'}`}>
              {dictionaries[l].langName}
            </button>
          ))}
        </div>
      </div>
      <a href={`tel:${HELPLINE.emergency}`} className="block bg-[#9B1C14] py-2 text-center text-base font-bold text-white" data-testid="strip-emergency">
        <Phone className="mr-2 inline h-4 w-4" />{c.emergencyStrip}
      </a>
    </header>
  );

  if (!available) {
    return (
      <div className="relative z-10 min-h-[100dvh]">
        {header}
        <main className="mx-auto max-w-3xl space-y-4 px-4 pb-16 pt-4 md:px-8">
          <a href="#" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary"><ArrowLeft className="h-5 w-5" />{c.home}</a>
          <p className={`${card} p-5 text-lg font-semibold`} data-testid="chat-unavailable">{c.unavailable}</p>
        </main>
      </div>
    );
  }

  const toggleCondition = (k: Condition) => setConditions((cur) => cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]);
  const saveConditions = () => {
    setConditionsKnown(true);
    // Saved before anything was typed: go straight to the two questions about the person.
    if (messages.length === 0 && !boxStarted && step !== 'done') { setBoxStarted(true); setStep('age'); }
    else if (step === 'conditions') setStep('age');
  };
  const allUserText = messages.filter((m) => m.role === 'user').map((m) => m.text).join('\n');
  // Always worked out here from the current answers, so changing the side box updates it at once.
  const eligibleProfile: Profile = { ...profile, conditionsKnown: true };
  const calm = guidance !== null && (guidance.urgency === 'home_watch' || guidance.urgency === 'doctor_soon');
  const shownMedicine = guidance && calm && conditionsKnown ? medicineForConversation(profile, guidance.category, allUserText, null) : null;
  const medicineNeedsInfo = guidance !== null && calm && !conditionsKnown && medicineForConversation(eligibleProfile, guidance.category, allUserText, null) !== null;
  const screening = (messages.length > 0 || boxStarted) && step !== 'done' && !redFlag;
  const typing = !busy && !guidance && !redFlag && !screening;
  const choice = (on: boolean) => `border-2 ${on ? 'border-primary bg-secondary' : 'border-border bg-background hover:bg-muted'}`;

  return (
    <div className="relative z-10 min-h-[100dvh]">
      {header}
      <main className="mx-auto max-w-5xl px-4 pb-40 pt-4 md:px-8 print:hidden">
        <a href="#" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary"><ArrowLeft className="h-5 w-5" />{c.home}</a>
        <h1 className="mt-2 font-display text-[2.2rem] font-extrabold leading-tight md:text-5xl">{c.title}</h1>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
        {/* Side box: tell us about long-term conditions first (optional). Above the chat on phones, beside it on wide screens. */}
        <aside className="order-first lg:order-last lg:sticky lg:top-44" data-testid="conditions-panel">
          <button className={`${btnSecondary} w-full justify-between lg:hidden`} aria-expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)} data-testid="panel-toggle">
            {c.panelShow}<ArrowRight className={`h-5 w-5 transition-transform ${panelOpen ? 'rotate-90' : ''}`} />
          </button>
          <div className={`${card} space-y-3 p-4 ${panelOpen ? 'mt-2 block lg:mt-0' : 'hidden lg:block'}`}>
            <div>
              <h2 className="text-xl font-bold">{c.panelTitle}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{c.panelNote}</p>
            </div>
            <div className="grid gap-2">
              {CONDITIONS.map((k) => (
                <button key={k} role="checkbox" aria-checked={conditions.includes(k)} onClick={() => { toggleCondition(k); setConditionsKnown(false); }} data-testid={`panel-cond-${k}`}
                  className={`min-h-11 rounded-2xl px-3 text-left text-base font-semibold ${choice(conditions.includes(k))}`}>{c.cond[k]}</button>
              ))}
              <button role="checkbox" aria-checked={conditionsKnown && conditions.length === 0} onClick={() => { setConditions([]); setConditionsKnown(false); }} data-testid="panel-cond-none"
                className={`min-h-11 rounded-2xl px-3 text-left text-base font-semibold ${choice(conditionsKnown && conditions.length === 0)}`}>{c.condNone}</button>
            </div>
            <button className={`${btnPrimary} w-full`} onClick={saveConditions} data-testid="panel-save">{conditionsKnown ? c.panelSaved : c.panelSave}</button>
          </div>
        </aside>

        <section className="min-w-0 space-y-3" data-testid="chat-thread">
          <div className={`${card} space-y-1 p-4`} data-testid="chat-intro">
            <p className="text-lg">{c.intro}</p>
            <p className="flex gap-2 text-base font-semibold"><Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{c.notDoctor}</p>
            <p className="text-sm text-muted-foreground">{c.noNames}</p>
          </div>
          {messages.length === 0 && !redFlag && (
            <div className="flex flex-wrap gap-2" data-testid="quick-symptoms">
              {QUICK.map((k) => (
                <button key={k} className={btnSecondary} disabled={busy} onClick={() => send(c.quick[k].text)} data-testid={`quick-${k}`}>{c.quick[k].label}</button>
              ))}
            </div>
          )}
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] rounded-3xl px-4 py-3 text-lg ${m.role === 'user' ? 'bg-primary text-primary-foreground' : `${card} text-foreground`}`}
                  data-testid={m.role === 'user' ? 'bubble-user' : 'bubble-bot'}>
                  <div className="mb-0.5 text-xs font-semibold opacity-70">{m.role === 'user' ? c.you : c.guide}</div>
                  {m.text}
                </div>
              </div>
            ))}
            {screening && (
              <div className={`${card} space-y-4 p-4 md:p-5`} data-testid="chat-profile" data-step={step}>
                <div>
                  <div className="text-xs font-semibold text-muted-foreground">{c.guide}</div>
                  <h2 className="text-xl font-bold">{c.profileTitle}</h2>
                  <p className="text-sm text-muted-foreground">{c.profileNote}</p>
                </div>
                {step === 'age' && (
                  <fieldset>
                    <legend className="text-lg font-bold">{c.ageQ}</legend>
                    <div className="mt-2 grid gap-2" role="radiogroup">
                      {AGE_GROUPS.map((a) => (
                        <button key={a} role="radio" aria-checked={age === a} data-testid={`age-${a}`}
                          onClick={() => { setAge(a); setPregnant(false); setStep(a === 'adult' ? 'pregnant' : 'done'); }}
                          className={`min-h-14 rounded-2xl px-4 text-left text-lg font-semibold ${choice(age === a)}`}>{c.age[a]}</button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {step === 'pregnant' && (
                  <fieldset>
                    <legend className="text-lg font-bold">{c.pregnantQ}</legend>
                    <div className="mt-2 flex gap-2" role="radiogroup">
                      {([true, false] as const).map((v) => (
                        <button key={String(v)} role="radio" aria-checked={false} data-testid={`pregnant-${v ? 'yes' : 'no'}`}
                          onClick={() => { setPregnant(v); setStep('done'); }}
                          className={`min-h-14 flex-1 rounded-2xl px-4 text-lg font-semibold ${choice(false)}`}>{v ? c.yes : c.no}</button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {step === 'conditions' && (
                  <fieldset>
                    <legend className="text-lg font-bold">{c.condQ}</legend>
                    <div className="mt-2 grid gap-2">
                      {CONDITIONS.map((k) => (
                        <button key={k} role="checkbox" aria-checked={conditions.includes(k)} onClick={() => toggleCondition(k)} data-testid={`cond-${k}`}
                          className={`min-h-12 rounded-2xl px-4 text-left text-base font-semibold ${choice(conditions.includes(k))}`}>{c.cond[k]}</button>
                      ))}
                      <button role="checkbox" aria-checked={conditions.length === 0} onClick={() => setConditions([])} data-testid="cond-none"
                        className={`min-h-12 rounded-2xl px-4 text-left text-base font-semibold ${choice(conditions.length === 0)}`}>{c.condNone}</button>
                    </div>
                    <button className={`${btnPrimary} mt-3`} onClick={() => { setConditionsKnown(true); setStep('age'); }} data-testid="button-profile-next">{c.next}<ArrowRight className="h-6 w-6" /></button>
                  </fieldset>
                )}
              </div>
            )}
            {busy && <p className="text-lg text-muted-foreground" role="status" data-testid="chat-thinking">{c.thinking}</p>}
            {!busy && options.length > 0 && !guidance && !redFlag && (
              <div className="space-y-2" data-testid="chat-options">
                {options.map((o) => (
                  <button key={o} className={`${btnSecondary} w-full justify-start text-left`} onClick={() => send(o)} data-testid="chat-option">{o}</button>
                ))}
                <p className="text-base text-muted-foreground">{c.ownAnswer}</p>
              </div>
            )}
            {error && (
              <div role="alert" className="flex gap-3 rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-4 text-lg text-[#7A4E00]" data-testid="chat-error">
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />{t.errors[error]}
              </div>
            )}

            {redFlag && <RedFlagCard flag={redFlag} c={c} onContinue={() => setRedFlag(null)} onReset={reset} />}
            {guidance && <GuidanceCard g={guidance} c={c} t={t} paused={aiPaused} medicine={shownMedicine} />}
            {guidance && <BookDoctorButton label={t.bookDoctor} urgency={guidance.urgency === 'emergency' ? 'tier3' : guidance.urgency === 'home_watch' ? 'tier1' : 'tier2'} />}
            {guidance && medicineNeedsInfo && (
              <div className="rounded-3xl border border-border bg-secondary p-5" data-testid="medicine-needs-info">
                <div className={kicker}>{c.medTitle}</div>
                <p className="mt-2 text-lg">{c.medNeedInfo}</p>
                <button className={`${btnSecondary} mt-3`} onClick={() => { setPanelOpen(true); document.querySelector('[data-testid=conditions-panel]')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }} data-testid="medicine-needs-info-btn">{c.medNeedInfoBtn}</button>
              </div>
            )}
            {guidance && (
              <div className="flex flex-col gap-3 sm:flex-row">
                <button className={btnPrimary} onClick={() => window.print()} data-testid="button-chat-summary"><FileText className="h-6 w-6" />{c.summaryBtn}</button>
                <button className={btnSecondary} onClick={reset} data-testid="button-chat-reset"><RotateCcw className="h-5 w-5" />{c.startOver}</button>
              </div>
            )}
            {guidance && <p className="flex gap-2 rounded-2xl border-2 border-accent/30 bg-secondary p-4 text-lg font-semibold text-secondary-foreground"><Info className="mt-1 h-5 w-5 shrink-0" />{t.disclaimer}</p>}
            <div ref={endRef} />
          </section>
        </div>
      </main>

      {typing && (
        <form className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:px-8 print:hidden"
          onSubmit={(e) => { e.preventDefault(); send(draft); }} data-testid="chat-form">
          <div className="mx-auto max-w-5xl lg:pr-[22rem]"><div className="flex items-center gap-2 rounded-full border border-border bg-card p-1.5 pl-5 shadow-[0_14px_30px_-16px_rgba(37,88,216,.5)]">
            <label htmlFor="chat-input" className="sr-only">{c.describe}</label>
            <input id="chat-input" data-testid="chat-input" value={draft} maxLength={500} autoComplete="off" placeholder={c.placeholder}
              onChange={(e) => setDraft(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-lg outline-none" />
            <button type="submit" disabled={!draft.trim()} aria-label={c.send} data-testid="chat-send"
              className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"><Send className="h-5 w-5" /></button>
          </div></div>
        </form>
      )}

      {guidance && (
        <section className="hidden p-6 text-black print:block" data-testid="print-chat-summary">
          <h1 className="text-2xl font-bold">{c.printTitle}</h1>
          <p className="mt-1 text-sm">{c.printNote}</p>
          <h2 className="mt-4 text-lg font-bold">{c.printTold}</h2>
          <ul className="list-disc pl-6">{messages.map((m, i) => <li key={i}>{m.text}</li>)}</ul>
          {!guidance.fallback && <><h2 className="mt-4 text-lg font-bold">{c.causesTitle}</h2><ul className="list-disc pl-6">{guidance.possible_causes.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          <h2 className="mt-4 text-lg font-bold">{c.urgency[guidance.urgency].title}</h2>
          <p>{c.urgency[guidance.urgency].text}</p>
          <h2 className="mt-4 text-lg font-bold">{c.doctorTitle}</h2>
          <p>{c.doctors[guidance.doctor]}</p>
          {guidance.ask_doctor.length > 0 && <><h2 className="mt-4 text-lg font-bold">{c.askTitle}</h2><ol className="list-decimal pl-6">{guidance.ask_doctor.map((x, i) => <li key={i}>{x}</li>)}</ol></>}
          <p className="mt-6 text-sm">{t.disclaimer}</p>
        </section>
      )}
    </div>
  );
}

// Fixed advice with no AI wording: used when the AI is paused. Only code decides it.
function codeOnlyGuidance(p: Profile, messages: ChatMessage[]): Guidance {
  const { category, urgency, medicine } = codeOnlyAdvice(p, messages.filter((m) => m.role === 'user').map((m) => m.text).join('\n'));
  return {
    kind: 'guidance', mode: 'ai', fallback: true, category, urgency,
    doctor: p.ageGroup === 'infant' || p.ageGroup === 'child' ? 'pediatrician' : 'general',
    message: '', possible_causes: [], watch_for: [], ask_doctor: [], medicine,
  };
}

function RedFlagCard({ flag, c, onContinue, onReset }: { flag: RedFlag; c: (typeof dictionaries)['en']['chat']; onContinue: () => void; onReset: () => void }) {
  const mental = flag.kind === 'mental';
  return (
    <div role="alert" className="space-y-4 rounded-3xl border-2 border-[#9B1C14] bg-[#FBE0DE] p-5 text-[#5E110C]" data-testid="redflag-card" data-kind={flag.kind} data-id={flag.id}>
      <h2 className="font-display text-3xl font-semibold">{mental ? c.mentalTitle : c.emergencyTitle}</h2>
      <p className="text-lg">{mental ? c.mentalText : c.emergencyText}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {mental && <a href={`tel:${HELPLINE.mental}`} className={btnCall} data-testid="call-mental"><Phone className="h-6 w-6" />{c.mentalCall}</a>}
        <a href={`tel:${HELPLINE.emergency}`} className={btnCall} data-testid="call-emergency"><Phone className="h-6 w-6" />{c.call(HELPLINE.emergency)}</a>
        {!mental && <a href={`tel:${HELPLINE.ambulance}`} className={btnCall} data-testid="call-ambulance"><Phone className="h-6 w-6" />{c.call(HELPLINE.ambulance)}</a>}
      </div>
      {mental
        ? <button className={btnSecondary} onClick={onReset} data-testid="button-redflag-reset"><RotateCcw className="h-5 w-5" />{c.startOver}</button>
        : <button className={btnSecondary} onClick={onContinue} data-testid="button-not-me">{c.notMe}</button>}
    </div>
  );
}

function GuidanceCard({ g, c, t, paused, medicine }: { g: Guidance; c: (typeof dictionaries)['en']['chat']; t: (typeof dictionaries)['en']; paused: boolean; medicine: Guidance['medicine'] }) {
  const u = c.urgency[g.urgency];
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(MAPS_QUERY[g.doctor] + ' near me')}`;
  return (
    <div className="space-y-4" data-testid="guidance" data-urgency={g.urgency} data-medicine={medicine ?? ''} data-fallback={g.fallback ? 'yes' : 'no'}>
      <div className={`rounded-3xl border-2 p-5 ${URGENCY_STYLE[g.urgency]}`}>
        <div className="text-xs font-bold uppercase tracking-wider">{t.urgency}</div>
        <div className="mt-1 font-display text-3xl font-semibold leading-tight">{u.title}</div>
        <p className="mt-2 text-lg">{u.text}</p>
        {g.urgency === 'emergency' && <a href={`tel:${HELPLINE.emergency}`} className={`${btnCall} mt-3`}><Phone className="h-6 w-6" />{c.call(HELPLINE.emergency)}</a>}
      </div>

      {g.fallback ? (
        <p className={`${card} p-5 text-lg font-semibold`} data-testid="guidance-fallback">{paused ? t.errors.aiPaused : c.fallback}</p>
      ) : (
        <>
          {g.message && <p className={`${card} p-5 text-xl`}>{g.message}</p>}
          {g.possible_causes.length > 0 && (
            <div className={`${card} p-5`}>
              <div className={kicker}>{c.causesTitle}</div>
              <ul className="mt-2 list-disc space-y-1 pl-6 text-lg">{g.possible_causes.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <p className="mt-3 text-base text-muted-foreground">{c.causesNote}</p>
            </div>
          )}
          {g.watch_for.length > 0 && (
            <div className={`${card} p-5`}>
              <div className={kicker}>{c.watchTitle}</div>
              <ul className="mt-2 list-disc space-y-1 pl-6 text-lg">{g.watch_for.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          )}
        </>
      )}

      <div className={`${card} p-5`}>
        <div className={kicker}>{c.doctorTitle}</div>
        <p className="mt-1 text-xl font-bold" data-testid="guidance-doctor">{c.doctors[g.doctor]}</p>
        <a href={maps} target="_blank" rel="noopener noreferrer" className={`${btnSecondary} mt-3`} data-testid="link-find-doctors"><MapPin className="h-5 w-5" />{c.findDoctors}</a>
        <p className="mt-2 text-sm text-muted-foreground">{c.findNote}</p>
      </div>

      {g.ask_doctor.length > 0 && (
        <div className={`${card} p-5`}>
          <div className={kicker}>{c.askTitle}</div>
          <ol className="mt-2 list-decimal space-y-1 pl-6 text-lg">{g.ask_doctor.map((x, i) => <li key={i}>{x}</li>)}</ol>
        </div>
      )}

      {medicine && (
        <div className="rounded-3xl border border-border bg-secondary p-5" data-testid="guidance-medicine">
          <div className={kicker}>{c.medTitle}</div>
          <p className="mt-2 text-lg">{c.med[medicine]}</p>
        </div>
      )}
    </div>
  );
}
