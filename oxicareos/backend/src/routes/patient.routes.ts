import { Router, Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { audit } from '../lib/audit';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';
import { doctorCanAccessPatient } from '../lib/patient-scope';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const text = (max: number) => z.string().trim().max(max);
const createPatientSchema = z.object({
  firstName: text(80).min(2, 'First name must be at least 2 characters'),
  lastName: text(80).min(2, 'Last name must be at least 2 characters'),
  dateOfBirth: z
    .string()
    .transform((str) => new Date(str))
    .refine((d) => !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() && d.getUTCFullYear() >= 1900, 'Enter a valid date of birth'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG']).optional(),
  phone: text(20).min(10, 'Phone number must have at least 10 digits'),
  email: text(254).toLowerCase().email('Enter a valid email').optional(),
  address: text(300).optional(),
  city: text(80).optional(),
  state: text(80).optional(),
  pincode: text(12).optional(),
  emergencyContact: text(120).optional(),
  emergencyPhone: text(20).optional(),
  allergies: z.array(text(80)).max(50).optional(),
  chronicConditions: z.array(text(120)).max(50).optional(),
  insuranceProvider: text(120).optional(),
  insuranceNumber: text(60).optional(),
  insuranceGroup: text(60).optional(),
  nationality: text(60).optional(),
  maritalStatus: text(30).optional(),
  currentMedications: text(1000).optional(),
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
    const page = Math.max(1, Math.min(10_000, parseInt(req.query.page as string, 10) || 1));
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit as string, 10) || 20));
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : undefined;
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

// GET /api/v1/patients/:id — role-scoped record (minimum necessary):
//  * demographics + allergies for every staff role (allergies are safety-critical for lab/pharmacy);
//  * clinical history (diagnoses, notes, labs, prescriptions, vitals) only for a doctor with a care
//    relationship + the patient's sharing consent (same rule as /clinical), the attending doctor of a
//    current admission, or nursing staff while the patient is admitted;
//  * bills and insurance only for the billing desk (ADMIN, RECEPTIONIST).
// Every full clinical read is audited.
const doctorSelect = { specialization: true, user: { select: { profile: { select: { firstName: true, lastName: true } } } } } as const;

async function clinicalAccess(req: AuthRequest, patientId: string): Promise<{ ok: boolean; reason: string }> {
  const role = req.user!.role;
  if (role === 'DOCTOR') {
    const me = await prisma.doctor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
    if (!me) return { ok: false, reason: 'No doctor profile is linked to this account.' };
    const attending = await prisma.admission.findFirst({ where: { patientId, attendingDoctorId: me.id, status: 'ADMITTED' }, select: { id: true } });
    if (attending || (await doctorCanAccessPatient(me.id, patientId))) return { ok: true, reason: '' };
    return { ok: false, reason: 'You need an appointment with this patient and their consent to share records with the care team.' };
  }
  if (role === 'NURSE') {
    const admitted = await prisma.admission.findFirst({ where: { patientId, status: 'ADMITTED' }, select: { id: true } });
    return admitted ? { ok: true, reason: '' } : { ok: false, reason: 'Nursing staff see clinical details only while the patient is admitted.' };
  }
  return { ok: false, reason: 'Clinical history is visible only to the treating care team.' };
}

router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const role = req.user!.role;
    const desk = role === 'ADMIN' || role === 'RECEPTIONIST';
    const exists = await prisma.patient.findUnique({ where: { id }, select: { id: true } });
    if (!exists) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    const access = await clinicalAccess(req, id);
    const full = access.ok;

    const patient = await prisma.patient.findUnique({
      where: { id },
      include: {
        appointments: {
          take: 15,
          orderBy: { scheduledAt: 'desc' },
          select: {
            id: true, appointmentId: true, type: true, status: true, scheduledAt: true, duration: true, followUpDate: true,
            doctor: { select: doctorSelect },
            ...(full ? { symptoms: true, diagnosis: true, consultationNotes: true, followUpNotes: true, notes: true } : {}),
          },
        },
        admissions: {
          take: 10,
          orderBy: { admittedAt: 'desc' },
          select: {
            id: true, admissionId: true, roomId: true, status: true, admittedAt: true, dischargedAt: true, admissionReason: true,
            room: { select: { roomNumber: true, type: true, floor: true, wing: true } },
            attendingDoctor: { select: doctorSelect },
            ...(full ? { diagnosis: true, treatmentPlan: true, dischargeNotes: true } : {}),
          },
        },
        ...(full
          ? {
              labTests: { take: 15, orderBy: { createdAt: 'desc' as const } },
              vitals: { take: 1, orderBy: { recordedAt: 'desc' as const } },
              prescriptions: { take: 5, orderBy: { createdAt: 'desc' as const }, include: { items: { include: { medicine: true } } } },
            }
          : {}),
        ...(desk ? { bills: { take: 5, orderBy: { createdAt: 'desc' as const } } } : {}),
      },
    });
    if (!patient) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }

    const { userId: _userId, insuranceNumber, insuranceProvider, insuranceGroup, ...rest } = patient as typeof patient & { insuranceGroup?: string | null };
    const parse = (v: string | null) => {
      try {
        return JSON.parse(v || '[]');
      } catch {
        return [];
      }
    };
    if (full) await audit(req, 'VIEW_PATIENT_RECORD', 'Patient', id, { role }, 'CLINICAL');
    res.json({
      success: true,
      data: {
        ...rest,
        ...(desk ? { insuranceNumber, insuranceProvider, insuranceGroup } : {}),
        allergies: parse(patient.allergies),
        chronicConditions: full ? parse(patient.chronicConditions) : [],
        currentMedications: full ? patient.currentMedications : null,
        labTests: (patient as { labTests?: unknown[] }).labTests ?? [],
        prescriptions: (patient as { prescriptions?: unknown[] }).prescriptions ?? [],
        vitals: (patient as { vitals?: unknown[] }).vitals ?? [],
        bills: (patient as { bills?: unknown[] }).bills ?? [],
        clinicalRestricted: !full,
        restrictedReason: full ? undefined : access.reason,
      },
    });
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

    await audit(req, 'CREATE_PATIENT', 'Patient', patient.id);
    res.status(201).json({ success: true, message: 'Patient created successfully', data: parsedPatient });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: error.errors[0] ? `${error.errors[0].path.join('.') || 'input'}: ${error.errors[0].message}` : 'Validation failed', errors: error.errors });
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

    const existing = await prisma.patient.findUnique({ where: { id: String(req.params.id) }, select: { id: true } });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }
    const patient = await prisma.patient.update({ where: { id: existing.id }, data });
    await audit(req, 'UPDATE_PATIENT', 'Patient', existing.id, { fields: Object.keys(body).join(',') });

    const parsedPatient = {
      ...patient,
      allergies: JSON.parse(patient.allergies as string || '[]'),
      chronicConditions: JSON.parse(patient.chronicConditions as string || '[]'),
    };

    res.json({ success: true, message: 'Patient updated successfully', data: parsedPatient });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: error.errors[0] ? `${error.errors[0].path.join('.') || 'input'}: ${error.errors[0].message}` : 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update patient' });
  }
});

const portalAccountSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  temporaryPassword: z.string().min(10, 'Temporary password must be at least 10 characters').max(128).regex(/[A-Za-z]/).regex(/\d/, 'Temporary password needs a letter and a digit'),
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
      res.status(400).json({ success: false, message: error.errors[0] ? `${error.errors[0].path.join('.') || 'input'}: ${error.errors[0].message}` : 'Validation failed', errors: error.errors });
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
