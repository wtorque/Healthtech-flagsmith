import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);

router.get('/', async (_req, res) => {
  try {
    const rooms = await prisma.room.findMany({
      include: {
        department: { select: { name: true } },
        _count: { select: { admissions: true } },
      },
      orderBy: { roomNumber: 'asc' },
    });
    res.json({ success: true, data: rooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch rooms' });
  }
});

export default router;
