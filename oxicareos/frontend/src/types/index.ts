// Shared TypeScript types for Hospital OS V2

// ── Auth ─────────────────────────────────────
export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "DOCTOR"
  | "NURSE"
  | "RECEPTIONIST"
  | "PHARMACIST"
  | "LAB_TECHNICIAN"
  | "ACCOUNTANT"
  | "PATIENT";

export interface UserProfile {
  firstName: string;
  lastName: string;
  phone?: string;
  avatar?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
}

export interface User {
  id: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  profile?: UserProfile;
  createdAt: string;
}

// ── Patient ──────────────────────────────────
export type Gender = "MALE" | "FEMALE" | "OTHER";
export type BloodGroup = "A_POS" | "A_NEG" | "B_POS" | "B_NEG" | "AB_POS" | "AB_NEG" | "O_POS" | "O_NEG";

export interface Patient {
  id: string;
  patientId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: Gender;
  bloodGroup?: BloodGroup;
  phone: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  allergies: string[];
  chronicConditions: string[];
  insuranceProvider?: string;
  insuranceNumber?: string;
  isActive: boolean;
  createdAt: string;
}

// ── Doctor ───────────────────────────────────
export interface Doctor {
  id: string;
  userId: string;
  departmentId: string;
  employeeId: string;
  specialization: string;
  qualification: string;
  experience: number;
  licenseNumber: string;
  consultationFee: number;
  isAvailable: boolean;
  bio?: string;
  user: User;
  department: Department;
  createdAt: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description?: string;
  isActive: boolean;
}

export interface DoctorSchedule {
  id: string;
  doctorId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDuration: number;
  isActive: boolean;
}

// ── Appointment ──────────────────────────────
export type AppointmentStatus =
  | "SCHEDULED"
  | "CONFIRMED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW"
  | "RESCHEDULED";

export type AppointmentType =
  | "CONSULTATION"
  | "FOLLOW_UP"
  | "EMERGENCY"
  | "ROUTINE_CHECKUP"
  | "SPECIALIST"
  | "PROCEDURE"
  | "LAB_TEST"
  | "RADIOLOGY";

export interface Appointment {
  id: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  type: AppointmentType;
  status: AppointmentStatus;
  scheduledAt: string;
  duration: number;
  notes?: string;
  symptoms?: string;
  diagnosis?: string;
  followUpDate?: string;
  roomId?: string;
  cancelReason?: string;
  patient: Pick<Patient, "id" | "firstName" | "lastName" | "patientId" | "phone">;
  doctor: Doctor;
  createdAt: string;
}

// ── Room ─────────────────────────────────────
export type RoomType = "GENERAL" | "PRIVATE" | "ICU" | "EMERGENCY" | "OPERATION_THEATER" | "MATERNITY" | "PEDIATRIC" | "ISOLATION" | "CONSULTATION";
export type RoomStatus = "AVAILABLE" | "OCCUPIED" | "MAINTENANCE" | "RESERVED" | "OUT_OF_SERVICE";

export interface Room {
  id: string;
  roomNumber: string;
  type: RoomType;
  status: RoomStatus;
  floor: number;
  wing?: string;
  capacity: number;
  dailyRate: number;
  features: string[];
  departmentId?: string;
  department?: Pick<Department, "name">;
}

// ── Billing ──────────────────────────────────
export type BillingStatus = "DRAFT" | "PENDING" | "PAID" | "PARTIALLY_PAID" | "OVERDUE" | "CANCELLED" | "REFUNDED";
export type PaymentMethod = "CASH" | "CARD" | "INSURANCE" | "UPI" | "BANK_TRANSFER" | "CHEQUE";

export interface BillItem {
  id: string;
  billId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  category: string;
}

export interface Bill {
  id: string;
  billId: string;
  patientId: string;
  status: BillingStatus;
  totalAmount: number;
  paidAmount: number;
  discount: number;
  tax: number;
  dueDate?: string;
  notes?: string;
  patient: Pick<Patient, "firstName" | "lastName" | "patientId">;
  items: BillItem[];
  createdAt: string;
}

// ── Pharmacy ─────────────────────────────────
export interface Medicine {
  id: string;
  name: string;
  genericName?: string;
  category: string;
  manufacturer?: string;
  unit: string;
  stockQuantity: number;
  reorderLevel: number;
  purchasePrice: number;
  sellingPrice: number;
  expiryDate?: string;
  batchNumber?: string;
  requiresPrescription: boolean;
  isActive: boolean;
}

// ── Lab ──────────────────────────────────────
export type LabTestStatus = "ORDERED" | "SAMPLE_COLLECTED" | "PROCESSING" | "COMPLETED" | "CANCELLED";

export interface LabTest {
  id: string;
  testId: string;
  patientId: string;
  appointmentId?: string;
  testName: string;
  testCode: string;
  status: LabTestStatus;
  orderedById: string;
  results?: string;
  normalRange?: string;
  unit?: string;
  remarks?: string;
  collectedAt?: string;
  completedAt?: string;
  reportUrl?: string;
  price: number;
  patient: Pick<Patient, "firstName" | "lastName" | "patientId">;
  createdAt: string;
}

// ── Notification ─────────────────────────────
export type NotificationType =
  | "APPOINTMENT"
  | "LAB_RESULT"
  | "BILLING"
  | "ADMISSION"
  | "DISCHARGE"
  | "PRESCRIPTION"
  | "SYSTEM"
  | "EMERGENCY";

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  actionUrl?: string;
  createdAt: string;
}

// ── Dashboard ─────────────────────────────────
export interface DashboardStats {
  totalPatients: number;
  totalDoctors: number;
  todayAppointments: number;
  pendingAppointments: number;
  totalBeds: number;
  occupiedBeds: number;
  bedOccupancyRate: number;
  monthlyRevenue: number;
  criticalAlerts: number;
}

// ── API ───────────────────────────────────────
export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  errors?: Array<{ path: string; message: string }>;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ── UI Helpers ────────────────────────────────
export interface SelectOption {
  label: string;
  value: string;
}

export interface TableColumn<T> {
  key: keyof T | string;
  label: string;
  sortable?: boolean;
  render?: (row: T) => React.ReactNode;
}
