import prisma from '../src/lib/prisma';
import bcrypt from 'bcryptjs';
import { seedPortalDemo } from './seed-portal';

async function main() {
  console.log('🌱 Seeding Hospital OS V2 database...\n');

  // ── Departments ──────────────────────────────
  console.log('Creating departments...');
  const departments = await Promise.all([
    prisma.department.upsert({ where: { code: 'CARD' }, update: {}, create: { name: 'Cardiology', code: 'CARD', description: 'Heart and cardiovascular care' } }),
    prisma.department.upsert({ where: { code: 'ORTH' }, update: {}, create: { name: 'Orthopedics', code: 'ORTH', description: 'Bone and joint care' } }),
    prisma.department.upsert({ where: { code: 'PEDI' }, update: {}, create: { name: 'Pediatrics', code: 'PEDI', description: 'Child and adolescent care' } }),
    prisma.department.upsert({ where: { code: 'NEUR' }, update: {}, create: { name: 'Neurology', code: 'NEUR', description: 'Brain and nervous system care' } }),
    prisma.department.upsert({ where: { code: 'GYNE' }, update: {}, create: { name: 'Gynecology', code: 'GYNE', description: "Women's health care" } }),
    prisma.department.upsert({ where: { code: 'DERM' }, update: {}, create: { name: 'Dermatology', code: 'DERM', description: 'Skin care' } }),
    prisma.department.upsert({ where: { code: 'EMER' }, update: {}, create: { name: 'Emergency', code: 'EMER', description: 'Emergency services' } }),
  ]);

  // ── Admin User ─────────────────────────────────
  console.log('Creating admin user...');
  const adminPassword = await bcrypt.hash('Admin@123456', 12);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@hospital.com' },
    update: {},
    create: {
      email: 'admin@hospital.com',
      password: adminPassword,
      role: 'ADMIN',
      isActive: true,
      isEmailVerified: true,
      profile: {
        create: {
          firstName: 'Admin',
          lastName: 'User',
          phone: '+91 98765 00000',
          city: 'Mumbai',
          state: 'Maharashtra',
          country: 'India',
        },
      },
    },
  });

  // ── Doctor Users ───────────────────────────────
  console.log('Creating doctors...');
  const doctorPassword = await bcrypt.hash('Doctor@123456', 12);

  const doctorsData = [
    { email: 'anita.mehta@hospital.com', firstName: 'Anita', lastName: 'Mehta', deptCode: 'CARD', spec: 'Cardiologist', qual: 'MD, DM (Cardiology)', exp: 15, fee: 800, empId: 'DOC-001', license: 'MCI-CARD-001' },
    { email: 'suresh.patel@hospital.com', firstName: 'Suresh', lastName: 'Patel', deptCode: 'ORTH', spec: 'Orthopedic Surgeon', qual: 'MS (Orthopaedics)', exp: 12, fee: 600, empId: 'DOC-002', license: 'MCI-ORTH-002' },
    { email: 'rekha.gupta@hospital.com', firstName: 'Rekha', lastName: 'Gupta', deptCode: 'PEDI', spec: 'Pediatrician', qual: 'MD (Pediatrics)', exp: 10, fee: 500, empId: 'DOC-003', license: 'MCI-PEDI-003' },
    { email: 'vijay.sharma@hospital.com', firstName: 'Vijay', lastName: 'Sharma', deptCode: 'NEUR', spec: 'Neurologist', qual: 'DM (Neurology)', exp: 18, fee: 1000, empId: 'DOC-004', license: 'MCI-NEUR-004' },
  ];

  for (const d of doctorsData) {
    const dept = departments.find(dep => dep.code === d.deptCode)!;
    const user = await prisma.user.upsert({
      where: { email: d.email },
      update: {},
      create: {
        email: d.email,
        password: doctorPassword,
        role: 'DOCTOR',
        isActive: true,
        isEmailVerified: true,
        profile: {
          create: {
            firstName: d.firstName,
            lastName: d.lastName,
            city: 'Mumbai',
            state: 'Maharashtra',
          },
        },
      },
    });

    await prisma.doctor.upsert({
      where: { employeeId: d.empId },
      update: {},
      create: {
        userId: user.id,
        departmentId: dept.id,
        employeeId: d.empId,
        specialization: d.spec,
        qualification: d.qual,
        experience: d.exp,
        licenseNumber: d.license,
        consultationFee: d.fee,
      },
    });
  }

  // ── Rooms ──────────────────────────────────────
  console.log('Creating rooms...');
  const emerDept = departments.find(d => d.code === 'EMER')!;
  const cardDept = departments.find(d => d.code === 'CARD')!;

  const roomsData = [
    { roomNumber: 'ICU-001', type: 'ICU' as const, floor: 2, wing: 'North', dailyRate: 8000, departmentId: cardDept.id },
    { roomNumber: 'ICU-002', type: 'ICU' as const, floor: 2, wing: 'North', dailyRate: 8000, departmentId: cardDept.id },
    { roomNumber: 'PVT-101', type: 'PRIVATE' as const, floor: 1, wing: 'South', dailyRate: 4000 },
    { roomNumber: 'PVT-102', type: 'PRIVATE' as const, floor: 1, wing: 'South', dailyRate: 4000 },
    { roomNumber: 'GEN-201', type: 'GENERAL' as const, floor: 2, wing: 'West', dailyRate: 1500, capacity: 4 },
    { roomNumber: 'GEN-202', type: 'GENERAL' as const, floor: 2, wing: 'West', dailyRate: 1500, capacity: 4 },
    { roomNumber: 'ER-001', type: 'EMERGENCY' as const, floor: 0, wing: 'Ground', dailyRate: 3000, departmentId: emerDept.id },
    { roomNumber: 'OT-001', type: 'OPERATION_THEATER' as const, floor: 3, wing: 'East', dailyRate: 15000 },
    { roomNumber: 'MAT-301', type: 'MATERNITY' as const, floor: 3, wing: 'East', dailyRate: 5000 },
  ];

  for (const room of roomsData) {
    await prisma.room.upsert({
      where: { roomNumber: room.roomNumber },
      update: {},
      create: { ...room, features: '[]' },
    });
  }

  // ── Sample Patients ────────────────────────────
  console.log('Creating sample patients...');
  const patientsData = [
    { firstName: 'Priya', lastName: 'Sharma', dob: '1990-05-15', gender: 'FEMALE' as const, blood: 'B_POS' as const, phone: '+91 98765 11111', patientId: 'HOS-2024-0001' },
    { firstName: 'Rajesh', lastName: 'Kumar', dob: '1968-03-22', gender: 'MALE' as const, blood: 'O_POS' as const, phone: '+91 98765 22222', patientId: 'HOS-2024-0002' },
    { firstName: 'Anjali', lastName: 'Singh', dob: '1996-08-10', gender: 'FEMALE' as const, blood: 'A_POS' as const, phone: '+91 98765 33333', patientId: 'HOS-2024-0003' },
    { firstName: 'Mohammed', lastName: 'Ali', dob: '1957-12-01', gender: 'MALE' as const, blood: 'AB_NEG' as const, phone: '+91 98765 44444', patientId: 'HOS-2024-0004' },
    { firstName: 'Kavita', lastName: 'Reddy', dob: '1983-07-19', gender: 'FEMALE' as const, blood: 'A_NEG' as const, phone: '+91 98765 55555', patientId: 'HOS-2024-0005' },
  ];

  for (const p of patientsData) {
    await prisma.patient.upsert({
      where: { patientId: p.patientId },
      update: {},
      create: {
        patientId: p.patientId,
        firstName: p.firstName,
        lastName: p.lastName,
        dateOfBirth: new Date(p.dob),
        gender: p.gender,
        bloodGroup: p.blood,
        phone: p.phone,
        allergies: '[]',
        chronicConditions: '[]',
      },
    });
  }

  // ── Medicines ──────────────────────────────────
  console.log('Creating medicine inventory...');
  const medicinesData = [
    { name: 'Amoxicillin 500mg', genericName: 'Amoxicillin', category: 'Antibiotic', unit: 'tablet', stock: 45, reorder: 100, purchase: 8, selling: 12, requiresPrescription: true },
    { name: 'Metformin 850mg', genericName: 'Metformin', category: 'Antidiabetic', unit: 'tablet', stock: 320, reorder: 100, purchase: 5, selling: 8, requiresPrescription: true },
    { name: 'Paracetamol 500mg', genericName: 'Paracetamol', category: 'Analgesic', unit: 'tablet', stock: 12, reorder: 200, purchase: 2, selling: 5, requiresPrescription: false },
    { name: 'Atorvastatin 20mg', genericName: 'Atorvastatin', category: 'Lipid Lowering', unit: 'tablet', stock: 180, reorder: 100, purchase: 18, selling: 25, requiresPrescription: true },
    { name: 'Omeprazole 20mg', genericName: 'Omeprazole', category: 'Antacid', unit: 'capsule', stock: 250, reorder: 100, purchase: 12, selling: 18, requiresPrescription: false },
    { name: 'Azithromycin 500mg', genericName: 'Azithromycin', category: 'Antibiotic', unit: 'tablet', stock: 80, reorder: 100, purchase: 30, selling: 45, requiresPrescription: true },
  ];

  for (const m of medicinesData) {
    const existing = await prisma.medicine.findFirst({ where: { name: m.name } });
    if (!existing) {
      await prisma.medicine.create({
        data: {
          name: m.name,
          genericName: m.genericName,
          category: m.category,
          unit: m.unit,
          stockQuantity: m.stock,
          reorderLevel: m.reorder,
          purchasePrice: m.purchase,
          sellingPrice: m.selling,
          requiresPrescription: m.requiresPrescription,
        },
      });
    }
  }

  await seedPortalDemo();

  console.log('\n✅ Database seeded successfully!');
  console.log('\n📋 Login Credentials:');
  console.log('   Admin:  admin@hospital.com  /  Admin@123456');
  console.log('   Doctor: anita.mehta@hospital.com  /  Doctor@123456\n');
}

main()
  .catch(e => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
