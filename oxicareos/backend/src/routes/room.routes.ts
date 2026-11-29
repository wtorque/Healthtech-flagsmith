import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { generateCode } from '../lib/ids';
import { prisma } from '../lib/prisma';
import { audit } from '../lib/audit';
import { createNotification } from '../lib/notify';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

/**
 * Rooms & beds (bed management), modelled on a hospital admissions desk:
 *
 * - ADMIN:        everything, including creating rooms.
 * - RECEPTIONIST: admissions desk — sees every bed, admits (allots), transfers and processes discharge.
 * - NURSE:        sees every bed; marks beds cleaned / under maintenance (housekeeping status).
 * - DOCTOR:       no bed management. Doctors see only their own inpatients via GET /clinical/inpatients.
 *
 * Bed lifecycle: AVAILABLE → OCCUPIED (admit) → CLEANING (discharge/transfer out) → AVAILABLE (cleaned).
 */
const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const VIEW = ['ADMIN', 'RECEPTIONIST', 'NURSE'] as const;
const DESK = ['ADMIN', 'RECEPTIONIST'] as const;
const HOUSEKEEPING_STATUSES = ['AVAILABLE', 'CLEANING', 'MAINTENANCE', 'RESERVED', 'OUT_OF_SERVICE'] as const;

const ROOM_TYPES = ['ICU', 'OPERATION_THEATER', 'PRIVATE', 'GENERAL', 'MATERNITY', 'ISOLATION', 'EMERGENCY', 'PEDIATRIC'] as const;
const createRoomSchema = z.object({
  roomNumber: z.string().trim().min(1).max(20),
  type: z.enum(ROOM_TYPES),
  floor: z.number().int().min(-5).max(200),
  wing: z.string().trim().max(60).optional(),
  capacity: z.number().int().min(1).max(50).default(1),
  dailyRate: z.number().positive().max(1_000_000),
  features: z.array(z.string().max(60)).max(30).optional(),
  departmentId: z.string().uuid().optional(),
});
const updateRoomSchema = createRoomSchema.omit({ roomNumber: true }).partial();

const doctorName = { select: { id: true, specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } } as const;

// GET /api/v1/rooms — every bed with its current occupant (admissions desk / nursing view)
router.get('/', authorize(...VIEW), async (_req, res) => {
  try {
    const rooms = await prisma.room.findMany({
      include: {
        department: { select: { name: true } },
        admissions: {
          where: { status: 'ADMITTED' },
          take: 1,
          include: {
            patient: { select: { id: true, firstName: true, lastName: true, patientId: true, gender: true, dateOfBirth: true } },
            attendingDoctor: doctorName,
          },
        },
      },
      orderBy: { roomNumber: 'asc' },
    });
    res.json({
      success: true,
      data: rooms.map(({ admissions, ...r }) => {
        const a = admissions[0];
        return {
          ...r,
          features: JSON.parse(r.features || '[]'),
          currentPatient: a?.patient ?? null,
          currentAdmission: a
            ? { id: a.id, admissionId: a.admissionId, admittedAt: a.admittedAt, admissionReason: a.admissionReason, diagnosis: a.diagnosis, attendingDoctor: a.attendingDoctor }
            : null,
        };
      }),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch rooms' });
  }
});

// POST /api/v1/rooms — add a room/bed (admin)
router.post('/', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const body = createRoomSchema.parse(req.body);
    const room = await prisma.room.create({ data: { ...body, roomNumber: body.roomNumber.toUpperCase(), features: JSON.stringify(body.features || []) } });
    await audit(req, 'CREATE_ROOM', 'Room', room.id);
    res.status(201).json({ success: true, message: 'Room created successfully', data: { ...room, features: JSON.parse(room.features || '[]') } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ success: false, message: 'A room with this number already exists' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create room' });
  }
});

// PATCH /api/v1/rooms/:id — edit room details (admin). Only whitelisted fields; never status.
router.patch('/:id', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { features, ...rest } = updateRoomSchema.parse(req.body);
    const room = await prisma.room.update({
      where: { id: String(req.params.id) },
      data: { ...rest, ...(features && { features: JSON.stringify(features) }) },
    });
    res.json({ success: true, message: 'Room updated successfully', data: { ...room, features: JSON.parse(room.features || '[]') } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update room' });
  }
});

// PATCH /api/v1/rooms/:id/status — housekeeping status (cleaned, maintenance…). Never for occupied beds.
router.patch('/:id/status', authorize(...VIEW), async (req: AuthRequest, res: Response) => {
  try {
    const { status } = z.object({ status: z.enum(HOUSEKEEPING_STATUSES) }).parse(req.body);
    const room = await prisma.room.findUnique({ where: { id: String(req.params.id) } });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    if (room.status === 'OCCUPIED') {
      res.status(409).json({ success: false, message: 'This bed is occupied. Discharge or transfer the patient first.' });
      return;
    }
    const updated = await prisma.room.update({ where: { id: room.id }, data: { status } });
    await audit(req, 'ROOM_STATUS', 'Room', room.id, { from: room.status, to: status });
    res.json({ success: true, message: `Bed marked ${status.toLowerCase().replace(/_/g, ' ')}`, data: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Invalid status' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update bed status' });
  }
});

const assignSchema = z.object({
  patientId: z.string().uuid(),
  admissionReason: z.string().trim().min(3).max(500),
  diagnosis: z.string().trim().max(500).optional(),
  attendingDoctorId: z.string().uuid().optional(),
});

// POST /api/v1/rooms/:id/assign — admit a patient and allot this bed (admissions desk)
router.post('/:id/assign', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const body = assignSchema.parse({ ...req.body, diagnosis: req.body?.diagnosis || undefined, attendingDoctorId: req.body?.attendingDoctorId || undefined });
    const room = await prisma.room.findUnique({ where: { id } });
    if (!room || room.status !== 'AVAILABLE') {
      res.status(409).json({ success: false, message: room ? `Bed is ${room.status.toLowerCase().replace(/_/g, ' ')}, not available` : 'Room not found' });
      return;
    }
    if (await prisma.admission.findFirst({ where: { patientId: body.patientId, status: 'ADMITTED' } })) {
      res.status(409).json({ success: false, message: 'This patient is already admitted. Use transfer instead.' });
      return;
    }
    // Attending doctor: as chosen, else the doctor who saw the patient most recently.
    const attendingDoctorId =
      body.attendingDoctorId ??
      (await prisma.appointment.findFirst({ where: { patientId: body.patientId, status: { not: 'CANCELLED' } }, orderBy: { scheduledAt: 'desc' }, select: { doctorId: true } }))?.doctorId ??
      null;
    const admission = await prisma.$transaction(async (tx) => {
      const a = await tx.admission.create({
        data: { admissionId: generateCode('ADM'), patientId: body.patientId, roomId: id, admittedById: req.user!.id, attendingDoctorId, admissionReason: body.admissionReason, diagnosis: body.diagnosis },
        include: { patient: { select: { firstName: true, lastName: true, patientId: true } }, room: true, attendingDoctor: doctorName },
      });
      await tx.room.update({ where: { id }, data: { status: 'OCCUPIED' } });
      return a;
    });
    await audit(req, 'ADMIT_PATIENT', 'Admission', admission.id, { room: room.roomNumber });
    if (attendingDoctorId) {
      const doc = await prisma.doctor.findUnique({ where: { id: attendingDoctorId }, select: { userId: true } });
      if (doc) await createNotification(doc.userId, 'ADMISSION', 'New inpatient', `${admission.patient.firstName} ${admission.patient.lastName} admitted to ${room.roomNumber}.`, '/inpatients');
    }
    res.json({ success: true, message: 'Patient admitted and bed allotted', data: admission });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Patient and admission reason are required', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to assign patient to room' });
  }
});

// POST /api/v1/rooms/:id/transfer — move the current patient to another available bed
router.post('/:id/transfer', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const { toRoomId, reason } = z.object({ toRoomId: z.string().uuid(), reason: z.string().trim().max(300).optional() }).parse(req.body);
    const fromId = String(req.params.id);
    if (toRoomId === fromId) {
      res.status(400).json({ success: false, message: 'Choose a different bed' });
      return;
    }
    const [admission, target] = await Promise.all([
      prisma.admission.findFirst({ where: { roomId: fromId, status: 'ADMITTED' }, include: { room: true } }),
      prisma.room.findUnique({ where: { id: toRoomId } }),
    ]);
    if (!admission) {
      res.status(404).json({ success: false, message: 'No patient in this bed' });
      return;
    }
    if (!target || target.status !== 'AVAILABLE') {
      res.status(409).json({ success: false, message: 'The target bed is not available' });
      return;
    }
    await prisma.$transaction([
      prisma.admission.update({ where: { id: admission.id }, data: { roomId: toRoomId, treatmentPlan: reason ? `Transferred from ${admission.room.roomNumber}: ${reason}` : admission.treatmentPlan } }),
      prisma.room.update({ where: { id: fromId }, data: { status: 'CLEANING' } }),
      prisma.room.update({ where: { id: toRoomId }, data: { status: 'OCCUPIED' } }),
    ]);
    await audit(req, 'TRANSFER_BED', 'Admission', admission.id, { from: admission.room.roomNumber, to: target.roomNumber });
    res.json({ success: true, message: `Transferred from ${admission.room.roomNumber} to ${target.roomNumber}` });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Choose the target bed' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to transfer' });
  }
});

// POST /api/v1/rooms/:id/discharge — process discharge; the bed goes to housekeeping (CLEANING)
router.post('/:id/discharge', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const dischargeNotes = typeof req.body?.dischargeNotes === 'string' ? req.body.dischargeNotes.slice(0, 1000) : undefined;
    const admission = await prisma.admission.findFirst({ where: { roomId: id, status: 'ADMITTED' } });
    if (!admission) {
      res.status(404).json({ success: false, message: 'No active admission found for this room' });
      return;
    }
    await prisma.$transaction([
      prisma.admission.update({ where: { id: admission.id }, data: { status: 'DISCHARGED', dischargedAt: new Date(), dischargeNotes } }),
      prisma.room.update({ where: { id }, data: { status: 'CLEANING' } }),
    ]);
    await audit(req, 'DISCHARGE_PATIENT', 'Admission', admission.id);
    res.json({ success: true, message: 'Patient discharged. The bed is now marked for cleaning.' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to discharge patient' });
  }
});

export default router;
