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
import { flagsForUser } from '../lib/flagsmith/evaluate';
import { getFlagProvider } from '../lib/flagsmith/client';
import { redactIdentifiers } from '../lib/ai/redact';
import { generateDoctorSummary, type SummaryContext } from '../lib/ai/doctor-summary';
import { AssistantError } from '../lib/ai/types';
import { ollamaEnabled } from '../lib/ai/ollama-transport';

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

// GET /api/v1/clinical/inpatients — which of MY patients is on which bed (read-only)
// Attending doctor first; if none is set, any doctor with a care relationship sees the patient.
router.get('/inpatients', async (req: DoctorRequest, res: Response) => {
  try {
    const me = req.doctor!.id;
    const admissions = await prisma.admission.findMany({
      where: {
        status: 'ADMITTED',
        OR: [
          { attendingDoctorId: me },
          { attendingDoctorId: null, patient: { appointments: { some: { doctorId: me, status: { not: 'CANCELLED' } } } } },
        ],
      },
      orderBy: { admittedAt: 'asc' },
      include: {
        patient: { select: { id: true, patientId: true, firstName: true, lastName: true, dateOfBirth: true, gender: true, allergies: true } },
        room: { select: { roomNumber: true, type: true, floor: true, wing: true } },
      },
    });
    res.json({
      success: true,
      data: admissions.map((a) => ({
        admissionId: a.admissionId,
        admittedAt: a.admittedAt,
        admissionReason: a.admissionReason,
        diagnosis: a.diagnosis,
        attending: a.attendingDoctorId === me,
        room: a.room,
        patient: { ...a.patient, allergies: JSON.parse(a.patient.allergies || '[]') },
      })),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load inpatients' });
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

// POST /api/v1/clinical/appointments/:id/ai-summary — local-model pre-consultation brief
// Gated by Flagsmith `doctor_ai_summary` (segment pilot_hospitals via the doctor's hospital_id trait).
const summaryInFlight = new Set<string>();
const URGENCY_WORDS: Record<string, string> = {
  emergency: 'emergency (needs help now)',
  doctor_now: 'see a doctor today',
  doctor_soon: 'see a doctor in the next few days',
  home_watch: 'can watch at home for 2 to 3 days',
};
router.post('/appointments/:id/ai-summary', (req: DoctorRequest, res: Response) => {
  aiSummaryHandler(req, res).catch(() => {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'AI summary is temporarily unavailable.' });
  });
});
async function aiSummaryHandler(req: DoctorRequest, res: Response): Promise<void> {
  const { flags } = await flagsForUser({ id: req.user!.id, role: 'DOCTOR' });
  if (!flags.doctor_ai_summary.enabled) {
    res.status(404).json({ success: false, code: 'FEATURE_DISABLED', message: 'AI summary is not enabled for your hospital.' });
    return;
  }
  if ((await getFlagProvider().getEnvironmentFlags()).ops_ai_paused.enabled) {
    res.status(503).json({ success: false, code: 'AI_PAUSED', message: 'AI features are paused by the operations team.' });
    return;
  }
  if (!ollamaEnabled()) {
    res.status(503).json({ success: false, code: 'AI_NOT_CONFIGURED', message: 'The local AI model is not configured.' });
    return;
  }
  const appointment = await prisma.appointment.findFirst({
    where: { id: String(req.params.id), doctorId: req.doctor!.id },
    include: { patient: true },
  });
  if (!appointment) {
    res.status(404).json({ success: false, message: 'Appointment not found' });
    return;
  }
  if (summaryInFlight.has(req.doctor!.id)) {
    res.status(429).json({ success: false, code: 'AI_BUSY', message: 'A summary is already being prepared.' });
    return;
  }
  summaryInFlight.add(req.doctor!.id);
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const p = appointment.patient;
    const known = { names: [p.firstName, p.lastName], values: [p.phone, p.email, p.patientId, p.emergencyContact] };
    const clean = (t: string | null | undefined) => (t ? redactIdentifiers(String(t), known).slice(0, 400) : null);
    const recordsShared = await doctorCanAccessPatient(req.doctor!.id, p.id);
    const brief = (appointment.triageBrief ?? null) as SummaryContext['triage'] | null;
    const ctx: SummaryContext = {
      triage: brief
        ? { described: clean(brief.described) ?? undefined, urgency: URGENCY_WORDS[brief.urgency ?? ''] ?? brief.urgency, specialty: brief.specialtyLabel ?? brief.specialty, questions: (brief.questions ?? []).map((q) => clean(q) ?? '').filter(Boolean) }
        : appointment.symptoms ? { described: clean(appointment.symptoms) ?? undefined } : null,
      allergies: [],
      chronicConditions: [],
      recentDiagnoses: [],
      labs: [],
      recordsShared,
    };
    if (recordsShared) {
      ctx.allergies = (JSON.parse(p.allergies || '[]') as string[]).map((a) => clean(a) ?? '');
      ctx.chronicConditions = (JSON.parse(p.chronicConditions || '[]') as string[]).map((c) => clean(c) ?? '');
      const past = await prisma.appointment.findMany({ where: { patientId: p.id, diagnosis: { not: null } }, orderBy: { scheduledAt: 'desc' }, take: 3, select: { diagnosis: true } });
      ctx.recentDiagnoses = past.map((a) => clean(a.diagnosis) ?? '').filter(Boolean);
      const labs = await prisma.labTest.findMany({ where: { patientId: p.id, status: 'COMPLETED' }, orderBy: { completedAt: 'desc' }, take: 8 });
      ctx.labs = labs.map((l) => ({ test: l.testName, result: clean(l.results), range: l.normalRange, unit: l.unit, date: (l.completedAt ?? l.createdAt).toISOString().slice(0, 10) }));
    }
    const bullets = await generateDoctorSummary(ctx, controller.signal);
    await audit(req, 'AI_DOCTOR_SUMMARY', 'Appointment', appointment.id, { recordsShared });
    res.json({ success: true, data: { bullets, recordsShared, model: 'local', flag: 'doctor_ai_summary', generatedAt: new Date().toISOString() } });
  } catch (error) {
    const code = error instanceof AssistantError ? error.code : 'UPSTREAM_ERROR';
    res.status(code === 'TIMEOUT' ? 504 : 502).json({ success: false, code: `AI_${code}`, message: 'The AI summary could not be prepared. You can retry.' });
  } finally {
    summaryInFlight.delete(req.doctor!.id);
  }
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
    // A follow-up date books a real FOLLOW_UP appointment with the same doctor (one per consultation;
    // changing the date moves it instead of creating another).
    let followUp = null;
    if (body.followUpDate) {
      const at = new Date(body.followUpDate);
      if (at.getUTCHours() === 0 && at.getUTCMinutes() === 0) at.setUTCHours(4, 30, 0, 0); // date only → 10:00 IST
      const marker = `Follow-up for ${appt.appointmentId}`;
      const existing = await prisma.appointment.findFirst({ where: { patientId: appt.patientId, doctorId: appt.doctorId, type: 'FOLLOW_UP', notes: { startsWith: marker }, status: { notIn: ['CANCELLED', 'COMPLETED'] } } });
      const data = { scheduledAt: at, symptoms: body.followUpNotes ?? updated.followUpNotes ?? 'Follow-up visit', notes: `${marker}${body.followUpNotes ? ` — ${body.followUpNotes}` : ''}` };
      followUp = existing
        ? await prisma.appointment.update({ where: { id: existing.id }, data })
        : await prisma.appointment.create({ data: { ...data, appointmentId: generateCode('APT'), patientId: appt.patientId, doctorId: appt.doctorId, type: 'FOLLOW_UP', status: 'SCHEDULED', requestedByPatient: false } });
      await audit(req, existing ? 'RESCHEDULE_FOLLOW_UP' : 'BOOK_FOLLOW_UP', 'Appointment', followUp.id);
      if (appt.patient.userId) {
        await createNotification(appt.patient.userId, 'FOLLOW_UP', 'Follow-up booked', `Your follow-up visit is booked for ${at.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}.`, '/portal/appointments');
      }
    }
    res.json({ success: true, data: { ...updated, followUp } });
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
