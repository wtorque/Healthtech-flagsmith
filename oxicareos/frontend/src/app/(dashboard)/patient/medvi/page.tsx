"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFeature } from "@/lib/features";
import { bookingRequest, medicineNames, MEDVI_ORIGIN, medviFrameSrc, medviMode } from "@/lib/medvi";
import { useFlagsUpdated, type FlagsUpdate } from "@/lib/realtime";
import { PageHeader, Skeleton } from "@/components/ui";
import { Banner } from "@/ui";

const TITLES = { report: "Explain my report", medicine: "Medicine safety check", translator: "Talk to the doctor" } as const;

function MedviFrame() {
  const router = useRouter();
  const params = useSearchParams();
  const mode = medviMode(params.get("mode"));
  const drugs = params.get("drugs") ?? "";
  const src = useMemo(() => medviFrameSrc(mode, medicineNames(drugs.split(","))), [mode, drugs]);
  const { enabled, loading } = useFeature(mode === "medicine" ? "medvi_medicine_safety" : "medvi_report_explainer");
  const frame = useRef<HTMLIFrameElement>(null);

  const forward = useCallback((u: FlagsUpdate) => {
    // Name and state only: MedVi then re-reads its own flags.
    frame.current?.contentWindow?.postMessage({ type: "FLAGSMITH_REFRESH", payload: { featureName: u.featureName, enabled: u.enabled } }, MEDVI_ORIGIN);
  }, []);
  useFlagsUpdated(forward);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const urgency = bookingRequest(event, frame.current?.contentWindow);
      if (urgency) router.push(`/triage?from=medvi&urgency=${urgency}`);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

  return (
    <div className="animate-fadeIn grid gap-3">
      <PageHeader title={TITLES[mode]} subtitle="Provided by MedVi. Your name and records are not sent to it." />
      {loading ? (
        <Skeleton height={480} />
      ) : !enabled ? (
        <Banner tone="warning" title="Temporarily disabled by hospital operations">
          This tool is switched off for now. Please try again later or ask at the front desk.
        </Banner>
      ) : (
        <iframe
          ref={frame}
          src={src}
          title={`MedVi: ${TITLES[mode]}`}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
          className="h-[calc(100dvh-220px)] min-h-[480px] w-full rounded-lg border border-sep bg-surface"
        />
      )}
    </div>
  );
}

export default function PatientMedviPage() {
  return (
    <Suspense fallback={<Skeleton height={480} />}>
      <MedviFrame />
    </Suspense>
  );
}
