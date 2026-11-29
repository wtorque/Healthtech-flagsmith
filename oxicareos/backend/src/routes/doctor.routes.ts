import { Router, Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const createDoctorSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  phone: z.string().optional(),
  departmentId: z.string().uuid(),
  specialization: z.string().min(2),
  qualification: z.string().min(2),
  experience: z.number().int().min(0),
  licenseNumber: z.string().min(1),
  consultationFee: z.number().positive(),
  bio: z.string().optional(),
});

// GET /api/v1/doctors
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const search = req.query.search as string;
    const departmentId = req.query.departmentId as string;

    const where: Record<string, unknown> = { isAvailable: true };
    if (departmentId) where.departmentId = departmentId;
    if (search) {
      where.OR = [
        { specialization: { contains: search, mode: 'insensitive' as const } },
        { user: { profile: { firstName: { contains: search, mode: 'insensitive' as const } } } },
      ];
    }

    const doctors = await prisma.doctor.findMany({
      where,
      include: {
        user: { select: { id: true, email: true, role: true, isActive: true, profile: true } }, // never password hashes or tokens
        department: true,
        schedules: { where: { isActive: true } },
        _count: { select: { appointments: true } },
      },
    });

    res.json({ success: true, data: doctors });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch doctors' });
  }
});

// GET /api/v1/doctors/departments/list
router.get('/departments/list', async (_req: AuthRequest, res: Response) => {
  try {
    const departments = await prisma.department.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true, description: true },
      orderBy: { name: 'asc' },
    });

    res.json({ success: true, data: departments });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch departments' });
  }
});

// GET /api/v1/doctors/:id
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const doctor = await prisma.doctor.findUnique({
      where: { id: req.params.id as string },
      include: {
        user: { select: { id: true, email: true, role: true, isActive: true, profile: true } }, // never password hashes or tokens
        department: true,
        schedules: true,
        appointments: {
          take: 10,
          orderBy: { scheduledAt: 'desc' },
          include: { patient: { select: { firstName: true, lastName: true, patientId: true } } },
        },
        _count: { select: { appointments: true, prescriptions: true } },
      },
    });

    if (!doctor) {
      res.status(404).json({ success: false, message: 'Doctor not found' });
      return;
    }

    res.json({ success: true, data: doctor });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch doctor' });
  }
});

// POST /api/v1/doctors
router.post('/', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const body = createDoctorSchema.parse(req.body);

    // Check if email already exists
    const existingUser = await prisma.user.findUnique({ where: { email: body.email } });
    if (existingUser) {
      res.status(400).json({ success: false, message: 'Email already registered' });
      return;
    }

    // Generate employee ID
    const doctorCount = await prisma.doctor.count();
    const employeeId = `DOC-${String(doctorCount + 1).padStart(4, '0')}`;

    // Default password
    const defaultPassword = await bcrypt.hash('Doctor@123456', 12);

    // Create user with profile and doctor in a transaction
    const doctor = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: body.email,
          password: defaultPassword,
          role: 'DOCTOR',
          isActive: true,
          profile: {
            create: {
              firstName: body.firstName,
              lastName: body.lastName,
              phone: body.phone,
            },
          },
        },
      });

      const newDoctor = await tx.doctor.create({
        data: {
          userId: user.id,
          departmentId: body.departmentId,
          employeeId,
          specialization: body.specialization,
          qualification: body.qualification,
          experience: body.experience,
          licenseNumber: body.licenseNumber,
          consultationFee: body.consultationFee,
          bio: body.bio,
        },
        include: {
          user: { select: { id: true, email: true, role: true, isActive: true, profile: true } }, // never password hashes or tokens
          department: true,
        },
      });

      return newDoctor;
    });

    res.status(201).json({
      success: true,
      message: 'Doctor added successfully. Default password: Doctor@123456',
      data: doctor,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create doctor' });
  }
});

export default router;
