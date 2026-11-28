// Types for the patient portal, doctor workspace and experimentation APIs.

export type ReportCategory = "BLOOD" | "IMAGING" | "CARDIAC" | "URINE" | "OTHER_LAB" | "DISCHARGE" | "PRESCRIPTION" | "OTHER";
export type ReportAvailability = "AVAILABLE" | "PROCESSING" | "AWAITING_SAMPLE" | "CANCELLED";

export interface ReportSummary {
  id: string;
  source: "LAB" | "UPLOAD";
  title: string;
  category: ReportCategory;
  availability: ReportAvailability;
  labStatus?: string;
  date: string;
  orderedAt?: string;
  hasFile: boolean;
  mimeType?: string;
  reviewedByDoctor: boolean;
  reviewedAt?: string;
  uploadedBy?: "PATIENT" | "STAFF";
}

export interface ReportDetail extends ReportSummary {
  results?: string | null;
  normalRange?: string | null;
  unit?: string | null;
  remarks?: string | null;
  reviewNote?: string | null;
  collectedAt?: string | null;
  completedAt?: string | null;
  collectionScheduledAt?: string | null;
  sizeBytes?: number;
}

export type Variant = "A" | "B";

export interface ExperimentAssignment {
  experimentKey: string;
  version: number;
  variant: Variant;
  tracked: boolean;
  reason: string;
  source: string;
}

export interface DoctorSummary {
  id: string;
  specialization: string;
  department?: { name: string } | null;
  user: { profile: { firstName: string; lastName: string } | null };
  qualification?: string;
  experience?: number;
  consultationFee?: number;
}

export const doctorName = (d?: DoctorSummary | null) =>
  d?.user?.profile ? `Dr. ${d.user.profile.firstName} ${d.user.profile.lastName}` : "Doctor";

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  BLOOD: "Blood tests",
  CARDIAC: "Heart (cardiac)",
  IMAGING: "Imaging & scans",
  URINE: "Urine tests",
  OTHER_LAB: "Other lab tests",
  DISCHARGE: "Discharge summaries",
  PRESCRIPTION: "Prescriptions",
  OTHER: "Other documents",
};

export const AVAILABILITY_LABELS: Record<ReportAvailability, string> = {
  AVAILABLE: "Ready",
  PROCESSING: "Processing",
  AWAITING_SAMPLE: "Awaiting sample",
  CANCELLED: "Cancelled",
};
