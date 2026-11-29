import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';
import { audit } from '../lib/audit';
import { createNotification } from '../lib/notify';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

// GET /api/v1/pharmacy/medicines
router.get('/medicines', async (req: AuthRequest, res: Response) => {
  try {
    const search = req.query.search as string;
    const lowStock = req.query.lowStock === 'true';

    const where: Record<string, unknown> = { isActive: true };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' as const } },
        { genericName: { contains: search, mode: 'insensitive' as const } },
        { category: { contains: search, mode: 'insensitive' as const } },
      ];
    }

    let medicines = await prisma.medicine.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    if (lowStock) {
      medicines = medicines.filter(m => m.stockQuantity <= m.reorderLevel);
    }

    res.json({ success: true, data: medicines });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch medicines' });
  }
});

// GET /api/v1/pharmacy/low-stock
router.get('/low-stock', async (_req: AuthRequest, res: Response) => {
  try {
    // Low = at or below each medicine's own reorder level.
    const all = await prisma.medicine.findMany({ where: { isActive: true }, orderBy: { stockQuantity: 'asc' } });
    res.json({ success: true, data: all.filter((m) => m.stockQuantity <= m.reorderLevel) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch low stock medicines' });
  }
});

const medicineSchema = z.object({
  name: z.string().min(2).max(120),
  genericName: z.string().max(120).optional(),
  category: z.string().min(2).max(60),
  manufacturer: z.string().max(120).optional(),
  unit: z.string().min(1).max(30),
  stockQuantity: z.number().int().min(0).optional(),
  reorderLevel: z.number().int().min(0).optional(),
  purchasePrice: z.number().min(0),
  sellingPrice: z.number().min(0),
  expiryDate: z.string().transform((v) => new Date(v)).optional(),
  batchNumber: z.string().max(60).optional(),
  requiresPrescription: z.boolean().optional(),
});

// POST /api/v1/pharmacy/medicines
router.post('/medicines', authorize('ADMIN', 'PHARMACIST'), async (req: AuthRequest, res: Response) => {
  try {
    const medicine = await prisma.medicine.create({ data: medicineSchema.parse(req.body) });
    res.status(201).json({ success: true, message: 'Medicine added', data: medicine });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to add medicine' });
  }
});

// POST /api/v1/pharmacy/medicines/reorder — restock low items (or the given ids) to a target level.
// Demo procurement: records the restock immediately; a real deployment would raise a purchase order.
router.post('/medicines/reorder', authorize('ADMIN', 'PHARMACIST'), async (req: AuthRequest, res: Response) => {
  try {
    const { ids, targetMultiplier } = z
      .object({ ids: z.array(z.string().uuid()).max(500).optional(), targetMultiplier: z.number().min(1).max(10).default(2) })
      .parse(req.body ?? {});
    const all = await prisma.medicine.findMany({ where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) } });
    const due = ids ? all : all.filter((m) => m.stockQuantity <= m.reorderLevel);
    const restocked = [];
    for (const m of due) {
      const target = Math.max(m.reorderLevel * targetMultiplier, m.reorderLevel + 1);
      const add = Math.max(0, Math.ceil(target - m.stockQuantity));
      if (!add) continue;
      const updated = await prisma.medicine.update({ where: { id: m.id }, data: { stockQuantity: { increment: add } } });
      restocked.push({ id: m.id, name: m.name, added: add, stockQuantity: updated.stockQuantity });
    }
    await audit(req, 'PHARMACY_REORDER', 'Medicine', undefined, { items: restocked.length });
    res.json({ success: true, message: restocked.length ? `Restocked ${restocked.length} medicine(s)` : 'Nothing needs reordering', data: restocked });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to reorder' });
  }
});

// PATCH /api/v1/pharmacy/medicines/:id/stock
router.patch('/medicines/:id/stock', authorize('ADMIN', 'PHARMACIST'), async (req: AuthRequest, res: Response) => {
  try {
    const { quantity, operation } = z
      .object({ quantity: z.number().int().positive().max(100000), operation: z.enum(['add', 'subtract']) })
      .parse(req.body);
    const id = String(req.params.id);

    // Atomic increment/decrement: concurrent updates cannot overwrite each other.
    const updated =
      operation === 'add'
        ? await prisma.medicine.update({ where: { id }, data: { stockQuantity: { increment: quantity } } })
        : await prisma.medicine
            .updateMany({ where: { id, stockQuantity: { gte: quantity } }, data: { stockQuantity: { decrement: quantity } } })
            .then(async (r) => (r.count ? prisma.medicine.findUnique({ where: { id } }) : null));

    if (!updated) {
      res.status(409).json({ success: false, message: 'Medicine not found or insufficient stock' });
      return;
    }
    res.json({ success: true, message: 'Stock updated', data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update stock' });
  }
});

// =============================================
// PRESCRIPTION ORDERS (fulfilment queue)
// Demonstration workflow: real dispensing depends on a licensed pharmacy partner.
// =============================================

const orderInclude = {
  patient: { select: { firstName: true, lastName: true, patientId: true, userId: true } },
  prescription: {
    include: {
      items: { include: { medicine: { select: { name: true, unit: true, stockQuantity: true, requiresPrescription: true } } } },
      doctor: { include: { user: { select: { profile: { select: { firstName: true, lastName: true } } } } } },
    },
  },
} as const;

// GET /api/v1/pharmacy/orders?status=
router.get('/orders', authorize('ADMIN', 'PHARMACIST'), async (req: AuthRequest, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const orders = await prisma.medicineOrder.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: orderInclude,
    });
    res.json({ success: true, data: orders.map(({ patient: { userId: _u, ...patient }, ...o }) => ({ ...o, patient })) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
});

const ORDER_FLOW: Record<string, string[]> = {
  REQUESTED: ['VERIFIED', 'REJECTED'],
  VERIFIED: ['READY', 'REJECTED'],
  READY: ['DISPENSED', 'REJECTED'], // e.g. the prescription expired before pickup
  DISPENSED: [],
  REJECTED: [],
  CANCELLED: [],
};

const ORDER_MESSAGES: Record<string, string> = {
  VERIFIED: 'Your prescription order was verified by the pharmacy.',
  READY: 'Your medicines are ready for pickup.',
  DISPENSED: 'Your medicines have been dispensed.',
  REJECTED: 'The pharmacy could not fulfil your order. Please check the note.',
};

/** A transition that lost a race or hit a business rule. Message is safe to show the client. */
class OrderConflict extends Error {}

function prescriptionUsable(rx: { status: string; validUntil: Date | null }): boolean {
  return rx.status === 'ACTIVE' && (!rx.validUntil || rx.validUntil >= new Date());
}

// PATCH /api/v1/pharmacy/orders/:id/status
router.patch('/orders/:id/status', authorize('ADMIN', 'PHARMACIST'), async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({ status: z.enum(['VERIFIED', 'READY', 'DISPENSED', 'REJECTED']), pharmacistNote: z.string().max(500).optional() })
      .parse(req.body);
    const order = await prisma.medicineOrder.findUnique({ where: { id: String(req.params.id) }, include: orderInclude });
    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }
    if (!ORDER_FLOW[order.status]?.includes(body.status)) {
      res.status(409).json({ success: false, message: `Cannot move a ${order.status} order to ${body.status}` });
      return;
    }
    if (body.status === 'VERIFIED' || body.status === 'DISPENSED') {
      if (!prescriptionUsable(order.prescription)) {
        res.status(409).json({ success: false, message: 'Prescription is no longer valid' });
        return;
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Claim the transition first: the row lock serialises concurrent requests, and a second
      // click sees the new status and matches nothing — so stock is never deducted twice.
      const claimed = await tx.medicineOrder.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: body.status, pharmacistNote: body.pharmacistNote, handledById: req.user!.id },
      });
      if (!claimed.count) throw new OrderConflict('Order was already updated');
      if (body.status === 'DISPENSED') {
        // Re-check the prescription inside the transaction (it may have expired or been used).
        const rx = await tx.prescription.updateMany({
          where: { id: order.prescriptionId, status: 'ACTIVE', OR: [{ validUntil: null }, { validUntil: { gte: new Date() } }] },
          data: { status: 'COMPLETED' },
        });
        if (!rx.count) throw new OrderConflict('Prescription is no longer valid');
        // Deduct stock for every item, all-or-nothing.
        for (const item of order.prescription.items) {
          const r = await tx.medicine.updateMany({
            where: { id: item.medicineId, stockQuantity: { gte: item.quantity } },
            data: { stockQuantity: { decrement: item.quantity } },
          });
          if (!r.count) throw new OrderConflict(`Insufficient stock: ${item.medicine.name}`);
        }
      }
      return tx.medicineOrder.findUniqueOrThrow({ where: { id: order.id } });
    });

    await audit(req, 'UPDATE_ORDER_STATUS', 'MedicineOrder', order.id, { status: body.status });
    if (order.patient.userId) {
      await createNotification(order.patient.userId, 'PHARMACY_ORDER', 'Pharmacy order update', ORDER_MESSAGES[body.status], '/portal/prescriptions');
    }
    res.json({ success: true, message: 'Order updated', data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    if (error instanceof OrderConflict) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update order' });
  }
});

export default router;
