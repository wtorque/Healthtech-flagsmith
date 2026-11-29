import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { audit } from '../lib/audit';
import { generateCode } from '../lib/ids';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

/**
 * Billing desk. Financial records are visible only to ADMIN and RECEPTIONIST (billing counter);
 * clinical staff do not need them. Amounts are validated server-side; totals are recomputed here,
 * never trusted from the client. Payable = items total − discount + tax.
 */
const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);
router.use(authorize('ADMIN', 'RECEPTIONIST'));

const money = (n: number) => Math.round(n * 100) / 100;
const payable = (b: { totalAmount: number; discount: number; tax: number }) => money(b.totalAmount - b.discount + b.tax);

const pageParams = (q: Record<string, unknown>) => {
  const page = Math.max(1, Math.min(10_000, parseInt(String(q.page ?? '1'), 10) || 1));
  const limit = Math.max(1, Math.min(100, parseInt(String(q.limit ?? '20'), 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};
const BILL_STATUSES = ['PENDING', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;

// GET /api/v1/billing
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const status = (BILL_STATUSES as readonly string[]).includes(String(req.query.status)) ? String(req.query.status) : undefined;
    const where = status ? { status } : {};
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
      data: bills.map((b) => ({ ...b, payable: payable(b), balance: money(payable(b) - b.paidAmount) })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch bills' });
  }
});

const createBillSchema = z.object({
  patientId: z.string().uuid(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(200),
        quantity: z.number().int().positive().max(10_000),
        unitPrice: z.number().nonnegative().max(10_000_000),
        category: z.string().trim().min(1).max(60),
      }),
    )
    .min(1)
    .max(100),
  discount: z.number().nonnegative().max(10_000_000).default(0),
  tax: z.number().nonnegative().max(10_000_000).default(0),
  dueDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  notes: z.string().max(1000).optional(),
});

// POST /api/v1/billing
router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const body = createBillSchema.parse(req.body);
    const patient = await prisma.patient.findUnique({ where: { id: body.patientId }, select: { id: true, isActive: true } });
    if (!patient?.isActive) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    const totalAmount = money(body.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0));
    if (body.discount > totalAmount) {
      res.status(400).json({ success: false, message: 'Discount cannot exceed the bill total' });
      return;
    }
    const bill = await prisma.bill.create({
      data: {
        billId: generateCode('BILL'),
        patientId: body.patientId,
        totalAmount,
        discount: money(body.discount),
        tax: money(body.tax),
        dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
        notes: body.notes,
        items: { create: body.items.map((i) => ({ ...i, total: money(i.quantity * i.unitPrice) })) },
      },
      include: { items: true, patient: { select: { firstName: true, lastName: true, patientId: true } } },
    });
    await audit(req, 'CREATE_BILL', 'Bill', bill.id, { payable: payable(bill) });
    res.status(201).json({ success: true, message: 'Bill created', data: { ...bill, payable: payable(bill), balance: payable(bill) } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create bill' });
  }
});

const paymentSchema = z.object({
  amount: z.number().positive().max(10_000_000),
  method: z.enum(['CASH', 'CARD', 'UPI', 'NET_BANKING', 'INSURANCE', 'CHEQUE']),
  transactionId: z.string().trim().max(100).optional(),
  notes: z.string().max(500).optional(),
});

// POST /api/v1/billing/:id/payment — amount must not exceed the outstanding balance
router.post('/:id/payment', async (req: AuthRequest, res: Response) => {
  try {
    const body = paymentSchema.parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findUnique({ where: { id: String(req.params.id) } });
      if (!bill) return { status: 404 as const, message: 'Bill not found' };
      if (bill.status === 'CANCELLED') return { status: 409 as const, message: 'This bill is cancelled' };
      const balance = money(payable(bill) - bill.paidAmount);
      if (balance <= 0) return { status: 409 as const, message: 'This bill is already fully paid' };
      if (body.amount > balance + 0.001) return { status: 400 as const, message: `Amount exceeds the outstanding balance of ₹${balance}` };
      const paidAmount = money(bill.paidAmount + body.amount);
      const payment = await tx.payment.create({ data: { billId: bill.id, ...body } });
      await tx.bill.update({ where: { id: bill.id }, data: { paidAmount, status: paidAmount >= payable(bill) - 0.001 ? 'PAID' : 'PARTIALLY_PAID' } });
      return { status: 201 as const, payment, balance: money(payable(bill) - paidAmount) };
    });
    if (result.status !== 201) {
      res.status(result.status).json({ success: false, message: result.message });
      return;
    }
    await audit(req, 'RECORD_PAYMENT', 'Bill', String(req.params.id), { amount: body.amount, method: body.method });
    res.status(201).json({ success: true, message: 'Payment recorded', data: { ...result.payment, balance: result.balance } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to record payment' });
  }
});

export default router;
