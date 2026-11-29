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

/** The registration form uses friendlier field names; map them onto the record. */
function normalizePatientInput(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...raw };
  for (const k of Object.keys(out)) if (out[k] === '' || out[k] === null) delete out[k];
  if (out.emergencyContactName && !out.emergencyContact) {
    out.emergencyContact = [out.emergencyContactName, out.emergencyContactRelation ? `(${out.emergencyContactRelation})` : ''].join(' ').trim();
  }
  if (out.emergencyContactPhone && !out.emergencyPhone) out.emergencyPhone = out.emergencyContactPhone;
  if (out.insurancePolicyNumber && !out.insuranceNumber) out.insuranceNumber = out.insurancePolicyNumber;
  return out;
}

// Generate patient ID
// Next free sequential id (HOS-YYYY-NNNN); skips numbers already taken so it never collides.
const generatePatientId = async (): Promise<string> => {
  const year = new Date().getFullYear();
  let n = (await prisma.patient.count()) + 1;
  for (let i = 0; i < 50; i++, n++) {
    const id = `HOS-${year}-${String(n).padStart(4, '0')}`;
    if (!(await prisma.patient.findUnique({ where: { patientId: id }, select: { id: true } }))) return id;
  }
  return `HOS-${year}-${Date.now().toString(36).toUpperCase()}`;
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
          // Current bed (active admission) and the doctor seen most recently.
          admissions: { where: { dischargedAt: null }, take: 1, include: { room: { select: { roomNumber: true, type: true } } } },
          appointments: {
            take: 1,
            orderBy: { scheduledAt: 'desc' },
            select: { scheduledAt: true, type: true, status: true, doctor: { select: { specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } } },
          },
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
          take: 15,
          orderBy: { scheduledAt: 'desc' },
          include: { doctor: { select: { specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } } },
        },
        admissions: {
          take: 10,
          orderBy: { admittedAt: 'desc' },
          include: {
            room: { select: { roomNumber: true, type: true, floor: true, wing: true } },
            attendingDoctor: { select: { specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } },
          },
        },
        labTests: { take: 15, orderBy: { createdAt: 'desc' } },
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
    const body = createPatientSchema.parse(normalizePatientInput(req.body ?? {}));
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
    const updated = await prisma.patient.updateMany({ where: { id: String(req.params.id) }, data: { isActive: false } });
    if (!updated.count) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    await audit(req, 'DEACTIVATE_PATIENT', 'Patient', String(req.params.id));
    res.json({ success: true, message: 'Patient deactivated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to deactivate patient' });
  }
});

export default router;
