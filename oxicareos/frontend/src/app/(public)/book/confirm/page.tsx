"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCircle2, Hospital, ShieldCheck, Stethoscope } from "lucide-react";
import { Banner, Button, Card } from "@/ui";
import { ApiError, triageBookingApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { readPendingTriage, wipePendingTriage, type PendingTriage } from "@/lib/triage-storage";

// Consent preview after sign-in (docs/blueprint/PRD.md §3, the Bridge). The patient sees exactly
// what will be shared, must tick consent, and only then is the booking written. The pending brief
// is wiped from this tab right after the booking commits.

const URGENCY_LABEL = {
  emergency: "Emergency",
  doctor_now: "See a doctor today",
  doctor_soon: "See a doctor in the next few days",
  home_watch: "Watch for 2 to 3 days",
} as const;

function toLocalInput(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 86_400_000);
  if (d.getTime() < Date.now()) d.setTime(Date.now() + 3_600_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function BookConfirmPage() {
  const router = useRouter();
  const [pending, setPending] = useState<PendingTriage | null>(null);
  const [ready, setReady] = useState(false);
  const [slot, setSlot] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const user = getSessionUser();
    if (user?.role !== "PATIENT") {
      router.replace("/login?next=%2Fbook%2Fconfirm");
      return;
    }
    const p = readPendingTriage();
    setPending(p); // eslint-disable-line react-hooks/set-state-in-effect -- one-time read of the tab's pending booking
    if (p) setSlot(toLocalInput(p.doctor.slot));
    setReady(true);
  }, [router]);

  const confirm = async () => {
    if (!pending || !consent) return;
    setBusy(true);
    setError("");
    try {
      const res = await triageBookingApi.confirm({
        doctorId: pending.doctor.id,
        slotTime: new Date(slot).toISOString(),
        consentAccepted: true,
        anonId: pending.anonId,
        brief: pending.brief,
      });
      wipePendingTriage();
      setDone((res.data as { appointment: { appointmentId: string } }).appointment.appointmentId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not confirm the booking. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return null;

  if (done) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <CheckCircle2 size={40} className="mx-auto text-ok" aria-hidden />
        <h1 className="mt-3 text-title-2 font-bold">Booking requested</h1>
        <p className="mt-2 text-callout text-fg-2">
          Reference <span className="font-mono tabular-nums">{done}</span>. The clinic will confirm the time. Your symptom summary is attached for the doctor.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <Link href="/portal/appointments" className="inline-flex min-h-[44px] items-center rounded-sm bg-accent-fill px-4 text-callout font-medium text-on-accent">My appointments</Link>
          <Link href="/portal" className="inline-flex min-h-[44px] items-center rounded-sm bg-surface-2 px-4 text-callout font-medium text-fg">Go to my portal</Link>
        </div>
      </Card>
    );
  }

  if (!pending) {
    return (
      <Card className="mx-auto max-w-xl">
        <h1 className="text-title-2 font-bold">Nothing to confirm</h1>
        <p className="mt-2 text-callout text-fg-2">Your symptom summary expired after 15 minutes or was already used. Start a new symptom check, or book from your portal.</p>
        <div className="mt-4 flex gap-3">
          <Link href="/triage" className="inline-flex min-h-[44px] items-center rounded-sm bg-accent-fill px-4 text-callout font-medium text-on-accent">Check symptoms</Link>
          <Link href="/portal/appointments" className="inline-flex min-h-[44px] items-center rounded-sm bg-surface-2 px-4 text-callout font-medium text-fg">Book from portal</Link>
        </div>
      </Card>
    );
  }

  const { brief, doctor, hospital } = pending;
  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div>
        <h1 className="text-title-1 font-bold tracking-tight">Confirm your appointment</h1>
        <p className="mt-1 text-callout text-fg-2">Check what will be shared with the doctor. Nothing is sent until you confirm.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="text-headline font-semibold">Appointment</h2>
          <dl className="mt-3 grid gap-3 text-callout">
            <div className="flex gap-3"><Stethoscope size={18} className="mt-0.5 text-accent" aria-hidden /><div><dt className="sr-only">Doctor</dt><dd className="font-medium">{doctor.name}</dd><dd className="text-fg-2">{doctor.specialization} · ₹{doctor.fee}</dd></div></div>
            <div className="flex gap-3"><Hospital size={18} className="mt-0.5 text-accent" aria-hidden /><div><dt className="sr-only">Hospital</dt><dd className="font-medium">{hospital.name}</dd><dd className="text-fg-2">{hospital.address} · {hospital.distanceKm} km</dd></div></div>
            <div className="flex gap-3">
              <CalendarClock size={18} className="mt-0.5 text-accent" aria-hidden />
              <div className="flex-1">
                <dt><label htmlFor="slot" className="font-medium">Preferred time</label></dt>
                <dd><input id="slot" type="datetime-local" className="input mt-1" value={slot} onChange={(e) => setSlot(e.target.value)} /></dd>
                <dd className="mt-1 text-footnote text-fg-3">The clinic confirms the final time.</dd>
              </div>
            </div>
          </dl>
        </Card>
        <Card>
          <h2 className="inline-flex items-center gap-2 text-headline font-semibold"><ShieldCheck size={18} className="text-ok" aria-hidden /> What the doctor will see</h2>
          <p className="mt-1 text-footnote text-fg-3">Names, phone numbers and IDs were replaced with tags like [NAME] or [PHONE].</p>
          <div className="mt-3 grid gap-2 rounded-md border border-sep bg-surface-2 p-3 text-callout">
            <p><span className="font-medium">Symptoms: </span>{brief.described}</p>
            <p><span className="font-medium">Suggested urgency: </span>{URGENCY_LABEL[brief.urgency]} (tier {brief.tier})</p>
            <p><span className="font-medium">Suggested specialty: </span>{brief.specialtyLabel ?? brief.specialty}</p>
            {brief.questions.length > 0 && (
              <div><p className="font-medium">Questions for the doctor:</p><ul className="list-disc pl-5">{brief.questions.map((q) => <li key={q}>{q}</li>)}</ul></div>
            )}
          </div>
          <p className="mt-2 text-footnote text-fg-3">This is from an automated symptom check. It is not a diagnosis.</p>
        </Card>
      </div>
      <Card>
        <label className="flex items-start gap-3 text-callout">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5" />
          <span>I agree to share this symptom summary with {doctor.name} at {hospital.name} for this appointment. I can withdraw sharing in Privacy &amp; Consent.</span>
        </label>
        {brief.tier === 3 && <div className="mt-3"><Banner tone="emergency" title="This may be an emergency">Do not wait for an appointment. Call 108 or 112 now.</Banner></div>}
        {error && <p role="alert" className="mt-3 text-callout text-critical">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button size="lg" disabled={!consent || !slot} loading={busy} onClick={() => void confirm()}>Confirm appointment</Button>
          <Button size="lg" variant="gray" onClick={() => { wipePendingTriage(); router.push("/triage"); }}>Cancel and delete summary</Button>
        </div>
      </Card>
    </div>
  );
}
