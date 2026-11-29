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
    expect((await request(app).post(`/api/v1/rooms/${r1.id}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'Observation' })).status).toBe(409); // room occupied
    expect((await request(app).post(`/api/v1/rooms/${r2.id}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'Observation' })).status).toBe(409); // already admitted
    expect((await request(app).post(`/api/v1/rooms/${r1.id}/discharge`).set('Authorization', admin).send({})).status).toBe(200);
    expect((await prisma.room.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe('CLEANING'); // housekeeping first
    expect((await request(app).patch(`/api/v1/rooms/${r1.id}/status`).set('Authorization', admin).send({ status: 'AVAILABLE' })).status).toBe(200);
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

describe('bed management roles (real-hospital split)', () => {
  const mk = async (role: string) => {
    const u = await prisma.user.create({ data: { email: `${role.toLowerCase()}-${randomUUID().slice(0, 6)}@t.local`, password: 'x', role } });
    return bearer({ id: u.id, email: u.email, role });
  };
  const room = (n: string) => prisma.room.create({ data: { roomNumber: `${n}-${randomUUID().slice(0, 5)}`, type: 'GENERAL', floor: 2, dailyRate: 1200 } });

  it('reception admits with an attending doctor, transfers and discharges; doctors cannot manage beds', async () => {
    const reception = await mk('RECEPTIONIST');
    const nurse = await mk('NURSE');
    const p = await prisma.patient.create({ data: { patientId: `HOS-R-${randomUUID().slice(0, 6)}`, firstName: 'Bed', lastName: 'Role', dateOfBirth: new Date('1970-01-01'), gender: 'FEMALE', phone: '9000000001' } });
    const a = await room('RA');
    const b = await room('RB');
    expect((await request(app).get('/api/v1/rooms').set('Authorization', doctorAuth)).status).toBe(403);
    expect((await request(app).post(`/api/v1/rooms/${a.id}/assign`).set('Authorization', doctorAuth).send({ patientId: p.id, admissionReason: 'x x x' })).status).toBe(403);
    expect((await request(app).post(`/api/v1/rooms/${a.id}/assign`).set('Authorization', nurse).send({ patientId: p.id, admissionReason: 'x x x' })).status).toBe(403);
    const admit = await request(app).post(`/api/v1/rooms/${a.id}/assign`).set('Authorization', reception).send({ patientId: p.id, admissionReason: 'IV fluids', attendingDoctorId: doctorId });
    expect(admit.status).toBe(200);

    // The attending doctor sees exactly this patient on this bed.
    const mine = await request(app).get('/api/v1/clinical/inpatients').set('Authorization', doctorAuth);
    expect(mine.body.data.find((i: { patient: { id: string } }) => i.patient.id === p.id)?.room.roomNumber).toBe(a.roomNumber);

    expect((await request(app).post(`/api/v1/rooms/${a.id}/transfer`).set('Authorization', reception).send({ toRoomId: b.id })).status).toBe(200);
    expect((await prisma.room.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('CLEANING');
    expect((await prisma.room.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('OCCUPIED');
    // Nurse: housekeeping only, never on an occupied bed.
    expect((await request(app).patch(`/api/v1/rooms/${a.id}/status`).set('Authorization', nurse).send({ status: 'AVAILABLE' })).status).toBe(200);
    expect((await request(app).patch(`/api/v1/rooms/${b.id}/status`).set('Authorization', nurse).send({ status: 'AVAILABLE' })).status).toBe(409);
    expect((await request(app).post(`/api/v1/rooms/${b.id}/discharge`).set('Authorization', nurse).send({})).status).toBe(403);
    expect((await request(app).post(`/api/v1/rooms/${b.id}/discharge`).set('Authorization', reception).send({})).status).toBe(200);
    // Only admins add rooms.
    expect((await request(app).post('/api/v1/rooms').set('Authorization', reception).send({ roomNumber: `X-${randomUUID().slice(0, 4)}`, type: 'GENERAL', floor: 1, dailyRate: 500 })).status).toBe(403);
  });

  it('never returns password hashes or refresh tokens from staff lists', async () => {
    for (const path of ['/api/v1/doctors', '/api/v1/appointments', '/api/v1/pharmacy/orders', '/api/v1/dashboard/recent-appointments']) {
      const res = await request(app).get(path).set('Authorization', admin);
      expect(JSON.stringify(res.body)).not.toMatch(/"password"|"refreshToken"/);
    }
  });
});

describe('multi-bed rooms', () => {
  const patient = () => prisma.patient.create({ data: { patientId: `HOS-M-${randomUUID().slice(0, 8)}`, firstName: 'Multi', lastName: 'Bed', dateOfBirth: new Date('1975-01-01'), gender: 'MALE', phone: '9000000002' } });
  const ward = (capacity: number) => prisma.room.create({ data: { roomNumber: `W-${randomUUID().slice(0, 6)}`, type: 'GENERAL', floor: 3, dailyRate: 800, capacity } });
  const admit = (roomId: string, patientId: string) => request(app).post(`/api/v1/rooms/${roomId}/assign`).set('Authorization', admin).send({ patientId, admissionReason: 'Observation' });
  const status = async (id: string) => (await prisma.room.findUniqueOrThrow({ where: { id } })).status;

  it('fills up to capacity, needs an admission id to discharge, and cleans only when emptied', async () => {
    const room = await ward(2);
    const [a, b, c] = await Promise.all([patient(), patient(), patient()]);
    expect((await admit(room.id, a.id)).status).toBe(200);
    expect(await status(room.id)).toBe('AVAILABLE');
    expect((await admit(room.id, b.id)).status).toBe(200);
    expect(await status(room.id)).toBe('OCCUPIED');
    expect((await admit(room.id, c.id)).status).toBe(409);

    const discharge = (admissionId?: string) => request(app).post(`/api/v1/rooms/${room.id}/discharge`).set('Authorization', admin).send({ admissionId });
    expect((await discharge()).status).toBe(400); // which patient?
    const [first, second] = await prisma.admission.findMany({ where: { roomId: room.id, status: 'ADMITTED' } });
    expect((await discharge(first.id)).status).toBe(200);
    expect(await status(room.id)).toBe('AVAILABLE');
    expect((await discharge(second.id)).status).toBe(200);
    expect(await status(room.id)).toBe('CLEANING');
  });

  it('lets only one of two simultaneous admissions take the last bed', async () => {
    const room = await ward(1);
    const [a, b] = await Promise.all([patient(), patient()]);
    const results = await Promise.all([admit(room.id, a.id), admit(room.id, b.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe('lab result rules', () => {
  const test = (status: string) => prisma.labTest.create({ data: { testId: `LAB-T-${randomUUID().slice(0, 8)}`, patientId, testName: 'CBC', testCode: 'CBC', orderedById: randomUUID(), category: 'Haematology', price: 300, status } });
  const enter = (id: string, body: object) => request(app).patch(`/api/v1/lab/${id}/results`).set('Authorization', admin).send(body);

  it('refuses results before the sample is collected', async () => {
    const t = await test('ORDERED');
    expect((await enter(t.id, { results: 'Hb 13' })).status).toBe(409);
  });

  it('needs a reason to amend reported results and clears the doctor review', async () => {
    const t = await test('PROCESSING');
    expect((await enter(t.id, { results: 'Hb 13' })).status).toBe(200);
    await prisma.labTest.update({ where: { id: t.id }, data: { reviewedAt: new Date() } });
    expect((await enter(t.id, { results: 'Hb 11' })).status).toBe(400);
    expect((await enter(t.id, { results: 'Hb 11', amendReason: 'Transcription error' })).status).toBe(200);
    expect(await prisma.labTest.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ results: 'Hb 11', reviewedAt: null });
    expect(await prisma.auditLog.count({ where: { action: 'AMEND_LAB_RESULTS', entityId: t.id } })).toBe(1);
  });
});

describe('review regressions', () => {
  const staff = async (role: string, firstName: string) => {
    const u = await prisma.user.create({ data: { email: `${randomUUID().slice(0, 8)}@t.local`, password: 'x', role, profile: { create: { firstName, lastName: 'Chat' } } } });
    return { id: u.id, auth: bearer({ id: u.id, email: u.email, role }) };
  };

  it('chat lists and messages staff only, and returns the newest messages', async () => {
    const me = await staff('NURSE', 'Sender');
    const mate = await staff('DOCTOR', 'Zarina');
    const pt = await staff('PATIENT', 'Zarina');
    const found = await request(app).get('/api/v1/chat/users?search=zarina').set('Authorization', me.auth);
    expect(found.body.data.map((u: { id: string }) => u.id)).toEqual([mate.id]);
    const start = (recipientId: string) => request(app).post('/api/v1/chat/conversations').set('Authorization', me.auth).send({ recipientId, type: 'DIRECT' });
    expect((await start(pt.id)).status).toBe(400);
    const conv = (await start(mate.id)).body.data.id;
    await prisma.chatMessage.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ conversationId: conv, senderId: me.id, content: `m${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })) });
    const list = (await request(app).get(`/api/v1/chat/conversations/${conv}/messages`).set('Authorization', me.auth)).body.data;
    expect([list.length, list[0].content, list[49].content]).toEqual([50, 'm5', 'm54']);
  });

  it('gives the patient record the room id needed to discharge', async () => {
    const room = await prisma.room.create({ data: { roomNumber: `RID-${randomUUID().slice(0, 5)}`, type: 'GENERAL', floor: 1, dailyRate: 700, capacity: 3, status: 'OCCUPIED' } });
    await prisma.admission.create({ data: { admissionId: `ADM-${randomUUID().slice(0, 8)}`, patientId, roomId: room.id, admittedById: randomUUID(), admissionReason: 'Observation' } });
    const record = await request(app).get(`/api/v1/patients/${patientId}`).set('Authorization', admin);
    expect(record.body.data.admissions[0].roomId).toBe(room.id);
    // A legacy OCCUPIED row with free beds is reported as available.
    const rooms = await request(app).get('/api/v1/rooms').set('Authorization', admin);
    expect(rooms.body.data.find((r: { id: string }) => r.id === room.id)).toMatchObject({ status: 'AVAILABLE', bedsOccupied: 1 });
  });

  it('rejects an amendment made against an outdated report', async () => {
    const t = await prisma.labTest.create({ data: { testId: `LAB-S-${randomUUID().slice(0, 8)}`, patientId, testName: 'CBC', testCode: 'CBC', orderedById: randomUUID(), price: 300, status: 'COMPLETED', results: 'Hb 13', unit: 'g/dL', completedAt: new Date('2026-01-01T00:00:00Z') } });
    const amend = (expectedCompletedAt: string) => request(app).patch(`/api/v1/lab/${t.id}/results`).set('Authorization', admin).send({ results: 'Hb 12', unit: '', amendReason: 'Corrected value', expectedCompletedAt });
    expect((await amend('2025-12-31T00:00:00.000Z')).status).toBe(409);
    expect((await amend('2026-01-01T00:00:00.000Z')).status).toBe(200);
    expect((await prisma.labTest.findUniqueOrThrow({ where: { id: t.id } })).unit).toBe('');
  });
});

describe('minimum necessary access', () => {
  const as = async (role: string) => {
    const u = await prisma.user.create({ data: { email: `${randomUUID().slice(0, 8)}@t.local`, password: 'x', role } });
    return bearer({ id: u.id, email: u.email, role });
  };
  const get = (path: string, auth: string) => request(app).get(`/api/v1${path}`).set('Authorization', auth);

  it('keeps the lab queue and appointment feed from roles that do not need them', async () => {
    const [pharmacist, reception, nurse] = [await as('PHARMACIST'), await as('RECEPTIONIST'), await as('NURSE')];
    for (const auth of [pharmacist, reception, doctorAuth]) expect((await get('/lab', auth)).status).toBe(403);
    const queue = await get('/lab', nurse);
    expect(queue.status).toBe(200);
    expect(queue.body.data.every((t: { results: unknown; unit: unknown }) => t.results === null && t.unit === null)).toBe(true);
    expect((await get('/dashboard/recent-appointments', pharmacist)).status).toBe(403);
    const mine = await get('/dashboard/recent-appointments', doctorAuth);
    expect(mine.body.data.every((a: { doctorId: string }) => a.doctorId === doctorId)).toBe(true);
    expect((await get('/dashboard/stats', doctorAuth)).body.data.monthlyRevenue).toBeNull();
  });

  it('shows inpatient diagnosis on the bed board to nursing only', async () => {
    const room = await prisma.room.create({ data: { roomNumber: `DX-${randomUUID().slice(0, 5)}`, type: 'GENERAL', floor: 1, dailyRate: 700 } });
    const p = await prisma.patient.create({ data: { patientId: `HOS-D-${randomUUID().slice(0, 8)}`, firstName: 'Dx', lastName: 'Hidden', dateOfBirth: new Date('1960-01-01'), gender: 'MALE', phone: '9000000003' } });
    await prisma.admission.create({ data: { admissionId: `ADM-${randomUUID().slice(0, 8)}`, patientId: p.id, roomId: room.id, admittedById: randomUUID(), admissionReason: 'Observation', diagnosis: 'Sensitive' } });
    const dx = async (auth: string) => (await get('/rooms', auth)).body.data.find((r: { id: string }) => r.id === room.id).occupants[0].diagnosis;
    expect(await dx(await as('RECEPTIONIST'))).toBeNull();
    expect(await dx(admin)).toBeNull();
    expect(await dx(await as('NURSE'))).toBe('Sensitive');
  });
});
