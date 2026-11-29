import { generateCode } from '../lib/ids';
import { audit } from '../lib/audit';
import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const APPOINTMENT_STATUSES = ['REQUESTED', 'SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

// GET /api/v1/appointments
// Appointments (with symptoms) are clinical data: front desk, nursing and doctors only.
// A doctor sees only their own appointments.
router.get('/', authorize('ADMIN', 'RECEPTIONIST', 'NURSE', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const page = Math.max(1, Math.min(10_000, parseInt(req.query.page as string, 10) || 1));
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit as string, 10) || 20));
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : undefined;
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (status && APPOINTMENT_STATUSES.includes(status as (typeof APPOINTMENT_STATUSES)[number])) where.status = status;
    if (doctorId) where.doctorId = doctorId;
    if (req.user!.role === 'DOCTOR') {
      const me = await prisma.doctor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      where.doctorId = me?.id ?? '00000000-0000-0000-0000-000000000000';
    }
    if (date) {
      const start = new Date(`${date}T00:00:00+05:30`);
      const end = new Date(start.getTime() + 86_400_000);
      where.scheduledAt = { gte: start, lt: end };
    }

    // Doctors can only see their own appointments
    const [appointments, total] = await Promise.all([
      prisma.appointment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { scheduledAt: 'asc' },
        // Clinical free text (notes, diagnosis, triage brief) is NOT listed here; doctors read it in
        // the consent-gated clinical workspace.
        select: {
          id: true, appointmentId: true, patientId: true, doctorId: true, type: true, status: true,
          scheduledAt: true, duration: true, followUpDate: true, cancelReason: true, requestedByPatient: true,
          triageUrgencyTier: true, createdAt: true, updatedAt: true,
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
  scheduledAt: z
    .string()
    .transform((str) => new Date(str))
    .refine((d) => !Number.isNaN(d.getTime()), 'Invalid date/time')
    .refine((d) => d.getTime() > Date.now() - 15 * 60_000, 'Appointment time is in the past'),
  duration: z.number().int().min(5).max(480).optional(),
  notes: z.string().max(2000).optional(),
  symptoms: z.string().max(2000).optional(),
  roomId: z.string().uuid().optional(),
});

// POST /api/v1/appointments
router.post('/', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const body = appointmentSchema.parse(req.body);

    // A doctor may only book into their OWN diary (otherwise booking would self-grant a care
    // relationship and with it access to another clinician's patient record).
    if (req.user!.role === 'DOCTOR') {
      const me = await prisma.doctor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      if (!me || me.id !== body.doctorId) {
        res.status(403).json({ success: false, message: 'Doctors can only book appointments in their own schedule' });
        return;
      }
    }
    const [patient, doctor] = await Promise.all([
      prisma.patient.findUnique({ where: { id: body.patientId }, select: { isActive: true } }),
      prisma.doctor.findUnique({ where: { id: body.doctorId }, select: { userId: true, isAvailable: true } }),
    ]);
    if (!patient?.isActive || !doctor) {
      res.status(404).json({ success: false, message: !doctor ? 'Doctor not found' : 'Patient not found' });
      return;
    }
    const start = body.scheduledAt;
    const end = new Date(start.getTime() + (body.duration ?? 30) * 60_000);
    const clash = await prisma.appointment.findFirst({
      where: {
        doctorId: body.doctorId,
        status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS'] },
        scheduledAt: { gte: new Date(start.getTime() - 8 * 3_600_000), lt: end },
      },
      select: { scheduledAt: true, duration: true },
      orderBy: { scheduledAt: 'desc' },
    });
    if (clash && clash.scheduledAt.getTime() + clash.duration * 60_000 > start.getTime()) {
      res.status(409).json({ success: false, message: 'The doctor already has an appointment at that time' });
      return;
    }

    const appointment = await prisma.appointment.create({
      data: { ...body, appointmentId: generateCode('APT') },
      include: {
        patient: { select: { firstName: true, lastName: true } },
        doctor: { include: { user: { select: { id: true, role: true, profile: true } } } }, // never password hashes or tokens
      },
    });
    await audit(req, 'CREATE_APPOINTMENT', 'Appointment', appointment.id, { doctorId: body.doctorId });

    // Real-time ping to the booked doctor only, id only (details via authorised REST).
    req.app.get('io')?.to(`user:${doctor.userId}`).emit('appointment:new', { id: appointment.id });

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
router.patch('/:id/status', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const { status, cancelReason } = z
      .object({ status: z.enum(APPOINTMENT_STATUSES), cancelReason: z.string().trim().max(500).optional() })
      .parse(req.body);
    const existing = await prisma.appointment.findUnique({ where: { id: String(req.params.id) }, include: { doctor: { select: { userId: true } } } });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }
    if (req.user!.role === 'DOCTOR' && existing.doctor.userId !== req.user!.id) {
      res.status(403).json({ success: false, message: 'You can only update your own appointments' });
      return;
    }
    const appointment = await prisma.appointment.update({
      where: { id: existing.id },
      data: { status, ...(cancelReason && { cancelReason }) },
    });
    await audit(req, 'UPDATE_APPOINTMENT_STATUS', 'Appointment', existing.id, { from: existing.status, to: status });
    res.json({ success: true, message: 'Appointment status updated', data: appointment });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Invalid status' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update appointment' });
  }
});

// DELETE /api/v1/appointments/:id
router.delete('/:id', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const updated = await prisma.appointment.updateMany({ where: { id: String(req.params.id) }, data: { status: 'CANCELLED' } });
    if (!updated.count) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }
    await audit(req, 'CANCEL_APPOINTMENT', 'Appointment', String(req.params.id));
    res.json({ success: true, message: 'Appointment cancelled' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to cancel appointment' });
  }
});

export default router;
