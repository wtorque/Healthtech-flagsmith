import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';
import { Prisma } from '@prisma/client';
import { audit } from '../lib/audit';
import { generateCode } from '../lib/ids';

const router = Router();

// Validation schemas
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email format'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const strongPassword = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: strongPassword,
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  role: z.enum(['ADMIN', 'DOCTOR', 'NURSE', 'RECEPTIONIST', 'PHARMACIST', 'LAB_TECH']).optional(),
  phone: z.string().optional(),
});

// Access tokens are short-lived and carry the user's tokenVersion, so logout and password changes
// revoke every outstanding token. There is no refresh flow; the user signs in again.
const ACCESS_TTL = (process.env.JWT_EXPIRES_IN || '12h') as jwt.SignOptions['expiresIn'];
const COOKIE_MAX_AGE = 12 * 60 * 60 * 1000;
export const issueAccessToken = (user: { id: string; email: string; role: string; tokenVersion: number }) =>
  jwt.sign({ id: user.id, email: user.email, role: user.role, tv: user.tokenVersion }, process.env.JWT_SECRET!, {
    expiresIn: ACCESS_TTL,
    algorithm: 'HS256',
  });
const setAuthCookie = (res: Response, token: string) =>
  res.cookie('accessToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: COOKIE_MAX_AGE,
  });
// Equalises login timing for unknown emails (prevents account enumeration by response time).
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 12);

// POST /api/v1/auth/login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
      include: { profile: true },
    });

    const isPasswordValid = await bcrypt.compare(body.password, user?.password ?? DUMMY_HASH);
    if (!user || !user.isActive || !isPasswordValid) {
      res.status(401).json({ success: false, message: 'Invalid credentials' });
      return;
    }

    const accessToken = issueAccessToken(user);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), refreshToken: null } });
    setAuthCookie(res, accessToken);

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

    // No token is issued: the admin must not be able to act as the account they created.
    await audit(req as AuthRequest, 'REGISTER_STAFF_USER', 'User', user.id, { role: user.role }, 'AUTH');
    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: { user: { id: user.id, email: user.email, role: user.role, profile: user.profile } },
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

// POST /api/v1/auth/signup — patient self sign-up: the after-chat sign-in bridge for new visitors
// (docs/blueprint/PRD.md §3; stands in for Google OAuth until Better Auth lands).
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

    const accessToken = issueAccessToken(user);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    (req as AuthRequest).user = { id: user.id, email: user.email, role: 'PATIENT' } as AuthRequest['user'];
    await audit(req as AuthRequest, 'PATIENT_SELF_SIGNUP', 'User', user.id, undefined, 'AUTH');

    setAuthCookie(res, accessToken);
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
    // Revokes every token issued so far for this user (all devices).
    await prisma.user.update({ where: { id: req.user!.id }, data: { refreshToken: null, tokenVersion: { increment: 1 } } });
    res.clearCookie('accessToken');
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/v1/auth/change-password — revokes other sessions and returns a fresh token.
const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: strongPassword });
router.post('/change-password', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const body = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user || !(await bcrypt.compare(body.currentPassword, user.password))) {
      res.status(400).json({ success: false, message: 'Current password is incorrect' });
      return;
    }
    if (body.currentPassword === body.newPassword) {
      res.status(400).json({ success: false, message: 'Choose a password you have not used here' });
      return;
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(body.newPassword, 12), tokenVersion: { increment: 1 } },
    });
    await audit(req, 'CHANGE_PASSWORD', 'User', user.id, undefined, 'AUTH');
    const accessToken = issueAccessToken(updated);
    setAuthCookie(res, accessToken);
    res.json({ success: true, message: 'Password changed. Other devices have been signed out.', data: { accessToken } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: error.errors[0]?.message ?? 'Validation failed' });
      return;
    }
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
