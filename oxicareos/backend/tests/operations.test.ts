import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';

// Hospital operations: follow-up booking, bed allotment, patient registration, pharmacy reorder.

const bearer = (u: { id: string; email: string; role: string }) => `Bearer ${jwt.sign(u, process.env.JWT_SECRET!)}`;
let admin: string, doctorAuth: string, doctorId: string, patientId: string, appointmentId: string;

beforeAll(async () => {
  const a = await prisma.user.create({ data: { email: `adm-${randomUUID().slice(0, 6)}@t.local`, password: 'x', role: 'ADMIN' } });
  admin = bearer({ id: a.id, email: a.email, role: 'ADMIN' });
  const dept = await prisma.department.upsert({ where: { code: 'TOPS' }, update: {}, create: { name: 'Test Ops', code: 'TOPS' } });
  const du = await prisma.user.create({ data: { email: `doc-${randomUUID().slice(0, 6)}@t.local`, password: 'x', role: 'DOCTOR' } });
  const d = await prisma.doctor.create({ data: { userId: du.id, departmentId: dept.id, employeeId: `E-${randomUUID().slice(0, 8)}`, specialization: 'General Physician', qualification: 'MD', experience: 4, licenseNumber: `L-${randomUUID().slice(0, 8)}`, consultationFee: 400 } });
  doctorAuth = bearer({ id: du.id, email: du.email, role: 'DOCTOR' });
  doctorId = d.id;
  const p = await prisma.patient.create({ data: { patientId: `HOS-T-${randomUUID().slice(0, 6)}`, firstName: 'Op', lastName: 'Test', dateOfBirth: new Date('1980-01-01'), gender: 'MALE', phone: '9000000000' } });
  patientId = p.id;
  const ap = await prisma.appointment.create({ data: { appointmentId: `APT-T-${randomUUID().slice(0, 6)}`, patientId, doctorId, status: 'CONFIRMED', scheduledAt: new Date() } });
  appointmentId = ap.id;
});

describe('follow-up booking', () => {
  it('books one FOLLOW_UP appointment and moves it when the date changes', async () => {
    for (const date of ['2026-12-10T09:00:00+05:30', '2026-12-12T11:00:00+05:30']) {
      const res = await request(app).patch(`/api/v1/clinical/appointments/${appointmentId}/consultation`).set('Authorization', doctorAuth).send({ followUpDate: date, followUpNotes: 'Repeat tests' });
      expect(res.status).toBe(200);
      expect(res.body.data.followUp).toMatchObject({ type: 'FOLLOW_UP', status: 'SCHEDULED' });
    }
    const followUps = await prisma.appointment.findMany({ where: { patientId, type: 'FOLLOW_UP' } });
    expect(followUps).toHaveLength(1);
    expect(followUps[0].scheduledAt.toISOString()).toBe('2026-12-12T05:30:00.000Z');
  });
});

describe('bed allotment', () => {
  it('admits into an available room, refuses a second admission, and frees the bed on discharge', async () => {
    const r1 = await prisma.room.create({ data: { roomNumber: `T-${randomUUID().slice(0, 6)}`, type: 'GENERAL', floor: 1, dailyRate: 1000 } });
    const r2 = await prisma.room.create({ data: { roomNumber: `T-${randomUUID().slice(0, 6)}`, type: 'GENERAL', floor: 1, dailyRate: 1000 } });
    expect((await request(app).post(`/api/v1/rooms/${r1.id}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'Observation' })).status).toBe(200);
    expect((await request(app).post(`/api/v1/rooms/${r1.id}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'x' })).status).toBe(409); // room occupied
    expect((await request(app).post(`/api/v1/rooms/${r2.id}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'x' })).status).toBe(409); // already admitted
    expect((await request(app).post(`/api/v1/rooms/${r1.id}/discharge`).set('Authorization', admin).send({})).status).toBe(200);
    expect((await prisma.room.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe('AVAILABLE');
  });

  it('rejects a duplicate room number with 409', async () => {
    const roomNumber = `DUP-${randomUUID().slice(0, 4)}`;
    const body = { roomNumber, type: 'GENERAL', floor: 1, dailyRate: 900 };
    expect((await request(app).post('/api/v1/rooms').set('Authorization', admin).send(body)).status).toBe(201);
    expect((await request(app).post('/api/v1/rooms').set('Authorization', admin).send(body)).status).toBe(409);
  });
});

describe('patient registration', () => {
  it('keeps emergency contact and insurance from the registration form', async () => {
    const res = await request(app).post('/api/v1/patients').set('Authorization', admin).send({
      firstName: 'Reg', lastName: 'Form', phone: '9876500000', gender: 'FEMALE', dateOfBirth: '1990-01-01', email: '', address: '',
      emergencyContactName: 'Ramesh', emergencyContactRelation: 'Father', emergencyContactPhone: '9876511111', insurancePolicyNumber: 'POL-77',
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ emergencyContact: 'Ramesh (Father)', emergencyPhone: '9876511111', insuranceNumber: 'POL-77' });
    expect(res.body.data.patientId).toMatch(/^HOS-\d{4}-/);
  });
});

describe('pharmacy reorder', () => {
  it('restocks only items at or below their reorder level', async () => {
    const low = await prisma.medicine.create({ data: { name: `Low-${randomUUID().slice(0, 4)}`, category: 'Test', unit: 'tablet', stockQuantity: 5, reorderLevel: 40, purchasePrice: 1, sellingPrice: 2 } });
    const ok = await prisma.medicine.create({ data: { name: `Ok-${randomUUID().slice(0, 4)}`, category: 'Test', unit: 'tablet', stockQuantity: 500, reorderLevel: 40, purchasePrice: 1, sellingPrice: 2 } });
    const lowList = await request(app).get('/api/v1/pharmacy/low-stock').set('Authorization', admin);
    expect(lowList.body.data.map((m: { id: string }) => m.id)).toContain(low.id);
    const res = await request(app).post('/api/v1/pharmacy/medicines/reorder').set('Authorization', admin).send({});
    expect(res.status).toBe(200);
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: low.id } })).stockQuantity).toBe(80);
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: ok.id } })).stockQuantity).toBe(500);
  });
});
