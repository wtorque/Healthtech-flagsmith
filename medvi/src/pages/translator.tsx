import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, FileText, Info, Phone, RotateCcw, Send, ShieldCheck, Trash2, Volume2 } from 'lucide-react';
import { useFlags, useFlagsmith } from '@flagsmith/flagsmith/react';
import { detectRedFlag, HELPLINE, type RedFlag } from '../../shared/safety';
import { LANGS, type Lang } from '../../shared/schema';
import { MAX_TRANSLATE_CHARS } from '../../shared/translate';
import { dictionaries, speechLang, type ErrorKey } from '@/lib/i18n';
import { protectText } from '@/lib/privacy';
import { ApiError, translateText } from '@/lib/api';
import { FLAG, EVENT } from '@/lib/flags';
import { APP_NAME } from '@/lib/brand';

const card = 'rounded-3xl border border-border bg-card shadow-[0_24px_60px_-36px_rgba(37,88,216,.45)]';
const btnPrimary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-primary px-7 text-lg font-semibold text-primary-foreground transition-transform active:scale-[.98] hover:brightness-110 disabled:opacity-50';
const btnSecondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-input bg-card px-4 text-base font-semibold text-foreground hover:bg-muted disabled:opacity-50';
const btnCall = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#9B1C14] px-6 text-lg font-bold text-white hover:brightness-110';
const kicker = 'text-xs font-bold uppercase tracking-wider text-primary';

type Who = 'patient' | 'doctor';
interface Item {
  id: number; who: Who; from: Lang; to: Lang; original: string; translation: string;
  numbersOk: boolean; demo: boolean; at: number;
  back?: { state: 'busy' } | { state: 'done'; text: string; numbersOk: boolean } | { state: 'error'; key: ErrorKey };
}

/** The conversation is deleted from this phone this long after the last activity. */
export const WIPE_AFTER_MS = 15 * 60 * 1000;
const WARN_BEFORE_MS = 60 * 1000;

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

function speak(text: string, lang: Lang) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = speechLang[lang];
    synth.speak(u);
  } catch { /* no speech on this device */ }
}

export default function TranslatorPage() {
  const [ui, setUi] = useState<Lang>('en');
  const t = dictionaries[ui];
  const c = t.tr;
  const flagsmith = useFlagsmith();
  const flags = useFlags([FLAG.interpreter, FLAG.aiPaused]);
  const available = flags[FLAG.interpreter]?.enabled === true;
  // Only an explicit ON pauses the AI.
  const aiPaused = flags[FLAG.aiPaused]?.enabled === true;

  const [patientLang, setPatientLang] = useState<Lang>('hi');
  const [doctorLang, setDoctorLang] = useState<Lang>('en');
  const [who, setWho] = useState<Who>('patient');
  const [draft, setDraft] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [redFlag, setRedFlag] = useState<RedFlag | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [lastActivity, setLastActivity] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const nextId = useRef(1);
  const started = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const wipe = () => {
    abortRef.current?.abort();
    setItems([]); setDraft(''); setError(null); setRedFlag(null); setBusy(false); setDeleted(true);
    started.current = false;
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  };

  // Auto-delete after a period of inactivity. Only counts while there is something to delete.
  useEffect(() => {
    if (items.length === 0) return;
    const timer = setInterval(() => {
      const t0 = Date.now();
      setNow(t0);
      if (t0 - lastActivity >= WIPE_AFTER_MS) wipe();
    }, 1000);
    return () => clearInterval(timer);
  }, [items.length, lastActivity]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [items.length, busy]);

  const touch = () => { const t0 = Date.now(); setLastActivity(t0); setNow(t0); };
  const secondsLeft = Math.max(0, Math.ceil((lastActivity + WIPE_AFTER_MS - now) / 1000));
  const warning = items.length > 0 && secondsLeft * 1000 <= WARN_BEFORE_MS;

  const from = who === 'patient' ? patientLang : doctorLang;
  const to = who === 'patient' ? doctorLang : patientLang;
  const sameLang = patientLang === doctorLang;
  const label = (w: Who) => (w === 'patient' ? c.patientSide : c.doctorSide);

  const send = async () => {
    const text = draft.trim();
    if (!text || busy || sameLang) return;
    setError(null);
    if (aiPaused) { setError('aiPaused'); return; }
    // Emergency wording is only ever answered with help: the message is still translated.
    const flag = detectRedFlag(text);
    if (flag) setRedFlag(flag);
    const original = protectText(text).maskedText;
    abortRef.current?.abort();
    const ctrl = new AbortController(); abortRef.current = ctrl;
    setBusy(true);
    try {
      const res = await translateText({ from, to, text: original }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!started.current) { started.current = true; flagsmith.trackEvent(EVENT.interpreterStarted); }
      setItems((cur) => [...cur, { id: nextId.current++, who, from, to, original, translation: res.translation, numbersOk: res.numbersOk, demo: res.mode === 'demo', at: Date.now() }]);
      setDraft(''); setDeleted(false); touch();
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(errorKeyFor(e)); // the draft stays, so they can try again
    } finally { if (!ctrl.signal.aborted) setBusy(false); }
  };

  const check = async (item: Item) => {
    if (aiPaused) { setError('aiPaused'); return; }
    const setBack = (back: Item['back']) => setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, back } : x)));
    setBack({ state: 'busy' });
    try {
      const res = await translateText({ from: item.to, to: item.from, text: item.translation }, new AbortController().signal);
      setBack({ state: 'done', text: res.translation, numbersOk: res.numbersOk });
      touch();
    } catch (e) { setBack({ state: 'error', key: errorKeyFor(e) }); }
  };

  const header = (
    <header className="sticky top-0 z-20 bg-background/80 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8">
        <a href="#" className="flex items-center gap-2.5" data-testid="link-home">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_20px_-8px_rgba(37,88,216,.7)]"><ShieldCheck className="h-6 w-6" /></span>
            <div className="font-display text-[1.5rem] font-bold leading-none">{APP_NAME}</div>
        </a>
        <div role="radiogroup" aria-label={t.languageLabel} className="flex gap-0.5 rounded-full bg-muted p-1">
          {LANGS.map((l) => (
            <button key={l} role="radio" aria-checked={ui === l} onClick={() => setUi(l)} data-testid={`button-lang-${l}`}
              className={`min-h-11 rounded-full px-4 text-base font-semibold ${ui === l ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-card'}`}>
              {dictionaries[l].langName}
            </button>
          ))}
        </div>
      </div>
      <a href={`tel:${HELPLINE.emergency}`} className="block bg-[#9B1C14] py-2 text-center text-base font-bold text-white" data-testid="strip-emergency">
        <Phone className="mr-2 inline h-4 w-4" />{t.chat.emergencyStrip}
      </a>
    </header>
  );

  if (!available) {
    return (
      <div className="relative z-10 min-h-[100dvh]">
        {header}
        <main className="mx-auto max-w-3xl space-y-4 px-4 pb-16 pt-4 md:px-8">
          <a href="#" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary"><ArrowLeft className="h-5 w-5" />{c.home}</a>
          <p className={`${card} p-5 text-lg font-semibold`} data-testid="translator-unavailable">{c.unavailable}</p>
        </main>
      </div>
    );
  }

  const langPicker = (id: string, text: string, value: Lang, set: (l: Lang) => void) => (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-muted-foreground">{text}</label>
      <select id={id} data-testid={id} value={value} onChange={(e) => { set(e.target.value as Lang); touch(); }}
        className="mt-1 min-h-12 w-full rounded-2xl border-2 border-input bg-background px-3 text-lg font-semibold">
        {LANGS.map((l) => <option key={l} value={l}>{dictionaries[l].langName}</option>)}
      </select>
    </div>
  );
  const time = (at: number) => new Date(at).toLocaleTimeString(speechLang[ui], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="relative z-10 min-h-[100dvh]">
      {header}
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-48 pt-4 md:px-8 print:hidden">
        <a href="#" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary"><ArrowLeft className="h-5 w-5" />{c.home}</a>
        <h1 className="font-display text-[2.2rem] font-extrabold leading-tight md:text-5xl">{c.title}</h1>

        <div className={`${card} space-y-2 p-4`}>
          <p className="text-lg">{c.intro}</p>
          <p className="flex gap-2 text-base font-semibold"><Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{c.consent}</p>
          <p className="text-sm text-muted-foreground" data-testid="wipe-note">{c.wipeNote(WIPE_AFTER_MS / 60000)}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {langPicker('lang-patient', c.patientLang, patientLang, setPatientLang)}
          {langPicker('lang-doctor', c.doctorLang, doctorLang, setDoctorLang)}
        </div>
        {sameLang && <p role="alert" className="font-semibold text-[#A3361B]" data-testid="same-lang">{c.sameLang}</p>}

        {redFlag && (
          <div role="alert" className="space-y-3 rounded-3xl border-2 border-[#9B1C14] bg-[#FBE0DE] p-4 text-[#5E110C]" data-testid="redflag-banner" data-kind={redFlag.kind}>
            <p className="text-lg font-bold">{redFlag.kind === 'mental' ? t.chat.mentalTitle : t.chat.emergencyTitle}</p>
            <p>{redFlag.kind === 'mental' ? t.chat.mentalText : t.chat.emergencyText}</p>
            <div className="flex flex-wrap gap-2">
              {redFlag.kind === 'mental' && <a href={`tel:${HELPLINE.mental}`} className={btnCall}><Phone className="h-5 w-5" />{t.chat.mentalCall}</a>}
              <a href={`tel:${HELPLINE.emergency}`} className={btnCall} data-testid="call-emergency"><Phone className="h-5 w-5" />{t.chat.call(HELPLINE.emergency)}</a>
              {redFlag.kind === 'emergency' && <a href={`tel:${HELPLINE.ambulance}`} className={btnCall}><Phone className="h-5 w-5" />{t.chat.call(HELPLINE.ambulance)}</a>}
            </div>
            <button className={btnSecondary} onClick={() => setRedFlag(null)} data-testid="redflag-dismiss">{t.chat.notMe}</button>
          </div>
        )}

        <section className="space-y-3" data-testid="conversation">
          {items.length === 0 && <p className="py-4 text-center text-lg text-muted-foreground" data-testid="empty">{deleted ? c.deleted : c.empty}</p>}
          {items.map((it) => (
            <article key={it.id} className={`${card} space-y-3 p-4 ${it.who === 'patient' ? '' : 'border-border bg-secondary'}`} data-testid="item" data-who={it.who}>
              <div className="flex items-center justify-between gap-2">
                <span className={kicker}>{label(it.who)} · {dictionaries[it.from].langName}</span>
                <span className="text-sm text-muted-foreground">{time(it.at)}</span>
              </div>
              <div>
                <div className="text-sm font-semibold text-muted-foreground">{c.original}</div>
                <p className="text-lg" data-testid="item-original">{it.original}</p>
              </div>
              <div className="rounded-2xl bg-secondary p-3">
                <div className="text-sm font-semibold text-muted-foreground">{c.translated} · {dictionaries[it.to].langName}</div>
                <p className="text-xl font-semibold" data-testid="item-translation">{it.translation}</p>
              </div>
              {it.demo && <p className="text-sm font-semibold text-[#7A4E00]" data-testid="item-demo">{c.demoBadge}</p>}
              {!it.numbersOk && (
                <p role="alert" className="flex gap-2 rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-3 font-semibold text-[#7A4E00]" data-testid="numbers-warning">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />{c.numbersWarn}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={btnSecondary} onClick={() => speak(it.translation, it.to)} data-testid="item-listen"><Volume2 className="h-5 w-5" />{c.listen}</button>
                <button className={btnSecondary} disabled={it.back?.state === 'busy'} onClick={() => check(it)} data-testid="item-check">
                  <RotateCcw className="h-5 w-5" />{it.back?.state === 'busy' ? c.checking : c.check}
                </button>
              </div>
              {it.back?.state === 'done' && (
                <div className="rounded-2xl border border-border bg-background p-3" data-testid="item-back">
                  <div className="text-sm font-semibold text-muted-foreground">{c.backTitle} · {dictionaries[it.from].langName}</div>
                  <p className="text-lg">{it.back.text}</p>
                  {!it.back.numbersOk && <p role="alert" className="mt-1 font-semibold text-[#7A4E00]">{c.numbersWarn}</p>}
                  <p className="mt-1 text-sm text-muted-foreground">{c.backNote}</p>
                </div>
              )}
              {it.back?.state === 'error' && <p role="alert" className="font-semibold text-[#A3361B]">{t.errors[it.back.key]}</p>}
            </article>
          ))}
          {busy && <p className="text-lg text-muted-foreground" role="status" data-testid="translating">{c.translating}</p>}
          {error && (
            <div role="alert" className="flex gap-3 rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-4 text-lg text-[#7A4E00]" data-testid="translator-error">
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />{t.errors[error]}
            </div>
          )}
          <div ref={endRef} />
        </section>

        {items.length > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row">
            <button className={btnPrimary} onClick={() => window.print()} data-testid="button-save-pdf"><FileText className="h-6 w-6" />{c.save}</button>
            <button className={`${btnSecondary} min-h-14`} onClick={wipe} data-testid="button-delete-now"><Trash2 className="h-5 w-5" />{c.deleteNow}</button>
          </div>
        )}
      </main>

      {warning && (
        <div role="alert" className="fixed inset-x-0 bottom-28 z-40 mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[#C2561A] bg-[#FDE8D8] px-4 py-3 text-[#6B2A08] shadow-lg print:hidden" data-testid="wipe-warning">
          <span className="text-lg font-bold">{c.wipeWarn(secondsLeft)}</span>
          <span className="flex gap-2">
            <button className={btnSecondary} onClick={() => window.print()}>{c.save}</button>
            <button className={btnSecondary} onClick={touch} data-testid="button-keep">{c.keep}</button>
          </span>
        </div>
      )}

      <form className="fixed inset-x-0 bottom-0 z-30 space-y-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur print:hidden"
        onSubmit={(e) => { e.preventDefault(); void send(); }} data-testid="translator-form">
        <div className="mx-auto max-w-3xl space-y-2">
          <div role="radiogroup" aria-label={c.whoSays} className="grid grid-cols-2 gap-2">
            {(['patient', 'doctor'] as Who[]).map((w) => (
              <button type="button" key={w} role="radio" aria-checked={who === w} onClick={() => setWho(w)} data-testid={`who-${w}`}
                className={`min-h-12 rounded-2xl border-2 px-3 text-base font-bold ${who === w ? 'border-primary bg-secondary' : 'border-border bg-background hover:bg-muted'}`}>
                {label(w)} · {dictionaries[w === 'patient' ? patientLang : doctorLang].langName}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-full border border-border bg-card p-1.5 pl-5 shadow-[0_14px_30px_-16px_rgba(37,88,216,.5)]">
            <label htmlFor="translator-input" className="sr-only">{c.whoSays}</label>
            <input id="translator-input" data-testid="translator-input" value={draft} maxLength={MAX_TRANSLATE_CHARS} autoComplete="off"
              placeholder={c.placeholder} onChange={(e) => setDraft(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg outline-none" />
            <button type="submit" disabled={!draft.trim() || busy || sameLang} aria-label={c.send} data-testid="translator-send"
              className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"><Send className="h-5 w-5" /></button>
          </div>
        </div>
      </form>

      {items.length > 0 && (
        <section className="hidden p-6 text-black print:block" data-testid="print-conversation">
          <h1 className="text-2xl font-bold">{c.pdfTitle}</h1>
          <p className="mt-1 text-sm">{c.pdfNote}</p>
          <table className="mt-4 w-full border-collapse text-left text-base">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="w-20 py-1 pr-2">{c.pdfTime}</th><th className="w-24 py-1 pr-2" />
                <th className="py-1 pr-2">{c.original}</th><th className="py-1">{c.translated}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-b border-gray-400 align-top">
                  <td className="py-2 pr-2">{time(it.at)}</td>
                  <td className="py-2 pr-2 font-bold">{label(it.who)}<br /><span className="font-normal">{dictionaries[it.from].langName}</span></td>
                  <td className="py-2 pr-2">{it.original}</td>
                  <td className="py-2 font-semibold">{it.translation}{!it.numbersOk ? ` (${c.numbersWarn})` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-6 text-sm">{t.disclaimer}</p>
        </section>
      )}
    </div>
  );
}
