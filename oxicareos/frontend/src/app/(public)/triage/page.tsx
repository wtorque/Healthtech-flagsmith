"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { publicApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { MEDVI_URL } from "@/lib/medvi";
import { Banner, Card, buttonClasses } from "@/ui";

// Public front door. The symptom chat lives only in MedVi; this page links to it and takes people
// (including those MedVi sends back with ?from=medvi) on to booking. No symptoms are collected here.

export default function FrontDoorPage() {
  const [fromMedvi, setFromMedvi] = useState(false);
  const [emergency, setEmergency] = useState(false);
  const [isPatient, setIsPatient] = useState(false);
  // `guest_triage_entry` still decides whether the public symptom check is offered.
  const [offerGuide, setOfferGuide] = useState(true);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setFromMedvi(q.get("from") === "medvi"); // eslint-disable-line react-hooks/set-state-in-effect -- reads the address once mounted
    setEmergency(q.get("from") === "medvi" && q.get("urgency") === "tier3");
    setIsPatient(getSessionUser()?.role === "PATIENT");
    publicApi.triageStatus().then((r) => setOfferGuide(Boolean((r.data as { enabled: boolean }).enabled))).catch(() => {});
  }, []);

  const bookHref = isPatient ? "/portal/appointments" : "/login?next=/portal/appointments";

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <div>
        <h1 className="text-title-1 font-bold tracking-tight">{fromMedvi ? "Book a doctor" : "How can we help?"}</h1>
        <p className="mt-1 text-callout text-fg-2">
          {fromMedvi ? "Sign in or create an account, then request a consultation." : "Check your symptoms, or book a consultation."}
        </p>
      </div>

      <Banner tone={emergency ? "emergency" : "warning"} title={emergency ? "This may be an emergency. Do not wait for an appointment." : "In an emergency, do not wait."}>
        <a className="font-semibold text-critical underline" href="tel:112">Call 112</a>
        {" or "}
        <a className="font-semibold text-critical underline" href="tel:108">108 (ambulance)</a>
      </Banner>

      {!fromMedvi && offerGuide && (
        <Card className="grid gap-2">
          <h2 className="text-headline font-semibold">Symptom guide</h2>
          <p className="text-callout text-fg-2">In English, हिन्दी or తెలుగు, provided by MedVi. It does not diagnose.</p>
          <div>
            <a className={buttonClasses("filled", "md")} href={`${MEDVI_URL}/#chat`}>Check symptoms on MedVi</a>
          </div>
        </Card>
      )}

      <Card className="grid gap-2">
        <h2 className="text-headline font-semibold">Book a consultation</h2>
        <div className="flex flex-wrap gap-2">
          <Link className={buttonClasses(fromMedvi ? "filled" : "tinted", "md")} href={bookHref}>{isPatient ? "Request a consultation" : "Sign in to book"}</Link>
          {!isPatient && <Link className={buttonClasses("gray", "md")} href="/signup?next=/portal/appointments">New patient</Link>}
        </div>
      </Card>
    </div>
  );
}
