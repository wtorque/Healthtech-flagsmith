import { type ApiResponse } from "@/types";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

function getAuthHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Error carrying the HTTP status and the API's machine-readable code (e.g. FEATURE_DISABLED). */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      credentials: "include",
      headers: {
        ...(isForm ? {} : { "Content-Type": "application/json" }),
        "X-Client-Platform": "web",
        ...getAuthHeader(),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError("Unable to reach the server. Check your connection and try again.", 0, "NETWORK");
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new ApiError(data.message || "Request failed", response.status, data.code, data.data);
  }

  return data;
}

/** Authenticated binary download (report files). Returns an object URL the caller must revoke. */
export async function apiFetchBlobUrl(endpoint: string): Promise<{ url: string; type: string }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, { credentials: "include", headers: { ...getAuthHeader(), "X-Client-Platform": "web" } });
  } catch {
    throw new ApiError("Unable to reach the server.", 0, "NETWORK");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.message || "File unavailable", response.status, data.code);
  }
  const blob = await response.blob();
  return { url: URL.createObjectURL(blob), type: blob.type };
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
  signup: (data: { firstName: string; lastName: string; email: string; password: string; phone: string; dateOfBirth: string; gender: string; acceptTerms: boolean }) =>
    apiFetch("/auth/signup", { method: "POST", body: JSON.stringify(data) }),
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
  reorder: (ids?: string[]) => apiFetch("/pharmacy/medicines/reorder", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) }),
  addMedicine: (data: unknown) =>
    apiFetch("/pharmacy/medicines", { method: "POST", body: JSON.stringify(data) }),
  listOrders: (status?: string) => apiFetch(`/pharmacy/orders${status ? `?status=${status}` : ""}`),
  updateOrderStatus: (id: string, status: string, pharmacistNote?: string) =>
    apiFetch(`/pharmacy/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, pharmacistNote }) }),
  updateStock: (id: string, quantity: number, operation: "add" | "subtract") =>
    apiFetch(`/pharmacy/medicines/${id}/stock`, {
      method: "PATCH",
      body: JSON.stringify({ quantity, operation }),
    }),
};

// ── Lab ───────────────────────────────────────
export const labApi = {
  list: (status?: string) => apiFetch(`/lab${status ? `?status=${status}` : ""}`),
  catalog: () => apiFetch("/lab/catalog"),
  updateStatus: (id: string, status: string) =>
    apiFetch(`/lab/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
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
  assignPatient: (roomId: string, data: { patientId: string; admissionReason: string; diagnosis?: string; attendingDoctorId?: string }) =>
    apiFetch(`/rooms/${roomId}/assign`, { method: "POST", body: JSON.stringify(data) }),
  setStatus: (roomId: string, status: string) =>
    apiFetch(`/rooms/${roomId}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  transfer: (roomId: string, toRoomId: string, reason?: string) =>
    apiFetch(`/rooms/${roomId}/transfer`, { method: "POST", body: JSON.stringify({ toRoomId, reason }) }),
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

// ── Patient portal (/me) ─────────────────────────
export const portalApi = {
  overview: () => apiFetch("/me/overview"),
  appointments: () => apiFetch("/me/appointments"),
  doctors: () => apiFetch("/me/doctors"),
  requestConsultation: (data: { doctorId: string; preferredAt: string; type: string; reason: string; shareRecords: boolean }) =>
    apiFetch("/me/consultations", { method: "POST", body: JSON.stringify(data) }),
  reports: () => apiFetch("/me/reports"),
  report: (id: string) => apiFetch(`/me/reports/${id}`),
  reportFile: (id: string) => apiFetchBlobUrl(`/me/reports/${id}/file`),
  uploadReport: (form: FormData) => apiFetch("/me/reports", { method: "POST", body: form }),
  prescriptions: () => apiFetch("/me/prescriptions"),
  orderPrescription: (id: string, patientNote?: string) =>
    apiFetch(`/me/prescriptions/${id}/order`, { method: "POST", body: JSON.stringify({ patientNote }) }),
  cancelOrder: (id: string) => apiFetch(`/me/orders/${id}/cancel`, { method: "POST" }),
  diagnostics: () => apiFetch("/me/diagnostics"),
  scheduleCollection: (id: string, collectionAt: string) =>
    apiFetch(`/me/diagnostics/${id}/schedule`, { method: "POST", body: JSON.stringify({ collectionAt }) }),
  history: () => apiFetch("/me/history"),
  consents: () => apiFetch("/me/consents"),
  setConsent: (scope: string, granted: boolean) =>
    apiFetch(`/me/consents/${scope}`, { method: "PUT", body: JSON.stringify({ granted }) }),
  aiStatus: () => apiFetch("/me/ai/status"),
  aiConversations: () => apiFetch("/me/ai/conversations"),
  aiCreateConversation: () => apiFetch("/me/ai/conversations", { method: "POST" }),
  aiConversation: (id: string) => apiFetch(`/me/ai/conversations/${id}`),
  aiSend: (id: string, content: string, retryOfMessageId?: string) =>
    apiFetch(`/me/ai/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ content, retryOfMessageId }) }),
};

// ── Doctor workspace (/clinical) ─────────────────
export const clinicalApi = {
  queue: () => apiFetch("/clinical/queue"),
  inpatients: () => apiFetch("/clinical/inpatients"),
  aiSummary: (appointmentId: string) => apiFetch(`/clinical/appointments/${appointmentId}/ai-summary`, { method: "POST" }),
  decide: (id: string, decision: "ACCEPT" | "DECLINE", extra?: { scheduledAt?: string; reason?: string }) =>
    apiFetch(`/clinical/appointments/${id}/decision`, { method: "PATCH", body: JSON.stringify({ decision, ...extra }) }),
  record: (patientId: string) => apiFetch(`/clinical/patients/${patientId}/record`),
  reportFile: (patientId: string, reportId: string) => apiFetchBlobUrl(`/clinical/patients/${patientId}/reports/${reportId}/file`),
  reviewReport: (patientId: string, reportId: string, reviewNote?: string) =>
    apiFetch(`/clinical/patients/${patientId}/reports/${reportId}/review`, { method: "PATCH", body: JSON.stringify({ reviewNote }) }),
  saveConsultation: (appointmentId: string, data: unknown) =>
    apiFetch(`/clinical/appointments/${appointmentId}/consultation`, { method: "PATCH", body: JSON.stringify(data) }),
  formulary: () => apiFetch("/clinical/formulary"),
  prescribe: (data: unknown) => apiFetch("/clinical/prescriptions", { method: "POST", body: JSON.stringify(data) }),
};

// ── Feature flags & experiments ──────────────────
export const featureApi = {
  get: () => apiFetch("/features"),
};

export const experimentApi = {
  governance: () => apiFetch("/experiments/governance"),
  assignment: (key: string) => apiFetch(`/experiments/${key}/assignment`),
  track: (key: string, body: Record<string, unknown>) =>
    apiFetch(`/experiments/${key}/events`, { method: "POST", body: JSON.stringify(body), keepalive: true }),
  list: () => apiFetch("/experiments"),
  results: (key: string, population: "real" | "synthetic") => apiFetch(`/experiments/${key}/results?population=${population}`),
  demoSubjects: (key: string) => apiFetch(`/experiments/${key}/demo-subjects`),
};

export default apiFetch;

// ── Public front door (no account) ──
export const publicApi = {
  triageStatus: () => apiFetch<{ enabled: boolean; aiPaused: boolean; aiAvailable: boolean; maxTurns: number }>("/public/triage/status"),
  triageChat: (body: unknown) => apiFetch("/public/triage/chat", { method: "POST", body: JSON.stringify(body) }),
  matchDoctors: (q: { specialty: string; lat?: number; lng?: number; city?: string }) => {
    const p = new URLSearchParams({ specialty: q.specialty });
    if (q.lat !== undefined && q.lng !== undefined) { p.set("lat", String(q.lat)); p.set("lng", String(q.lng)); } else p.set("city", q.city ?? "hyderabad");
    return apiFetch(`/public/hospitals/match?${p.toString()}`);
  },
  nearestHospital: (q: { lat?: number; lng?: number; city?: string }) => {
    const p = new URLSearchParams();
    if (q.lat !== undefined && q.lng !== undefined) { p.set("lat", String(q.lat)); p.set("lng", String(q.lng)); } else p.set("city", q.city ?? "hyderabad");
    return apiFetch(`/public/hospitals/nearest?${p.toString()}`);
  },
  ctaAssignment: (anonId: string) => apiFetch(`/public/experiments/triage-cta/assignment?anonId=${encodeURIComponent(anonId)}`),
  ctaEvent: (body: { anonId: string; eventName: "exposure" | "triage_cta_clicked"; clientEventId: string; renderedVariant?: "A" | "B" }) =>
    apiFetch("/public/experiments/triage-cta/events", { method: "POST", body: JSON.stringify(body) }),
};

export const triageBookingApi = {
  confirm: (body: unknown) => apiFetch("/me/triage-bookings", { method: "POST", body: JSON.stringify(body) }),
};
