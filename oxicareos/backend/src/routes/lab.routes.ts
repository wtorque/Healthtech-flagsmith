import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);

router.get('/', async (_req, res) => {
  try {
    const labTests = await prisma.labTest.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        patient: { select: { firstName: true, lastName: true, patientId: true } },
      },
    });
    res.json({ success: true, data: labTests });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch lab tests' });
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const count = await prisma.labTest.count();
    const testId = `LAB-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const test = await prisma.labTest.create({
      data: { ...req.body, testId, orderedById: req.user!.id },
    });
    res.status(201).json({ success: true, message: 'Lab test created', data: test });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to create lab test' });
  }
});

router.patch('/:id/results', async (req: AuthRequest, res: Response) => {
  try {
    const test = await prisma.labTest.update({
      where: { id: req.params.id as string },
      data: {
        results: req.body.results,
        normalRange: req.body.normalRange,
        unit: req.body.unit,
        remarks: req.body.remarks,
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    res.json({ success: true, message: 'Results updated', data: test });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update results' });
  }
});

export default router;
