import { Router, Response } from 'express';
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

// GET /api/v1/lab?status=
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const labTests = await prisma.labTest.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        patient: { select: { firstName: true, lastName: true, patientId: true } },
      },
    });
    res.json({ success: true, data: labTests });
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
    const updated = await prisma.labTest.update({
      where: { id: test.id },
      data: { status, ...(status === 'SAMPLE_COLLECTED' && { collectedAt: new Date() }) },
    });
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
});

// PATCH /api/v1/lab/:id/results — enter results; makes the report available to the patient
router.patch('/:id/results', authorize('ADMIN', 'LAB_TECH'), async (req: AuthRequest, res: Response) => {
  try {
    const body = resultsSchema.parse(req.body);
    const existing = await prisma.labTest.findUnique({
      where: { id: String(req.params.id) },
      include: { patient: { select: { userId: true } } },
    });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Lab test not found' });
      return;
    }
    if (existing.status === 'CANCELLED') {
      res.status(409).json({ success: false, message: 'Cannot enter results for a cancelled test' });
      return;
    }
    const test = await prisma.labTest.update({
      where: { id: existing.id },
      data: { ...body, status: 'COMPLETED', completedAt: new Date(), collectedAt: existing.collectedAt ?? new Date() },
    });
    await audit(req, 'ENTER_RESULTS', 'LabTest', test.id);
    if (existing.patient.userId) {
      await createNotification(existing.patient.userId, 'REPORT_READY', 'Report available', `Your ${test.testName} report is ready.`, '/portal/reports');
    }
    res.json({ success: true, message: 'Results updated', data: test });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update results' });
  }
});

export default router;
