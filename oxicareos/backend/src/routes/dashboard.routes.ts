import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

/** Hospital day/month boundaries are in India Standard Time (UTC+05:30, no DST), not server-local time. */
const IST_OFFSET_MS = 330 * 60_000;
function istBounds(at = new Date()) {
  const shifted = new Date(at.getTime() + IST_OFFSET_MS); // wall-clock IST expressed in UTC fields
  const dayStart = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - IST_OFFSET_MS;
  const monthStart = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - IST_OFFSET_MS;
  return { today: new Date(dayStart), tomorrow: new Date(dayStart + 86_400_000), monthStart: new Date(monthStart) };
}

// GET /api/v1/dashboard/stats
router.get('/stats', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const { today, tomorrow, monthStart } = istBounds();

    const [
      totalPatients,
      totalDoctors,
      todayAppointments,
      pendingAppointments,
      bedCapacity,
      occupiedBeds,
      monthlyRevenue,
      labsAwaitingCollection,
    ] = await Promise.all([
      prisma.patient.count({ where: { isActive: true } }),
      prisma.doctor.count({ where: { isAvailable: true } }),
      prisma.appointment.count({
        where: { scheduledAt: { gte: today, lt: tomorrow } },
      }),
      // Today's appointments not yet seen: awaiting the doctor's decision, booked, or confirmed.
      prisma.appointment.count({
        where: { status: { in: ['REQUESTED', 'SCHEDULED', 'CONFIRMED'] }, scheduledAt: { gte: today, lt: tomorrow } },
      }),
      // Beds, not rooms: a ward room holds `capacity` beds.
      prisma.room.aggregate({ _sum: { capacity: true } }),
      prisma.admission.count({ where: { status: 'ADMITTED' } }),
      prisma.payment.aggregate({
        where: { paidAt: { gte: monthStart } },
        _sum: { amount: true },
      }),
      prisma.labTest.count({ where: { status: 'ORDERED' } }),
    ]);

    const totalBeds = bedCapacity._sum.capacity ?? 0;
    const bedOccupancyRate = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

    res.json({
      success: true,
      data: {
        totalPatients,
        totalDoctors,
        todayAppointments,
        pendingAppointments,
        totalBeds,
        occupiedBeds,
        bedOccupancyRate,
        // Money is for the billing desk only.
        monthlyRevenue: req.user!.role === 'DOCTOR' ? null : Number(monthlyRevenue._sum.amount || 0),
        // Lab tests ordered but not yet sampled. Not a clinical-severity signal.
        labsAwaitingCollection,
        /** @deprecated Same value as labsAwaitingCollection; kept for older clients. */
        criticalAlerts: labsAwaitingCollection,
      },
    });
  } catch (error) {
    console.error('[Dashboard] Stats error:', (error as Error).message);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard stats' });
  }
});

/** Clinical free text on an appointment. Only the treating doctor gets these in the dashboard feed. */
const CLINICAL_FIELDS = ['consultationNotes', 'diagnosis', 'followUpNotes', 'triageBrief', 'symptoms'] as const;

// GET /api/v1/dashboard/recent-appointments
router.get('/recent-appointments', authorize('ADMIN', 'RECEPTIONIST', 'NURSE', 'DOCTOR'), async (req: AuthRequest, res: Response) => {
  try {
    const appointments = await prisma.appointment.findMany({
      // A doctor sees only their own appointments, as on /appointments.
      where: req.user!.role === 'DOCTOR' ? { doctor: { userId: req.user!.id } } : undefined,
      take: 10,
      orderBy: { scheduledAt: 'desc' },
      select: {
        id: true,
        appointmentId: true,
        patientId: true,
        doctorId: true,
        type: true,
        status: true,
        scheduledAt: true,
        duration: true,
        followUpDate: true,
        roomId: true,
        requestedByPatient: true,
        createdAt: true,
        updatedAt: true,
        consultationNotes: true,
        diagnosis: true,
        followUpNotes: true,
        triageBrief: true,
        symptoms: true,
        patient: { select: { firstName: true, lastName: true, patientId: true } },
        doctor: {
          select: {
            id: true,
            userId: true,
            specialization: true,
            user: { select: { profile: { select: { firstName: true, lastName: true } } } },
            department: { select: { name: true } },
          },
        },
      },
    });

    const isDoctor = req.user!.role === 'DOCTOR';
    res.json({
      success: true,
      data: appointments.map(({ doctor: { userId, ...doctor }, ...a }) => {
        const own = isDoctor && userId === req.user!.id;
        const clinical = Object.fromEntries(CLINICAL_FIELDS.map((f) => [f, own ? a[f] : null]));
        return { ...a, ...clinical, doctor };
      }),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch recent appointments' });
  }
});

// GET /api/v1/dashboard/revenue-chart
router.get('/revenue-chart', authorize('ADMIN', 'RECEPTIONIST'), async (_req: AuthRequest, res: Response) => {
  try {
    const months = [];
    const now = new Date();

    for (let i = 5; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);

      const result = await prisma.payment.aggregate({
        where: { paidAt: { gte: date, lt: nextMonth } },
        _sum: { amount: true },
      });

      months.push({
        month: date.toLocaleString('default', { month: 'short' }),
        year: date.getFullYear(),
        revenue: Number(result._sum.amount || 0),
      });
    }

    res.json({ success: true, data: months });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch revenue chart data' });
  }
});

// GET /api/v1/dashboard/department-stats
router.get('/department-stats', authenticate, async (_req: AuthRequest, res: Response) => {
  try {
    const departments = await prisma.department.findMany({
      include: {
        doctors: { select: { id: true } },
        _count: { select: { doctors: true } },
      },
    });

    res.json({ success: true, data: departments });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch department stats' });
  }
});

export default router;
