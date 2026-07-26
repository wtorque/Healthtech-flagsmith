import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);

// GET /api/v1/pharmacy/medicines
router.get('/medicines', async (req: AuthRequest, res: Response) => {
  try {
    const search = req.query.search as string;
    const lowStock = req.query.lowStock === 'true';

    const where: Record<string, unknown> = { isActive: true };
    if (lowStock) where.stockQuantity = { lte: prisma.medicine.fields.reorderLevel };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { genericName: { contains: search, mode: 'insensitive' } },
        { category: { contains: search, mode: 'insensitive' } },
      ];
    }

    const medicines = await prisma.medicine.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    res.json({ success: true, data: medicines });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch medicines' });
  }
});

// GET /api/v1/pharmacy/low-stock
router.get('/low-stock', async (_req: AuthRequest, res: Response) => {
  try {
    const medicines = await prisma.medicine.findMany({
      where: {
        isActive: true,
        stockQuantity: { lte: 50 },
      },
      orderBy: { stockQuantity: 'asc' },
    });

    res.json({ success: true, data: medicines });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch low stock medicines' });
  }
});

// POST /api/v1/pharmacy/medicines
router.post('/medicines', async (req: AuthRequest, res: Response) => {
  try {
    const medicine = await prisma.medicine.create({ data: req.body });
    res.status(201).json({ success: true, message: 'Medicine added', data: medicine });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to add medicine' });
  }
});

// PATCH /api/v1/pharmacy/medicines/:id/stock
router.patch('/medicines/:id/stock', async (req: AuthRequest, res: Response) => {
  try {
    const { quantity, operation } = req.body; // operation: 'add' | 'subtract'
    const medicine = await prisma.medicine.findUnique({ where: { id: req.params.id as string } });

    if (!medicine) {
      res.status(404).json({ success: false, message: 'Medicine not found' });
      return;
    }

    const newStock = operation === 'subtract'
      ? medicine.stockQuantity - quantity
      : medicine.stockQuantity + quantity;

    const updated = await prisma.medicine.update({
      where: { id: req.params.id as string },
      data: { stockQuantity: Math.max(0, newStock) },
    });

    res.json({ success: true, message: 'Stock updated', data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update stock' });
  }
});

export default router;
