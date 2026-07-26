import { type ApiResponse, type PaginatedResponse } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

function getAuthHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
      ...options.headers,
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

// ── Dashboard ─────────────────────────────────
export const dashboardApi = {
  getStats: () => apiFetch("/dashboard/stats"),
  getRecentAppointments: () => apiFetch("/dashboard/recent-appointments"),
  getRevenueChart: () => apiFetch("/dashboard/revenue-chart"),
  getDepartmentStats: () => apiFetch("/dashboard/department-stats"),
};

// ── Auth ──────────────────────────────────────
export const authApi = {
  login: (email: string, password: string) =>
    apiFetch("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => apiFetch("/auth/logout", { method: "POST" }),
  me: () => apiFetch("/auth/me"),
};

// ── Patients ──────────────────────────────────
export const patientApi = {
  list: (params?: { page?: number; limit?: number; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.search) query.set("search", params.search);
    return apiFetch(`/patients?${query}`);
  },
  get: (id: string) => apiFetch(`/patients/${id}`),
  create: (data: unknown) =>
    apiFetch("/patients", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: unknown) =>
    apiFetch(`/patients/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) => apiFetch(`/patients/${id}`, { method: "DELETE" }),
};

// ── Appointments ──────────────────────────────
export const appointmentApi = {
  list: (params?: { page?: number; status?: string; doctorId?: string; date?: string }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.status) query.set("status", params.status);
    if (params?.doctorId) query.set("doctorId", params.doctorId);
    if (params?.date) query.set("date", params.date);
    return apiFetch(`/appointments?${query}`);
  },
  create: (data: unknown) =>
    apiFetch("/appointments", { method: "POST", body: JSON.stringify(data) }),
  updateStatus: (id: string, status: string, cancelReason?: string) =>
    apiFetch(`/appointments/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, cancelReason }),
    }),
  cancel: (id: string) => apiFetch(`/appointments/${id}`, { method: "DELETE" }),
};

// ── Doctors ───────────────────────────────────
export const doctorApi = {
  list: (params?: { search?: string; departmentId?: string }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.departmentId) query.set("departmentId", params.departmentId);
    return apiFetch(`/doctors?${query}`);
  },
  get: (id: string) => apiFetch(`/doctors/${id}`),
  create: (data: unknown) =>
    apiFetch("/doctors", { method: "POST", body: JSON.stringify(data) }),
  getDepartments: () => apiFetch("/doctors/departments/list"),
};

// ── Billing ───────────────────────────────────
export const billingApi = {
  list: (params?: { page?: number; status?: string }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.status) query.set("status", params.status);
    return apiFetch(`/billing?${query}`);
  },
  create: (data: unknown) =>
    apiFetch("/billing", { method: "POST", body: JSON.stringify(data) }),
  addPayment: (billId: string, data: unknown) =>
    apiFetch(`/billing/${billId}/payment`, { method: "POST", body: JSON.stringify(data) }),
};

// ── Pharmacy ──────────────────────────────────
export const pharmacyApi = {
  listMedicines: (params?: { search?: string; lowStock?: boolean }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.lowStock) query.set("lowStock", "true");
    return apiFetch(`/pharmacy/medicines?${query}`);
  },
  getLowStock: () => apiFetch("/pharmacy/low-stock"),
  addMedicine: (data: unknown) =>
    apiFetch("/pharmacy/medicines", { method: "POST", body: JSON.stringify(data) }),
  updateStock: (id: string, quantity: number, operation: "add" | "subtract") =>
    apiFetch(`/pharmacy/medicines/${id}/stock`, {
      method: "PATCH",
      body: JSON.stringify({ quantity, operation }),
    }),
};

// ── Lab ───────────────────────────────────────
export const labApi = {
  list: () => apiFetch("/lab"),
  create: (data: unknown) =>
    apiFetch("/lab", { method: "POST", body: JSON.stringify(data) }),
  updateResults: (id: string, data: unknown) =>
    apiFetch(`/lab/${id}/results`, { method: "PATCH", body: JSON.stringify(data) }),
};

// ── Notifications ─────────────────────────────
export const notificationApi = {
  list: () => apiFetch("/notifications"),
  markRead: (id: string) => apiFetch(`/notifications/${id}/read`, { method: "PATCH" }),
  markAllRead: () => apiFetch("/notifications/read-all", { method: "PATCH" }),
};

// ── Rooms ─────────────────────────────────────
export const roomApi = {
  list: () => apiFetch("/rooms"),
  create: (data: unknown) =>
    apiFetch("/rooms", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: unknown) =>
    apiFetch(`/rooms/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  assignPatient: (roomId: string, data: { patientId: string; admissionReason: string; diagnosis?: string }) =>
    apiFetch(`/rooms/${roomId}/assign`, { method: "POST", body: JSON.stringify(data) }),
  dischargePatient: (roomId: string, dischargeNotes?: string) =>
    apiFetch(`/rooms/${roomId}/discharge`, { method: "POST", body: JSON.stringify({ dischargeNotes }) }),
};

// ── Staff ──────────────────────────────────────
export const staffApi = {
  list: (params?: { search?: string; role?: string; department?: string; page?: number }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.role) query.set("role", params.role);
    if (params?.department) query.set("department", params.department);
    if (params?.page) query.set("page", String(params.page));
    return apiFetch(`/staff?${query}`);
  },
  get: (id: string) => apiFetch(`/staff/${id}`),
  create: (data: unknown) =>
    apiFetch("/staff", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: unknown) =>
    apiFetch(`/staff/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  updateRole: (id: string, data: { role: string; designation?: string; department?: string }) =>
    apiFetch(`/staff/${id}/role`, { method: "PATCH", body: JSON.stringify(data) }),
  updateSalary: (id: string, data: { monthlySalary?: number; annualSalary?: number; bankAccount?: string; bankName?: string; ifscCode?: string }) =>
    apiFetch(`/staff/${id}/salary`, { method: "PATCH", body: JSON.stringify(data) }),
  deactivate: (id: string) => apiFetch(`/staff/${id}`, { method: "DELETE" }),
};

export default apiFetch;
