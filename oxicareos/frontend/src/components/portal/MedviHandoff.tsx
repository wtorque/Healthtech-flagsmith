"use client";

import Link from "next/link";
import { useFeature } from "@/lib/features";
import { buttonClasses } from "@/ui";
import { medicineNames } from "@/lib/medvi";

/** Reports → MedVi explainer. Carries no report data: the patient adds the report inside MedVi. */
export function ExplainReportLink() {
  const { enabled } = useFeature("medvi_report_explainer");
  if (!enabled) return null;
  return (
    <Link href="/patient/medvi?mode=report" className={buttonClasses("tinted", "sm")}>
      Explain Report (Hindi / Telugu)
    </Link>
  );
}

/** Prescriptions → MedVi safety check. Only medicine names are passed on. */
export function MedicineSafetyLink({ names }: { names: string[] }) {
  const { enabled } = useFeature("medvi_medicine_safety");
  const drugs = medicineNames(names);
  if (!enabled || drugs.length === 0) return null;
  return (
    <Link href={`/patient/medvi?mode=medicine&drugs=${encodeURIComponent(drugs.join(","))}`} className={buttonClasses("tinted", "sm")}>
      Check Medicine Safety
    </Link>
  );
}
