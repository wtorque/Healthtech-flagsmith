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
 * Rooms hold `capacity` beds. A room is OCCUPIED only when every bed is taken, AVAILABLE while
 * any bed is free, and goes to CLEANING when its last patient leaves (then AVAILABLE once cleaned).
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

type Tx = Prisma.TransactionClient;
type LockedRoom = { id: string; roomNumber: string; status: string; capacity: number };

/** Business-rule failure with a client-safe message (404/409/400). */
class BedConflict extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Statuses that take no new patients regardless of free beds. */
const CLOSED_STATUSES = ['CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE', 'RESERVED'];

/**
 * Row-locks the rooms (ascending id, so concurrent transfers never deadlock) for the rest of the
 * transaction. Every bed change locks its rooms first, so occupancy checks cannot race.
 */
async function lockRooms(tx: Tx, ids: string[]): Promise<LockedRoom[]> {
  const sorted = [...new Set(ids)].sort();
  return tx.$queryRaw<LockedRoom[]>`SELECT id, "roomNumber", status, capacity FROM rooms WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`;
}

const activeCount = (tx: Tx, roomId: string) => tx.admission.count({ where: { roomId, status: 'ADMITTED' } });

/** Throws unless the (locked) room is open and has a free bed. */
async function assertBedFree(tx: Tx, room: LockedRoom, closedMessage?: string): Promise<void> {
  if (CLOSED_STATUSES.includes(room.status)) {
    throw new BedConflict(409, closedMessage ?? `Bed is ${room.status.toLowerCase().replace(/_/g, ' ')}, not available`);
  }
  if ((await activeCount(tx, room.id)) >= room.capacity) {
    throw new BedConflict(409, closedMessage ?? 'No free bed in this room');
  }
}

/**
 * Room status from its occupancy: OCCUPIED when full, CLEANING when a patient just left and the
 * room is now empty, otherwise AVAILABLE (free beds remain).
 */
async function settleRoom(tx: Tx, room: LockedRoom, vacated: boolean): Promise<string> {
  const n = await activeCount(tx, room.id);
  const status = n >= room.capacity ? 'OCCUPIED' : n === 0 && vacated ? 'CLEANING' : 'AVAILABLE';
  await tx.room.update({ where: { id: room.id }, data: { status } });
  return status;
}

// GET /api/v1/rooms — every room with its occupants (admissions desk / nursing view)
router.get('/', authorize(...VIEW), async (req: AuthRequest, res) => {
  try {
    const rooms = await prisma.room.findMany({
      include: {
        department: { select: { name: true } },
        admissions: {
          where: { status: 'ADMITTED' },
          orderBy: { admittedAt: 'asc' },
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
        const occupants = admissions.map((a) => ({
          id: a.id,
          admissionId: a.admissionId,
          admittedAt: a.admittedAt,
          admissionReason: a.admissionReason,
          // Clinical: nursing only. The admissions desk sees the admission reason, as on the patient record.
          diagnosis: req.user!.role === 'NURSE' ? a.diagnosis : null,
          attendingDoctor: a.attendingDoctor,
          patient: a.patient,
        }));
        const first = occupants[0];
        // Rows written before multi-bed support say OCCUPIED after one admission: report real occupancy.
        const status = r.status === 'AVAILABLE' || r.status === 'OCCUPIED' ? (occupants.length >= r.capacity ? 'OCCUPIED' : 'AVAILABLE') : r.status;
        return {
          ...r,
          status,
          features: JSON.parse(r.features || '[]'),
          bedsOccupied: occupants.length,
          occupants,
          // First occupant, kept for older clients.
          currentPatient: first?.patient ?? null,
          currentAdmission: first ? (({ patient: _p, ...rest }) => rest)(first) : null,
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
    const id = String(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      const [room] = await lockRooms(tx, [id]);
      if (!room) throw new BedConflict(404, 'Room not found');
      // Locked: no admission can land between this check and the status change.
      if (room.status === 'OCCUPIED' || (await activeCount(tx, id)) > 0) {
        throw new BedConflict(409, 'This bed is occupied. Discharge or transfer the patient first.');
      }
      const updated = await tx.room.update({ where: { id }, data: { status } });
      return { from: room.status, updated };
    });
    await audit(req, 'ROOM_STATUS', 'Room', id, { from: result.from, to: status });
    res.json({ success: true, message: `Bed marked ${status.toLowerCase().replace(/_/g, ' ')}`, data: result.updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Invalid status' });
      return;
    }
    if (error instanceof BedConflict) {
      res.status(error.status).json({ success: false, message: error.message });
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

// POST /api/v1/rooms/:id/assign — admit a patient and allot a bed in this room (admissions desk)
router.post('/:id/assign', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const body = assignSchema.parse({ ...req.body, diagnosis: req.body?.diagnosis || undefined, attendingDoctorId: req.body?.attendingDoctorId || undefined });
    // Attending doctor: as chosen, else the doctor who saw the patient most recently.
    const attendingDoctorId =
      body.attendingDoctorId ??
      (await prisma.appointment.findFirst({ where: { patientId: body.patientId, status: { not: 'CANCELLED' } }, orderBy: { scheduledAt: 'desc' }, select: { doctorId: true } }))?.doctorId ??
      null;
    const { admission, room } = await prisma.$transaction(async (tx) => {
      // Lock order everywhere: rooms (by id) first, then the patient/admission rows.
      const [room] = await lockRooms(tx, [id]);
      if (!room) throw new BedConflict(404, 'Room not found');
      await assertBedFree(tx, room);
      const patient = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM patients WHERE id = ${body.patientId} FOR UPDATE`;
      if (!patient.length) throw new BedConflict(404, 'Patient not found');
      if (await tx.admission.findFirst({ where: { patientId: body.patientId, status: 'ADMITTED' }, select: { id: true } })) {
        throw new BedConflict(409, 'This patient is already admitted. Use transfer instead.');
      }
      const a = await tx.admission.create({
        data: { admissionId: generateCode('ADM'), patientId: body.patientId, roomId: id, admittedById: req.user!.id, attendingDoctorId, admissionReason: body.admissionReason, diagnosis: body.diagnosis },
        include: { patient: { select: { firstName: true, lastName: true, patientId: true } }, room: true, attendingDoctor: doctorName },
      });
      await settleRoom(tx, room, false);
      return { admission: a, room };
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
    if (error instanceof BedConflict) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to assign patient to room' });
  }
});

/**
 * The admission to act on in a room. Multi-bed rooms need an explicit admissionId; a
 * single-occupant room falls back to its only patient (older clients send no id).
 */
async function pickAdmission(tx: Tx, roomId: string, admissionId: string | undefined) {
  const active = await tx.admission.findMany({ where: { roomId, status: 'ADMITTED', ...(admissionId && { id: admissionId }) }, select: { id: true } });
  if (!active.length) throw new BedConflict(404, admissionId ? 'That patient is not in this room' : 'No patient in this bed');
  if (active.length > 1) throw new BedConflict(400, 'This room has several patients. Choose which one.');
  return active[0].id;
}

// POST /api/v1/rooms/:id/transfer — move a patient in this room to another room with a free bed
router.post('/:id/transfer', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const { toRoomId, reason, admissionId } = z
      .object({ toRoomId: z.string().uuid(), reason: z.string().trim().max(300).optional(), admissionId: z.string().uuid().optional() })
      .parse(req.body);
    const fromId = String(req.params.id);
    if (toRoomId === fromId) {
      res.status(400).json({ success: false, message: 'Choose a different bed' });
      return;
    }
    const moved = await prisma.$transaction(async (tx) => {
      const locked = await lockRooms(tx, [fromId, toRoomId]);
      const from = locked.find((r) => r.id === fromId);
      const target = locked.find((r) => r.id === toRoomId);
      if (!from) throw new BedConflict(404, 'Room not found');
      if (!target) throw new BedConflict(409, 'The target bed is not available');
      const id = await pickAdmission(tx, fromId, admissionId);
      await assertBedFree(tx, target, 'The target bed is not available');
      // Conditional move: a concurrent discharge/transfer of the same patient matches nothing.
      const r = await tx.admission.updateMany({ where: { id, roomId: fromId, status: 'ADMITTED' }, data: { roomId: toRoomId } });
      if (!r.count) throw new BedConflict(409, 'This patient was already moved or discharged');
      await settleRoom(tx, from, true);
      await settleRoom(tx, target, false);
      return { id, from: from.roomNumber, to: target.roomNumber };
    });
    // The transfer is recorded in the audit trail only; the clinical treatment plan is untouched.
    await audit(req, 'TRANSFER_BED', 'Admission', moved.id, { from: moved.from, to: moved.to, reason: reason || null });
    res.json({ success: true, message: `Transferred from ${moved.from} to ${moved.to}` });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Choose the target bed' });
      return;
    }
    if (error instanceof BedConflict) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to transfer' });
  }
});

// POST /api/v1/rooms/:id/discharge — process discharge; an emptied room goes to housekeeping (CLEANING)
router.post('/:id/discharge', authorize(...DESK), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { dischargeNotes, admissionId } = z
      .object({ dischargeNotes: z.string().optional().transform((v) => v?.slice(0, 1000)), admissionId: z.string().uuid().optional() })
      .parse({ dischargeNotes: typeof req.body?.dischargeNotes === 'string' ? req.body.dischargeNotes : undefined, admissionId: req.body?.admissionId || undefined });
    const result = await prisma.$transaction(async (tx) => {
      const [room] = await lockRooms(tx, [id]);
      if (!room) throw new BedConflict(404, 'Room not found');
      const aid = await pickAdmission(tx, id, admissionId);
      const r = await tx.admission.updateMany({ where: { id: aid, roomId: id, status: 'ADMITTED' }, data: { status: 'DISCHARGED', dischargedAt: new Date(), dischargeNotes } });
      if (!r.count) throw new BedConflict(409, 'This patient was already moved or discharged');
      return { id: aid, status: await settleRoom(tx, room, true) };
    });
    await audit(req, 'DISCHARGE_PATIENT', 'Admission', result.id);
    res.json({
      success: true,
      message: result.status === 'CLEANING' ? 'Patient discharged. The bed is now marked for cleaning.' : 'Patient discharged.',
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    if (error instanceof BedConflict) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to discharge patient' });
  }
});

export default router;
