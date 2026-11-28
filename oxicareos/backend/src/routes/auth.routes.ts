import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';
import { Prisma } from '@prisma/client';
import { audit } from '../lib/audit';
import { generateCode } from '../lib/ids';
import { getFlagProvider } from '../lib/flagsmith/client';

const router = Router();

// Validation schemas
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email format'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  role: z.enum(['ADMIN', 'DOCTOR', 'NURSE', 'RECEPTIONIST', 'PHARMACIST', 'LAB_TECH']).optional(),
  phone: z.string().optional(),
});

const generateTokens = (userId: string, email: string, role: string) => {
  const accessToken = jwt.sign(
    { id: userId, email, role },
    process.env.JWT_SECRET!,
    { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as any }
  );
  const refreshToken = jwt.sign(
    { id: userId },
    process.env.JWT_REFRESH_SECRET!,
    { expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '30d') as any }
  );
  return { accessToken, refreshToken };
};

// POST /api/v1/auth/login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
      include: { profile: true },
    });

    if (!user || !user.isActive) {
      res.status(401).json({ success: false, message: 'Invalid credentials' });
      return;
    }

    const isPasswordValid = await bcrypt.compare(body.password, user.password);
    if (!isPasswordValid) {
      res.status(401).json({ success: false, message: 'Invalid credentials' });
      return;
    }

    const { accessToken, refreshToken } = generateTokens(user.id, user.email, user.role);

    // Store refresh token
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), refreshToken },
    });

    // Set HTTP-only cookie
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          profile: user.profile,
        },
        accessToken,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    console.error('[Auth] Login error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/v1/auth/register
// Admin-only: creating staff accounts (and choosing their role) is a privileged action.
// Patient portal accounts are created from the patient record: POST /patients/:id/portal-account.
router.post('/register', authenticate, authorize('ADMIN'), async (req: Request, res: Response) => {
  try {
    const body = registerSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({ where: { email: body.email } });
    if (existingUser) {
      res.status(409).json({ success: false, message: 'Email already registered' });
      return;
    }

    const hashedPassword = await bcrypt.hash(body.password, 12);

    const user = await prisma.user.create({
      data: {
        email: body.email,
        password: hashedPassword,
        role: body.role || 'RECEPTIONIST',
        profile: {
          create: {
            firstName: body.firstName,
            lastName: body.lastName,
            phone: body.phone,
          },
        },
      },
      include: { profile: true },
    });

    const { accessToken, refreshToken } = generateTokens(user.id, user.email, user.role);
    await prisma.user.update({ where: { id: user.id }, data: { refreshToken } });

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        user: { id: user.id, email: user.email, role: user.role, profile: user.profile },
        accessToken,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    console.error('[Auth] Register error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/v1/auth/signup — patient self sign-up (docs/symptom-chat.md §6).
// Creates the PATIENT role only; the role is never taken from the request.
const MIN_AGE_YEARS = 18;
const signupSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/\d/, 'Password must contain a number'),
  phone: z
    .string()
    .trim()
    .transform((v) => {
      const digits = v.replace(/[\s-]/g, '');
      // Strip the country code only when it is really there (+91XXXXXXXXXX or 91XXXXXXXXXX).
      return digits.replace(/^\+91(?=\d{10}$)/, '').replace(/^91(?=\d{10}$)/, '');
    })
    .refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit Indian mobile number'),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .transform((v) => new Date(`${v}T00:00:00.000Z`))
    .refine((d) => !Number.isNaN(d.getTime()), 'Invalid date of birth')
    .refine((d) => {
      const adult = new Date();
      adult.setUTCFullYear(adult.getUTCFullYear() - MIN_AGE_YEARS);
      return d <= adult && d.getUTCFullYear() >= 1900;
    }, `You must be at least ${MIN_AGE_YEARS} to create an account. The hospital registers younger patients with a guardian.`),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Please accept the terms to continue' }) }),
});

router.post('/signup', async (req: Request, res: Response) => {
  try {
    const flags = await getFlagProvider().getEnvironmentFlags();
    if (!flags.patient_signup.enabled) {
      res.status(404).json({ success: false, code: 'FEATURE_DISABLED', message: 'Online sign-up is not available. Please register at the hospital.' });
      return;
    }
    const body = signupSchema.parse(req.body);
    const generic = { success: false, message: 'Could not create an account with these details. If you already have one, sign in instead.' };
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      res.status(409).json(generic);
      return;
    }

    const password = await bcrypt.hash(body.password, 12);
    let user;
    for (let attempt = 0; attempt < 3 && !user; attempt++) {
      try {
        user = await prisma.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              email: body.email,
              password,
              role: 'PATIENT',
              profile: { create: { firstName: body.firstName, lastName: body.lastName, phone: body.phone } },
            },
            include: { profile: true },
          });
          await tx.patient.create({
            data: {
              userId: created.id,
              patientId: generateCode('HOS'),
              firstName: body.firstName,
              lastName: body.lastName,
              dateOfBirth: body.dateOfBirth,
              gender: body.gender,
              phone: body.phone,
              email: body.email,
            },
          });
          return created;
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          const target = String((error.meta as { target?: unknown } | undefined)?.target ?? '');
          if (target.includes('email')) {
            res.status(409).json(generic);
            return;
          }
          continue; // patientId collision: try a new code
        }
        throw error;
      }
    }
    if (!user) throw new Error('Could not allocate a patient ID');

    const { accessToken, refreshToken } = generateTokens(user.id, user.email, user.role);
    await prisma.user.update({ where: { id: user.id }, data: { refreshToken, lastLoginAt: new Date() } });
    (req as AuthRequest).user = { id: user.id, email: user.email, role: 'PATIENT' } as AuthRequest['user'];
    await audit(req as AuthRequest, 'PATIENT_SELF_SIGNUP', 'User', user.id);

    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.status(201).json({
      success: true,
      message: 'Account created',
      data: { user: { id: user.id, email: user.email, role: user.role, profile: user.profile }, accessToken },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: error.errors[0]?.message ?? 'Validation failed', errors: error.errors.map((e) => ({ path: e.path.join('.'), message: e.message })) });
      return;
    }
    console.error('[Auth] Sign-up error:', (error as Error).message);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        profile: true,
        doctor: { include: { department: true } },
        patient: { select: { id: true, patientId: true, firstName: true, lastName: true } },
      },
    });

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        profile: user.profile,
        doctor: user.doctor,
        patient: user.patient,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/v1/auth/logout
router.post('/logout', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { refreshToken: null },
    });

    res.clearCookie('accessToken');
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
