import { Router, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { PatientRequest, requirePatient, CONSENT_SCOPES, ConsentScope, hasConsent } from '../lib/patient-scope';
import { listReportsForPatient, getReportForPatient, REPORT_CATEGORIES, summarizeDocument } from '../lib/reports';
import { detectFileType, MAX_UPLOAD_BYTES, pathForKey, safeFileName, storeFile } from '../lib/uploads';
import { requireFeature } from '../lib/flagsmith/evaluate';
import { getFlagProvider } from '../lib/flagsmith/client';
import { recordServerEvent } from '../lib/experiments/events';
import { REPORT_ACCESS_EXPERIMENT, TRIAGE_CTA_EXPERIMENT } from '../lib/experiments/registry';
import { protectText } from '../lib/symptom/privacy';
import { detectRedFlag } from '../lib/symptom/safety';
import { recordExperimentEvent } from '../lib/experiments/events';
import { DOCTORS } from '../lib/symptom/contract';
import { screenForEmergency, EMERGENCY_GUIDANCE } from '../lib/ai/red-flags';
import { AssistantError, getAssistantClient } from '../lib/ai/assistant-client';
import { redactIdentifiers } from '../lib/ai/redact';
import { subjectIdFor } from '../lib/flagsmith/subject';
import { generateCode } from '../lib/ids';
import { audit } from '../lib/audit';

/**
 * Patient portal API. Mounted at /api/v1/me.
 *
 * Scoping rule: every query filters by req.patient.id, which is resolved from the
 * authenticated user — never from the request. Records of other patients are reported as
 * "not found".
 */
const router = Router();
router.use(authenticate, requirePatient);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

function validationError(res: Response, error: z.ZodError) {
  res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
}

const doctorSummary = {
  select: {
    id: true,
    specialization: true,
    department: { select: { name: true } },
    user: { select: { profile: { select: { firstName: true, lastName: true } } } },
  },
} as const;

// ── Overview ────────────────────────────────────────────────────────────────

// GET /api/v1/me/overview
router.get('/overview', async (req: PatientRequest, res: Response) => {
  try {
    const p = req.patient!;
    const now = new Date();
    const [upcoming, reports, prescriptions, pendingTests, openOrders, unread] = await Promise.all([
      prisma.appointment.findMany({
        where: { patientId: p.id, status: { in: ['REQUESTED', 'SCHEDULED', 'CONFIRMED'] }, scheduledAt: { gte: new Date(now.getTime() - 86_400_000) } },
        orderBy: { scheduledAt: 'asc' },
        take: 3,
        include: { doctor: doctorSummary },
      }),
      listReportsForPatient(p.id),
      // Active = not completed/cancelled AND not past its validity date.
      prisma.prescription.count({ where: { patientId: p.id, status: 'ACTIVE', OR: [{ validUntil: null }, { validUntil: { gte: now } }] } }),
      prisma.labTest.count({ where: { patientId: p.id, status: { in: ['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING'] } } }),
      prisma.medicineOrder.count({ where: { patientId: p.id, status: { in: ['REQUESTED', 'VERIFIED', 'READY'] } } }),
      prisma.notification.count({ where: { userId: req.user!.id, isRead: false } }),
    ]);
    const followUps = await prisma.appointment.findMany({
      where: { patientId: p.id, followUpDate: { gte: now } },
      orderBy: { followUpDate: 'asc' },
      take: 3,
      select: { id: true, followUpDate: true, followUpNotes: true, doctor: doctorSummary },
    });

    res.json({
      success: true,
      data: {
        patient: {
          patientId: p.patientId,
          firstName: p.firstName,
          lastName: p.lastName,
          dateOfBirth: p.dateOfBirth,
          gender: p.gender,
          bloodGroup: p.bloodGroup,
          allergies: JSON.parse(p.allergies || '[]'),
          chronicConditions: JSON.parse(p.chronicConditions || '[]'),
        },
        upcomingAppointments: upcoming,
        followUps,
        counts: {
          reportsAvailable: reports.filter((r) => r.availability === 'AVAILABLE').length,
          reportsPending: reports.filter((r) => r.availability === 'PROCESSING' || r.availability === 'AWAITING_SAMPLE').length,
          activePrescriptions: prescriptions,
          pendingTests,
          openOrders,
          unreadNotifications: unread,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load overview' });
  }
});

// ── Appointments & consultations ──────────────────────────────────────────

// GET /api/v1/me/appointments
router.get('/appointments', async (req: PatientRequest, res: Response) => {
  try {
    const appointments = await prisma.appointment.findMany({
      where: { patientId: req.patient!.id },
      orderBy: { scheduledAt: 'desc' },
      take: 100,
      select: {
        id: true,
        appointmentId: true,
        type: true,
        status: true,
        scheduledAt: true,
        duration: true,
        symptoms: true,
        diagnosis: true,
        followUpDate: true,
        followUpNotes: true,
        cancelReason: true,
        requestedByPatient: true,
        doctor: doctorSummary,
      },
    });
    res.json({ success: true, data: appointments });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch appointments' });
  }
});

// GET /api/v1/me/doctors — bookable doctors (public directory fields only)
router.get('/doctors', async (_req: PatientRequest, res: Response) => {
  try {
    const doctors = await prisma.doctor.findMany({
      where: { isAvailable: true, user: { isActive: true } },
      select: { ...doctorSummary.select, qualification: true, experience: true, consultationFee: true },
      orderBy: { specialization: 'asc' },
    });
    res.json({ success: true, data: doctors });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch doctors' });
  }
});

const consultationSchema = z.object({
  doctorId: z.string().uuid(),
  preferredAt: z.string().datetime({ offset: true }).transform((v) => new Date(v)),
  type: z.enum(['CONSULTATION', 'FOLLOW_UP']).default('CONSULTATION'),
  reason: z.string().min(3).max(1000),
  shareRecords: z.boolean().default(false),
});

// POST /api/v1/me/consultations — request a consultation; staff/doctor confirms it
router.post('/consultations', async (req: PatientRequest, res: Response) => {
  try {
    const body = consultationSchema.parse(req.body);
    if (body.preferredAt.getTime() < Date.now() - 5 * 60_000) {
      res.status(400).json({ success: false, message: 'Preferred time must be in the future' });
      return;
    }
    const doctor = await prisma.doctor.findFirst({ where: { id: body.doctorId, isAvailable: true } });
    if (!doctor) {
      res.status(404).json({ success: false, message: 'Doctor not available' });
      return;
    }
    const screen = screenForEmergency(body.reason);

    const appointment = await prisma.appointment.create({
      data: {
        appointmentId: generateCode('APT'),
        patientId: req.patient!.id,
        doctorId: doctor.id,
        type: body.type,
        status: 'REQUESTED',
        scheduledAt: body.preferredAt,
        symptoms: body.reason,
        requestedByPatient: true,
      },
    });
    if (body.shareRecords) await setConsent(req.patient!.id, 'SHARE_RECORDS_WITH_CARE_TEAM', true);
    await audit(req, 'REQUEST_CONSULTATION', 'Appointment', appointment.id);

    const io = req.app.get('io');
    io?.to(`role:DOCTOR`).emit('appointment:requested', { id: appointment.id });

    res.status(201).json({
      success: true,
      message: 'Consultation requested. The clinic will confirm your appointment.',
      data: { appointment, emergency: screen.emergency ? { guidance: screen.guidance } : null },
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to request consultation' });
  }
});

// ── Booking from the guest symptom check (docs/blueprint/PRD.md §3, the Bridge) ──

const maskText = (t: string, max: number) => protectText(t).maskedText.slice(0, max);
const triageBookingSchema = z.object({
  doctorId: z.string().uuid(),
  slotTime: z.string().datetime({ offset: true }).transform((v) => new Date(v)),
  consentAccepted: z.literal(true, { errorMap: () => ({ message: 'Consent is required to share the summary' }) }),
  anonId: z.string().uuid().optional(),
  brief: z.object({
    described: z.string().trim().min(3).max(800),
    urgency: z.enum(['emergency', 'doctor_now', 'doctor_soon', 'home_watch']),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    specialty: z.enum(DOCTORS),
    specialtyLabel: z.string().max(60).optional(),
    questions: z.array(z.string().trim().transform((q) => q.slice(0, 200))).max(3).default([]),
  }),
});

// POST /api/v1/me/triage-bookings — commit a booking with the CONSENTED, masked triage brief
router.post('/triage-bookings', async (req: PatientRequest, res: Response) => {
  try {
    const body = triageBookingSchema.parse(req.body);
    const now = Date.now();
    if (body.slotTime.getTime() < now - 5 * 60_000 || body.slotTime.getTime() > now + 30 * 86_400_000) {
      res.status(400).json({ success: false, message: 'Choose a time within the next 30 days' });
      return;
    }
    const doctor = await prisma.doctor.findFirst({ where: { id: body.doctorId, isAvailable: true } });
    if (!doctor) {
      res.status(404).json({ success: false, message: 'Doctor not available' });
      return;
    }
    // Never trust the browser: mask again, and derive urgency/tier on the server. Emergency wording
    // always forces tier 3 (brain.md §1); the tier always follows the urgency, never the client.
    const described = maskText(body.brief.described, 800);
    const urgency = detectRedFlag(body.brief.described) ? 'emergency' : body.brief.urgency;
    const tier = urgency === 'emergency' ? 3 : urgency === 'home_watch' ? 1 : 2;
    const brief = {
      described,
      urgency,
      tier,
      specialty: body.brief.specialty,
      specialtyLabel: body.brief.specialtyLabel,
      questions: body.brief.questions.map((q) => maskText(q, 200)),
      source: 'guest_symptom_check',
      verifiedOnServer: { redFlagCheck: true, tierFromUrgency: true },
    };
    const firstTriageBooking = (await prisma.appointment.count({ where: { patientId: req.patient!.id, triageConsentAt: { not: null } } })) === 0;
    const appointment = await prisma.appointment.create({
      data: {
        appointmentId: generateCode('APT'),
        patientId: req.patient!.id,
        doctorId: doctor.id,
        type: 'CONSULTATION',
        status: 'REQUESTED',
        scheduledAt: body.slotTime,
        symptoms: brief.described.slice(0, 1000),
        requestedByPatient: true,
        triageBrief: brief,
        triageUrgencyTier: brief.tier,
        triageConsentAt: new Date(),
      },
    });
    await audit(req, 'PATIENT_CONSENT_TRIAGE_HANDOFF', 'Appointment', appointment.id, { tier: brief.tier, specialty: brief.specialty }, 'CLINICAL_CONSENT');
    // Experiment conversion only for a real hand-off: the guest clicked the CTA, it is this patient's
    // first triage booking, and each guest id converts at most once (deterministic dedupe key).
    if (body.anonId && firstTriageBooking) {
      const guest = `anon_${body.anonId}`;
      const clicked = await prisma.experimentEvent.count({
        where: { experimentKey: TRIAGE_CTA_EXPERIMENT.key, subjectId: subjectIdFor(guest), eventName: 'triage_cta_clicked' },
      });
      if (clicked > 0) {
        await recordExperimentEvent({ exp: TRIAGE_CTA_EXPERIMENT, userId: guest, eventName: 'triage_booking_confirmed', origin: 'server', clientEventId: 'conversion' }).catch(() => undefined);
      }
    }
    req.app.get('io')?.to('role:DOCTOR').emit('appointment:requested', { id: appointment.id });
    res.status(201).json({ success: true, message: 'Booking requested. The clinic will confirm your appointment.', data: { appointment } });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to create the booking' });
  }
});

// ── Reports ─────────────────────────────────────────────────────────────────

// GET /api/v1/me/reports
router.get('/reports', async (req: PatientRequest, res: Response) => {
  try {
    res.json({ success: true, data: await listReportsForPatient(req.patient!.id) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch reports' });
  }
});

// GET /api/v1/me/reports/:reportId — detail. Delivering a completed lab result is a
// successful report access (server-observed conversion for the experiment).
router.get('/reports/:reportId', async (req: PatientRequest, res: Response) => {
  const exp = REPORT_ACCESS_EXPERIMENT;
  try {
    const found = await getReportForPatient(req.patient!.id, String(req.params.reportId));
    if (!found) {
      recordServerEvent(exp, req.user!.id, 'report_access_failed', { reason: 'NOT_FOUND' });
      res.status(404).json({ success: false, message: 'Report not found' });
      return;
    }
    const { detail } = found;
    if (detail.source === 'LAB' && detail.availability === 'AVAILABLE') {
      recordServerEvent(exp, req.user!.id, 'report_access_completed', { category: detail.category, source: 'LAB' });
      await audit(req, 'VIEW_REPORT', 'LabTest', detail.id.slice(4));
    }
    res.json({ success: true, data: detail });
  } catch (error) {
    recordServerEvent(exp, req.user!.id, 'report_access_failed', { reason: 'UNAVAILABLE' });
    res.status(500).json({ success: false, message: 'Failed to load report' });
  }
});

// GET /api/v1/me/reports/:reportId/file — stream an uploaded report file
router.get('/reports/:reportId/file', async (req: PatientRequest, res: Response) => {
  const exp = REPORT_ACCESS_EXPERIMENT;
  try {
    const found = await getReportForPatient(req.patient!.id, String(req.params.reportId));
    if (!found?.document) {
      recordServerEvent(exp, req.user!.id, 'report_access_failed', { reason: 'NOT_FOUND' });
      res.status(404).json({ success: false, message: 'Report file not found' });
      return;
    }
    const doc = found.document;
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName(doc.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(pathForKey(doc.storageKey), (err) => {
      if (err) {
        recordServerEvent(exp, req.user!.id, 'report_access_failed', { reason: 'STORAGE' });
        if (!res.headersSent) res.status(404).json({ success: false, message: 'Report file unavailable' });
        return;
      }
      recordServerEvent(exp, req.user!.id, 'report_access_completed', { category: found.detail.category, source: 'UPLOAD' });
      void audit(req, 'VIEW_REPORT_FILE', 'MedicalDocument', doc.id);
    });
  } catch (error) {
    recordServerEvent(exp, req.user!.id, 'report_access_failed', { reason: 'UNAVAILABLE' });
    res.status(500).json({ success: false, message: 'Failed to load report file' });
  }
});

const uploadMetaSchema = z.object({
  title: z.string().trim().min(2).max(120),
  category: z.enum(REPORT_CATEGORIES),
  reportDate: z
    .string()
    .optional()
    .transform((v) => (v ? new Date(v) : undefined))
    .refine((d) => !d || (!isNaN(d.getTime()) && d <= new Date()), 'Report date cannot be in the future'),
});

// POST /api/v1/me/reports — upload a previous report (PDF, PNG or JPEG, max 5 MB)
router.post('/reports', (req: PatientRequest, res: Response) => {
  upload.single('file')(req, res, async (err: unknown) => {
    try {
      if (err) {
        const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
        res.status(400).json({ success: false, message: tooBig ? 'File is larger than 5 MB' : 'Upload failed' });
        return;
      }
      const file = (req as PatientRequest & { file?: Express.Multer.File }).file;
      if (!file) {
        res.status(400).json({ success: false, message: 'No file provided' });
        return;
      }
      const meta = uploadMetaSchema.parse(req.body);
      const type = detectFileType(file.buffer);
      if (!type) {
        res.status(415).json({ success: false, message: 'Only PDF, PNG and JPEG files are accepted' });
        return;
      }
      const { storageKey, sha256 } = await storeFile(file.buffer, type.ext);
      const doc = await prisma.medicalDocument.create({
        data: {
          patientId: req.patient!.id,
          uploadedById: req.user!.id,
          source: 'PATIENT_UPLOAD',
          category: meta.category,
          title: meta.title,
          storageKey,
          originalName: safeFileName(file.originalname),
          mimeType: type.mime,
          sizeBytes: file.size,
          sha256,
          reportDate: meta.reportDate,
        },
      });
      await audit(req, 'UPLOAD_REPORT', 'MedicalDocument', doc.id);
      res.status(201).json({ success: true, message: 'Report uploaded', data: summarizeDocument(doc) });
    } catch (error) {
      if (error instanceof z.ZodError) return validationError(res, error);
      res.status(500).json({ success: false, message: 'Failed to upload report' });
    }
  });
});

// ── Prescriptions & pharmacy orders ───────────────────────────────────────

// GET /api/v1/me/prescriptions
router.get('/prescriptions', async (req: PatientRequest, res: Response) => {
  try {
    const prescriptions = await prisma.prescription.findMany({
      where: { patientId: req.patient!.id },
      orderBy: { createdAt: 'desc' },
      include: {
        items: { include: { medicine: { select: { name: true, genericName: true, unit: true } } } },
        doctor: doctorSummary,
        medicineOrders: { orderBy: { createdAt: 'desc' }, select: { id: true, orderId: true, status: true, pharmacistNote: true, createdAt: true, updatedAt: true } },
      },
    });
    res.json({ success: true, data: prescriptions });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch prescriptions' });
  }
});

const OPEN_ORDER_STATUSES = ['REQUESTED', 'VERIFIED', 'READY'];

// POST /api/v1/me/prescriptions/:id/order — request the prescribed medicines
router.post('/prescriptions/:id/order', requireFeature('pharmacy_ordering'), async (req: PatientRequest, res: Response) => {
  try {
    const body = z.object({ patientNote: z.string().max(500).optional() }).parse(req.body ?? {});
    const rx = await prisma.prescription.findFirst({
      where: { id: String(req.params.id), patientId: req.patient!.id },
      include: { medicineOrders: { where: { status: { in: OPEN_ORDER_STATUSES } } } },
    });
    if (!rx) {
      res.status(404).json({ success: false, message: 'Prescription not found' });
      return;
    }
    if (rx.status !== 'ACTIVE' || (rx.validUntil && rx.validUntil < new Date())) {
      res.status(409).json({ success: false, message: 'This prescription is no longer valid. Please contact your doctor.' });
      return;
    }
    if (rx.medicineOrders.length) {
      res.status(409).json({ success: false, message: 'An order for this prescription is already in progress' });
      return;
    }
    const order = await prisma.medicineOrder.create({
      data: { orderId: generateCode('ORD'), patientId: req.patient!.id, prescriptionId: rx.id, patientNote: body.patientNote },
    });
    await audit(req, 'REQUEST_MEDICINES', 'MedicineOrder', order.id);
    res.status(201).json({ success: true, message: 'Order sent to the pharmacy for verification', data: order });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to place order' });
  }
});

// POST /api/v1/me/orders/:id/cancel — only before the pharmacy verifies it
router.post('/orders/:id/cancel', async (req: PatientRequest, res: Response) => {
  try {
    const result = await prisma.medicineOrder.updateMany({
      where: { id: String(req.params.id), patientId: req.patient!.id, status: 'REQUESTED' },
      data: { status: 'CANCELLED' },
    });
    if (!result.count) {
      res.status(409).json({ success: false, message: 'Order cannot be cancelled' });
      return;
    }
    res.json({ success: true, message: 'Order cancelled' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to cancel order' });
  }
});

// ── Diagnostics ─────────────────────────────────────────────────────────────

// GET /api/v1/me/diagnostics
router.get('/diagnostics', async (req: PatientRequest, res: Response) => {
  try {
    const tests = await prisma.labTest.findMany({
      where: { patientId: req.patient!.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        testId: true,
        testName: true,
        testCode: true,
        category: true,
        status: true,
        createdAt: true,
        collectionScheduledAt: true,
        collectedAt: true,
        completedAt: true,
        reviewedAt: true,
        reviewNote: true,
        price: true,
      },
    });
    const catalog = await prisma.diagnosticTest.findMany({
      where: { code: { in: [...new Set(tests.map((t) => t.testCode))] } },
      select: { code: true, preparation: true, sampleType: true, turnaroundHours: true },
    });
    const byCode = new Map(catalog.map((c) => [c.code, c]));
    res.json({ success: true, data: tests.map((t) => ({ ...t, reportId: `lab_${t.id}`, catalog: byCode.get(t.testCode) ?? null })) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch diagnostics' });
  }
});

// POST /api/v1/me/diagnostics/:id/schedule — book a sample-collection time for an ordered test
router.post('/diagnostics/:id/schedule', requireFeature('diagnostic_booking'), async (req: PatientRequest, res: Response) => {
  try {
    const { collectionAt } = z
      .object({ collectionAt: z.string().datetime({ offset: true }).transform((v) => new Date(v)) })
      .parse(req.body);
    const maxAhead = Date.now() + 60 * 86_400_000;
    if (collectionAt.getTime() < Date.now() || collectionAt.getTime() > maxAhead) {
      res.status(400).json({ success: false, message: 'Choose a time within the next 60 days' });
      return;
    }
    const result = await prisma.labTest.updateMany({
      where: { id: String(req.params.id), patientId: req.patient!.id, status: 'ORDERED' },
      data: { collectionScheduledAt: collectionAt },
    });
    if (!result.count) {
      res.status(409).json({ success: false, message: 'This test cannot be scheduled' });
      return;
    }
    res.json({ success: true, message: 'Sample collection scheduled' });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to schedule collection' });
  }
});

// ── Health history ──────────────────────────────────────────────────────────

// GET /api/v1/me/history — chronological timeline of the patient's own record
router.get('/history', async (req: PatientRequest, res: Response) => {
  try {
    const patientId = req.patient!.id;
    const [appointments, prescriptions, labs, admissions, docs, vitals] = await Promise.all([
      prisma.appointment.findMany({ where: { patientId, status: 'COMPLETED' }, include: { doctor: doctorSummary } }),
      prisma.prescription.findMany({ where: { patientId }, include: { doctor: doctorSummary, _count: { select: { items: true } } } }),
      prisma.labTest.findMany({ where: { patientId, status: 'COMPLETED' } }),
      prisma.admission.findMany({ where: { patientId } }),
      prisma.medicalDocument.findMany({ where: { patientId, isDeleted: false } }),
      prisma.vital.findMany({ where: { patientId }, orderBy: { recordedAt: 'desc' }, take: 1 }),
    ]);
    const name = (d: { user: { profile: { firstName: string; lastName: string } | null } }) =>
      d.user.profile ? `Dr. ${d.user.profile.firstName} ${d.user.profile.lastName}` : 'Doctor';

    const events = [
      ...appointments.map((a) => ({ type: 'VISIT', date: a.scheduledAt, title: `Consultation with ${name(a.doctor)}`, detail: a.diagnosis ?? null, link: null })),
      ...prescriptions.map((p) => ({ type: 'PRESCRIPTION', date: p.createdAt, title: `Prescription from ${name(p.doctor)}`, detail: `${p._count.items} item(s) · ${p.status}`, link: '/portal/prescriptions' })),
      ...labs.map((l) => ({ type: 'REPORT', date: l.completedAt ?? l.createdAt, title: `${l.testName} report`, detail: null, link: `/portal/reports?open=lab_${l.id}` })),
      ...admissions.map((a) => ({ type: 'ADMISSION', date: a.admittedAt, title: 'Hospital admission', detail: a.dischargedAt ? `Discharged ${a.dischargedAt.toISOString().slice(0, 10)}` : 'Currently admitted', link: null })),
      ...docs.map((d) => ({ type: 'UPLOAD', date: d.reportDate ?? d.createdAt, title: `Uploaded: ${d.title}`, detail: null, link: `/portal/reports?open=doc_${d.id}` })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());

    res.json({ success: true, data: { events, latestVitals: vitals[0] ?? null } });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch history' });
  }
});

// ── Consent ─────────────────────────────────────────────────────────────────

async function setConsent(patientId: string, scope: ConsentScope, granted: boolean) {
  const now = new Date();
  await prisma.patientConsent.upsert({
    where: { patientId_scope: { patientId, scope } },
    create: { patientId, scope, granted, grantedAt: granted ? now : null, revokedAt: granted ? null : now },
    update: granted ? { granted, grantedAt: now, revokedAt: null } : { granted, revokedAt: now },
  });
}

// GET /api/v1/me/consents
router.get('/consents', async (req: PatientRequest, res: Response) => {
  try {
    const rows = await prisma.patientConsent.findMany({ where: { patientId: req.patient!.id } });
    const byScope = new Map(rows.map((r) => [r.scope, r]));
    res.json({
      success: true,
      data: CONSENT_SCOPES.map((scope) => {
        const r = byScope.get(scope);
        return { scope, granted: Boolean(r?.granted), grantedAt: r?.grantedAt ?? null, revokedAt: r?.revokedAt ?? null };
      }),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch consents' });
  }
});

// PUT /api/v1/me/consents/:scope
router.put('/consents/:scope', async (req: PatientRequest, res: Response) => {
  try {
    const scope = z.enum(CONSENT_SCOPES as [ConsentScope, ...ConsentScope[]]).parse(req.params.scope);
    const { granted } = z.object({ granted: z.boolean() }).parse(req.body);
    await setConsent(req.patient!.id, scope, granted);
    await audit(req, granted ? 'GRANT_CONSENT' : 'REVOKE_CONSENT', 'PatientConsent', scope);
    res.json({ success: true, message: granted ? 'Consent granted' : 'Consent withdrawn' });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to update consent' });
  }
});

// ── AI assistant ────────────────────────────────────────────────────────────

// GET /api/v1/me/ai/status — what the UI should show before the user types anything
router.get('/ai/status', requireFeature('patient_ai_assistant'), async (req: PatientRequest, res: Response) => {
  try {
    const [assistant, reportContext] = await Promise.all([
      hasConsent(req.patient!.id, 'AI_ASSISTANT'),
      hasConsent(req.patient!.id, 'AI_REPORT_CONTEXT'),
    ]);
    res.json({ success: true, data: { configured: getAssistantClient().configured, consent: { assistant, reportContext } } });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load assistant status' });
  }
});

router.get('/ai/conversations', requireFeature('patient_ai_assistant'), async (req: PatientRequest, res: Response) => {
  try {
    const conversations = await prisma.aiConversation.findMany({
      where: { patientId: req.patient!.id },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
    res.json({ success: true, data: conversations });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load conversations' });
  }
});

router.post('/ai/conversations', requireFeature('patient_ai_assistant'), async (req: PatientRequest, res: Response) => {
  try {
    if (!(await hasConsent(req.patient!.id, 'AI_ASSISTANT'))) {
      res.status(403).json({ success: false, code: 'CONSENT_REQUIRED', message: 'Consent to use the AI assistant is required' });
      return;
    }
    const conversation = await prisma.aiConversation.create({ data: { patientId: req.patient!.id, title: 'New conversation' } });
    res.status(201).json({ success: true, data: conversation });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to start conversation' });
  }
});

router.get('/ai/conversations/:id', requireFeature('patient_ai_assistant'), async (req: PatientRequest, res: Response) => {
  try {
    const conversation = await prisma.aiConversation.findFirst({
      where: { id: String(req.params.id), patientId: req.patient!.id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conversation) {
      res.status(404).json({ success: false, message: 'Conversation not found' });
      return;
    }
    res.json({ success: true, data: conversation });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load conversation' });
  }
});

const messageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  /** Set when retrying: reuse the stored user message instead of adding a duplicate. */
  retryOfMessageId: z.string().uuid().optional(),
});

/** One AI request in flight per patient: a local model serves few requests at once. */
const aiInFlight = new Set<string>();

// POST /api/v1/me/ai/conversations/:id/messages
router.post('/ai/conversations/:id/messages', requireFeature('patient_ai_assistant'), async (req: PatientRequest, res: Response) => {
  const lockKey = req.patient!.id;
  if (aiInFlight.has(lockKey)) {
    res.status(429).json({ success: false, code: 'AI_BUSY', message: 'Please wait for the current answer before sending another message.' });
    return;
  }
  aiInFlight.add(lockKey);
  try {
    const body = messageSchema.parse(req.body);
    const patient = req.patient!;
    if (!(await hasConsent(patient.id, 'AI_ASSISTANT'))) {
      res.status(403).json({ success: false, code: 'CONSENT_REQUIRED', message: 'Consent to use the AI assistant is required' });
      return;
    }
    const conversation = await prisma.aiConversation.findFirst({ where: { id: String(req.params.id), patientId: patient.id } });
    if (!conversation) {
      res.status(404).json({ success: false, message: 'Conversation not found' });
      return;
    }

    let userMessage = body.retryOfMessageId
      ? await prisma.aiMessage.findFirst({ where: { id: body.retryOfMessageId, conversationId: conversation.id, role: 'USER' } })
      : null;
    // Screen the text the model would actually answer (the stored one on retry).
    const screen = screenForEmergency(userMessage?.content ?? body.content);
    if (!userMessage) {
      userMessage = await prisma.aiMessage.create({
        data: { conversationId: conversation.id, role: 'USER', content: body.content, emergencyFlag: screen.emergency },
      });
      if (conversation.title === 'New conversation') {
        await prisma.aiConversation.update({ where: { id: conversation.id }, data: { title: body.content.slice(0, 60) } });
      }
    }

    // Possible emergency: answer with fixed guidance and do not route to the AI.
    if (screen.emergency) {
      const system = await prisma.aiMessage.create({
        data: { conversationId: conversation.id, role: 'SYSTEM', content: EMERGENCY_GUIDANCE, emergencyFlag: true },
      });
      res.json({ success: true, data: { userMessage, replies: [system], emergency: true } });
      return;
    }

    // Kill switch: checked after the emergency screen, which must keep working while AI is paused.
    if ((await getFlagProvider().getEnvironmentFlags()).ops_ai_paused.enabled) {
      res.status(503).json({ success: false, code: 'AI_PAUSED', message: 'AI features are paused by the operations team. Your message was saved.', data: { userMessage } });
      return;
    }

    const client = getAssistantClient();
    if (!client.configured) {
      res.status(503).json({
        success: false,
        code: 'AI_NOT_CONFIGURED',
        message: 'The AI assistant service is not connected yet. Your message was saved.',
        data: { userMessage },
      });
      return;
    }

    const known = {
      names: [patient.firstName, patient.lastName],
      values: [patient.phone, patient.email, patient.patientId, patient.emergencyContact, req.user!.email],
    };
    const history = await prisma.aiMessage.findMany({
      where: { conversationId: conversation.id, role: { in: ['USER', 'ASSISTANT'] } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    let context;
    if (await hasConsent(patient.id, 'AI_REPORT_CONTEXT')) {
      const labs = await prisma.labTest.findMany({ where: { patientId: patient.id, status: 'COMPLETED' }, orderBy: { completedAt: 'desc' }, take: 10 });
      context = {
        reports: labs.map((l) => ({
          title: redactIdentifiers(l.testName, known),
          category: l.category ?? 'OTHER_LAB',
          date: (l.completedAt ?? l.createdAt).toISOString().slice(0, 10),
          results: l.results ? redactIdentifiers(l.results, known) : l.results,
          normalRange: l.normalRange,
          unit: l.unit,
        })),
        allergies: JSON.parse(patient.allergies || '[]'),
        chronicConditions: JSON.parse(patient.chronicConditions || '[]'),
      };
    }

    try {
      const reply = await client.send({
        conversationId: conversation.id,
        subjectId: subjectIdFor(req.user!.id),
        locale: 'en-IN',
        // Earlier emergency messages were answered by the local screen; the model must not
        // see them as unanswered questions. Identifiers are redacted from every turn.
        messages: history.reverse().map((m) => ({
          role: m.role === 'USER' ? 'user' : 'assistant',
          content: m.emergencyFlag && m.role === 'USER' ? '[message handled by the emergency safety screen]' : redactIdentifiers(m.content, known),
        })),
        context,
      });
      const replies = [
        await prisma.aiMessage.create({ data: { conversationId: conversation.id, role: 'ASSISTANT', content: reply.reply, emergencyFlag: reply.emergency } }),
      ];
      if (reply.emergency) {
        replies.push(await prisma.aiMessage.create({ data: { conversationId: conversation.id, role: 'SYSTEM', content: EMERGENCY_GUIDANCE, emergencyFlag: true } }));
      }
      await prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
      res.json({ success: true, data: { userMessage, replies, emergency: reply.emergency, suggestConsultation: reply.suggestConsultation } });
    } catch (error) {
      const code = error instanceof AssistantError ? error.code : 'UPSTREAM_ERROR';
      res.status(code === 'TIMEOUT' ? 504 : 502).json({
        success: false,
        code: `AI_${code}`,
        message: code === 'TIMEOUT' ? 'The assistant took too long to respond. You can retry.' : 'The assistant is unavailable right now. You can retry.',
        data: { userMessage },
      });
    }
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(res, error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  } finally {
    aiInFlight.delete(lockKey);
  }
});

export default router;
