import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);

// GET /api/v1/doctors
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const search = req.query.search as string;
    const departmentId = req.query.departmentId as string;

    const where: Record<string, unknown> = { isAvailable: true };
    if (departmentId) where.departmentId = departmentId;
    if (search) {
      where.OR = [
        { specialization: { contains: search, mode: 'insensitive' } },
        { user: { profile: { firstName: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const doctors = await prisma.doctor.findMany({
      where,
      include: {
        user: { include: { profile: true } },
        department: true,
        schedules: { where: { isActive: true } },
        _count: { select: { appointments: true } },
      },
    });

    res.json({ success: true, data: doctors });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch doctors' });
  }
});

// GET /api/v1/doctors/:id
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const doctor = await prisma.doctor.findUnique({
      where: { id: req.params.id as string },
      include: {
        user: { include: { profile: true } },
        department: true,
        schedules: true,
        appointments: {
          take: 10,
          orderBy: { scheduledAt: 'desc' },
          include: { patient: { select: { firstName: true, lastName: true, patientId: true } } },
        },
        _count: { select: { appointments: true, prescriptions: true } },
      },
    });

    if (!doctor) {
      res.status(404).json({ success: false, message: 'Doctor not found' });
      return;
    }

    res.json({ success: true, data: doctor });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch doctor' });
  }
});

export default router;
