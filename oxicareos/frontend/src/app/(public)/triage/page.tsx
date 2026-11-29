"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, MapPin, Navigation, Phone, RotateCcw, Send, ShieldCheck, Siren, Stethoscope } from "lucide-react";
import { Banner, Button, Card } from "@/ui";
import { ApiError, publicApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { detectRedFlag, HELPLINE, type Condition, type ProfileAge, type RedFlag } from "@/lib/symptom/safety";
import { protectText } from "@/lib/symptom/privacy";
import { LANG_LABEL, STRINGS, type Lang } from "@/lib/symptom/strings";
import { guestId, savePendingTriage, wipePendingTriage, type Urgency } from "@/lib/triage-storage";

// Guest symptom check (docs/blueprint/PRD.md §3 Zone 1). No account and nothing stored. Red flags
// are checked here before sending and again on the server. Tier, urgency floor and the medicine
// note are decided by code; the local model only asks questions and words the answer.

interface Msg { role: "user" | "bot"; text: string; options?: string[] }
interface Guidance {
  kind: "guidance";
  fallback: boolean;
  urgency: Urgency;
  doctor: string;
  message: string;
  possible_causes: string[];
  watch_for: string[];
  ask_doctor: string[];
  medicine: "paracetamol" | "ors" | null;
  tier: 1 | 2 | 3;
  specialtyLabel?: string;
}
type ChatResult =
  | { kind: "redflag"; redFlag: RedFlag; tier: 3 }
  | { kind: "question"; message: string; options: string[]; tier: 1 }
  | Guidance;
interface Status { enabled: boolean; aiPaused: boolean; aiAvailable: boolean; maxTurns: number }
interface RankedDoctor {
  id: string; name: string; specialization: string; consultationFee: number; rating: number; nextAvailableSlot: string | null;
  distanceKm: number; reasons: string[];
  hospital: { code: string; name: string; address: string; latitude: number; longitude: number };
}
interface Er { name: string; address: string; latitude: number; longitude: number; distanceKm: number }
type Assignment = { variant: "A" | "B"; tracked: boolean };

const AGES: Exclude<ProfileAge, "unknown">[] = ["infant", "child", "adult", "senior"];
const CONDITIONS: Condition[] = ["bloodThinner", "kidneyLiver", "ulcer", "allergyPainMeds", "diabetes", "heartBP", "other"];
const QUICK = ["fever", "headache", "body_pain", "cough_cold", "loose_motion", "stomach"] as const;
const TIER_STYLE = {
  1: { box: "border-ok bg-ok-tint", text: "text-ok", Icon: CheckCircle2 },
  2: { box: "border-warn bg-warn-tint", text: "text-warn", Icon: AlertTriangle },
  3: { box: "border-critical bg-critical-tint", text: "text-critical", Icon: Siren },
} as const;

function Chip({ selected, onClick, children }: { selected?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-h-[44px] rounded-full border px-4 text-callout transition-colors duration-150 ${
        selected ? "border-accent bg-accent-tint text-accent-fg" : "border-sep bg-surface text-fg hover:bg-surface-2"
      }`}
    >
      {children}
    </button>
  );
}

const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
const slotLabel = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "—";

export default function TriagePage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const t = STRINGS[lang];
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [isPatient, setIsPatient] = useState(false);
  // MedVi judged this urgent: say so before anything else.
  const [medviEmergency, setMedviEmergency] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setMedviEmergency(q.get("from") === "medvi" && q.get("urgency") === "tier3"); // eslint-disable-line react-hooks/set-state-in-effect -- reads the address once mounted
  }, []);

  // Intake: the chat asks one question at a time (age → pregnancy → long-term illness → symptoms).
  type IntakeStep = "age" | "pregnant" | "condAsk" | "condPick" | "done";
  type IntakeMsg = { role: "bot"; key: "askAge" | "ageInvalid" | "askPregnant" | "askConditions" | "pickConditions" | "nowDescribe" } | { role: "user"; text: string };
  const [intake, setIntake] = useState<IntakeStep>("age");
  const [intakeLog, setIntakeLog] = useState<IntakeMsg[]>([{ role: "bot", key: "askAge" }]);
  const [ageGroup, setAgeGroup] = useState<ProfileAge | null>(null);
  const [pregnant, setPregnant] = useState<boolean | null>(null);
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [noConditions, setNoConditions] = useState(false);

  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [redFlag, setRedFlag] = useState<RedFlag | null>(null);
  const [result, setResult] = useState<Guidance | null>(null);

  const [origin, setOrigin] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<"idle" | "asking" | "device" | "city">("idle");
  const [doctors, setDoctors] = useState<RankedDoctor[] | null>(null);
  const [er, setEr] = useState<Er | null>(null);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [chosen, setChosen] = useState<RankedDoctor | null>(null);
  const exposureSent = useRef(false);
  const [anonId, setAnonId] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsPatient(getSessionUser()?.role === "PATIENT"); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
    const id = guestId();
    setAnonId(id);
    publicApi.triageStatus().then((r) => setStatus(r.data as Status)).catch(() => setStatusError(true));
    publicApi
      .ctaAssignment(id)
      .then((r) => setAssignment(r.data as Assignment))
      .catch(() => setAssignment({ variant: "A", tracked: false }));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, result, redFlag, pending, doctors]);

  const profile = useMemo(
    () => ({
      ageGroup: ageGroup ?? "unknown",
      pregnant: ageGroup === "adult" ? pregnant === true : false,
      conditions,
      conditionsKnown: noConditions || conditions.length > 0,
    }),
    [ageGroup, pregnant, conditions, noConditions],
  );

  const answer = (text: string, next: IntakeStep, ask?: IntakeMsg & { role: "bot" }) => {
    setIntakeLog((l) => [...l, { role: "user", text }, ...(ask ? [ask] : [])]);
    setIntake(next);
  };
  const askConditions = { role: "bot" as const, key: "askConditions" as const };
  const pickAge = (a: ProfileAge, label: string) => {
    setAgeGroup(a);
    setPregnant(null);
    if (a === "adult") answer(label, "pregnant", { role: "bot", key: "askPregnant" });
    else answer(label, "condAsk", askConditions);
  };
  const typedAge = (raw: string) => {
    setDraft("");
    // Emergency wording is caught at every step, even while we are only asking the age.
    const flag = detectRedFlag(raw);
    if (flag) {
      setIntakeLog((l) => [...l, { role: "user", text: protectText(raw).maskedText.slice(0, 200) }]);
      setRedFlag(flag);
      return;
    }
    const digits = raw.match(/\d+(?:\.\d+)?/)?.[0];
    const n = digits === undefined ? NaN : Number(digits);
    if (!Number.isFinite(n) || n < 0 || n > 120) {
      setIntakeLog((l) => [...l, { role: "user", text: raw.trim().slice(0, 40) }, { role: "bot", key: "ageInvalid" }]);
      return;
    }
    const group: ProfileAge = n < 1 ? "infant" : n < 18 ? "child" : n < 65 ? "adult" : "senior";
    pickAge(group, t.years(Math.floor(n)));
  };
  const finishConditions = (label: string, list: Condition[], none: boolean) => {
    setConditions(list);
    setNoConditions(none);
    answer(label, "done", { role: "bot", key: "nowDescribe" });
  };
  const tier: 1 | 2 | 3 | null = redFlag ? 3 : result ? result.tier : null;

  // Location for ranking: ask the browser once; fall back to the city centre.
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setLocState("city");
      return;
    }
    setLocState("asking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocState("device");
      },
      () => setLocState("city"),
      { timeout: 8000, maximumAge: 300_000 },
    );
  }, []);

  // Tier 2: nearest right doctors. Tier 3: nearest emergency department.
  useEffect(() => {
    if (!tier || tier === 1 || locState === "asking") return;
    if (locState === "idle") {
      locate(); // eslint-disable-line react-hooks/set-state-in-effect -- ask for location only once a doctor list is needed
      return;
    }
    const where = origin ? { lat: origin.lat, lng: origin.lng } : { city: "hyderabad" };
    if (tier === 3) {
      publicApi.nearestHospital(where).then((r) => setEr((r.data as { hospital: Er | null }).hospital)).catch(() => setEr(null));
    } else if (result) {
      publicApi
        .matchDoctors({ specialty: result.doctor, ...where })
        .then((r) => setDoctors((r.data as { results: RankedDoctor[] }).results))
        .catch(() => setDoctors([]));
    }
  }, [tier, locState, origin, result, locate]);

  // Experiment exposure: only when the CTA is actually on screen.
  useEffect(() => {
    if (!assignment?.tracked || exposureSent.current || !doctors?.length || tier !== 2) return;
    exposureSent.current = true;
    void publicApi.ctaEvent({ anonId: anonId, eventName: "exposure", clientEventId: crypto.randomUUID(), renderedVariant: assignment.variant }).catch(() => {});
  }, [assignment, doctors, tier, anonId]);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || pending || result || redFlag) return;
    setError("");
    const masked = protectText(text).maskedText.slice(0, 600);
    const next: Msg[] = [...messages, { role: "user", text: masked }];
    setMessages(next);
    setDraft("");
    const local = detectRedFlag(text);
    if (local) {
      setRedFlag(local); // emergency: answered here, nothing is sent
      return;
    }
    setPending(true);
    try {
      const res = await publicApi.triageChat({
        sessionId: anonId,
        language: lang,
        profile,
        messages: next.map(({ role, text: m }) => ({ role, text: m })),
      });
      const data = res.data as ChatResult;
      if (data.kind === "redflag") setRedFlag(data.redFlag);
      else if (data.kind === "question") setMessages([...next, { role: "bot", text: data.message, options: data.options }]);
      else setResult(data);
    } catch (e) {
      setMessages(messages);
      setDraft(text);
      const code = e instanceof ApiError ? e.code : undefined;
      setError(code === "BUSY" ? t.busy : code === "FEATURE_DISABLED" ? t.disabled : e instanceof ApiError && e.status === 429 ? e.message : t.failed);
    } finally {
      setPending(false);
    }
  };

  const notMe = () => {
    setMessages((m) => {
      const kept = m.filter((x) => x.role === "bot" || !detectRedFlag(x.text));
      if (kept.length < m.length) return kept;
      const lastUser = m.map((x) => x.role).lastIndexOf("user");
      return lastUser >= 0 ? m.slice(0, lastUser) : m;
    });
    setRedFlag(null);
    setEr(null);
  };

  const startOver = () => {
    wipePendingTriage();
    setMessages([]);
    setResult(null);
    setRedFlag(null);
    setDoctors(null);
    setEr(null);
    setChosen(null);
    setError("");
    setDraft("");
    setIntake("age");
    setIntakeLog([{ role: "bot", key: "askAge" }]);
    setAgeGroup(null);
    setPregnant(null);
    setConditions([]);
    setNoConditions(false);
  };

  const book = (d: RankedDoctor) => {
    if (!result) return;
    if (assignment?.tracked) {
      void publicApi.ctaEvent({ anonId: anonId, eventName: "triage_cta_clicked", clientEventId: crypto.randomUUID(), renderedVariant: assignment.variant }).catch(() => {});
    }
    savePendingTriage({
      brief: {
        described: messages.filter((m) => m.role === "user").map((m) => m.text).join(" · ").slice(0, 800),
        urgency: result.urgency,
        tier: result.tier,
        specialty: result.doctor,
        specialtyLabel: result.specialtyLabel,
        questions: result.ask_doctor.slice(0, 3),
      },
      doctor: { id: d.id, name: d.name, specialization: d.specialization, fee: d.consultationFee, slot: d.nextAvailableSlot },
      hospital: { code: d.hospital.code, name: d.hospital.name, address: d.hospital.address, distanceKm: d.distanceKm },
      anonId: assignment?.tracked ? anonId : undefined,
    });
    if (isPatient) router.push("/book/confirm");
    else setChosen(d);
  };

  const lastBot = [...messages].reverse().find((m) => m.role === "bot");
  const awaitingOption = Boolean(lastBot?.options && messages[messages.length - 1] === lastBot);
  const variant = assignment?.variant ?? "A";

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
    <div className="mx-auto grid max-w-2xl gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title-1 font-bold tracking-tight">{t.entryTitle}</h1>
          <p className="mt-1 text-callout text-fg-2">{t.entryText}</p>
        </div>
        <div role="group" aria-label={t.language} className="flex rounded-full border border-sep bg-surface p-1">
          {(Object.keys(LANG_LABEL) as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              className={`min-h-[36px] rounded-full px-3 text-footnote font-medium ${lang === l ? "bg-accent-fill text-on-accent" : "text-fg-2 hover:text-fg"}`}
            >
              {LANG_LABEL[l]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-footnote text-fg-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1"><ShieldCheck size={14} className="text-ok" aria-hidden /> No login needed</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1"><ShieldCheck size={14} className="text-ok" aria-hidden /> Name &amp; phone masked before sending</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1"><ShieldCheck size={14} className="text-ok" aria-hidden /> Nothing stored</span>
      </div>

      {tier !== 3 && (
        <div className="flex items-center justify-between gap-3 rounded-md bg-critical-tint px-4 py-2 text-callout">
          <span className="font-medium text-critical">{t.emergencyStrip}</span>
          <a className="font-semibold text-critical underline" href={`tel:${HELPLINE.emergency}`}>{t.call(HELPLINE.emergency)}</a>
        </div>
      )}

      {medviEmergency && (
        <Banner tone="emergency" title={t.emergencyStrip}>
          <a className="font-semibold text-critical underline" href={`tel:${HELPLINE.emergency}`}>{t.call(HELPLINE.emergency)}</a>
        </Banner>
      )}
      <Banner tone="info">{t.notDoctor} {t.noNames}</Banner>
      {status?.aiPaused && <Banner tone="warning">{t.aiPausedNote}</Banner>}

      <Card className="grid gap-4">
          <div aria-live="polite" className="grid gap-3">
            {intakeLog.map((m, i) => (
              <div key={`in-${i}`} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-lg px-4 py-2 text-body leading-relaxed ${m.role === "user" ? "bg-accent-fill text-on-accent" : "bg-surface-2 text-fg"}`}>
                  <span className="sr-only">{m.role === "user" ? t.you : t.guide}: </span>
                  {m.role === "user" ? m.text : t[m.key]}
                </div>
              </div>
            ))}
            {intake === "age" && (
              <div className="flex flex-wrap gap-2">
                {AGES.map((a) => <Chip key={a} onClick={() => pickAge(a, t.age[a])}>{t.age[a]}</Chip>)}
                <Chip onClick={() => pickAge("unknown", t.skip)}>{t.skip}</Chip>
              </div>
            )}
            {intake === "pregnant" && (
              <div className="flex flex-wrap gap-2">
                <Chip onClick={() => { setPregnant(true); answer(t.yes, "condAsk", askConditions); }}>{t.yes}</Chip>
                <Chip onClick={() => { setPregnant(false); answer(t.no, "condAsk", askConditions); }}>{t.no}</Chip>
                <Chip onClick={() => { setPregnant(false); answer(t.notApplicable, "condAsk", askConditions); }}>{t.notApplicable}</Chip>
              </div>
            )}
            {intake === "condAsk" && (
              <div className="flex flex-wrap gap-2">
                <Chip onClick={() => answer(t.yes, "condPick", { role: "bot", key: "pickConditions" })}>{t.yes}</Chip>
                <Chip onClick={() => finishConditions(t.no, [], true)}>{t.no}</Chip>
                <Chip onClick={() => finishConditions(t.skip, [], false)}>{t.skip}</Chip>
              </div>
            )}
            {intake === "condPick" && (
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-2">
                  {CONDITIONS.map((c) => (
                    <Chip key={c} selected={conditions.includes(c)} onClick={() => setConditions((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))}>{t.cond[c]}</Chip>
                  ))}
                </div>
                <div>
                  <Button
                    size="sm"
                    disabled={conditions.length === 0}
                    onClick={() => finishConditions(conditions.map((c) => t.cond[c]).join(", "), conditions, false)}
                  >
                    {t.done}
                  </Button>
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-lg px-4 py-2 text-body leading-relaxed ${m.role === "user" ? "bg-accent-fill text-on-accent" : "bg-surface-2 text-fg"}`}>
                  <span className="sr-only">{m.role === "user" ? t.you : t.guide}: </span>
                  {m.text}
                </div>
              </div>
            ))}
            {awaitingOption && lastBot?.options && !pending && (
              <div className="flex flex-wrap gap-2">
                {lastBot.options.map((o) => <Chip key={o} onClick={() => void send(o)}>{o}</Chip>)}
              </div>
            )}
            {pending && <p className="text-callout text-fg-3">{t.thinking}</p>}
          </div>

          {/* Tier 3: emergency takeover. Input is locked. */}
          {redFlag && (
            <div role="alert" className="rounded-lg border-2 border-critical bg-critical-tint p-5">
              <p className="inline-flex items-center gap-2 text-footnote font-semibold uppercase tracking-wide text-critical"><Siren size={16} aria-hidden /> {t.tier[3]}</p>
              <h2 className="mt-1 text-title-2 font-bold text-critical">{redFlag.kind === "mental" ? t.mentalTitle : t.emergencyTitle}</h2>
              <p className="mt-2 text-body text-fg">{redFlag.kind === "mental" ? t.mentalText : t.emergencyText}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {redFlag.kind === "mental" ? (
                  <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md bg-critical-fill px-6 text-headline font-semibold text-on-critical" href={`tel:${HELPLINE.mental}`}><Phone size={18} aria-hidden /> {t.mentalCall}</a>
                ) : (
                  <>
                    <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md bg-critical-fill px-6 text-headline font-semibold text-on-critical" href={`tel:${HELPLINE.ambulance}`}><Phone size={18} aria-hidden /> {t.call(HELPLINE.ambulance)}</a>
                    <a className="inline-flex min-h-[50px] items-center gap-2 rounded-md border border-critical px-6 text-headline font-semibold text-critical" href={`tel:${HELPLINE.emergency}`}><Phone size={18} aria-hidden /> {t.call(HELPLINE.emergency)}</a>
                  </>
                )}
              </div>
              {er && redFlag.kind !== "mental" && (
                <div className="mt-4 rounded-md bg-surface p-3 text-callout">
                  <p className="font-semibold">{t.nearestEr}</p>
                  <p className="text-fg-2">{er.name} · {er.address} · {t.away(er.distanceKm)}</p>
                  <a className="mt-1 inline-flex items-center gap-1 font-medium text-accent-fg underline" href={mapsLink(er.latitude, er.longitude)} target="_blank" rel="noopener noreferrer"><Navigation size={14} aria-hidden /> {t.directions}</a>
                </div>
              )}
              <button type="button" onClick={notMe} className="mt-4 text-footnote text-fg-2 underline">{t.notMe}</button>
            </div>
          )}

          {result && !redFlag && (() => {
            const style = TIER_STYLE[result.tier];
            return (
              <div className="grid gap-4">
                <div className={`rounded-lg border p-4 ${style.box}`}>
                  <p className={`inline-flex items-center gap-2 text-footnote font-semibold uppercase tracking-wide ${style.text}`}><style.Icon size={16} aria-hidden /> {t.tier[result.tier]}</p>
                  <h2 className="mt-1 text-headline font-semibold text-fg">{t.urgency[result.urgency].title}</h2>
                  <p className="mt-1 text-body text-fg">{t.urgency[result.urgency].text}</p>
                  {result.fallback ? <p className="mt-2 text-callout text-fg-2">{t.fallback}</p> : result.message && <p className="mt-2 text-callout text-fg-2">{result.message}</p>}
                </div>
                {result.possible_causes.length > 0 && (
                  <section>
                    <h3 className="text-headline font-semibold">{t.causesTitle}</h3>
                    <ul className="mt-1 list-disc pl-5 text-callout">{result.possible_causes.map((c) => <li key={c}>{c}</li>)}</ul>
                    <p className="mt-1 text-footnote text-fg-3">{t.causesNote}</p>
                  </section>
                )}
                {result.watch_for.length > 0 && (
                  <section>
                    <h3 className="text-headline font-semibold">{t.watchTitle}</h3>
                    <ul className="mt-1 list-disc pl-5 text-callout">{result.watch_for.map((w) => <li key={w}>{w}</li>)}</ul>
                  </section>
                )}
                {result.medicine && (
                  <section className="rounded-md bg-surface-2 p-3">
                    <h3 className="text-callout font-semibold">{t.medTitle}</h3>
                    <p className="mt-1 text-footnote text-fg-2">{t.med[result.medicine]}</p>
                  </section>
                )}

                {result.tier === 2 && (
                  <section className="grid gap-3">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h3 className="text-headline font-semibold">{t.nearestTitle} · {result.specialtyLabel ?? t.doctors[result.doctor as keyof typeof t.doctors]}</h3>
                        <p className="text-footnote text-fg-3">{t.nearestNote}</p>
                      </div>
                      {locState === "city" && <Button size="sm" variant="tinted" onClick={locate}><MapPin size={14} aria-hidden /> {t.useLocation}</Button>}
                    </div>
                    {locState === "city" && <p className="text-footnote text-fg-3">{t.cityFallback}</p>}
                    {doctors === null ? (
                      <p className="text-callout text-fg-3">{t.locating}</p>
                    ) : doctors.length === 0 ? (
                      <p className="text-callout text-fg-2">{t.noDoctors}</p>
                    ) : (
                      doctors.map((d) => (
                        <article key={d.id} className="rounded-lg border border-sep bg-surface p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-fg">{d.name}</p>
                              <p className="text-footnote text-fg-2"><Stethoscope size={13} className="mr-1 inline" aria-hidden />{d.specialization} · {d.hospital.name}</p>
                              <p className="text-footnote text-fg-3"><MapPin size={13} className="mr-1 inline" aria-hidden />{t.away(d.distanceKm)} · {d.hospital.address}</p>
                            </div>
                            <div className="text-right text-footnote tabular-nums">
                              <p className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2 py-0.5 font-medium text-accent-fg"><Clock size={12} aria-hidden /> {t.nextSlot}: {slotLabel(d.nextAvailableSlot)}</p>
                              <p className="mt-1 text-fg-2">{t.fee}: ₹{d.consultationFee}</p>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {d.reasons.map((r) => <span key={r} className="rounded-full bg-surface-2 px-2 py-0.5 text-caption text-fg-2">{r}</span>)}
                          </div>
                          <div className="mt-3">
                            <Button onClick={() => book(d)}>{variant === "B" ? t.ctaB : t.ctaA}</Button>
                            {variant === "B" && <p className="mt-2 text-footnote text-fg-3">{t.ctaBNote}</p>}
                          </div>
                          {chosen?.id === d.id && !isPatient && (
                            <div className="mt-3 rounded-md bg-accent-tint p-3">
                              <p className="text-callout text-fg">{t.signInToBook}</p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <Button size="sm" onClick={() => router.push("/login?next=%2Fbook%2Fconfirm")}>{t.signIn}</Button>
                                <Button size="sm" variant="tinted" onClick={() => router.push("/signup?next=%2Fbook%2Fconfirm")}>{t.createAccount}</Button>
                              </div>
                            </div>
                          )}
                        </article>
                      ))
                    )}
                  </section>
                )}
              </div>
            );
          })()}

          {error && <p role="alert" className="text-callout text-critical">{error}</p>}

          {!result && !redFlag && (
            <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (intake === "age") typedAge(draft); else if (intake === "done") void send(draft); }}>
              {intake === "done" && messages.length === 0 && (
                <div className="flex flex-wrap gap-2">
                  {QUICK.map((q) => <Chip key={q} onClick={() => void send(t.quick[q].text)}>{t.quick[q].label}</Chip>)}
                </div>
              )}
              <label htmlFor="triage-input" className="sr-only">{t.describe}</label>
              <textarea
                id="triage-input"
                className="input min-h-[80px] resize-y"
                maxLength={600}
                value={draft}
                placeholder={intake === "age" ? "17" : intake !== "done" ? t.tapAbove : awaitingOption ? t.ownAnswer : t.placeholder}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (intake === "age") typedAge(draft);
                    else if (intake === "done") void send(draft);
                  }
                }}
                inputMode={intake === "age" ? "numeric" : undefined}
                disabled={pending || (intake !== "age" && intake !== "done")}
              />
              <div><Button type="submit" loading={pending} disabled={!draft.trim()}><Send size={16} aria-hidden /> {t.send}</Button></div>
            </form>
          )}

          {(messages.length > 0 || result || intakeLog.length > 1) && (
            <div><Button variant="plain" size="sm" onClick={startOver}><RotateCcw size={14} aria-hidden /> {t.startOver}</Button></div>
          )}
          <div ref={endRef} />
        </Card>
    </div>
  );
}
