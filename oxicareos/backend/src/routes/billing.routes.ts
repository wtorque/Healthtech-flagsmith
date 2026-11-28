import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

// GET /api/v1/billing
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const status = req.query.status as string;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (status) where.status = status;

    const [bills, total] = await Promise.all([
      prisma.bill.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          patient: { select: { firstName: true, lastName: true, patientId: true } },
          payments: { take: 1, orderBy: { paidAt: 'desc' } },
          _count: { select: { items: true, payments: true } },
        },
      }),
      prisma.bill.count({ where }),
    ]);

    res.json({
      success: true,
      data: bills,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bills' });
  }
});

// POST /api/v1/billing
router.post('/', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const { patientId, items, discount, tax, dueDate, notes } = req.body;

    const count = await prisma.bill.count();
    const billId = `BILL-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    const totalAmount = items.reduce((sum: number, item: { quantity: number; unitPrice: number }) => 
      sum + item.quantity * item.unitPrice, 0
    );

    const bill = await prisma.bill.create({
      data: {
        billId,
        patientId,
        totalAmount,
        discount: discount || 0,
        tax: tax || 0,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        notes,
        items: {
          create: items.map((item: { description: string; quantity: number; unitPrice: number; category: string }) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.quantity * item.unitPrice,
            category: item.category,
          })),
        },
      },
      include: { items: true, patient: true },
    });

    res.status(201).json({ success: true, message: 'Bill created', data: bill });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to create bill' });
  }
});

// POST /api/v1/billing/:id/payment
router.post('/:id/payment', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const { amount, method, transactionId, notes } = req.body;

    const bill = await prisma.bill.findUnique({ where: { id: req.params.id as string } });
    if (!bill) {
      res.status(404).json({ success: false, message: 'Bill not found' });
      return;
    }

    const newPaidAmount = Number(bill.paidAmount) + Number(amount);
    const newStatus = newPaidAmount >= Number(bill.totalAmount) ? 'PAID' : 'PARTIALLY_PAID';

    const [payment] = await prisma.$transaction([
      prisma.payment.create({
        data: { billId: bill.id, amount, method, transactionId, notes },
      }),
      prisma.bill.update({
        where: { id: bill.id },
        data: { paidAmount: newPaidAmount, status: newStatus },
      }),
    ]);

    res.status(201).json({ success: true, message: 'Payment recorded', data: payment });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to record payment' });
  }
});

export default router;
