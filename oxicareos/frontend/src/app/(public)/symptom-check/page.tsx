"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mic, Phone, RotateCcw, Send, Square, Stethoscope } from "lucide-react";
import { Banner, Button, Card, StatusPill } from "@/ui";
import type { Tone } from "@/ui";
import { ApiError, symptomApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { detectRedFlag, HELPLINE, type Condition, type ProfileAge, type RedFlag } from "@/lib/symptom/safety";
import { protectText } from "@/lib/symptom/privacy";
import { LANG_LABEL, STRINGS, type Lang } from "@/lib/symptom/strings";
import { buildReason, clearHandoff, saveHandoff, type DoctorType, type Urgency } from "@/lib/symptom/handoff";
import { useWhisper } from "@/lib/voice/use-whisper";

// Public symptom check (docs/symptom-chat.md). Nothing is stored. Red flags are checked here
// before sending and again on the server; urgency and the medicine note are decided by code.

interface Msg { role: "user" | "bot"; text: string; options?: string[] }
interface Guidance {
  kind: "guidance";
  fallback: boolean;
  urgency: Urgency;
  doctor: DoctorType;
  message: string;
  possible_causes: string[];
  watch_for: string[];
  ask_doctor: string[];
  medicine: "paracetamol" | "ors" | null;
}
type ChatResult = { kind: "redflag"; redFlag: RedFlag } | { kind: "question"; message: string; options: string[] } | Guidance;
interface Status { enabled: boolean; voice: boolean; signup: boolean; ai: boolean }

const AGES: Exclude<ProfileAge, "unknown">[] = ["infant", "child", "adult", "senior"];
const CONDITIONS: Condition[] = ["bloodThinner", "kidneyLiver", "ulcer", "allergyPainMeds", "diabetes", "heartBP", "other"];
const QUICK = ["fever", "headache", "body_pain", "cough_cold", "loose_motion", "vomiting", "stomach"] as const;
const URGENCY_TONE: Record<Urgency, Tone> = { emergency: "critical", doctor_now: "critical", doctor_soon: "warn", home_watch: "ok" };
const MAX_MESSAGES = 14;

function Chip({ selected, onClick, children }: { selected?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-h-[40px] rounded-full border px-4 text-callout transition-colors ${
        selected ? "border-accent bg-accent-tint text-accent-fg" : "border-sep bg-surface text-fg hover:bg-surface-2"
      }`}
    >
      {children}
    </button>
  );
}

function EmergencyCard({ flag, t, onNotMe }: { flag: RedFlag; t: (typeof STRINGS)[Lang]; onNotMe: () => void }) {
  const mental = flag.kind === "mental";
  return (
    <div role="alert" className="rounded-lg border-2 border-critical bg-critical-tint p-5">
      <h2 className="text-title-2 font-bold text-critical">{mental ? t.mentalTitle : t.emergencyTitle}</h2>
      <p className="mt-2 text-body text-fg">{mental ? t.mentalText : t.emergencyText}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        {mental ? (
          <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md bg-critical-fill px-6 text-headline font-semibold text-on-critical" href={`tel:${HELPLINE.mental}`}>
            <Phone size={18} aria-hidden /> {t.mentalCall}
          </a>
        ) : (
          <>
            <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md bg-critical-fill px-6 text-headline font-semibold text-on-critical" href={`tel:${HELPLINE.emergency}`}>
              <Phone size={18} aria-hidden /> {t.call(HELPLINE.emergency)}
            </a>
            <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md border border-critical px-6 text-headline font-semibold text-critical" href={`tel:${HELPLINE.ambulance}`}>
              <Phone size={18} aria-hidden /> {t.call(HELPLINE.ambulance)}
            </a>
          </>
        )}
      </div>
      <button type="button" onClick={onNotMe} className="mt-4 text-footnote text-fg-2 underline">
        {t.notMe}
      </button>
    </div>
  );
}

export default function SymptomCheckPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const t = STRINGS[lang];
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState(false);

  // Profile (asked first, so code can apply age/pregnancy rules before any AI)
  const [step, setStep] = useState<"profile" | "chat">("profile");
  const [ageGroup, setAgeGroup] = useState<ProfileAge | null>(null);
  const [pregnant, setPregnant] = useState<boolean | null>(null);
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [noConditions, setNoConditions] = useState(false);

  // Conversation
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [redFlag, setRedFlag] = useState<RedFlag | null>(null);
  const [result, setResult] = useState<Guidance | null>(null);
  const [voiceNote, setVoiceNote] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Read the session after mount so server and client render the same markup.
  const [isPatient, setIsPatient] = useState(false);
  useEffect(() => {
    setIsPatient(getSessionUser()?.role === "PATIENT"); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
  }, []);

  useEffect(() => {
    symptomApi
      .status()
      .then((r) => setStatus(r.data as Status))
      .catch(() => setStatusError(true));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, result, redFlag, pending]);

  const onVoiceText = useCallback((text: string) => {
    setDraft((d) => (d ? `${d} ${text}` : text).slice(0, 600));
    setVoiceNote(true);
    inputRef.current?.focus();
  }, []);
  const voice = useWhisper(lang, onVoiceText);

  const profile = useMemo(
    () => ({
      ageGroup: ageGroup ?? "unknown",
      pregnant: ageGroup === "adult" ? pregnant === true : false,
      conditions,
      conditionsKnown: noConditions || conditions.length > 0,
    }),
    [ageGroup, pregnant, conditions, noConditions],
  );

  const canContinue = ageGroup !== null && (ageGroup !== "adult" || pregnant !== null);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || pending || result) return;
    setError("");
    setVoiceNote(false);
    // Mask personal details before anything leaves the browser (the server masks again).
    const masked = protectText(text).maskedText.slice(0, 600);
    const next: Msg[] = [...messages, { role: "user", text: masked }];
    setMessages(next);
    setDraft("");
    // Emergency wording: answer right here, nothing is sent.
    const local = detectRedFlag(text);
    if (local) {
      setRedFlag(local);
      return;
    }
    if (next.length > MAX_MESSAGES) {
      setError(t.failed);
      return;
    }
    setPending(true);
    try {
      const res = await symptomApi.chat({
        language: lang,
        profile,
        messages: next.map(({ role, text: m }) => ({ role, text: m })),
      });
      const data = res.data as ChatResult;
      if (data.kind === "redflag") setRedFlag(data.redFlag);
      else if (data.kind === "question") setMessages([...next, { role: "bot", text: data.message, options: data.options }]);
      else setResult(data);
    } catch (e) {
      // Let them retry without losing what they wrote.
      setMessages(messages);
      setDraft(text);
      const code = e instanceof ApiError ? e.code : undefined;
      setError(code === "BUSY" ? t.busy : code === "FEATURE_DISABLED" ? t.disabled : e instanceof ApiError && e.status === 429 ? e.message : t.failed);
    } finally {
      setPending(false);
    }
  };

  const notMe = () => {
    // Drop the messages that matched so the next request is not stopped by them again. The server
    // checks all user text joined, so a phrase can match across two messages: then drop the latest one.
    setMessages((m) => {
      const kept = m.filter((x) => x.role === "bot" || !detectRedFlag(x.text));
      if (kept.length < m.length) return kept;
      const lastUser = m.map((x) => x.role).lastIndexOf("user");
      return lastUser >= 0 ? m.slice(0, lastUser) : m;
    });
    setRedFlag(null);
  };

  const startOver = () => {
    clearHandoff(); // a shared device must not pass this summary to the next person
    setMessages([]);
    setResult(null);
    setRedFlag(null);
    setError("");
    setDraft("");
    setStep("profile");
  };

  const book = (target: "portal" | "login" | "signup") => {
    if (!result) return;
    saveHandoff({
      reason: buildReason({
        userMessages: messages.filter((m) => m.role === "user").map((m) => m.text),
        urgency: result.urgency,
        doctorLabel: STRINGS.en.doctors[result.doctor],
        askDoctor: result.ask_doctor,
      }),
      doctorType: result.doctor,
      urgency: result.urgency,
    });
    const nextPath = "/portal/appointments";
    router.push(target === "portal" ? nextPath : `/${target}?next=${encodeURIComponent(nextPath)}`);
  };

  const lastBot = [...messages].reverse().find((m) => m.role === "bot");
  const awaitingOption = Boolean(lastBot?.options && messages[messages.length - 1] === lastBot);

  if (statusError || (status && !status.enabled)) {
    return (
      <Card>
        <h1 className="text-title-2 font-bold">{t.title}</h1>
        <p className="mt-2 text-fg-2">{t.disabled}</p>
        <p className="mt-4 text-callout">
          {t.emergencyStrip}: <a className="font-semibold text-critical underline" href={`tel:${HELPLINE.emergency}`}>{HELPLINE.emergency}</a>
        </p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-title-1 font-bold">{t.title}</h1>
          <p className="mt-1 text-callout text-fg-2">{t.intro}</p>
        </div>
        <label className="flex items-center gap-2 text-footnote text-fg-2">
          {t.language}
          <select className="input !w-auto" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t.language}>
            {(Object.keys(LANG_LABEL) as Lang[]).map((l) => (
              <option key={l} value={l}>{LANG_LABEL[l]}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-md bg-critical-tint px-4 py-2 text-callout">
        <span className="font-medium text-critical">{t.emergencyStrip}</span>
        <a className="font-semibold text-critical underline" href={`tel:${HELPLINE.emergency}`}>{t.call(HELPLINE.emergency)}</a>
      </div>

      <Banner tone="info">{t.notDoctor} {t.noNames}</Banner>
      {status && !status.ai && <Banner tone="warning">{t.aiOff}</Banner>}

      {step === "profile" ? (
        <Card>
          <h2 className="text-headline font-semibold">{t.profileTitle}</h2>
          <p className="mt-1 text-footnote text-fg-3">{t.profileNote}</p>

          <fieldset className="mt-4">
            <legend className="mb-2 text-callout font-medium">{t.ageQ}</legend>
            <div className="flex flex-wrap gap-2">
              {AGES.map((a) => (
                <Chip key={a} selected={ageGroup === a} onClick={() => { setAgeGroup(a); if (a !== "adult") setPregnant(null); }}>
                  {t.age[a]}
                </Chip>
              ))}
            </div>
          </fieldset>

          {ageGroup === "adult" && (
            <fieldset className="mt-4">
              <legend className="mb-2 text-callout font-medium">{t.pregnantQ}</legend>
              <div className="flex gap-2">
                <Chip selected={pregnant === true} onClick={() => setPregnant(true)}>{t.yes}</Chip>
                <Chip selected={pregnant === false} onClick={() => setPregnant(false)}>{t.no}</Chip>
              </div>
            </fieldset>
          )}

          <fieldset className="mt-4">
            <legend className="mb-2 text-callout font-medium">{t.condQ}</legend>
            <div className="flex flex-wrap gap-2">
              {CONDITIONS.map((c) => (
                <Chip
                  key={c}
                  selected={conditions.includes(c)}
                  onClick={() => {
                    setNoConditions(false);
                    setConditions((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
                  }}
                >
                  {t.cond[c]}
                </Chip>
              ))}
              <Chip selected={noConditions} onClick={() => { setConditions([]); setNoConditions((v) => !v); }}>{t.condNone}</Chip>
            </div>
          </fieldset>

          <div className="mt-5 flex flex-wrap gap-3">
            <Button disabled={!canContinue} onClick={() => setStep("chat")}>{t.next}</Button>
            <Button variant="plain" onClick={() => { setAgeGroup("unknown"); setStep("chat"); }}>{t.start}</Button>
          </div>
        </Card>
      ) : (
        <Card className="grid gap-4">
          <div aria-live="polite" className="grid gap-3">
            {messages.length === 0 && <p className="text-body text-fg-2">{t.homeGreeting}</p>}
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-4 py-2 text-body ${
                    m.role === "user" ? "bg-accent-fill text-on-accent" : "bg-surface-2 text-fg"
                  }`}
                >
                  <span className="sr-only">{m.role === "user" ? t.you : t.guide}: </span>
                  {m.text}
                </div>
              </div>
            ))}
            {awaitingOption && lastBot?.options && !pending && (
              <div className="flex flex-wrap gap-2">
                {lastBot.options.map((o) => (
                  <Chip key={o} onClick={() => void send(o)}>{o}</Chip>
                ))}
              </div>
            )}
            {pending && <p className="text-callout text-fg-3">{t.thinking}</p>}
          </div>

          {redFlag && <EmergencyCard flag={redFlag} t={t} onNotMe={notMe} />}

          {result && !redFlag && (
            <div className="grid gap-4">
              <div className="rounded-lg border border-sep p-4">
                <StatusPill tone={URGENCY_TONE[result.urgency]}>{t.urgency[result.urgency].title}</StatusPill>
                <p className="mt-2 text-body">{t.urgency[result.urgency].text}</p>
                {result.fallback ? <p className="mt-2 text-callout text-fg-2">{t.fallback}</p> : result.message && <p className="mt-2 text-callout text-fg-2">{result.message}</p>}
              </div>
              {result.possible_causes.length > 0 && (
                <section>
                  <h3 className="text-headline font-semibold">{t.causesTitle}</h3>
                  <ul className="mt-1 list-disc pl-5 text-callout">{result.possible_causes.map((c) => <li key={c}>{c}</li>)}</ul>
                  <p className="mt-1 text-footnote text-fg-3">{t.causesNote}</p>
                </section>
              )}
              <section>
                <h3 className="text-headline font-semibold">{t.doctorTitle}</h3>
                <p className="mt-1 flex items-center gap-2 text-callout"><Stethoscope size={16} aria-hidden /> {t.doctors[result.doctor]}</p>
              </section>
              {result.watch_for.length > 0 && (
                <section>
                  <h3 className="text-headline font-semibold">{t.watchTitle}</h3>
                  <ul className="mt-1 list-disc pl-5 text-callout">{result.watch_for.map((w) => <li key={w}>{w}</li>)}</ul>
                </section>
              )}
              {result.ask_doctor.length > 0 && (
                <section>
                  <h3 className="text-headline font-semibold">{t.askTitle}</h3>
                  <ul className="mt-1 list-disc pl-5 text-callout">{result.ask_doctor.map((q) => <li key={q}>{q}</li>)}</ul>
                </section>
              )}
              {result.medicine && (
                <section className="rounded-md bg-surface-2 p-3">
                  <h3 className="text-callout font-semibold">{t.medTitle}</h3>
                  <p className="mt-1 text-footnote text-fg-2">{t.med[result.medicine]}</p>
                </section>
              )}

              <section className="rounded-lg bg-accent-tint p-4">
                <h3 className="text-headline font-semibold text-fg">{t.talkTitle}</h3>
                <p className="mt-1 text-callout text-fg-2">{isPatient ? t.talkText : t.signInToBook}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {isPatient ? (
                    <Button onClick={() => book("portal")}>{t.talkBtn}</Button>
                  ) : (
                    <>
                      <Button onClick={() => book("login")}>{t.signIn}</Button>
                      {status?.signup && <Button variant="tinted" onClick={() => book("signup")}>{t.createAccount}</Button>}
                    </>
                  )}
                </div>
              </section>
            </div>
          )}

          {error && <p role="alert" className="text-callout text-critical">{error}</p>}

          {!result && !redFlag && (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(draft);
              }}
            >
              {messages.length === 0 && (
                <div className="flex flex-wrap gap-2">
                  {QUICK.map((q) => (
                    <Chip key={q} onClick={() => void send(t.quick[q].text)}>{t.quick[q].label}</Chip>
                  ))}
                </div>
              )}
              <label htmlFor="symptom-input" className="sr-only">{t.describe}</label>
              <textarea
                id="symptom-input"
                ref={inputRef}
                className="input min-h-[80px] resize-y"
                maxLength={600}
                value={draft}
                placeholder={awaitingOption ? t.ownAnswer : t.placeholder}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                disabled={pending}
              />
              {voiceNote && <p className="text-footnote text-accent-fg">{t.voiceReview}</p>}
              {status?.voice && !voice.supported && lang === "te" && <p className="text-footnote text-fg-3">{t.voiceNotForLang}</p>}
              {status?.voice && voice.supported && (
                <p className="text-footnote text-fg-3" aria-live="polite">
                  {voice.state === "recording"
                    ? t.voiceListening
                    : voice.state === "loading"
                      ? t.voiceLoading(voice.progress)
                      : voice.state === "transcribing"
                        ? t.voiceTranscribing
                        : voice.state === "denied"
                          ? t.voiceDenied
                          : voice.state === "error"
                            ? t.voiceError
                            : t.voicePrivacy}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={pending} disabled={!draft.trim()}>
                  <Send size={16} aria-hidden /> {t.send}
                </Button>
                {status?.voice && voice.supported && (
                  voice.state === "recording" ? (
                    <Button type="button" variant="destructive" onClick={voice.stop}>
                      <Square size={16} aria-hidden /> {t.voiceStop}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="tinted"
                      onClick={() => void voice.start()}
                      disabled={pending || voice.state === "loading" || voice.state === "transcribing"}
                    >
                      <Mic size={16} aria-hidden /> {t.voiceStart}
                    </Button>
                  )
                )}
              </div>
            </form>
          )}

          {(messages.length > 0 || result) && (
            <div>
              <Button variant="plain" size="sm" onClick={startOver}>
                <RotateCcw size={14} aria-hidden /> {t.startOver}
              </Button>
            </div>
          )}
          <div ref={endRef} />
        </Card>
      )}

      {!isPatient && (
        <p className="text-center text-footnote text-fg-3">
          <Link className="text-accent-fg underline" href="/login">{t.signIn}</Link>
          {status?.signup && (
            <>
              {" · "}
              <Link className="text-accent-fg underline" href="/signup">{t.createAccount}</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
