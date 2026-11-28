import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

// GET /api/v1/dashboard/stats
router.get('/stats', authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (_req: AuthRequest, res: Response) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [
      totalPatients,
      totalDoctors,
      todayAppointments,
      pendingAppointments,
      totalBeds,
      occupiedBeds,
      monthlyRevenue,
      criticalAlerts,
    ] = await Promise.all([
      prisma.patient.count({ where: { isActive: true } }),
      prisma.doctor.count({ where: { isAvailable: true } }),
      prisma.appointment.count({
        where: { scheduledAt: { gte: today, lt: tomorrow } },
      }),
      prisma.appointment.count({
        where: { status: 'SCHEDULED', scheduledAt: { gte: today, lt: tomorrow } },
      }),
      prisma.room.count(),
      prisma.room.count({ where: { status: 'OCCUPIED' } }),
      prisma.payment.aggregate({
        where: {
          paidAt: {
            gte: new Date(today.getFullYear(), today.getMonth(), 1),
          },
        },
        _sum: { amount: true },
      }),
      prisma.labTest.count({ where: { status: 'ORDERED' } }),
    ]);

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
        monthlyRevenue: Number(monthlyRevenue._sum.amount || 0),
        criticalAlerts,
      },
    });
  } catch (error) {
    console.error('[Dashboard] Stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard stats' });
  }
});

// GET /api/v1/dashboard/recent-appointments
router.get('/recent-appointments', authenticate, async (_req: AuthRequest, res: Response) => {
  try {
    const appointments = await prisma.appointment.findMany({
      take: 10,
      orderBy: { scheduledAt: 'desc' },
      include: {
        patient: { select: { firstName: true, lastName: true, patientId: true } },
        doctor: {
          include: {
            user: { include: { profile: { select: { firstName: true, lastName: true } } } },
            department: { select: { name: true } },
          },
        },
      },
    });

    res.json({ success: true, data: appointments });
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
