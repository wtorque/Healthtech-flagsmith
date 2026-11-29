import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Import middleware
import { sessionMiddleware } from './middleware/session.middleware';
import { errorHandler } from './middleware/error.middleware';
import rateLimitMiddleware from './middleware/rate-limit.middleware';
import { setupSocket } from './lib/socket';

// Import utilities
import { Analytics } from './lib/analytics';
import './lib/redis'; // Initialize Redis connection

// Import routes
import authRoutes from './routes/auth.routes';
import patientRoutes from './routes/patient.routes';
import doctorRoutes from './routes/doctor.routes';
import appointmentRoutes from './routes/appointment.routes';
import billingRoutes from './routes/billing.routes';
import pharmacyRoutes from './routes/pharmacy.routes';
import labRoutes from './routes/lab.routes';
import roomRoutes from './routes/room.routes';
import notificationRoutes from './routes/notification.routes';
import dashboardRoutes from './routes/dashboard.routes';
import chatRoutes from './routes/chat.routes';
import staffRoutes from './routes/staff.routes';
import portalRoutes from './routes/portal.routes';
import clinicalRoutes from './routes/clinical.routes';
import experimentRoutes, { featureRouter } from './routes/experiment.routes';
import webhookRoutes from './routes/webhook.routes';
import publicRoutes from './routes/public.routes';
import { closeFlagProvider } from './lib/flagsmith/client';

const app = express();
const httpServer = createServer(app);

// Socket.IO setup
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

setupSocket(io);

// =============================================
// MIDDLEWARE
// =============================================

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Client-Platform'],
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 600,
  message: { success: false, message: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', limiter);

// Stricter rate limit for auth routes
// Behind one reverse proxy set TRUST_PROXY=1 so limits key on the real client IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  // Only failed attempts count, so sign-up + sign-in on one network is not locked out.
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Too many auth attempts, please try again later.' },
});

// Body parsing. Webhooks need the RAW body for HMAC verification, so they are parsed first.
app.use('/api/v1/webhooks', express.raw({ type: '*/*', limit: '64kb' })); // keep in sync with API_PREFIX
app.use('/api/v1/public', express.json({ limit: '10kb' }), express.urlencoded({ extended: false, limit: '10kb' })); // public front door: small bodies only
// Authenticated JSON routes do not need megabytes (limits zod work on oversized arrays).
app.use(['/api/v1/me', '/api/v1/clinical'], (req, res, next) =>
  req.is('multipart/form-data') ? next() : express.json({ limit: '256kb' })(req, res, next),
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use(compression() as express.RequestHandler);

// Session middleware (Redis-backed)
app.use(sessionMiddleware);

// Logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined'));
}

// Analytics tracking middleware
app.use((req, res, next) => {
  // Track API calls
  Analytics.trackApiCall(req.path, req.method).catch(() => {});
  
  // Track active users (if authenticated)
  if (req.session?.userId) {
    Analytics.trackActiveUser(req.session.userId).catch(() => {});
  }
  
  next();
});

// Make io accessible in routes
app.set('io', io);

// =============================================
// ROUTES
// =============================================

const API_PREFIX = '/api/v1';

app.get('/health', async (_req, res) => {
  const activeUsers = await Analytics.getActiveUserCount();
  
  res.json({
    success: true,
    message: 'Hospital OS API is running',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    version: '2.0.0',
    redis: activeUsers > 0 ? 'connected' : 'disconnected',
    activeUsers,
  });
});

// Apply rate limiting to all API routes
app.use(`${API_PREFIX}/`, rateLimitMiddleware(Number(process.env.RATE_LIMIT_MAX) || 600, 900)); // per user/IP per 15 min

app.use(`${API_PREFIX}/auth`, authLimiter, authRoutes);
app.use(`${API_PREFIX}/patients`, patientRoutes);
app.use(`${API_PREFIX}/doctors`, doctorRoutes);
app.use(`${API_PREFIX}/appointments`, appointmentRoutes);
app.use(`${API_PREFIX}/billing`, billingRoutes);
app.use(`${API_PREFIX}/pharmacy`, pharmacyRoutes);
app.use(`${API_PREFIX}/lab`, labRoutes);
app.use(`${API_PREFIX}/rooms`, roomRoutes);
app.use(`${API_PREFIX}/notifications`, notificationRoutes);
app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
app.use(`${API_PREFIX}/chat`, chatRoutes);
app.use(`${API_PREFIX}/staff`, staffRoutes);
app.use(`${API_PREFIX}/me`, portalRoutes); // patient portal (PATIENT role, self-scoped)
app.use(`${API_PREFIX}/clinical`, clinicalRoutes); // doctor workspace
app.use(`${API_PREFIX}/features`, featureRouter); // Flagsmith-evaluated flags for the current user
app.use(`${API_PREFIX}/experiments`, experimentRoutes);
app.use(`${API_PREFIX}/public`, publicRoutes); // zero-auth front door: triage, nearest doctors, guest experiment
app.use(`${API_PREFIX}/webhooks`, webhookRoutes); // Flagsmith governance webhooks (HMAC verified, no auth)

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Error handler
app.use(errorHandler);

// =============================================
// SERVER START
// =============================================

const PORT = process.env.PORT || 5000;

// Flush buffered Flagsmith events before exiting.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await closeFlagProvider().catch(() => {});
    process.exit(0);
  });
}

if (process.env.NODE_ENV !== 'test') httpServer.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════╗
  ║        Hospital OS V2 — Backend API          ║
  ╠══════════════════════════════════════════════╣
  ║  Status   : Running                          ║
  ║  Port     : ${PORT}                              ║
  ║  Env      : ${process.env.NODE_ENV || 'development'}               ║
  ║  API      : http://localhost:${PORT}/api/v1      ║
  ║  Health   : http://localhost:${PORT}/health      ║
  ║  Redis    : ${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}              ║
  ║  Session  : Redis Store                      ║
  ╚══════════════════════════════════════════════╝
  `);
});

export { io };
export default app;
