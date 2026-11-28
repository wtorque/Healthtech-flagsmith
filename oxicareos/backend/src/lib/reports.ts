import { LabTest, MedicalDocument } from '@prisma/client';
import { prisma } from './prisma';

/**
 * One view over everything a patient thinks of as "my reports":
 * diagnostic results entered by the lab, and documents uploaded by the patient or staff.
 * Report IDs are prefixed (lab_/doc_) so both kinds share one URL space.
 */

export const REPORT_CATEGORIES = ['BLOOD', 'IMAGING', 'CARDIAC', 'URINE', 'OTHER_LAB', 'DISCHARGE', 'PRESCRIPTION', 'OTHER'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export type ReportAvailability = 'AVAILABLE' | 'PROCESSING' | 'AWAITING_SAMPLE' | 'CANCELLED';

export interface ReportSummary {
  id: string;
  source: 'LAB' | 'UPLOAD';
  title: string;
  category: ReportCategory;
  availability: ReportAvailability;
  labStatus?: string;
  date: string; // completion date for available labs, else order/upload date
  orderedAt?: string;
  hasFile: boolean;
  mimeType?: string;
  reviewedByDoctor: boolean;
  reviewedAt?: string;
  uploadedBy?: 'PATIENT' | 'STAFF';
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

function labCategory(category: string | null): ReportCategory {
  switch (category) {
    case 'BLOOD':
    case 'IMAGING':
    case 'CARDIAC':
    case 'URINE':
      return category;
    default:
      return 'OTHER_LAB';
  }
}

function labAvailability(status: string): ReportAvailability {
  if (status === 'COMPLETED') return 'AVAILABLE';
  if (status === 'CANCELLED') return 'CANCELLED';
  if (status === 'ORDERED') return 'AWAITING_SAMPLE';
  return 'PROCESSING';
}

export function summarizeLab(t: LabTest): ReportSummary {
  const availability = labAvailability(t.status);
  return {
    id: `lab_${t.id}`,
    source: 'LAB',
    title: t.testName,
    category: labCategory(t.category),
    availability,
    labStatus: t.status,
    date: (availability === 'AVAILABLE' && t.completedAt ? t.completedAt : t.createdAt).toISOString(),
    orderedAt: t.createdAt.toISOString(),
    hasFile: false,
    reviewedByDoctor: Boolean(t.reviewedAt),
    reviewedAt: t.reviewedAt?.toISOString(),
  };
}

export function summarizeDocument(d: MedicalDocument): ReportSummary {
  return {
    id: `doc_${d.id}`,
    source: 'UPLOAD',
    title: d.title,
    category: (REPORT_CATEGORIES as readonly string[]).includes(d.category) ? (d.category as ReportCategory) : 'OTHER',
    availability: 'AVAILABLE',
    date: (d.reportDate ?? d.createdAt).toISOString(),
    hasFile: true,
    mimeType: d.mimeType,
    reviewedByDoctor: Boolean(d.reviewedAt),
    reviewedAt: d.reviewedAt?.toISOString(),
    uploadedBy: d.source === 'PATIENT_UPLOAD' ? 'PATIENT' : 'STAFF',
  };
}

export async function listReportsForPatient(patientId: string): Promise<ReportSummary[]> {
  const [labs, docs] = await Promise.all([
    prisma.labTest.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' } }),
    prisma.medicalDocument.findMany({ where: { patientId, isDeleted: false }, orderBy: { createdAt: 'desc' } }),
  ]);
  return [...labs.map(summarizeLab), ...docs.map(summarizeDocument)].sort((a, b) => b.date.localeCompare(a.date));
}

export type ParsedReportId = { kind: 'lab' | 'doc'; id: string };

export function parseReportId(reportId: string): ParsedReportId | null {
  const m = /^(lab|doc)_([0-9a-f-]{36})$/.exec(reportId);
  return m ? { kind: m[1] as 'lab' | 'doc', id: m[2] } : null;
}

/**
 * Loads a report only if it belongs to `patientId`. A report belonging to someone else
 * returns null — indistinguishable from "does not exist".
 */
export async function getReportForPatient(
  patientId: string,
  reportId: string,
): Promise<{ detail: ReportDetail; document?: MedicalDocument } | null> {
  const parsed = parseReportId(reportId);
  if (!parsed) return null;

  if (parsed.kind === 'lab') {
    const t = await prisma.labTest.findFirst({ where: { id: parsed.id, patientId } });
    if (!t) return null;
    const available = t.status === 'COMPLETED';
    return {
      detail: {
        ...summarizeLab(t),
        // Results are only released once the lab marks the test complete.
        results: available ? t.results : null,
        normalRange: available ? t.normalRange : null,
        unit: available ? t.unit : null,
        remarks: available ? t.remarks : null,
        reviewNote: t.reviewNote,
        collectedAt: t.collectedAt?.toISOString() ?? null,
        completedAt: t.completedAt?.toISOString() ?? null,
        collectionScheduledAt: t.collectionScheduledAt?.toISOString() ?? null,
      },
    };
  }

  const d = await prisma.medicalDocument.findFirst({ where: { id: parsed.id, patientId, isDeleted: false } });
  if (!d) return null;
  return { detail: { ...summarizeDocument(d), reviewNote: d.reviewNote, sizeBytes: d.sizeBytes }, document: d };
}
