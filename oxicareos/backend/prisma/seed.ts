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
    prisma.department.upsert({ where: { code: 'GENM' }, update: {}, create: { name: 'General Medicine', code: 'GENM', description: 'Primary and general adult care' } }),
    prisma.department.upsert({ where: { code: 'ENT' }, update: {}, create: { name: 'ENT', code: 'ENT', description: 'Ear, nose and throat care' } }),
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

  // ── Other staff (one login per role, so every workflow can be demonstrated) ──
  console.log('Creating staff users...');
  const staff = [
    { email: 'reception@hospital.com', password: 'Reception@123456', role: 'RECEPTIONIST', firstName: 'Meena', lastName: 'Sharma' },
    { email: 'nurse@hospital.com', password: 'Nurse@123456', role: 'NURSE', firstName: 'Lakshmi', lastName: 'Nair' },
    { email: 'lab@hospital.com', password: 'Lab@123456', role: 'LAB_TECH', firstName: 'Ravi', lastName: 'Teja' },
    { email: 'pharmacy@hospital.com', password: 'Pharmacy@123456', role: 'PHARMACIST', firstName: 'Imran', lastName: 'Shaikh' },
  ];
  for (const s of staff) {
    await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: {
        email: s.email,
        password: await bcrypt.hash(s.password, 12),
        role: s.role,
        isActive: true,
        isEmailVerified: true,
        profile: { create: { firstName: s.firstName, lastName: s.lastName, city: 'Hyderabad', state: 'Telangana', country: 'India' } },
      },
    });
  }

  // ── Hospitals (fictional names, real Hyderabad coordinates) ─────────
  console.log('Creating hospitals...');
  const hospitalsData = [
    { code: 'hosp_hyd_01', name: 'OxiCare City Hospital', city: 'Hyderabad', address: 'Road No. 12, Banjara Hills, Hyderabad 500034', latitude: 17.4126, longitude: 78.4482, emergencyPhone: '108', isPilot: true },
    { code: 'hosp_hyd_02', name: 'OxiCare Clinic Madhapur', city: 'Hyderabad', address: 'Hitech City Road, Madhapur, Hyderabad 500081', latitude: 17.4483, longitude: 78.3915, emergencyPhone: '108', isPilot: true },
    { code: 'hosp_hyd_03', name: 'OxiCare Community Hospital', city: 'Hyderabad', address: 'SD Road, Secunderabad, Hyderabad 500003', latitude: 17.4399, longitude: 78.4983, emergencyPhone: '108', isPilot: false },
  ];
  const hospitals = await Promise.all(
    hospitalsData.map((h) => prisma.hospital.upsert({ where: { code: h.code }, update: h, create: h })),
  );
  const hospitalId = (code: string) => hospitals.find((h) => h.code === code)!.id;
  // Next slots relative to seeding time, so the demo always shows upcoming availability.
  const slotIn = (hours: number) => {
    const d = new Date(Date.now() + hours * 3600_000);
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
    return d;
  };

  // ── Doctor Users ───────────────────────────────
  console.log('Creating doctors...');
  const doctorPassword = await bcrypt.hash('Doctor@123456', 12);

  const doctorsData = [
    { email: 'anita.mehta@hospital.com', firstName: 'Anita', lastName: 'Mehta', deptCode: 'CARD', spec: 'Cardiologist', qual: 'MD, DM (Cardiology)', exp: 15, fee: 800, empId: 'DOC-001', license: 'MCI-CARD-001' },
    { email: 'suresh.patel@hospital.com', firstName: 'Suresh', lastName: 'Patel', deptCode: 'ORTH', spec: 'Orthopedic Surgeon', qual: 'MS (Orthopaedics)', exp: 12, fee: 600, empId: 'DOC-002', license: 'MCI-ORTH-002' },
    { email: 'rekha.gupta@hospital.com', firstName: 'Rekha', lastName: 'Gupta', deptCode: 'PEDI', spec: 'Pediatrician', qual: 'MD (Pediatrics)', exp: 10, fee: 500, empId: 'DOC-003', license: 'MCI-PEDI-003' },
    { email: 'vijay.sharma@hospital.com', firstName: 'Vijay', lastName: 'Sharma', deptCode: 'NEUR', spec: 'Neurologist', qual: 'DM (Neurology)', exp: 18, fee: 1000, empId: 'DOC-004', license: 'MCI-NEUR-004' },
    { email: 'kavya.reddy@hospital.com', firstName: 'Kavya', lastName: 'Reddy', deptCode: 'GENM', spec: 'General Physician', qual: 'MD (General Medicine)', exp: 9, fee: 400, empId: 'DOC-005', license: 'MCI-GENM-005' },
    { email: 'arjun.rao@hospital.com', firstName: 'Arjun', lastName: 'Rao', deptCode: 'GENM', spec: 'General Physician', qual: 'MBBS, MD', exp: 6, fee: 350, empId: 'DOC-006', license: 'MCI-GENM-006' },
    { email: 'farah.khan@hospital.com', firstName: 'Farah', lastName: 'Khan', deptCode: 'ENT', spec: 'ENT Specialist', qual: 'MS (ENT)', exp: 11, fee: 600, empId: 'DOC-007', license: 'MCI-ENT-007' },
    { email: 'nikhil.varma@hospital.com', firstName: 'Nikhil', lastName: 'Varma', deptCode: 'DERM', spec: 'Dermatologist', qual: 'MD (Dermatology)', exp: 8, fee: 700, empId: 'DOC-008', license: 'MCI-DERM-008' },
    { email: 'lakshmi.iyer@hospital.com', firstName: 'Lakshmi', lastName: 'Iyer', deptCode: 'GYNE', spec: 'Gynecologist', qual: 'MS (OBG)', exp: 14, fee: 750, empId: 'DOC-009', license: 'MCI-GYNE-009' },
  ];
  // Which hospital each doctor works at, rating and hours until their next free slot.
  const placement: Record<string, { hosp: string; rating: number; nextInHours: number }> = {
    'DOC-001': { hosp: 'hosp_hyd_01', rating: 4.8, nextInHours: 5 },
    'DOC-002': { hosp: 'hosp_hyd_03', rating: 4.6, nextInHours: 20 },
    'DOC-003': { hosp: 'hosp_hyd_02', rating: 4.7, nextInHours: 3 },
    'DOC-004': { hosp: 'hosp_hyd_01', rating: 4.5, nextInHours: 26 },
    'DOC-005': { hosp: 'hosp_hyd_01', rating: 4.6, nextInHours: 2 },
    'DOC-006': { hosp: 'hosp_hyd_02', rating: 4.4, nextInHours: 1 },
    'DOC-007': { hosp: 'hosp_hyd_02', rating: 4.7, nextInHours: 4 },
    'DOC-008': { hosp: 'hosp_hyd_03', rating: 4.5, nextInHours: 6 },
    'DOC-009': { hosp: 'hosp_hyd_03', rating: 4.8, nextInHours: 8 },
  };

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
            city: 'Hyderabad',
            state: 'Telangana',
          },
        },
      },
    });

    const where = placement[d.empId];
    const placed = { hospitalId: hospitalId(where.hosp), rating: where.rating, nextAvailableSlot: slotIn(where.nextInHours) };
    await prisma.doctor.upsert({
      where: { employeeId: d.empId },
      update: placed,
      create: {
        ...placed,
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
    { name: 'Amlodipine 5mg', genericName: 'Amlodipine', category: 'Antihypertensive', unit: 'tablet', stock: 140, reorder: 80, purchase: 3, selling: 6, requiresPrescription: true },
    { name: 'Cetirizine 10mg', genericName: 'Cetirizine', category: 'Antihistamine', unit: 'tablet', stock: 35, reorder: 60, purchase: 1.5, selling: 3, requiresPrescription: false },
    { name: 'Pantoprazole 40mg', genericName: 'Pantoprazole', category: 'Antacid', unit: 'tablet', stock: 210, reorder: 100, purchase: 6, selling: 11, requiresPrescription: true },
    { name: 'ORS Sachet (WHO)', genericName: 'Oral rehydration salts', category: 'Rehydration', unit: 'sachet', stock: 0, reorder: 50, purchase: 12, selling: 20, requiresPrescription: false },
    { name: 'Salbutamol Inhaler 100mcg', genericName: 'Salbutamol', category: 'Bronchodilator', unit: 'inhaler', stock: 18, reorder: 20, purchase: 95, selling: 140, requiresPrescription: true },
    { name: 'Vitamin D3 60000 IU', genericName: 'Cholecalciferol', category: 'Supplement', unit: 'capsule', stock: 96, reorder: 40, purchase: 18, selling: 30, requiresPrescription: false },
  ];
  // Synthetic expiry dates and batches so the inventory screen has realistic data.
  const monthsAhead = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() + n, 1); d.setHours(0, 0, 0, 0); return d; };
  const expiryMonths: Record<string, number> = { 'Amoxicillin 500mg': 14, 'Metformin 850mg': 20, 'Paracetamol 500mg': 9, 'Atorvastatin 20mg': 18, 'Omeprazole 20mg': 2, 'Azithromycin 500mg': 11, 'Amlodipine 5mg': 24, 'Cetirizine 10mg': 16, 'Pantoprazole 40mg': 15, 'ORS Sachet (WHO)': 30, 'Salbutamol Inhaler 100mcg': 12, 'Vitamin D3 60000 IU': 1 };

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
          expiryDate: monthsAhead(expiryMonths[m.name] ?? 12),
          batchNumber: `B${String(m.name.length * 7919).slice(-5)}`,
        },
      });
    } else if (!existing.expiryDate) {
      await prisma.medicine.update({ where: { id: existing.id }, data: { expiryDate: monthsAhead(expiryMonths[m.name] ?? 12), batchNumber: `B${String(m.name.length * 7919).slice(-5)}` } });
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
