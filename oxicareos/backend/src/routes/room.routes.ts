import { Router, Response } from 'express';
import { generateCode } from '../lib/ids';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const createRoomSchema = z.object({
  roomNumber: z.string().min(1),
  type: z.enum(['ICU', 'OPERATION_THEATER', 'PRIVATE', 'GENERAL', 'MATERNITY', 'ISOLATION', 'EMERGENCY', 'PEDIATRIC']),
  floor: z.number().int(),
  wing: z.string().optional(),
  capacity: z.number().int().default(1),
  dailyRate: z.number().positive(),
  features: z.array(z.string()).optional(),
  departmentId: z.string().uuid().optional(),
});

// GET /api/v1/rooms
router.get('/', async (_req, res) => {
  try {
    const rooms = await prisma.room.findMany({
      include: {
        department: { select: { name: true } },
        _count: { select: { admissions: true } },
        admissions: {
          where: { status: 'ADMITTED' },
          include: { patient: { select: { firstName: true, lastName: true, patientId: true } } },
          take: 1,
        },
      },
      orderBy: { roomNumber: 'asc' },
    });

    const parsedRooms = rooms.map(r => ({
      ...r,
      features: JSON.parse(r.features as string || '[]'),
      currentPatient: r.admissions[0]?.patient || null,
      admissions: undefined,
    }));

    res.json({ success: true, data: parsedRooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch rooms' });
  }
});

// POST /api/v1/rooms
router.post('/', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const body = createRoomSchema.parse(req.body);

    const room = await prisma.room.create({
      data: {
        ...body,
        features: JSON.stringify(body.features || []),
      },
    });

    res.status(201).json({
      success: true,
      message: 'Room created successfully',
      data: { ...room, features: JSON.parse(room.features as string || '[]') },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    if ((error as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, message: 'A room with this number already exists' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create room' });
  }
});

// PATCH /api/v1/rooms/:id
router.patch('/:id', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const data = { ...req.body };
    
    if (data.features && Array.isArray(data.features)) {
      data.features = JSON.stringify(data.features);
    }

    const room = await prisma.room.update({
      where: { id },
      data,
    });

    res.json({
      success: true,
      message: 'Room updated successfully',
      data: { ...room, features: JSON.parse(room.features as string || '[]') },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update room' });
  }
});

// POST /api/v1/rooms/:id/assign - Assign patient to room
router.post('/:id/assign', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { patientId, admissionReason, diagnosis } = req.body;

    if (!patientId || !admissionReason) {
      res.status(400).json({ success: false, message: 'Patient ID and admission reason are required' });
      return;
    }

    const room = await prisma.room.findUnique({ where: { id } });
    if (!room || room.status !== 'AVAILABLE') {
      res.status(409).json({ success: false, message: room ? `Room is ${room.status.toLowerCase()}, not available` : 'Room not found' });
      return;
    }
    const alreadyAdmitted = await prisma.admission.findFirst({ where: { patientId, dischargedAt: null } });
    if (alreadyAdmitted) {
      res.status(409).json({ success: false, message: 'This patient is already admitted. Discharge them first.' });
      return;
    }
    const admissionId = generateCode('ADM');

    const admission = await prisma.admission.create({
      data: {
        admissionId,
        patientId,
        roomId: id,
        admittedById: req.user!.id,
        admissionReason,
        diagnosis,
      },
      include: {
        patient: { select: { firstName: true, lastName: true, patientId: true } },
        room: true,
      },
    });

    // Update room status
    await prisma.room.update({
      where: { id },
      data: { status: 'OCCUPIED' },
    });

    res.json({ success: true, message: 'Patient assigned to room successfully', data: admission });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to assign patient to room' });
  }
});

// POST /api/v1/rooms/:id/discharge - Discharge patient from room
router.post('/:id/discharge', authorize('ADMIN', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { dischargeNotes } = req.body;

    // Find active admission for this room
    const admission = await prisma.admission.findFirst({
      where: { roomId: id, status: 'ADMITTED' },
    });

    if (!admission) {
      res.status(404).json({ success: false, message: 'No active admission found for this room' });
      return;
    }

    // Update admission
    await prisma.admission.update({
      where: { id: admission.id },
      data: {
        status: 'DISCHARGED',
        dischargedAt: new Date(),
        dischargeNotes,
      },
    });

    // Update room status
    await prisma.room.update({
      where: { id },
      data: { status: 'AVAILABLE' },
    });

    res.json({ success: true, message: 'Patient discharged successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to discharge patient' });
  }
});

export default router;
