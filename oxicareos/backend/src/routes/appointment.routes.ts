import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

// GET /api/v1/appointments
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const status = req.query.status as string;
    const doctorId = req.query.doctorId as string;
    const date = req.query.date as string;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (doctorId) where.doctorId = doctorId;
    if (date) {
      const start = new Date(date);
      const end = new Date(date);
      end.setDate(end.getDate() + 1);
      where.scheduledAt = { gte: start, lt: end };
    }

    // Doctors can only see their own appointments
    if (req.user?.role === 'DOCTOR') {
      const doctor = await prisma.doctor.findUnique({ where: { userId: req.user.id } });
      if (doctor) where.doctorId = doctor.id;
    }

    const [appointments, total] = await Promise.all([
      prisma.appointment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { scheduledAt: 'asc' },
        include: {
          patient: { select: { id: true, firstName: true, lastName: true, patientId: true, phone: true } },
          doctor: {
            include: {
              user: { select: { profile: { select: { firstName: true, lastName: true, avatar: true } } } },
              department: { select: { name: true } },
            },
          },
          room: { select: { roomNumber: true, type: true } },
        },
      }),
      prisma.appointment.count({ where }),
    ]);

    res.json({
      success: true,
      data: appointments,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch appointments' });
  }
});

const appointmentSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  type: z.enum(['CONSULTATION', 'FOLLOW_UP', 'EMERGENCY', 'ROUTINE_CHECKUP', 'SPECIALIST', 'PROCEDURE', 'LAB_TEST', 'RADIOLOGY']).optional(),
  scheduledAt: z.string().transform(str => new Date(str)),
  duration: z.number().optional(),
  notes: z.string().optional(),
  symptoms: z.string().optional(),
  roomId: z.string().uuid().optional(),
});

// POST /api/v1/appointments
router.post('/', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const body = appointmentSchema.parse(req.body);

    // Generate appointment ID
    const count = await prisma.appointment.count();
    const appointmentId = `APT-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    const appointment = await prisma.appointment.create({
      data: { ...body, appointmentId },
      include: {
        patient: { select: { firstName: true, lastName: true } },
        doctor: { include: { user: { select: { id: true, email: true, role: true, profile: true } } } }, // never password hashes or tokens
      },
    });

    // Emit real-time notification
    const io = req.app.get('io');
    if (io) {
      io.to(`role:DOCTOR`).emit('appointment:new', appointment);
    }

    res.status(201).json({ success: true, message: 'Appointment created', data: appointment });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create appointment' });
  }
});

// PATCH /api/v1/appointments/:id/status
router.patch('/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const { status, cancelReason } = req.body;

    const appointment = await prisma.appointment.update({
      where: { id: req.params.id as string },
      data: { status, ...(cancelReason && { cancelReason }) },
    });

    res.json({ success: true, message: 'Appointment status updated', data: appointment });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update appointment' });
  }
});

// DELETE /api/v1/appointments/:id
router.delete('/:id', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.appointment.update({
      where: { id: req.params.id as string },
      data: { status: 'CANCELLED' },
    });

    res.json({ success: true, message: 'Appointment cancelled' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to cancel appointment' });
  }
});

export default router;
