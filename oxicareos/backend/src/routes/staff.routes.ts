import { Router, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import bcrypt from "bcryptjs";
import { authenticate, authorize, requireStaff } from "../middleware/auth.middleware";

const router = Router();

// All routes require authentication
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const STAFF_ROLES = ["NURSE", "RECEPTIONIST", "PHARMACIST", "LAB_TECH", "ADMIN", "DOCTOR"];

// ── GET /staff — List all staff ─────────────────────────────────────
router.get("/", async (req: Request, res: Response) => {
  try {
    const { search, role, department, page = "1", limit = "20" } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where: any = {
      staffProfile: { isNot: null },
    };

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' as const } },
        { profile: { firstName: { contains: search, mode: 'insensitive' as const } } },
        { profile: { lastName: { contains: search, mode: 'insensitive' as const } } },
        { staffProfile: { employeeId: { contains: search, mode: 'insensitive' as const } } },
        { staffProfile: { designation: { contains: search, mode: 'insensitive' as const } } },
      ];
    }

    if (role) where.role = role;
    if (department) where.staffProfile = { department: { contains: department } };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: parseInt(limit),
        include: {
          profile: true,
          staffProfile: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.user.count({ where }),
    ]);

    const staff = users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      isActive: u.isActive,
      name: u.profile ? `${u.profile.firstName} ${u.profile.lastName}` : u.email,
      phone: u.profile?.phone,
      employeeId: u.staffProfile?.employeeId,
      designation: u.staffProfile?.designation,
      department: u.staffProfile?.department,
      // Only admins can see salary details
      monthlySalary: (req as any).user?.role === "ADMIN" ? u.staffProfile?.monthlySalary : undefined,
      annualSalary: (req as any).user?.role === "ADMIN" ? u.staffProfile?.annualSalary : undefined,
      bankAccount: (req as any).user?.role === "ADMIN" ? u.staffProfile?.bankAccount : undefined,
      bankName: (req as any).user?.role === "ADMIN" ? u.staffProfile?.bankName : undefined,
      ifscCode: (req as any).user?.role === "ADMIN" ? u.staffProfile?.ifscCode : undefined,
      joiningDate: u.staffProfile?.joiningDate,
      shiftType: u.staffProfile?.shiftType,
      emergencyContact: u.staffProfile?.emergencyContact,
      staffProfileId: u.staffProfile?.id,
    }));

    res.json({
      success: true,
      data: staff,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (err: any) {
    console.error("GET /staff error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── GET /staff/:id — Get single staff member ──────────────────────────
router.get("/:id", async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      include: { profile: true, staffProfile: true },
    });

    if (!user) return res.status(404).json({ success: false, message: "Staff member not found" });

    const isAdmin = (req as any).user?.role === "ADMIN";

    res.json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        profile: user.profile,
        staffProfile: isAdmin
          ? user.staffProfile
          : {
              ...user.staffProfile,
              monthlySalary: undefined,
              annualSalary: undefined,
              bankAccount: undefined,
              bankName: undefined,
              ifscCode: undefined,
            },
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── POST /staff — Create staff member (Admin only) ────────────────────
router.post("/", authorize("ADMIN"), async (req: Request, res: Response) => {
  try {
    const {
      email,
      password,
      role,
      firstName,
      lastName,
      phone,
      designation,
      department,
      monthlySalary,
      annualSalary,
      bankAccount,
      bankName,
      ifscCode,
      joiningDate,
      shiftType,
      emergencyContact,
    } = req.body;

    // Validate required fields
    if (!email || !password || !firstName || !lastName || !role) {
      return res.status(400).json({
        success: false,
        message: "email, password, firstName, lastName, and role are required",
      });
    }

    if (!STAFF_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `Role must be one of: ${STAFF_ROLES.join(", ")}`,
      });
    }

    // Check existing
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ success: false, message: "A user with this email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const annualCalc = annualSalary ?? (monthlySalary ? parseFloat(monthlySalary) * 12 : 0);

    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        role,
        profile: {
          create: {
            firstName,
            lastName,
            phone,
          },
        },
        staffProfile: {
          create: {
            designation: designation || role,
            department: department || "General",
            monthlySalary: parseFloat(monthlySalary) || 0,
            annualSalary: parseFloat(annualCalc) || 0,
            bankAccount,
            bankName,
            ifscCode,
            joiningDate: joiningDate ? new Date(joiningDate) : new Date(),
            shiftType: shiftType || "MORNING",
            emergencyContact,
          },
        },
      },
      include: { profile: true, staffProfile: true },
    });

    res.status(201).json({
      success: true,
      message: "Staff member created successfully",
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        profile: user.profile,
        staffProfile: user.staffProfile,
      },
    });
  } catch (err: any) {
    console.error("POST /staff error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PATCH /staff/:id/role — Update role (Admin only) ─────────────────
router.patch("/:id/role", authorize("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { role, designation, department } = req.body;

    if (!role) return res.status(400).json({ success: false, message: "role is required" });
    if (!STAFF_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: `Invalid role. Must be one of: ${STAFF_ROLES.join(", ")}` });
    }

    const user = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      include: { staffProfile: true },
    });
    if (!user) return res.status(404).json({ success: false, message: "Staff member not found" });

    // Update user role
    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { role },
    });

    // Update staff profile designation/department if provided
    if (user.staffProfile && (designation || department)) {
      await prisma.staffProfile.update({
        where: { userId: String(req.params.id) },
        data: {
          ...(designation && { designation }),
          ...(department && { department }),
        },
      });
    }

    res.json({ success: true, message: "Role updated successfully" });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PATCH /staff/:id/salary — Update salary (Admin only) ─────────────
router.patch("/:id/salary", authorize("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { monthlySalary, annualSalary, bankAccount, bankName, ifscCode } = req.body;

    if (monthlySalary === undefined && annualSalary === undefined) {
      return res.status(400).json({ success: false, message: "monthlySalary or annualSalary is required" });
    }

    const user = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      include: { staffProfile: true },
    });
    if (!user) return res.status(404).json({ success: false, message: "Staff member not found" });

    const monthly = parseFloat(monthlySalary) || 0;
    const annual = parseFloat(annualSalary) || monthly * 12;

    if (user.staffProfile) {
      await prisma.staffProfile.update({
        where: { userId: String(req.params.id) },
        data: {
          monthlySalary: monthly,
          annualSalary: annual,
          ...(bankAccount !== undefined && { bankAccount }),
          ...(bankName !== undefined && { bankName }),
          ...(ifscCode !== undefined && { ifscCode }),
        },
      });
    } else {
      await prisma.staffProfile.create({
        data: {
          userId: String(req.params.id),
          designation: user.role,
          department: "General",
          monthlySalary: monthly,
          annualSalary: annual,
          bankAccount,
          bankName,
          ifscCode,
        },
      });
    }

    res.json({ success: true, message: "Salary updated successfully" });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PATCH /staff/:id — Update staff details (Admin only) ──────────────
router.patch("/:id", authorize("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { isActive, firstName, lastName, phone, shiftType, emergencyContact } = req.body;

    const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
    if (!user) return res.status(404).json({ success: false, message: "Staff member not found" });

    await prisma.$transaction([
      prisma.user.update({
        where: { id: String(req.params.id) },
        data: { ...(isActive !== undefined && { isActive }) },
      }),
      ...(firstName || lastName || phone
        ? [
            prisma.userProfile.upsert({
              where: { userId: String(req.params.id) },
              update: {
                ...(firstName && { firstName }),
                ...(lastName && { lastName }),
                ...(phone && { phone }),
              },
              create: {
                userId: String(req.params.id),
                firstName: firstName || "",
                lastName: lastName || "",
                phone,
              },
            }),
          ]
        : []),
      ...(shiftType || emergencyContact
        ? [
            prisma.staffProfile.upsert({
              where: { userId: String(req.params.id) },
              update: {
                ...(shiftType && { shiftType }),
                ...(emergencyContact && { emergencyContact }),
              },
              create: {
                userId: String(req.params.id),
                designation: user.role,
                department: "General",
                shiftType: shiftType || "MORNING",
                emergencyContact,
              },
            }),
          ]
        : []),
    ]);

    res.json({ success: true, message: "Staff member updated successfully" });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── DELETE /staff/:id — Deactivate staff (Admin only) ─────────────────
router.delete("/:id", authorize("ADMIN"), async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
    if (!user) return res.status(404).json({ success: false, message: "Staff member not found" });

    // Soft-delete: just deactivate
    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { isActive: false },
    });

    res.json({ success: true, message: "Staff member deactivated successfully" });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
