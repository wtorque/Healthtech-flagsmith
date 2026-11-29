"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AppShell } from "@/ui/shell/AppShell";
import { FeatureFlagsProvider } from "@/lib/features";
import { ToastProvider } from "@/components/ui/toast";
import { Spinner } from "@/components/ui";
import { getSessionUser, homeFor, type SessionUser } from "@/lib/session";

/** Pages limited to specific staff roles. The backend enforces the same rules. */
const ROLE_ONLY: { prefix: string; roles: string[] }[] = [
  { prefix: "/experiments", roles: ["ADMIN"] },
  { prefix: "/workspace", roles: ["DOCTOR"] },
  { prefix: "/inpatients", roles: ["DOCTOR"] },
  { prefix: "/rooms", roles: ["ADMIN", "RECEPTIONIST", "NURSE"] },
  { prefix: "/pharmacy/orders", roles: ["ADMIN", "PHARMACIST"] },
];

/**
 * Client-side routing guard. It only decides where to send people — it is not a security
 * boundary. Every API call is authorized by the backend, so a bypassed guard shows empty,
 * 401/403-backed screens rather than data.
 */
function redirectFor(user: SessionUser | null, pathname: string): string | null {
  if (!user) return "/login";
  const isPortal = pathname === "/portal" || pathname.startsWith("/portal/");
  if (user.role === "PATIENT") return isPortal ? null : "/portal";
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

  useEffect(() => {
    const current = getSessionUser();
    const target = redirectFor(current, pathname);
    if (target && target !== pathname) router.replace(target);
    else setUser(current); // eslint-disable-line react-hooks/set-state-in-effect -- reads localStorage once mounted
  }, [pathname, router]);

  if (!user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-app" aria-busy="true" aria-label="Loading">
        <Spinner size={28} />
      </div>
    );
  }

  return (
    <FeatureFlagsProvider userId={user.id}>
      <ToastProvider>
        <AppShell user={user}>{children}</AppShell>
      </ToastProvider>
    </FeatureFlagsProvider>
  );
}
