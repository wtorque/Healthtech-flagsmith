import { Router, Response } from 'express';
import { createHmac } from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';
import { generateCode } from '../lib/ids';
import { audit } from '../lib/audit';
import { createNotification } from '../lib/notify';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const LAB_STATUSES = ['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING', 'COMPLETED', 'CANCELLED'];
/** Roles that see result values in the lab queue. Doctors read results through /clinical (consent-checked). */
const RESULT_ROLES = ['ADMIN', 'LAB_TECH'];
const MAX_PAGE_SIZE = 200;

/** Positive integer from a query value, clamped to [min, max]; falls back on garbage. */
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

// GET /api/v1/lab?status=&page=&limit=
// Lab desk, plus nursing for sample status. Doctors read results through /clinical.
router.get('/', authorize('ADMIN', 'LAB_TECH', 'NURSE'), async (req: AuthRequest, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' && LAB_STATUSES.includes(req.query.status) ? req.query.status : undefined;
    const limit = clampInt(req.query.limit, MAX_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const page = clampInt(req.query.page, 1, 1, 10_000);
    const labTests = await prisma.labTest.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        patient: { select: { firstName: true, lastName: true, patientId: true } },
      },
    });
    const showResults = RESULT_ROLES.includes(req.user!.role);
    res.json({
      success: true,
      data: showResults ? labTests : labTests.map((t) => ({ ...t, results: null, remarks: null, normalRange: null, unit: null, reviewNote: null, reportUrl: null })),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch lab tests' });
  }
});

// GET /api/v1/lab/catalog — orderable diagnostic tests
router.get('/catalog', async (_req: AuthRequest, res: Response) => {
  try {
    const tests = await prisma.diagnosticTest.findMany({ where: { isActive: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    res.json({ success: true, data: tests });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch test catalog' });
  }
});

const orderSchema = z.object({
  patientId: z.string().uuid(),
  appointmentId: z.string().uuid().optional(),
  testCode: z.string().min(1).max(40),
  remarks: z.string().max(1000).optional(),
});

// POST /api/v1/lab — order a test from the catalogue
router.post('/', authorize('ADMIN', 'DOCTOR', 'LAB_TECH'), async (req: AuthRequest, res: Response) => {
  try {
    const body = orderSchema.parse(req.body);
    const [patient, catalog] = await Promise.all([
      prisma.patient.findUnique({ where: { id: body.patientId } }),
      prisma.diagnosticTest.findUnique({ where: { code: body.testCode } }),
    ]);
    if (!patient || !patient.isActive) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    if (req.user!.role === 'DOCTOR') {
      // Doctors order tests only for patients they are treating.
      const doctor = await prisma.doctor.findUnique({ where: { userId: req.user!.id } });
      const relationship = doctor
        ? await prisma.appointment.findFirst({ where: { doctorId: doctor.id, patientId: patient.id, status: { notIn: ['CANCELLED', 'REQUESTED'] } } })
        : null;
      if (!relationship) {
        res.status(403).json({ success: false, code: 'NO_CARE_RELATIONSHIP', message: 'You can only order tests for your own patients' });
        return;
      }
    }
    if (!catalog || !catalog.isActive) {
      res.status(400).json({ success: false, message: 'Unknown test code' });
      return;
    }
    const test = await prisma.labTest.create({
      data: {
        testId: generateCode('LAB'),
        patientId: patient.id,
        appointmentId: body.appointmentId,
        testName: catalog.name,
        testCode: catalog.code,
        category: catalog.category,
        price: catalog.price,
        remarks: body.remarks,
        orderedById: req.user!.id,
      },
    });
    await audit(req, 'ORDER_TEST', 'LabTest', test.id, { testCode: catalog.code });
    if (patient.userId) {
      await createNotification(patient.userId, 'LAB_ORDERED', 'Diagnostic test ordered', `${catalog.name} has been ordered for you.`, '/portal/diagnostics');
    }
    res.status(201).json({ success: true, message: 'Lab test ordered', data: test });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create lab test' });
  }
});

const STATUS_FLOW: Record<string, string[]> = {
  ORDERED: ['SAMPLE_COLLECTED', 'CANCELLED'],
  SAMPLE_COLLECTED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

// PATCH /api/v1/lab/:id/status — advance the sample lifecycle
router.patch('/:id/status', authorize('ADMIN', 'LAB_TECH'), async (req: AuthRequest, res: Response) => {
  try {
    const { status } = z.object({ status: z.enum(['SAMPLE_COLLECTED', 'PROCESSING', 'CANCELLED']) }).parse(req.body);
    const test = await prisma.labTest.findUnique({ where: { id: String(req.params.id) } });
    if (!test) {
      res.status(404).json({ success: false, message: 'Lab test not found' });
      return;
    }
    if (!STATUS_FLOW[test.status]?.includes(status)) {
      res.status(409).json({ success: false, message: `Cannot move a ${test.status} test to ${status}` });
      return;
    }
    // Conditional on the status we checked: a cancel must not overwrite results saved meanwhile.
    const r = await prisma.labTest.updateMany({
      where: { id: test.id, status: test.status },
      data: { status, ...(status === 'SAMPLE_COLLECTED' && { collectedAt: new Date() }) },
    });
    if (!r.count) {
      res.status(409).json({ success: false, message: 'This test was updated by someone else. Reload and try again.' });
      return;
    }
    const updated = await prisma.labTest.findUniqueOrThrow({ where: { id: test.id } });
    await audit(req, 'UPDATE_TEST_STATUS', 'LabTest', test.id, { status });
    res.json({ success: true, message: 'Status updated', data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
});

const resultsSchema = z.object({
  results: z.string().min(1).max(5000),
  normalRange: z.string().max(200).optional(),
  unit: z.string().max(40).optional(),
  remarks: z.string().max(2000).optional(),
  /** Required when changing results that were already reported (status COMPLETED). */
  amendReason: z.string().trim().min(5).max(300).optional(),
  /** The `completedAt` the amender was looking at; a newer amendment makes the request stale. */
  expectedCompletedAt: z.string().datetime().optional(),
});

/**
 * Keyed fingerprint of the reported values: lets an investigator check a claimed original against the
 * audit log. Keyed because results are short and guessable. It cannot recover the old values.
 */
const fingerprint = (values: (string | null)[]) =>
  createHmac('sha256', `lab-amend:${process.env.JWT_SECRET}`).update(JSON.stringify(values)).digest('hex').slice(0, 32);

// PATCH /api/v1/lab/:id/results — enter results (or amend reported ones); makes the report available to the patient
router.patch('/:id/results', authorize('ADMIN', 'LAB_TECH'), async (req: AuthRequest, res: Response) => {
  try {
    const { amendReason, expectedCompletedAt, ...body } = resultsSchema.parse(req.body);
    const existing = await prisma.labTest.findUnique({
      where: { id: String(req.params.id) },
      include: { patient: { select: { userId: true } } },
    });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Lab test not found' });
      return;
    }
    const amending = existing.status === 'COMPLETED';
    if (!amending && existing.status !== 'SAMPLE_COLLECTED' && existing.status !== 'PROCESSING') {
      res.status(409).json({ success: false, message: `Cannot enter results for a test that is ${existing.status.toLowerCase().replace(/_/g, ' ')}` });
      return;
    }
    if (amending && !amendReason) {
      res.status(400).json({ success: false, message: 'These results were already reported. Give a reason (5-300 characters) to amend them.' });
      return;
    }
    if (amending && expectedCompletedAt && existing.completedAt?.toISOString() !== expectedCompletedAt) {
      res.status(409).json({ success: false, message: 'This report was amended by someone else. Reload and try again.' });
      return;
    }
    const now = new Date();
    // Conditional on the status we checked, so a concurrent update or cancel cannot be overwritten.
    const r = await prisma.labTest.updateMany({
      where: { id: existing.id, status: existing.status, completedAt: existing.completedAt, reviewedAt: existing.reviewedAt },
      data: {
        ...body,
        status: 'COMPLETED',
        completedAt: now,
        collectedAt: existing.collectedAt ?? now,
        // An amended report needs a fresh doctor review.
        ...(amending && { reviewedAt: null, reviewedById: null, reviewNote: null }),
      },
    });
    if (!r.count) {
      res.status(409).json({ success: false, message: 'This test was updated by someone else. Reload and try again.' });
      return;
    }
    const test = await prisma.labTest.findUniqueOrThrow({ where: { id: existing.id } });
    if (amending) {
      await audit(req, 'AMEND_LAB_RESULTS', 'LabTest', test.id, {
        reason: amendReason ?? null,
        previousValuesHmac: fingerprint([existing.results, existing.normalRange, existing.unit, existing.remarks]),
        previousResultsLength: existing.results?.length ?? 0,
        previousCompletedAt: existing.completedAt?.toISOString() ?? null,
        wasReviewed: Boolean(existing.reviewedAt),
      });
    } else {
      await audit(req, 'ENTER_RESULTS', 'LabTest', test.id);
    }
    if (existing.patient.userId) {
      await createNotification(
        existing.patient.userId,
        'REPORT_READY',
        amending ? 'Report updated' : 'Report available',
        amending ? `Your ${test.testName} report was updated.` : `Your ${test.testName} report is ready.`,
        '/portal/reports',
      );
    }
    res.json({ success: true, message: amending ? 'Results amended' : 'Results updated', data: test });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update results' });
  }
});

export default router;
