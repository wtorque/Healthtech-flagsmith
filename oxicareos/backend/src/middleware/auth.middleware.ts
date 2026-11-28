import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { Analytics } from '../lib/analytics';

export type UserRole =
  | 'ADMIN'
  | 'DOCTOR'
  | 'NURSE'
  | 'RECEPTIONIST'
  | 'PHARMACIST'
  | 'LAB_TECH'
  | 'PATIENT';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: UserRole;
    isSynthetic?: boolean;
  };
}

/**
 * Authentication middleware
 * Supports both JWT tokens and Redis sessions
 */
export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    let userId: string | undefined;
    let email: string | undefined;
    let role: string | undefined;

    // Try session first (preferred)
    if (req.session?.userId) {
      userId = req.session.userId;
      email = req.session.email;
      role = req.session.role;

      // Track active user
      Analytics.trackActiveUser(userId).catch(() => {});
    } else {
      // Fallback to JWT token
      const authHeader = req.headers.authorization;
      const token = authHeader?.startsWith('Bearer ')
        ? authHeader.substring(7)
        : req.cookies?.accessToken;

      if (!token) {
        res.status(401).json({ success: false, message: 'Authentication required' });
        return;
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
        id: string;
        email: string;
        role: string;
      };

      userId = decoded.id;
      email = decoded.email;
      role = decoded.role;
    }

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    // Verify user exists and is active
    const user = await prisma.user.findUnique({
      where: { id: userId, isActive: true },
      select: { id: true, email: true, role: true, isActive: true, isSynthetic: true },
    });

    if (!user) {
      res.status(401).json({ success: false, message: 'User not found or inactive' });
      return;
    }

    req.user = { id: user.id, email: user.email, role: user.role as UserRole, isSynthetic: user.isSynthetic };
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ success: false, message: 'Invalid or expired token' });
    } else {
      res.status(401).json({ success: false, message: 'Authentication failed' });
    }
  }
};

/**
 * Authorization middleware - restrict by roles
 */
export const authorize = (...roles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: `Access denied. Required roles: ${roles.join(', ')}`,
      });
      return;
    }

    next();
  };
};

/**
 * Optional authentication - doesn't fail if not authenticated
 */
export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Try session
    if (req.session?.userId) {
      const user = await prisma.user.findUnique({
        where: { id: req.session.userId, isActive: true },
        select: { id: true, email: true, role: true },
      });

      if (user) {
        req.user = { id: user.id, email: user.email, role: user.role as UserRole };
        Analytics.trackActiveUser(user.id).catch(() => {});
      }
    }
    // Try JWT if no session
    else if (req.headers.authorization) {
      const token = req.headers.authorization.replace('Bearer ', '');
      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
        id: string;
        email: string;
        role: string;
      };

      const user = await prisma.user.findUnique({
        where: { id: decoded.id, isActive: true },
        select: { id: true, email: true, role: true },
      });

      if (user) {
        req.user = { id: user.id, email: user.email, role: user.role as UserRole };
      }
    }
  } catch (error) {
    // Silently fail - authentication is optional
  }

  next();
};

/** Every role that works for the hospital. PATIENT is deliberately excluded. */
export const STAFF_ROLES: UserRole[] = ['ADMIN', 'DOCTOR', 'NURSE', 'RECEPTIONIST', 'PHARMACIST', 'LAB_TECH'];

/**
 * Deny-by-default guard for staff-only routers. Patient accounts use the scoped /me routes instead.
 */
export const requireStaff = authorize(...STAFF_ROLES);
