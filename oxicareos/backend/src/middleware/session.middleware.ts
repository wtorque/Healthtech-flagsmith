import session from 'express-session';
// import RedisStore from 'connect-redis';
// import { redis } from '../lib/redis';

// Extend session data type
declare module 'express-session' {
  interface SessionData {
    userId?: string;
    role?: string;
    email?: string;
    loginAt?: number;
  }
}

/**
 * Session middleware with in-memory store (for development)
 * Use Redis store in production
 */
export const sessionMiddleware = session({
  // For development, use memory store. In production, use Redis
  // store: new RedisStore({
  //   client: redis,
  //   prefix: 'sess:',
  //   ttl: 86400 * 7, // 7 days in seconds
  // }),
  secret: process.env.SESSION_SECRET || 'fallback-secret-change-in-production',
  name: process.env.SESSION_NAME || 'hospital_os_sid',
  resave: false,
  saveUninitialized: false,
  rolling: true, // Reset expiration on every request
  cookie: {
    secure: false, // Set to true in production with HTTPS
    httpOnly: true, // Prevent XSS attacks
    maxAge: parseInt(process.env.SESSION_MAX_AGE || '604800000'), // 7 days
    sameSite: 'lax', // CSRF protection
    path: '/',
  },
});

export default sessionMiddleware;
