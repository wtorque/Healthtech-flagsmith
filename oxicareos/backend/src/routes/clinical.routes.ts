import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Doctor } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';
import { doctorCanAccessPatient, hasConsent } from '../lib/patient-scope';
import { listReportsForPatient, parseReportId } from '../lib/reports';
import { pathForKey, safeFileName } from '../lib/uploads';
import { generateCode } from '../lib/ids';
import { audit } from '../lib/audit';
import { createNotification } from '../lib/notify';

/**
 * Doctor workspace. Mounted at /api/v1/clinical. DOCTOR role only.
 *
 * Record access rule: a doctor sees a patient's full record (history, reports, uploaded
 * documents) only with a care relationship — a non-cancelled appointment with that patient —
 * AND the patient's SHARE_RECORDS_WITH_CARE_TEAM consent. Every record read is audit-logged.
 */
const router = Router();

interface DoctorRequest extends AuthRequest {
  doctor?: Doctor;
}

router.use(authenticate, authorize('DOCTOR'), async (req: DoctorRequest, res: Response, next: NextFunction) => {
  const doctor = await prisma.doctor.findUnique({ where: { userId: req.user!.id } });
  if (!doctor) {
    res.status(403).json({ success: false, message: 'No doctor profile is linked to this account' });
    return;
  }
  req.doctor = doctor;
  next();
});

function validationError(res: Response, error: z.ZodError) {
  res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
}

const patientBasic = { select: { id: true, patientId: true, firstName: true, lastName: true, dateOfBirth: true, gender: true, userId: true } } as const;

// GET /api/v1/clinical/queue — consultation requests and upcoming appointments
router.get('/queue', async (req: DoctorRequest, res: Response) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const appointments = await prisma.appointment.findMany({
      where: {
        doctorId: req.doctor!.id,
        OR: [{ status: 'REQUESTED' }, { status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] }, scheduledAt: { gte: start } }],
      },
      orderBy: { scheduledAt: 'asc' },
      take: 100,
      include: { patient: patientBasic },
    });
    const withConsent = await Promise.all(
      appointments.map(async ({ patient: { userId: _u, ...patient }, ...a }) => ({
        ...a,
        patient,
        recordsShared: await hasConsent(patient.id, 'SHARE_RECORDS_WITH_CARE_TEAM'),
      })),
    );
    res.json({ success: true, data: withConsent });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load queue' });
  }
});

// PATCH /api/v1/clinical/appointments/:id/decision — accept or decline a patient request
router.patch('/appointments/:id/decision', async (req: DoctorRequest, res: Response) => {
  try {
    const body = z
      .object({
        decision: z.enum(['ACCEPT', 'DECLINE']),
        scheduledAt: z.string().datetime({ offset: true }).transform((v) => new Date(v)).optional(),
        reason: z.string().max(500).optional(),
      })
      .parse(req.body);
    const appt = await prisma.appointment.findFirst({
      where: { id: String(req.params.id), doctorId: req.doctor!.id, status: 'REQUESTED' },
      include: { patient: { select: { userId: true } } },
    });
    if (!appt) {
      res.status(404).json({ success: false, message: 'Request not found' });
      return;
    }
    const updated = await prisma.appointment.update({
      where: { id: appt.id },
      data:
        body.decision === 'ACCEPT'
          ? { status: 'CONFIRMED', ...(body.scheduledAt && { scheduledAt: body.scheduledAt }) }
          : { status: 'CANCELLED', cancelReason: body.reason ?? 'Declined by doctor' },
    });
    await audit(req, `CONSULTATION_${body.decision}`, 'Appointment', appt.id);
    if (appt.patient.userId) {
      await createNotification(
        appt.patient.userId,
        'APPOINTMENT',
        body.decision === 'ACCEPT' ? 'Consultation confirmed' : 'Consultation request declined',
        body.decision === 'ACCEPT' ? `Your consultation is confirmed for ${updated.scheduledAt.toLocaleString('en-IN')}.` : 'Please choose another time or doctor.',
        '/portal/appointments',
      );
    }
    res.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to update request' });
  }
});

async function guardRecordAccess(req: DoctorRequest, res: Response, patientId: string): Promise<boolean> {
  const hasAppointment = await prisma.appointment.findFirst({
    where: { doctorId: req.doctor!.id, patientId, status: { notIn: ['CANCELLED'] } },
    select: { id: true },
  });
  if (!hasAppointment) {
    res.status(403).json({ success: false, code: 'NO_CARE_RELATIONSHIP', message: 'You have no appointment with this patient' });
    return false;
  }
  if (!(await doctorCanAccessPatient(req.doctor!.id, patientId))) {
    res.status(403).json({ success: false, code: 'CONSENT_REQUIRED', message: 'The patient has not shared their records with their care team' });
    return false;
  }
  return true;
}

// GET /api/v1/clinical/patients/:patientId/record — consented patient record
router.get('/patients/:patientId/record', async (req: DoctorRequest, res: Response) => {
  try {
    const patientId = String(req.params.patientId);
    if (!(await guardRecordAccess(req, res, patientId))) return;
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        vitals: { orderBy: { recordedAt: 'desc' }, take: 5 },
        appointments: {
          orderBy: { scheduledAt: 'desc' },
          take: 20,
          include: { doctor: { select: { specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } } },
        },
        prescriptions: { orderBy: { createdAt: 'desc' }, take: 20, include: { items: { include: { medicine: { select: { name: true, unit: true } } } } } },
        labTests: { orderBy: { createdAt: 'desc' }, take: 50 },
        admissions: { orderBy: { admittedAt: 'desc' }, take: 10 },
      },
    });
    if (!patient) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    const { userId: _userId, insuranceNumber: _ins, ...safe } = patient;
    await audit(req, 'VIEW_PATIENT_RECORD', 'Patient', patientId);
    res.json({
      success: true,
      data: {
        ...safe,
        allergies: JSON.parse(patient.allergies || '[]'),
        chronicConditions: JSON.parse(patient.chronicConditions || '[]'),
        reports: await listReportsForPatient(patientId),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load record' });
  }
});

// GET /api/v1/clinical/patients/:patientId/reports/:reportId/file
router.get('/patients/:patientId/reports/:reportId/file', async (req: DoctorRequest, res: Response) => {
  try {
    const patientId = String(req.params.patientId);
    if (!(await guardRecordAccess(req, res, patientId))) return;
    const parsed = parseReportId(String(req.params.reportId));
    const doc = parsed?.kind === 'doc' ? await prisma.medicalDocument.findFirst({ where: { id: parsed.id, patientId, isDeleted: false } }) : null;
    if (!doc) {
      res.status(404).json({ success: false, message: 'File not found' });
      return;
    }
    await audit(req, 'VIEW_REPORT_FILE', 'MedicalDocument', doc.id);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName(doc.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(pathForKey(doc.storageKey), (err) => {
      if (err && !res.headersSent) res.status(404).json({ success: false, message: 'File unavailable' });
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load file' });
  }
});

const consultationSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'COMPLETED']).optional(),
  consultationNotes: z.string().max(10000).optional(),
  diagnosis: z.string().max(1000).optional(),
  followUpDate: z.string().datetime({ offset: true }).transform((v) => new Date(v)).nullable().optional(),
  followUpNotes: z.string().max(2000).optional(),
});

// PATCH /api/v1/clinical/appointments/:id/consultation — notes, diagnosis, follow-up
router.patch('/appointments/:id/consultation', async (req: DoctorRequest, res: Response) => {
  try {
    const body = consultationSchema.parse(req.body);
    const appt = await prisma.appointment.findFirst({
      where: { id: String(req.params.id), doctorId: req.doctor!.id, status: { in: ['CONFIRMED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'] } },
      include: { patient: { select: { userId: true } } },
    });
    if (!appt) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }
    const updated = await prisma.appointment.update({ where: { id: appt.id }, data: body });
    await audit(req, 'UPDATE_CONSULTATION', 'Appointment', appt.id, { status: updated.status });
    if (body.followUpDate && appt.patient.userId) {
      await createNotification(appt.patient.userId, 'FOLLOW_UP', 'Follow-up recommended', `Your doctor recommended a follow-up on ${body.followUpDate.toLocaleDateString('en-IN')}.`, '/portal');
    }
    res.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to save consultation' });
  }
});

const prescriptionSchema = z.object({
  patientId: z.string().uuid(),
  appointmentId: z.string().uuid().optional(),
  diagnosis: z.string().max(1000).optional(),
  notes: z.string().max(2000).optional(),
  validDays: z.number().int().min(1).max(365).default(30),
  items: z
    .array(
      z.object({
        medicineId: z.string().uuid(),
        dosage: z.string().min(1).max(100),
        frequency: z.string().min(1).max(100),
        duration: z.string().min(1).max(100),
        instructions: z.string().max(500).optional(),
        quantity: z.number().int().min(1).max(1000),
      }),
    )
    .min(1)
    .max(20),
});

// POST /api/v1/clinical/prescriptions — prescribing requires a care relationship
router.post('/prescriptions', async (req: DoctorRequest, res: Response) => {
  try {
    const body = prescriptionSchema.parse(req.body);
    const appt = await prisma.appointment.findFirst({
      where: { doctorId: req.doctor!.id, patientId: body.patientId, status: { notIn: ['CANCELLED', 'REQUESTED'] }, ...(body.appointmentId && { id: body.appointmentId }) },
      include: { patient: { select: { userId: true } } },
    });
    if (!appt) {
      res.status(403).json({ success: false, code: 'NO_CARE_RELATIONSHIP', message: 'You can only prescribe for your own patients' });
      return;
    }
    const medicines = await prisma.medicine.findMany({ where: { id: { in: body.items.map((i) => i.medicineId) }, isActive: true } });
    if (medicines.length !== new Set(body.items.map((i) => i.medicineId)).size) {
      res.status(400).json({ success: false, message: 'One or more medicines are not in the formulary' });
      return;
    }
    const rx = await prisma.prescription.create({
      data: {
        prescriptionId: generateCode('RX'),
        patientId: body.patientId,
        doctorId: req.doctor!.id,
        appointmentId: body.appointmentId ?? appt.id,
        diagnosis: body.diagnosis,
        notes: body.notes,
        validUntil: new Date(Date.now() + body.validDays * 86_400_000),
        items: { create: body.items },
      },
      include: { items: { include: { medicine: { select: { name: true } } } } },
    });
    await audit(req, 'CREATE_PRESCRIPTION', 'Prescription', rx.id, { items: rx.items.length });
    if (appt.patient.userId) {
      await createNotification(appt.patient.userId, 'PRESCRIPTION', 'New prescription', 'Your doctor issued a new prescription.', '/portal/prescriptions');
    }
    res.status(201).json({ success: true, data: rx });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to create prescription' });
  }
});

// GET /api/v1/clinical/formulary — medicines a doctor can prescribe
router.get('/formulary', async (_req: DoctorRequest, res: Response) => {
  const medicines = await prisma.medicine.findMany({
    where: { isActive: true },
    select: { id: true, name: true, genericName: true, unit: true, category: true, requiresPrescription: true },
    orderBy: { name: 'asc' },
  });
  res.json({ success: true, data: medicines });
});

// PATCH /api/v1/clinical/patients/:patientId/reports/:reportId/review
router.patch('/patients/:patientId/reports/:reportId/review', async (req: DoctorRequest, res: Response) => {
  try {
    const patientId = String(req.params.patientId);
    if (!(await guardRecordAccess(req, res, patientId))) return;
    const { reviewNote } = z.object({ reviewNote: z.string().max(2000).optional() }).parse(req.body);
    const parsed = parseReportId(String(req.params.reportId));
    const data = { reviewedById: req.user!.id, reviewedAt: new Date(), reviewNote };
    const result =
      parsed?.kind === 'lab'
        ? await prisma.labTest.updateMany({ where: { id: parsed.id, patientId, status: 'COMPLETED' }, data })
        : parsed?.kind === 'doc'
          ? await prisma.medicalDocument.updateMany({ where: { id: parsed.id, patientId, isDeleted: false }, data })
          : { count: 0 };
    if (!result.count) {
      res.status(404).json({ success: false, message: 'Report not found or not yet available' });
      return;
    }
    await audit(req, 'REVIEW_REPORT', parsed!.kind === 'lab' ? 'LabTest' : 'MedicalDocument', parsed!.id);
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { userId: true } });
    if (patient?.userId) {
      await createNotification(patient.userId, 'REPORT_REVIEWED', 'Report reviewed', 'Your doctor reviewed one of your reports.', '/portal/reports');
    }
    res.json({ success: true, message: 'Report marked as reviewed' });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to review report' });
  }
});

export default router;
