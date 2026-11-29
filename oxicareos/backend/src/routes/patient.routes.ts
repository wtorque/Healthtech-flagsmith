import { Router, Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { audit } from '../lib/audit';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const createPatientSchema = z.object({
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  dateOfBirth: z.string().transform(str => new Date(str)),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG']).optional(),
  phone: z.string().min(10),
  email: z.string().email().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  emergencyContact: z.string().optional(),
  emergencyPhone: z.string().optional(),
  allergies: z.array(z.string()).optional(),
  chronicConditions: z.array(z.string()).optional(),
  insuranceProvider: z.string().optional(),
  insuranceNumber: z.string().optional(),
});

// Generate patient ID
const generatePatientId = async (): Promise<string> => {
  const year = new Date().getFullYear();
  const count = await prisma.patient.count();
  return `HOS-${year}-${String(count + 1).padStart(4, '0')}`;
};

// GET /api/v1/patients
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const search = req.query.search as string;
    const skip = (page - 1) * limit;

    const where = search
      ? {
          OR: [
            { firstName: { contains: search, mode: 'insensitive' as const } },
            { lastName: { contains: search, mode: 'insensitive' as const } },
            { patientId: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
          ],
          isActive: true,
        }
      : { isActive: true };

    const [patients, total] = await Promise.all([
      prisma.patient.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: { select: { appointments: true, bills: true } },
        },
      }),
      prisma.patient.count({ where }),
    ]);

    const parsedPatients = patients.map(p => ({
      ...p,
      allergies: JSON.parse(p.allergies as string || '[]'),
      chronicConditions: JSON.parse(p.chronicConditions as string || '[]'),
    }));

    res.json({
      success: true,
      data: parsedPatients,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch patients' });
  }
});

// GET /api/v1/patients/:id
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const patient = await prisma.patient.findUnique({
      where: { id: req.params.id as string },
      include: {
        appointments: {
          take: 5,
          orderBy: { scheduledAt: 'desc' },
          include: { doctor: { include: { user: { include: { profile: true } } } } },
        },
        vitals: { take: 1, orderBy: { recordedAt: 'desc' } },
        bills: { take: 5, orderBy: { createdAt: 'desc' } },
        prescriptions: {
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: { items: { include: { medicine: true } } },
        },
      },
    });

    if (!patient) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }

    const parsedPatient = {
      ...patient,
      allergies: JSON.parse(patient.allergies as string || '[]'),
      chronicConditions: JSON.parse(patient.chronicConditions as string || '[]'),
    };

    res.json({ success: true, data: parsedPatient });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch patient' });
  }
});

// POST /api/v1/patients
router.post('/', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), async (req: AuthRequest, res: Response) => {
  try {
    const body = createPatientSchema.parse(req.body);
    const patientId = await generatePatientId();

    const patient = await prisma.patient.create({
      data: {
        ...body,
        patientId,
        allergies: JSON.stringify(body.allergies || []),
        chronicConditions: JSON.stringify(body.chronicConditions || []),
      },
    });

    const parsedPatient = {
      ...patient,
      allergies: JSON.parse(patient.allergies as string || '[]'),
      chronicConditions: JSON.parse(patient.chronicConditions as string || '[]'),
    };

    res.status(201).json({ success: true, message: 'Patient created successfully', data: parsedPatient });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create patient' });
  }
});

// PATCH /api/v1/patients/:id
router.patch('/:id', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), async (req: AuthRequest, res: Response) => {
  try {
    // Validated, field-by-field update: no mass assignment of userId, patientId, isActive, etc.
    const body = createPatientSchema.partial().parse(req.body);
    const data = {
      ...body,
      allergies: body.allergies ? JSON.stringify(body.allergies) : undefined,
      chronicConditions: body.chronicConditions ? JSON.stringify(body.chronicConditions) : undefined,
    };

    const patient = await prisma.patient.update({
      where: { id: req.params.id as string },
      data,
    });

    const parsedPatient = {
      ...patient,
      allergies: JSON.parse(patient.allergies as string || '[]'),
      chronicConditions: JSON.parse(patient.chronicConditions as string || '[]'),
    };

    res.json({ success: true, message: 'Patient updated successfully', data: parsedPatient });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update patient' });
  }
});

const portalAccountSchema = z.object({
  email: z.string().email(),
  temporaryPassword: z.string().min(10, 'Temporary password must be at least 10 characters'),
});

// POST /api/v1/patients/:id/portal-account — give a registered patient access to the patient portal
router.post('/:id/portal-account', authorize('ADMIN', 'RECEPTIONIST'), async (req: AuthRequest, res: Response) => {
  try {
    const body = portalAccountSchema.parse(req.body);
    const patient = await prisma.patient.findUnique({ where: { id: String(req.params.id) } });
    if (!patient || !patient.isActive) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    if (patient.userId) {
      res.status(409).json({ success: false, message: 'This patient already has portal access' });
      return;
    }
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      res.status(409).json({ success: false, message: 'Email already registered' });
      return;
    }
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: body.email,
          password: await bcrypt.hash(body.temporaryPassword, 12),
          role: 'PATIENT',
          profile: { create: { firstName: patient.firstName, lastName: patient.lastName, phone: patient.phone } },
        },
      });
      await tx.patient.update({ where: { id: patient.id }, data: { userId: created.id } });
      return created;
    });
    await audit(req, 'CREATE_PORTAL_ACCOUNT', 'Patient', patient.id);
    res.status(201).json({ success: true, message: 'Portal access created', data: { userId: user.id, email: user.email } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create portal access' });
  }
});

// DELETE /api/v1/patients/:id (soft delete)
router.delete('/:id', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.patient.update({
      where: { id: req.params.id as string },
      data: { isActive: false },
    });

    res.json({ success: true, message: 'Patient deactivated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to deactivate patient' });
  }
});

export default router;
