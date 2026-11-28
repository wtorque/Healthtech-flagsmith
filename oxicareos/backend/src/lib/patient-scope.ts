import { Response, NextFunction } from 'express';
import { Patient } from '@prisma/client';
import { prisma } from './prisma';
import { AuthRequest } from '../middleware/auth.middleware';

export interface PatientRequest extends AuthRequest {
  patient?: Patient;
}

/**
 * For /me routes: the caller must be a PATIENT linked to an active patient record.
 * Every query in those routes filters by req.patient.id — the patient ID never comes from
 * the client, which is what keeps one patient out of another's records.
 */
export async function requirePatient(req: PatientRequest, res: Response, next: NextFunction): Promise<void> {
  if (!req.user || req.user.role !== 'PATIENT') {
    res.status(403).json({ success: false, message: 'Patient account required' });
    return;
  }
  const patient = await prisma.patient.findFirst({ where: { userId: req.user.id, isActive: true } });
  if (!patient) {
    res.status(403).json({ success: false, message: 'No active patient record is linked to this account' });
    return;
  }
  req.patient = patient;
  next();
}

export type ConsentScope = 'AI_ASSISTANT' | 'AI_REPORT_CONTEXT' | 'SHARE_RECORDS_WITH_CARE_TEAM';
export const CONSENT_SCOPES: ConsentScope[] = ['AI_ASSISTANT', 'AI_REPORT_CONTEXT', 'SHARE_RECORDS_WITH_CARE_TEAM'];

export async function hasConsent(patientId: string, scope: ConsentScope): Promise<boolean> {
  const row = await prisma.patientConsent.findUnique({ where: { patientId_scope: { patientId, scope } } });
  return Boolean(row?.granted);
}

/**
 * A doctor may open a patient's full record only with an active care relationship
 * (any non-cancelled appointment between them) AND the patient's record-sharing consent.
 */
export async function doctorCanAccessPatient(doctorId: string, patientId: string): Promise<boolean> {
  const appointment = await prisma.appointment.findFirst({
    where: { doctorId, patientId, status: { notIn: ['CANCELLED'] } },
    select: { id: true },
  });
  if (!appointment) return false;
  return hasConsent(patientId, 'SHARE_RECORDS_WITH_CARE_TEAM');
}
