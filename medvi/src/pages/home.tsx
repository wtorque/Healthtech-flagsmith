import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Camera, FileUp, ShieldCheck, ArrowLeft, ArrowRight, RotateCcw, Volume2, Square,
  AlertTriangle, Info, Lock, Pill, Stethoscope, HelpCircle, FileText, RefreshCw, FlaskConical,
} from 'lucide-react';
import type { ExplainResponse, Interaction, Medicine } from '../../shared/schema';
import { dictionaries, speechLang, type Lang, type ErrorKey } from '@/lib/i18n';
import { protectText } from '@/lib/privacy';
import { loadReference, loadMedicineIndex, detectMedicines, checkInteractions, referenceEmpty, warningText, type LocalInteraction, type MedicineIndex } from '@/lib/medicine-safety';
import { readFile } from '@/lib/read-file';
import { SAMPLE_REPORT, SAMPLE_PRESCRIPTION } from '@/lib/samples';
import { ApiError, explainReport } from '@/lib/api';
import { APP_NAME } from '@/lib/brand';
import { useFlags, useFlagsmith, useExperiment } from '@flagsmith/flagsmith/react';
import { FLAG, LAYOUT, EVENT } from '@/lib/flags';
import { setPendingChat } from '@/lib/chat-handoff';

type Reference = Awaited<ReturnType<typeof loadReference>>;
type Step = 0 | 1 | 2 | 3;
type Span = { start: number; end: number; type: string };

const card = 'rounded-2xl border border-border bg-card';
const btnPrimary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-primary px-7 text-lg font-semibold text-primary-foreground transition-transform active:scale-[.98] hover:brightness-110 disabled:opacity-50';
const btnSecondary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-foreground bg-transparent px-6 text-lg font-semibold text-foreground transition-transform active:scale-[.98] hover:bg-muted disabled:opacity-50';
const btnGhost = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 text-base font-semibold text-muted-foreground hover:bg-muted';
const row = 'flex w-full items-center justify-between gap-4 py-5 text-left transition-colors hover:bg-secondary/60 md:px-2';
const kicker = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground';

function RowText({ title, text }: { title: string; text: string }) {
  return (
    <>
      <span className="min-w-0">
        <span className="block text-xl font-semibold">{title}</span>
        <span className="block text-base text-muted-foreground">{text}</span>
      </span>
      <ArrowRight className="h-6 w-6 shrink-0" aria-hidden="true" />
    </>
  );
}

function useVoice(lang: Lang) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const vs = window.speechSynthesis.getVoices();
      const full = speechLang[lang].toLowerCase();
      const v = vs.find((x) => x.lang.toLowerCase().replace('_', '-') === full)
        ?? vs.find((x) => x.lang.toLowerCase().startsWith(lang));
      setVoice(v ?? null);
    };
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pick);
  }, [lang]);
  const stop = useCallback(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);
  const speak = useCallback((text: string) => {
    if (!voice) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.9;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  }, [voice]);
  return { available: !!voice, speaking, speak, stop };
}

function highlightOriginal(text: string, spans: Span[]) {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let i = 0;
  sorted.forEach((s, k) => {
    if (s.start < i) return;
    out.push(text.slice(i, s.start));
    out.push(<mark key={k} className="orig-mark text-foreground">{text.slice(s.start, s.end)}</mark>);
    i = s.end;
  });
  out.push(text.slice(i));
  return out;
}

function highlightMasked(text: string) {
  return text.split(/(\[[A-Z_]+\])/g).map((p, i) =>
    /^\[[A-Z_]+\]$/.test(p) ? <span key={i} className="mask-tag">{p}</span> : p,
  );
}

function errorKeyFor(e: unknown, timedOut: boolean): ErrorKey {
  if (timedOut) return 'timeout';
  if (!(e instanceof ApiError)) return 'generic';
  switch (e.code) {
    case 'NETWORK': return 'network';
    case 'TIMEOUT': return 'timeout';
    case 'BUSY': case 'RATE_LIMITED': return 'busy';
    case 'AI_NOT_CONFIGURED': return 'notConfigured';
    default: return 'generic';
  }
}

// Only the fields the server accepts; local translations stay in the browser.
const toWire = (it: LocalInteraction): Interaction =>
  ({ id: it.id, medicines: it.medicines, severity: it.severity, risk: it.risk, default_advice: it.default_advice });

export default function Home() {
  const [lang, setLang] = useState<Lang>('en');
  const t = dictionaries[lang];
  const [step, setStep] = useState<Step>(0);
  const [text, setText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [fileError, setFileError] = useState<ErrorKey | null>(null);
  const [textError, setTextError] = useState(false);
  const [ref, setRef] = useState<Reference | null>(null);
  const [refState, setRefState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [medIndex, setMedIndex] = useState<MedicineIndex | null>(null);
  const [result, setResult] = useState<ExplainResponse | null>(null);
  const [explainError, setExplainError] = useState<ErrorKey | null>(null);
  const [pending, setPending] = useState(false);
  const reqId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const voice = useVoice(lang);
  const flagsmith = useFlagsmith();
  const liveFlags = useFlags([FLAG.aiPaused, FLAG.compare, FLAG.chat, FLAG.interpreter]);
  // Released with a Flagsmith flag: only an explicit ON shows the entry.
  const compareOn = liveFlags[FLAG.compare]?.enabled === true;
  const chatOn = liveFlags[FLAG.chat]?.enabled === true;
  const interpreterOn = liveFlags[FLAG.interpreter]?.enabled === true;
  const [chatDraft, setChatDraft] = useState('');
  // Only an explicit ON pauses the AI: a missing or unreachable flag never does.
  const aiEnabled = liveFlags[FLAG.aiPaused]?.enabled !== true;
  const aiEnabledRef = useRef(aiEnabled);
  aiEnabledRef.current = aiEnabled;
  // Counts a tap (event name only, never report content) for the A/B experiment.
  const onDoctorSummary = () => {
    flagsmith.trackEvent(EVENT.doctorSummary);
    window.print();
  };

  useEffect(() => {
    let alive = true;
    loadReference().then((r) => { if (alive) { setRef(r); setRefState('ok'); } })
      .catch(() => { if (alive) setRefState('failed'); });
    return () => { alive = false; };
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  // The big brand list (about 0.7 MB) is fetched only once a report has been read.
  useEffect(() => {
    if (step < 1 || medIndex) return;
    let alive = true;
    loadMedicineIndex().then((i) => { if (alive && i) setMedIndex(i); });
    return () => { alive = false; };
  }, [step, medIndex]);

  const protection = useMemo(() => (step >= 2 && text.trim() ? protectText(text) : null), [step, text]);
  const medicines: Medicine[] = useMemo(
    () => (protection && ref ? detectMedicines(protection.maskedText, ref, medIndex) : []), [protection, ref, medIndex]);
  const interactions: LocalInteraction[] = useMemo(
    () => (ref && medicines.length > 1 ? checkInteractions(medicines, ref) : []), [medicines, ref]);
  const refIsEmpty = ref ? referenceEmpty(ref) : true;

  const goStep = (s: Step) => {
    setStep(s);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const runExplain = useCallback(async (language: Lang, maskedText: string, meds: Medicine[], inter: LocalInteraction[]) => {
    abortRef.current?.abort();
    const id = ++reqId.current;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; ctrl.abort(); }, 65000);
    if (!aiEnabledRef.current) {
      // Operational kill switch (Flagsmith). The medicine safety check still runs.
      window.clearTimeout(timer);
      setResult(null); setExplainError('aiPaused'); setPending(false);
      return;
    }
    setResult(null); setExplainError(null); setPending(true);
    try {
      const res = await explainReport({ maskedText, language, medicines: meds, interactions: inter.map(toWire) }, ctrl.signal);
      if (id !== reqId.current) return;
      setResult(res);
    } catch (e) {
      if (id !== reqId.current) return;
      setExplainError(errorKeyFor(e, timedOut));
    } finally {
      window.clearTimeout(timer);
      if (id === reqId.current) setPending(false);
    }
  }, []);

  const explainNow = (language: Lang = lang) => {
    if (!protection) return;
    runExplain(language, protection.maskedText, medicines, interactions);
  };

  const changeLang = (l: Lang) => {
    if (l === lang) return;
    voice.stop();
    setLang(l);
    if (step === 3 && protection) {
      setResult(null);
      runExplain(l, protection.maskedText, medicines, interactions);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null); setProgress(0);
    try {
      const out = await readFile(file, (p) => setProgress(Math.round(p)));
      setText(out); setProgress(null); goStep(1);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setFileError((['PDF_NO_TEXT', 'PDF_TOO_LONG', 'FILE_TYPE', 'FILE_TOO_LARGE', 'OCR_FAILED'] as string[]).includes(m) ? (m as ErrorKey) : 'generic');
      setProgress(null);
    } finally {
      if (cameraRef.current) cameraRef.current.value = '';
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const loadSample = (s: string) => { setFileError(null); setText(s); goStep(1); };

  const startOver = () => {
    voice.stop();
    abortRef.current?.abort();
    reqId.current++;
    setText(''); setResult(null); setExplainError(null); setPending(false);
    setFileError(null); setTextError(false); setProgress(null);
    if (cameraRef.current) cameraRef.current.value = '';
    if (fileRef.current) fileRef.current.value = '';
    goStep(0);
  };

  const listenText = result ? [
    result.summary,
    `${t.urgency}: ${t.urgencyLevel[result.urgency.level]}. ${result.urgency.reason}`,
    ...result.findings.map((f) => `${f.test}: ${f.value}, ${t.status[f.status]}. ${f.meaning}`),
    ...result.medicine_notes.map((m) => `${m.name}: ${m.note}`),
    t.questions, ...result.questions_for_doctor,
    t.disclaimer,
  ].join('. ') : '';

  return (
    <div className="relative z-10 min-h-[100dvh]">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 md:px-8">
          <div className="text-base font-bold tracking-tight sm:text-xl" data-testid="text-brand">{APP_NAME}</div>
          <div role="radiogroup" aria-label={t.languageLabel} className="flex gap-0.5 sm:gap-1">
            {(['en', 'hi', 'te'] as Lang[]).map((l) => (
              <button key={l} role="radio" aria-checked={lang === l} onClick={() => changeLang(l)} data-testid={`button-lang-${l}`}
                className={`min-h-11 rounded-full px-2 text-[15px] font-semibold sm:px-3.5 sm:text-base transition-colors ${lang === l ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                {dictionaries[l].langName}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-2 md:px-8 print:hidden">
        <div ref={topRef} className="scroll-mt-24" />
        {step > 0 && (
          <ol className="mb-6 mt-2 flex gap-2" aria-label={t.stepOf(step + 1)}>
            {t.steps.map((label, i) => (
              <li key={i} className="flex-1" data-testid={`status-step-${i}`} aria-current={i === step ? 'step' : undefined}>
                <div className={`h-1.5 rounded-full transition-colors duration-500 ${i <= step ? (i === step ? 'bg-foreground' : 'bg-primary') : 'bg-muted'}`} />
                <div className={`mt-2 text-sm font-semibold md:text-base ${i === step ? 'text-foreground' : i < step ? 'text-primary' : 'text-muted-foreground'}`}>{i + 1}. {label}</div>
              </li>
            ))}
          </ol>
        )}

        {step === 0 && (
          <div key="s0" className="rise">
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" data-testid="input-camera"
              onChange={(e) => onFile(e.target.files?.[0])} />
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" className="hidden" data-testid="input-file"
              onChange={(e) => onFile(e.target.files?.[0])} />

            <section className="max-w-2xl py-10 md:py-20">
              <h1 className="font-display text-[2.6rem] font-bold leading-[1.05] md:text-6xl">{t.heroTitle}</h1>
              <p className="mt-4 text-xl text-muted-foreground">{t.intro}</p>
              {progress !== null ? (
                <div className="mt-8 rounded-2xl bg-secondary p-5" data-testid="status-reading" aria-live="polite">
                  <div className="flex items-center justify-between text-lg font-semibold">
                    <span>{t.reading}</span><span className="font-mono">{progress}%</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-border">
                    <div className="h-full origin-left rounded-full bg-foreground transition-transform duration-300" style={{ transform: `scaleX(${progress / 100})` }} />
                  </div>
                </div>
              ) : (
                <div className="mt-8 flex flex-wrap gap-3">
                  <button className={btnPrimary} onClick={() => fileRef.current?.click()} data-testid="button-choose-file">
                    <FileUp className="h-6 w-6" />{t.addReport}
                  </button>
                  <button className={btnSecondary} onClick={() => cameraRef.current?.click()} data-testid="button-take-photo">
                    <Camera className="h-6 w-6" />{t.takePhoto}
                  </button>
                </div>
              )}
              {fileError && (
                <div role="alert" className="mt-4 flex gap-3 rounded-2xl border border-[#E9C27A] bg-[#FFF8E6] p-4 text-lg text-[#7A4E00]" data-testid="text-file-error">
                  <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />{t.errors[fileError]}
                </div>
              )}
              <div className="-ml-4 mt-5 flex flex-wrap items-center gap-x-1 gap-y-1">
                <button className={`${btnGhost} underline underline-offset-4`} disabled={progress !== null} onClick={() => loadSample(SAMPLE_REPORT)} data-testid="button-sample-report">
                  <FileText className="h-5 w-5" />{t.sampleReport}
                </button>
                <button className={`${btnGhost} underline underline-offset-4`} disabled={progress !== null} onClick={() => loadSample(SAMPLE_PRESCRIPTION)} data-testid="button-sample-prescription">
                  <Pill className="h-5 w-5" />{t.samplePrescription}
                </button>
              </div>
            </section>

            <section className="border-t border-border">
              {chatOn && (
                <form className="border-b border-border py-6" data-testid="chat-entry"
                  onSubmit={(e) => { e.preventDefault(); setPendingChat(chatDraft); window.location.hash = '#chat'; }}>
                  <h2 className="text-2xl font-bold">{t.chat.entryTitle}</h2>
                  <p className="mt-1 text-lg text-muted-foreground" data-testid="chat-entry-greeting">{t.chat.homeGreeting}</p>
                  <div className="mt-4 flex max-w-2xl items-center gap-2 rounded-full border border-input bg-card p-1.5 pl-5">
                    <label htmlFor="home-chat-input" className="sr-only">{t.chat.describe}</label>
                    <input id="home-chat-input" data-testid="home-chat-input" value={chatDraft} maxLength={500} autoComplete="off"
                      placeholder={t.chat.homePlaceholder} onChange={(e) => setChatDraft(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-lg outline-none" />
                    <button type="submit" aria-label={t.chat.send} data-testid="home-chat-send"
                      className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground"><ArrowRight className="h-5 w-5" /></button>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">{t.chat.notDoctor}</p>
                </form>
              )}
              <ul className="divide-y divide-border">
                <li><button onClick={() => fileRef.current?.click()} className={row} data-testid="card-report"><RowText title={t.cardReportTitle} text={t.cardReportText} /></button></li>
                <li><button onClick={() => fileRef.current?.click()} className={row} data-testid="card-medicines"><RowText title={t.cardMedsTitle} text={t.cardMedsText} /></button></li>
                {interpreterOn && <li><a href="#translator" className={row} data-testid="link-translator"><RowText title={t.tr.entryTitle} text={t.tr.entryText} /></a></li>}
                {compareOn && <li><a href="#compare" className={row} data-testid="link-compare"><RowText title={t.compareEntry} text={t.cardCompareText} /></a></li>}
              </ul>
            </section>
          </div>
        )}

        {step === 1 && (
          <section key="s1" className={`${card} rise p-5 md:p-8`}>
            <h2 className="font-display text-3xl font-semibold tracking-tight">{t.readTitle}</h2>
            <p className="mt-1 text-base text-muted-foreground">{t.readHint}</p>
            <label htmlFor="report-text" className="mt-4 block text-base font-semibold">{t.textLabel}</label>
            <textarea id="report-text" value={text} maxLength={30000} onChange={(e) => { setText(e.target.value); setTextError(false); }}
              className="mt-2 min-h-[22rem] w-full rounded-2xl border-2 border-input bg-background p-4 font-mono text-base leading-relaxed outline-none focus:border-accent"
              data-testid="input-report-text" spellCheck={false} />
            {textError && <p role="alert" className="mt-2 text-lg font-semibold text-destructive">{t.emptyText}</p>}
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button className={btnGhost} onClick={() => goStep(0)} data-testid="button-back-upload"><ArrowLeft className="h-5 w-5" />{t.back}</button>
              <button className={btnPrimary} onClick={() => { if (!text.trim()) { setTextError(true); return; } goStep(2); }} data-testid="button-protect">
                <ShieldCheck className="h-6 w-6" />{t.toProtect}
              </button>
            </div>
          </section>
        )}

        {step === 2 && protection && (
          <section key="s2" className={`${card} rise p-5 md:p-8`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-3xl font-semibold tracking-tight">{t.protectTitle}</h2>
              <span className="rounded-full bg-secondary px-4 py-2 text-lg font-bold text-foreground" data-testid="text-hidden-count">
                {t.hiddenCount(protection.count)}
              </span>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div>
                <div className="mb-2 text-base font-semibold text-muted-foreground">{t.original}</div>
                <pre className="max-h-[26rem] overflow-auto whitespace-pre-wrap break-words rounded-2xl border-2 border-border bg-background p-4 font-mono text-[0.9rem] leading-relaxed" data-testid="text-original">
                  {highlightOriginal(text, protection.spans)}
                </pre>
              </div>
              <div>
                <div className="mb-2 text-base font-semibold text-primary">{t.masked}</div>
                <pre className="max-h-[26rem] overflow-auto whitespace-pre-wrap break-words rounded-2xl border-2 border-primary/40 bg-secondary p-4 font-mono text-[0.9rem] leading-relaxed" data-testid="text-masked">
                  {highlightMasked(protection.maskedText)}
                </pre>
              </div>
            </div>
            <div className="mt-4 flex gap-3 rounded-2xl bg-secondary p-4 text-lg font-semibold text-secondary-foreground">
              <Lock className="mt-1 h-5 w-5 shrink-0" />{t.onlyMasked}
            </div>
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button className={btnGhost} onClick={() => goStep(1)} data-testid="button-back-read"><ArrowLeft className="h-5 w-5" />{t.back}</button>
              <button className={btnPrimary} disabled={refState === 'loading'} onClick={() => { goStep(3); explainNow(); }} data-testid="button-explain">
                {t.toExplain}<ArrowRight className="h-6 w-6" />
              </button>
            </div>
          </section>
        )}

        {step === 3 && protection && (
          <section key="s3" className="rise space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-4xl font-semibold tracking-tight">{t.explainTitle}</h2>
              <div className="flex gap-2">
                {result && voice.available && (
                  <button className={btnSecondary + ' min-h-12'} onClick={() => (voice.speaking ? voice.stop() : voice.speak(listenText))} data-testid="button-listen">
                    {voice.speaking ? <Square className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}{voice.speaking ? t.stop : t.listen}
                  </button>
                )}
                <button className={btnGhost + ' border-2 border-border'} onClick={startOver} data-testid="button-start-over"><RotateCcw className="h-5 w-5" />{t.startOver}</button>
              </div>
            </div>

            <p className="rounded-2xl border-2 border-accent/30 bg-secondary p-4 text-lg font-semibold text-secondary-foreground" data-testid="text-disclaimer">
              <Info className="mr-2 inline h-5 w-5 align-[-3px]" />{t.disclaimer}
            </p>

            {result?.mode === 'demo' && !pending && (
              <p className="flex gap-3 rounded-2xl border-2 border-dashed border-[#8F4300] bg-[#FDE9D4] p-4 text-lg font-semibold text-[#5A2A00]" data-testid="notice-demo-mode">
                <FlaskConical className="mt-1 h-5 w-5 shrink-0" />{t.demoMode}
              </p>
            )}

            {pending && (
              <div className={`${card} p-5`} aria-live="polite" data-testid="status-explaining">
                <p className="text-lg font-semibold text-primary">{t.explaining}</p>
                <div className="mt-4 space-y-3">
                  {[92, 80, 66, 85].map((w, i) => (
                    <div key={i} className="h-4 animate-pulse rounded-full bg-muted" style={{ width: `${w}%` }} />
                  ))}
                </div>
              </div>
            )}

            {explainError && !pending && (
              <div role="alert" className={`${card} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`} data-testid="text-explain-error">
                <p className="flex gap-3 text-lg font-semibold text-[#7A4E00]"><AlertTriangle className="h-6 w-6 shrink-0" />{t.errors[explainError]}</p>
                {explainError !== 'notConfigured' && explainError !== 'aiPaused' && (
                  <button className={btnPrimary} onClick={() => explainNow()} data-testid="button-retry"><RefreshCw className="h-5 w-5" />{t.retry}</button>
                )}
              </div>
            )}

            {result && !pending && (
              <>
                <ResultLead result={result} t={t} onDoctorSummary={onDoctorSummary} />

                {result.findings.length > 0 && (
                  <div className={`${card} p-5 md:p-6`}>
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.findings}</h3>
                    <ul className="divide-y divide-border">
                      {result.findings.map((f, i) => (
                        <li key={i} className="py-3" data-testid={`row-finding-${i}`}>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-lg font-bold">{f.test}</span>
                            <StatusPill status={f.status} label={t.status[f.status]} />
                          </div>
                          <div className="mt-1 text-base text-muted-foreground">
                            {t.value}: <b className="font-mono text-foreground">{f.value}</b> · {t.range}: <span className="font-mono">{f.range}</span>
                          </div>
                          <p className="mt-1 text-lg">{f.meaning}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.medicine_notes.length > 0 && (
                  <div className={`${card} p-5 md:p-6`}>
                    <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Pill className="h-5 w-5" />{t.medicines}</h3>
                    <ul className="space-y-3">
                      {result.medicine_notes.map((m, i) => (
                        <li key={i} className="rounded-xl bg-background p-3" data-testid={`row-medicine-${i}`}>
                          <div className="text-lg font-bold capitalize">{m.name}</div><p className="text-lg">{m.note}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            <SafetySection t={t} lang={lang} refState={refState} refIsEmpty={refIsEmpty} medicines={medicines} interactions={interactions} explanations={pending ? [] : result?.interaction_explanations ?? []} />

            {result && !pending && (
              <div className={`${card} p-5 md:p-6`}>
                <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><HelpCircle className="h-5 w-5" />{t.questions}</h3>
                <ol className="space-y-2">
                  {result.questions_for_doctor.map((q, i) => (
                    <li key={i} className="flex gap-3 text-lg" data-testid={`text-question-${i}`}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent font-bold text-accent-foreground">{i + 1}</span>{q}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        )}

        <section className="mt-16 border-t border-border pt-8" data-testid="section-privacy">
          <h2 className="text-2xl font-bold">{t.promiseTitle}</h2>
          <details className="group mt-3">
            <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-lg font-semibold underline underline-offset-4">{t.privacyTitle}</summary>
            <ul className="mt-4 grid gap-3 md:grid-cols-2">
              {t.privacy.map((p, i) => (
                <li key={i} className="flex gap-3 text-base leading-snug text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />{p}
                </li>
              ))}
            </ul>
          </details>
        </section>
      </main>

      {result && <DoctorSummaryPrint result={result} t={t} lang={lang} medicines={medicines} interactions={interactions} />}
      <footer className="px-4 py-8 text-center print:hidden">
        <p className="text-lg font-bold" data-testid="text-footer">{t.footer}</p>
        <p className="mt-1 text-base text-muted-foreground">{t.disclaimer}</p>
      </footer>
    </div>
  );
}

function StatusPill({ status, label }: { status: 'low' | 'normal' | 'high'; label: string }) {
  const c = { low: ['#B45309', '#92400E'], normal: ['#15803D', '#166534'], high: ['#B91C1C', '#991B1B'] }[status];
  return (
    <span className="inline-flex items-center gap-2 text-base font-bold" style={{ color: c[1] }}>
      <span className="h-3 w-3 rounded-full" style={{ background: c[0] }} aria-hidden="true" />{label}
    </span>
  );
}

function UrgencyCard({ level, title, label, reason }: { level: 'green' | 'yellow' | 'red'; title: string; label: string; reason: string }) {
  // Colour only says how urgent it is: green calm, amber soon, red quick.
  const bar = { green: '#15803D', yellow: '#B45309', red: '#B91C1C' }[level];
  return (
    <div className="rounded-2xl border border-border border-l-[6px] p-6 md:p-8" style={{ borderLeftColor: bar }} data-testid="card-urgency">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Stethoscope className="h-4 w-4" />{title}</h3>
      <p className="mt-2 font-display text-3xl font-bold leading-tight md:text-4xl">{label}</p>
      <p className="mt-2 text-lg leading-relaxed">{reason}</p>
    </div>
  );
}

type Dict = (typeof dictionaries)['en'];

function SafetySection({ t, lang, refState, refIsEmpty, medicines, interactions, explanations }: {
  lang: Lang;
  t: Dict; refState: 'loading' | 'ok' | 'failed'; refIsEmpty: boolean; medicines: Medicine[];
  interactions: LocalInteraction[]; explanations: ExplainResponse['interaction_explanations'];
}) {
  return (
    <div className={`${card} p-5 md:p-6`} data-testid="section-safety">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><ShieldCheck className="h-5 w-5" />{t.safety}</h3>
      <p className="mb-4 text-base text-muted-foreground" data-testid="notice-starter-reference">{t.starterNote}</p>
      {refState === 'loading' && <p className="text-lg text-muted-foreground">{t.refLoading}</p>}
      {refState === 'failed' && <p role="alert" className="text-lg font-semibold text-[#7A4E00]">{t.refFailed}</p>}
      {refState === 'ok' && refIsEmpty && (
        <div className="rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-4 text-[#7A4E00]" data-testid="notice-limited-reference">
          <p className="flex items-center gap-2 text-lg font-bold"><Info className="h-5 w-5" />{t.limitedRef}</p>
          <p className="mt-1 text-lg">{t.limitedRefBody}</p>
        </div>
      )}
      {refState === 'ok' && refIsEmpty && (
        <p className="mt-3 rounded-2xl bg-background p-4 text-lg font-semibold" data-testid="text-no-interaction">{t.noInteraction}</p>
      )}
      {refState === 'ok' && !refIsEmpty && (
        <div className="space-y-3">
          {medicines.length > 0 && (
            <div>
              <div className="mb-2 text-base font-semibold text-muted-foreground">{t.medicineFound}</div>
              <div className="flex flex-wrap gap-2">
                {medicines.map((m, i) => (
                  <span key={i} className="rounded-full bg-secondary px-3 py-1.5 text-base font-semibold capitalize text-secondary-foreground" data-testid={`text-detected-${i}`}>
                    {m.name}{m.generic && m.generic.toLowerCase() !== m.name.toLowerCase() ? ` (${m.generic})` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
          {interactions.length === 0 ? (
            <p className="rounded-2xl bg-background p-4 text-lg font-semibold" data-testid="text-no-interaction">{t.noInteraction}</p>
          ) : interactions.map((it) => {
            const major = it.severity === 'major';
            const fixedText = warningText(it, lang);
            const ex = explanations.find((e) => e.id === it.id);
            return (
              <article key={it.id} data-testid={`card-interaction-${it.severity}`}
                className={`rounded-2xl border-2 border-l-8 p-4 ${major ? 'border-[#9B1C14] bg-[#FBE0DE] text-[#5E110C]' : 'border-[#8F4300] bg-[#FDE9D4] text-[#5A2A00]'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="h-6 w-6" />
                  <span className={`rounded-full px-3 py-0.5 text-base font-bold text-[#FFFCF5] ${major ? 'bg-[#9B1C14]' : 'bg-[#8F4300]'}`}>{major ? t.major : t.moderate}</span>
                  <span className="text-lg font-bold capitalize">{it.medicines.join(' + ')}</span>
                </div>
                <p className="mt-2 text-lg" data-testid="warning-risk"><b>{t.risk}:</b> {fixedText.risk}</p>
                <p className="mt-1 text-lg" data-testid="warning-advice"><b>{t.advice}:</b> {fixedText.advice}</p>
                {lang !== 'en' && ex && (ex.explanation || ex.advice) && (
                  <div className="mt-3 rounded-xl bg-card/70 p-3 text-lg text-foreground">
                    <div className="text-sm font-bold uppercase tracking-wide opacity-70">{t.inYourLanguage}</div>
                    {ex.explanation && <p>{ex.explanation}</p>}
                    {ex.advice && <p className="mt-1">{ex.advice}</p>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The A/B experiment: the same two cards in a different order. Only the order
// differs, so any change in taps on "Summary for my doctor" is caused by it.
function ResultLead({ result, t, onDoctorSummary }: { result: ExplainResponse; t: Dict; onDoctorSummary: () => void }) {
  // Records one exposure when this renders, i.e. when the visitor really sees the result.
  const flag = useExperiment(FLAG.layout);
  const urgencyFirst = flag?.value === LAYOUT.urgencyFirst;
  const summary = (
    <div key="summary" className={`${card} p-5 md:p-6`}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.summary}</h3>
      <p className="mt-2 text-xl leading-relaxed" data-testid="text-summary">{result.summary}</p>
    </div>
  );
  const urgency = (
    <UrgencyCard key="urgency" level={result.urgency.level} title={t.urgency} label={t.urgencyLevel[result.urgency.level]} reason={result.urgency.reason} />
  );
  return (
    <div className="space-y-4" data-testid="result-lead" data-variant={urgencyFirst ? LAYOUT.urgencyFirst : LAYOUT.summaryFirst}>
      {urgencyFirst ? [urgency, summary] : [summary, urgency]}
      <button className={`${btnPrimary} w-full`} onClick={onDoctorSummary} data-testid="button-doctor-summary">
        <FileText className="h-6 w-6" />{t.summaryForDoctor}
      </button>
    </div>
  );
}

// A one-page print version, shown only when printing or saving as PDF.
// It holds the explanation and local warnings, never the original personal details.
function DoctorSummaryPrint({ result, t, lang, medicines, interactions }: {
  result: ExplainResponse; t: Dict; lang: Lang; medicines: Medicine[]; interactions: LocalInteraction[];
}) {
  const date = new Date().toLocaleDateString(speechLang[lang]);
  const h2 = 'mt-5 text-lg font-bold';
  return (
    <section className="hidden p-6 text-black print:block" data-testid="print-doctor-summary">
      <h1 className="font-display text-4xl font-semibold tracking-tight">{t.doctorSummaryTitle}</h1>
      <p className="mt-1 text-base">{APP_NAME} · {date}</p>
      <p className="mt-1 text-sm">{t.doctorSummaryNote}</p>
      <h2 className={h2}>{t.summary}</h2>
      <p>{result.summary}</p>
      <h2 className={h2}>{t.urgency}</h2>
      <p><b>{t.urgencyLevel[result.urgency.level]}.</b> {result.urgency.reason}</p>
      {result.findings.length > 0 && (
        <>
          <h2 className={h2}>{t.findings}</h2>
          <table className="mt-1 w-full border-collapse text-sm">
            <tbody>
              {result.findings.map((f, i) => (
                <tr key={i} className="border-b border-gray-400">
                  <td className="py-1 pr-2 font-semibold">{f.test}</td>
                  <td className="py-1 pr-2">{f.value}</td>
                  <td className="py-1 pr-2">{f.range}</td>
                  <td className="py-1">{t.status[f.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {medicines.length > 0 && (
        <>
          <h2 className={h2}>{t.medicines}</h2>
          <ul className="list-disc pl-5">
            {medicines.map((m, i) => <li key={i} className="capitalize">{m.name}{m.generic && m.generic.toLowerCase() !== m.name.toLowerCase() ? ` (${m.generic})` : ''}</li>)}
          </ul>
        </>
      )}
      {interactions.length > 0 && (
        <>
          <h2 className={h2}>{t.safety}</h2>
          <ul className="list-disc pl-5">
            {interactions.map((it) => (
              <li key={it.id}><b className="capitalize">{it.medicines.join(' + ')}</b> ({it.severity === 'major' ? t.major : t.moderate}): {warningText(it, lang).risk}</li>
            ))}
          </ul>
        </>
      )}
      <h2 className={h2}>{t.questions}</h2>
      <ol className="list-decimal pl-5">{result.questions_for_doctor.map((q, i) => <li key={i}>{q}</li>)}</ol>
      <p className="mt-6 text-sm">{t.disclaimer}</p>
    </section>
  );
}
