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

/** Reads the bearer token (or httpOnly cookie) and returns the live, active user it belongs to. */
export async function resolveUserFromToken(token: string | undefined) {
  if (!token) return null;
  const decoded = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as { id?: string; tv?: number };
  if (!decoded?.id) return null;
  const user = await prisma.user.findUnique({
    where: { id: decoded.id, isActive: true },
    select: { id: true, email: true, role: true, isSynthetic: true, tokenVersion: true },
  });
  // Tokens issued before the last logout / password change are revoked.
  if (!user || (decoded.tv ?? 0) !== user.tokenVersion) return null;
  return { id: user.id, email: user.email, role: user.role as UserRole, isSynthetic: user.isSynthetic };
}

const tokenFrom = (req: Request): string | undefined => {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.substring(7) : (req.cookies?.accessToken as string | undefined);
};

/** Authentication middleware (JWT in Authorization header or httpOnly cookie). */
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const token = tokenFrom(req);
  if (!token) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }
  try {
    const user = await resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
      return;
    }
    req.user = user;
    Analytics.trackActiveUser(user.id).catch(() => {});
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: error instanceof jwt.JsonWebTokenError ? 'Invalid or expired token' : 'Authentication failed',
    });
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

/** Optional authentication: attaches req.user when a valid token is present, never fails. */
export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = await resolveUserFromToken(tokenFrom(req));
    if (user) req.user = user;
  } catch {
    // authentication is optional
  }
  next();
};

/** Every role that works for the hospital. PATIENT is deliberately excluded. */
export const STAFF_ROLES: UserRole[] = ['ADMIN', 'DOCTOR', 'NURSE', 'RECEPTIONIST', 'PHARMACIST', 'LAB_TECH'];

/**
 * Deny-by-default guard for staff-only routers. Patient accounts use the scoped /me routes instead.
 */
export const requireStaff = authorize(...STAFF_ROLES);
