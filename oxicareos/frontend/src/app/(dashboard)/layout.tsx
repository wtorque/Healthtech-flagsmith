"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AppShell } from "@/ui/shell/AppShell";
import { FeatureFlagsProvider } from "@/lib/features";
import { ToastProvider } from "@/components/ui/toast";
import { Spinner } from "@/components/ui";
import { getSessionUser, homeFor, signOut, type SessionUser } from "@/lib/session";
import { ApiError, authApi } from "@/lib/api";
import { RealtimeFlags } from "@/lib/realtime";

/** Pages limited to specific staff roles. The backend enforces the same rules. */
const ROLE_ONLY: { prefix: string; roles: string[] }[] = [
  { prefix: "/experiments", roles: ["ADMIN"] },
  { prefix: "/workspace", roles: ["DOCTOR"] },
  { prefix: "/inpatients", roles: ["DOCTOR"] },
  { prefix: "/rooms", roles: ["ADMIN", "RECEPTIONIST", "NURSE"] },
  { prefix: "/pharmacy/orders", roles: ["ADMIN", "PHARMACIST"] },
  { prefix: "/patients/new", roles: ["ADMIN", "RECEPTIONIST", "DOCTOR", "NURSE"] },
  { prefix: "/billing", roles: ["ADMIN", "RECEPTIONIST"] },
  { prefix: "/lab", roles: ["ADMIN", "LAB_TECH", "NURSE"] },
  { prefix: "/appointments/new", roles: ["ADMIN", "RECEPTIONIST", "DOCTOR"] },
  { prefix: "/appointments", roles: ["ADMIN", "RECEPTIONIST", "NURSE", "DOCTOR"] },
];

/**
 * Client-side routing guard. It only decides where to send people — it is not a security
 * boundary. Every API call is authorized by the backend, so a bypassed guard shows empty,
 * 401/403-backed screens rather than data.
 */
function redirectFor(user: SessionUser | null, pathname: string): string | null {
  if (!user) return "/login";
  const isPortal = pathname === "/portal" || pathname.startsWith("/portal/");
  if (user.role === "PATIENT") return isPortal || pathname === "/patient/medvi" ? null : "/portal";
  if (pathname === "/patient/medvi") return homeFor(user.role);
  if (isPortal) return homeFor(user.role);
  const rule = ROLE_ONLY.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
  if (rule && !rule.roles.includes(user.role)) return homeFor(user.role);
  return null;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const verified = useRef(false);

  useEffect(() => {
    const current = getSessionUser();
    const target = redirectFor(current, pathname);
    if (target && target !== pathname) router.replace(target);
    else setUser(current); // eslint-disable-line react-hooks/set-state-in-effect -- reads localStorage once mounted
  }, [pathname, router]);

  // The stored user is only a cache: confirm the session with the API once per mount. A 401 is
  // handled centrally by apiFetch; any other rejection of the session (403 deactivated, 404 deleted
  // account, or a different account than the cached one) signs out. Network errors are ignored so
  // a brief outage does not log staff out mid-shift.
  useEffect(() => {
    if (!user || verified.current) return;
    verified.current = true;
    authApi
      .me()
      .then((res) => {
        const me = res.data as { id?: string } | undefined;
        if (me?.id && me.id !== user.id) void signOut();
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) void signOut();
      });
  }, [user]);

  if (!user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-app" aria-busy="true" aria-label="Loading">
        <Spinner size={28} />
      </div>
    );
  }

  return (
    <FeatureFlagsProvider userId={user.id}>
      <RealtimeFlags />
      <ToastProvider>
        <AppShell user={user}>{children}</AppShell>
      </ToastProvider>
    </FeatureFlagsProvider>
  );
}
