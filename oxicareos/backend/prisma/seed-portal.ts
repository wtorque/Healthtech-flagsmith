import bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import prisma from '../src/lib/prisma';
import { UPLOAD_DIR } from '../src/lib/uploads';

/**
 * Demo data for the connected patient workflow.
 *
 * Every patient account created here is marked isSynthetic = true. Their experiment traffic
 * is reported under "Synthetic / demo" on the experiment dashboard and is never presented
 * as real-user results. All clinical values below are illustrative, not real patient data.
 *
 * Idempotent: safe to run repeatedly.
 */

const DEMO_PASSWORD = 'Patient@123456';

const DIAGNOSTIC_CATALOG = [
  { code: 'CBC', name: 'Complete Blood Count', category: 'BLOOD', sampleType: 'Blood', price: 350, turnaroundHours: 12, preparation: 'No fasting required.' },
  { code: 'LIPID', name: 'Lipid Profile', category: 'BLOOD', sampleType: 'Blood', price: 600, turnaroundHours: 24, preparation: 'Fast for 10–12 hours before the test.' },
  { code: 'HBA1C', name: 'HbA1c (Glycated Haemoglobin)', category: 'BLOOD', sampleType: 'Blood', price: 450, turnaroundHours: 24, preparation: 'No fasting required.' },
  { code: 'TSH', name: 'Thyroid Stimulating Hormone', category: 'BLOOD', sampleType: 'Blood', price: 400, turnaroundHours: 24, preparation: 'Morning sample preferred.' },
  { code: 'LFT', name: 'Liver Function Test', category: 'BLOOD', sampleType: 'Blood', price: 700, turnaroundHours: 24, preparation: 'Fast for 8 hours.' },
  { code: 'URINE-RE', name: 'Urine Routine Examination', category: 'URINE', sampleType: 'Urine', price: 200, turnaroundHours: 8, preparation: 'First morning sample in a sterile container.' },
  { code: 'ECG', name: 'Electrocardiogram (12-lead)', category: 'CARDIAC', sampleType: null, price: 300, turnaroundHours: 2, preparation: 'Avoid heavy exercise beforehand.' },
  { code: 'ECHO', name: '2D Echocardiography', category: 'CARDIAC', sampleType: null, price: 2500, turnaroundHours: 24, preparation: null },
  { code: 'XRAY-CHEST', name: 'Chest X-Ray (PA view)', category: 'IMAGING', sampleType: null, price: 500, turnaroundHours: 6, preparation: 'Remove metal objects.' },
  { code: 'USG-ABD', name: 'Ultrasound Abdomen', category: 'IMAGING', sampleType: null, price: 1200, turnaroundHours: 12, preparation: 'Fast for 6 hours; full bladder.' },
];

const DEMO_PATIENTS = [
  { patientId: 'HOS-2024-0001', email: 'priya.sharma@patient.demo' },
  { patientId: 'HOS-2024-0002', email: 'rajesh.kumar@patient.demo' },
  { patientId: 'HOS-2024-0003', email: 'anjali.singh@patient.demo' },
  { patientId: 'HOS-2024-0004', email: 'mohammed.ali@patient.demo' },
];

/** Minimal valid single-page PDF so uploaded-document flows have a real file to stream. */
function demoPdf(title: string): Buffer {
  const text = `(${title.replace(/[()\\]/g, '')} - DEMO DOCUMENT, NOT A REAL REPORT) Tj`;
  const stream = `BT /F1 14 Tf 50 750 Td ${text} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const daysAhead = (n: number) => new Date(Date.now() + n * 86_400_000);

export async function seedPortalDemo(): Promise<void> {
  console.log('Creating diagnostic test catalogue...'); // toolkit:allow — seed progress output, matches seed.ts
  for (const t of DIAGNOSTIC_CATALOG) {
    await prisma.diagnosticTest.upsert({ where: { code: t.code }, update: {}, create: t });
  }
  const catalog = new Map((await prisma.diagnosticTest.findMany()).map((t) => [t.code, t]));

  console.log('Creating demo patient portal accounts (synthetic)...'); // toolkit:allow — seed progress output, matches seed.ts
  const password = await bcrypt.hash(DEMO_PASSWORD, 12);
  for (const d of DEMO_PATIENTS) {
    const patient = await prisma.patient.findUnique({ where: { patientId: d.patientId } });
    if (!patient) continue;
    const user = await prisma.user.upsert({
      where: { email: d.email },
      update: { isSynthetic: true },
      create: {
        email: d.email,
        password,
        role: 'PATIENT',
        isActive: true,
        isSynthetic: true,
        profile: { create: { firstName: patient.firstName, lastName: patient.lastName, phone: patient.phone } },
      },
    });
    if (!patient.userId) await prisma.patient.update({ where: { id: patient.id }, data: { userId: user.id } });
  }

  const anita = await prisma.doctor.findUnique({ where: { employeeId: 'DOC-001' } });
  const admin = await prisma.user.findUnique({ where: { email: 'admin@hospital.com' } });
  if (!anita || !admin) return;

  console.log('Creating demo clinical journey...'); // toolkit:allow — seed progress output, matches seed.ts
  const patients = await prisma.patient.findMany({ where: { patientId: { in: DEMO_PATIENTS.map((p) => p.patientId) } } });
  const byCode = new Map(patients.map((p) => [p.patientId, p]));

  // Priya: full journey — consultation done, reports in every state, prescription, upload.
  const priya = byCode.get('HOS-2024-0001');
  if (priya) {
    await prisma.patient.update({
      where: { id: priya.id },
      data: { allergies: JSON.stringify(['Penicillin']), chronicConditions: JSON.stringify(['Hypertension']) },
    });
    const visit = await prisma.appointment.upsert({
      where: { appointmentId: 'APT-DEMO-0001' },
      update: {},
      create: {
        appointmentId: 'APT-DEMO-0001',
        patientId: priya.id,
        doctorId: anita.id,
        type: 'CONSULTATION',
        status: 'COMPLETED',
        scheduledAt: daysAgo(6),
        symptoms: 'Occasional palpitations and fatigue for two weeks.',
        diagnosis: 'Palpitations under evaluation; blood pressure controlled.',
        consultationNotes: 'BP 128/82. Ordered CBC, lipid profile, ECG and thyroid panel. Review with reports.',
        followUpDate: daysAhead(8),
        followUpNotes: 'Review reports and repeat BP check.',
      },
    });
    await prisma.patientConsent.upsert({
      where: { patientId_scope: { patientId: priya.id, scope: 'SHARE_RECORDS_WITH_CARE_TEAM' } },
      update: {},
      create: { patientId: priya.id, scope: 'SHARE_RECORDS_WITH_CARE_TEAM', granted: true, grantedAt: daysAgo(6) },
    });

    const labs = [
      { testId: 'LAB-DEMO-0001', code: 'CBC', status: 'COMPLETED', completedDaysAgo: 4, results: 'Hb 12.8 g/dL; WBC 7,200 /µL; Platelets 2.6 lakh/µL', normalRange: 'Hb 12–15.5; WBC 4,000–11,000; Plt 1.5–4.5 lakh', unit: 'mixed', reviewed: true },
      { testId: 'LAB-DEMO-0002', code: 'LIPID', status: 'COMPLETED', completedDaysAgo: 4, results: 'Total cholesterol 214; LDL 138; HDL 46; Triglycerides 150', normalRange: 'TC <200; LDL <100; HDL >50; TG <150', unit: 'mg/dL', reviewed: false },
      { testId: 'LAB-DEMO-0003', code: 'ECG', status: 'COMPLETED', completedDaysAgo: 1, results: 'Sinus rhythm, rate 78 bpm. No acute ST-T changes.', normalRange: null, unit: null, reviewed: false },
      { testId: 'LAB-DEMO-0004', code: 'TSH', status: 'PROCESSING', completedDaysAgo: null },
      { testId: 'LAB-DEMO-0005', code: 'XRAY-CHEST', status: 'ORDERED', completedDaysAgo: null },
    ];
    for (const l of labs) {
      const t = catalog.get(l.code)!;
      await prisma.labTest.upsert({
        where: { testId: l.testId },
        update: {},
        create: {
          testId: l.testId,
          patientId: priya.id,
          appointmentId: visit.id,
          testName: t.name,
          testCode: t.code,
          category: t.category,
          price: t.price,
          status: l.status,
          orderedById: anita.userId,
          createdAt: daysAgo(6),
          collectedAt: l.status !== 'ORDERED' ? daysAgo(5) : null,
          completedAt: l.completedDaysAgo !== null ? daysAgo(l.completedDaysAgo) : null,
          results: l.results ?? null,
          normalRange: l.normalRange ?? null,
          unit: l.unit ?? null,
          reviewedById: l.reviewed ? anita.userId : null,
          reviewedAt: l.reviewed ? daysAgo(3) : null,
          reviewNote: l.reviewed ? 'Within normal limits.' : null,
        },
      });
    }

    // Review visit tomorrow, so the doctor workspace demo has Priya in the queue.
    await prisma.appointment.upsert({
      where: { appointmentId: 'APT-DEMO-0003' },
      update: {},
      create: {
        appointmentId: 'APT-DEMO-0003',
        patientId: priya.id,
        doctorId: anita.id,
        type: 'FOLLOW_UP',
        status: 'CONFIRMED',
        scheduledAt: daysAhead(1),
        symptoms: 'Review of lipid profile, ECG and thyroid results.',
      },
    });

    const atorva = await prisma.medicine.findFirst({ where: { name: 'Atorvastatin 20mg' } });
    if (atorva && !(await prisma.prescription.findUnique({ where: { prescriptionId: 'RX-DEMO-0001' } }))) {
      await prisma.prescription.create({
        data: {
          prescriptionId: 'RX-DEMO-0001',
          patientId: priya.id,
          doctorId: anita.id,
          appointmentId: visit.id,
          diagnosis: 'Borderline dyslipidaemia',
          notes: 'Take after dinner. Recheck lipid profile in 3 months.',
          validUntil: daysAhead(30),
          items: { create: [{ medicineId: atorva.id, dosage: '20 mg', frequency: 'Once daily (night)', duration: '30 days', quantity: 30, instructions: 'After food' }] },
        },
      });
    }

    const docTitle = 'Discharge summary — City Clinic (2025)';
    if (!(await prisma.medicalDocument.findFirst({ where: { patientId: priya.id, title: docTitle } }))) {
      const buffer = demoPdf(docTitle);
      await fs.mkdir(UPLOAD_DIR, { recursive: true, mode: 0o700 });
      const storageKey = `${'00000000-0000-4000-8000-000000000001'}.pdf`;
      await fs.writeFile(path.join(UPLOAD_DIR, storageKey), buffer, { mode: 0o600 });
      await prisma.medicalDocument.create({
        data: {
          patientId: priya.id,
          uploadedById: priya.userId ?? admin.id,
          source: 'PATIENT_UPLOAD',
          category: 'DISCHARGE',
          title: docTitle,
          storageKey,
          originalName: 'discharge-summary.pdf',
          mimeType: 'application/pdf',
          sizeBytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex'),
          reportDate: daysAgo(300),
        },
      });
    }
  }

  // Rajesh: upcoming confirmed consultation + one available report.
  const rajesh = byCode.get('HOS-2024-0002');
  if (rajesh) {
    await prisma.appointment.upsert({
      where: { appointmentId: 'APT-DEMO-0002' },
      update: {},
      create: {
        appointmentId: 'APT-DEMO-0002',
        patientId: rajesh.id,
        doctorId: anita.id,
        type: 'FOLLOW_UP',
        status: 'CONFIRMED',
        scheduledAt: daysAhead(2),
        symptoms: 'Follow-up for diabetes control.',
      },
    });
    const t = catalog.get('HBA1C')!;
    await prisma.labTest.upsert({
      where: { testId: 'LAB-DEMO-0006' },
      update: {},
      create: {
        testId: 'LAB-DEMO-0006',
        patientId: rajesh.id,
        testName: t.name,
        testCode: t.code,
        category: t.category,
        price: t.price,
        status: 'COMPLETED',
        orderedById: anita.userId,
        createdAt: daysAgo(3),
        collectedAt: daysAgo(3),
        completedAt: daysAgo(2),
        results: '7.4',
        normalRange: '< 5.7 (non-diabetic); < 7.0 (diabetes target)',
        unit: '%',
      },
    });
  }

  // Anjali and Mohammed: portal accounts with only pending/no reports (empty-state coverage).
  const anjali = byCode.get('HOS-2024-0003');
  if (anjali) {
    const t = catalog.get('URINE-RE')!;
    await prisma.labTest.upsert({
      where: { testId: 'LAB-DEMO-0007' },
      update: {},
      create: {
        testId: 'LAB-DEMO-0007',
        patientId: anjali.id,
        testName: t.name,
        testCode: t.code,
        category: t.category,
        price: t.price,
        status: 'ORDERED',
        orderedById: anita.userId,
      },
    });
  }

  // ── Demo prescriptions + pharmacy orders, one in each queue state (synthetic) ──
  // Priya's RX-DEMO-0001 is left without an order so the patient-side ordering demo still works.
  const mohammed = byCode.get('HOS-2024-0004');
  const kavya = await prisma.doctor.findUnique({ where: { employeeId: 'DOC-005' } });
  const farah = await prisma.doctor.findUnique({ where: { employeeId: 'DOC-007' } });
  const demoOrders: { rx: string; order: string; patient?: { id: string }; doctor?: { id: string } | null; dx: string; status: string; patientNote?: string; pharmacistNote?: string; items: [string, string, string, string, number, string?][] }[] = [
    { rx: 'RX-DEMO-0002', order: 'ORD-DEMO-0001', patient: rajesh, doctor: anita, dx: 'Type 2 diabetes, routine refill', status: 'REQUESTED', patientNote: 'Will pick up after 6 pm.', items: [['Metformin 850mg', '850 mg', 'Twice daily after meals', '30 days', 60]] },
    { rx: 'RX-DEMO-0003', order: 'ORD-DEMO-0002', patient: anjali, doctor: kavya, dx: 'Acid reflux', status: 'REQUESTED', items: [['Pantoprazole 40mg', '40 mg', 'Once daily before breakfast', '14 days', 14]] },
    { rx: 'RX-DEMO-0004', order: 'ORD-DEMO-0003', patient: mohammed, doctor: farah, dx: 'Acute ear infection', status: 'VERIFIED', pharmacistNote: 'Checked against prescription.', items: [['Amoxicillin 500mg', '500 mg', 'Three times daily', '5 days', 15], ['Paracetamol 500mg', '500 mg', 'When needed for pain, max 3 a day', '3 days', 9]] },
    { rx: 'RX-DEMO-0005', order: 'ORD-DEMO-0004', patient: rajesh, doctor: anita, dx: 'Hypertension', status: 'READY', pharmacistNote: 'Packed, counter 2.', items: [['Amlodipine 5mg', '5 mg', 'Once daily (morning)', '30 days', 30]] },
    { rx: 'RX-DEMO-0006', order: 'ORD-DEMO-0005', patient: anjali, doctor: kavya, dx: 'Seasonal allergy', status: 'DISPENSED', pharmacistNote: 'Dispensed; counselled on drowsiness.', items: [['Cetirizine 10mg', '10 mg', 'Once daily at night', '5 days', 5]] },
  ];
  const pharmacist = admin;
  for (const d of demoOrders) {
    if (!d.patient || !d.doctor || (await prisma.medicineOrder.findUnique({ where: { orderId: d.order } }))) continue;
    const items = [];
    for (const [name, dosage, frequency, duration, quantity, instructions] of d.items) {
      const m = await prisma.medicine.findFirst({ where: { name } });
      if (m) items.push({ medicineId: m.id, dosage, frequency, duration, quantity, instructions });
    }
    if (!items.length) continue;
    const rx =
      (await prisma.prescription.findUnique({ where: { prescriptionId: d.rx } })) ??
      (await prisma.prescription.create({
        data: { prescriptionId: d.rx, patientId: d.patient.id, doctorId: d.doctor.id, diagnosis: d.dx, validUntil: daysAhead(30), status: d.status === 'DISPENSED' ? 'COMPLETED' : 'ACTIVE', items: { create: items } },
      }));
    await prisma.medicineOrder.create({
      data: { orderId: d.order, patientId: d.patient.id, prescriptionId: rx.id, status: d.status, patientNote: d.patientNote, pharmacistNote: d.pharmacistNote, handledById: d.status === 'REQUESTED' ? null : pharmacist?.id ?? null },
    });
  }

  // ── Ward census: two inpatients with attending doctors; one bed being cleaned, one under maintenance ──
  const receptionUser = await prisma.user.findUnique({ where: { email: 'reception@hospital.com' } });
  const inpatients: { patient?: { id: string }; doctor?: { id: string } | null; room: string; adm: string; reason: string; dx: string; daysAgo: number }[] = [
    { patient: rajesh, doctor: anita, room: 'GEN-201', adm: 'ADM-DEMO-0001', reason: 'Uncontrolled blood sugar with dehydration', dx: 'Type 2 diabetes, hyperglycaemia', daysAgo: 2 },
    { patient: mohammed, doctor: farah, room: 'PVT-101', adm: 'ADM-DEMO-0002', reason: 'IV antibiotics for severe ear infection', dx: 'Acute otitis media with cellulitis', daysAgo: 1 },
  ];
  for (const ip of inpatients) {
    if (!ip.patient || !ip.doctor || (await prisma.admission.findUnique({ where: { admissionId: ip.adm } }))) continue;
    const room = await prisma.room.findUnique({ where: { roomNumber: ip.room } });
    if (!room || room.status !== 'AVAILABLE' || (await prisma.admission.findFirst({ where: { patientId: ip.patient.id, status: 'ADMITTED' } }))) continue;
    await prisma.admission.create({
      data: { admissionId: ip.adm, patientId: ip.patient.id, roomId: room.id, admittedById: receptionUser?.id ?? admin!.id, attendingDoctorId: ip.doctor.id, admissionReason: ip.reason, diagnosis: ip.dx, admittedAt: new Date(Date.now() - ip.daysAgo * 86_400_000) },
    });
    await prisma.room.update({ where: { id: room.id }, data: { status: room.capacity > 1 ? 'AVAILABLE' : 'OCCUPIED' } });
  }
  await prisma.room.updateMany({ where: { roomNumber: 'GEN-202', status: 'AVAILABLE' }, data: { status: 'CLEANING' } });
  await prisma.room.updateMany({ where: { roomNumber: 'ICU-002', status: 'AVAILABLE' }, data: { status: 'MAINTENANCE' } });

  console.log(`   Demo patients: ${DEMO_PATIENTS.map((p) => p.email).join(', ')}  /  ${DEMO_PASSWORD}`); // toolkit:allow — seed progress output, matches seed.ts
}
