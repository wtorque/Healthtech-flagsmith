"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { isLegacyPath, navigationFor } from "@/lib/navigation";
import { useFeature } from "@/lib/features";
import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { SidebarNav } from "./SidebarNav";
import { TabBar } from "./TabBar";
import { Toolbar } from "./Toolbar";
import { useSidebarCollapsed } from "./sidebar-store";

/** Adaptive app shell (docs/ui-architecture.md §6, §16.5). */
export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const { enabled: aiAssistant } = useFeature("patient_ai_assistant");
  const { enabled: legacy, loading: legacyLoading } = useFeature("legacy_static_modules");
  const nav = useMemo(() => navigationFor(user.role, { aiAssistant, legacy }), [user.role, aiAssistant, legacy]);
  const pathname = usePathname();
  const legacyPath = isLegacyPath(pathname);
  const legacyBlocked = !legacyLoading && !legacy && legacyPath;
  const collapsed = useSidebarCollapsed();

  return (
    <div className="min-h-dvh bg-app">
      <a
        href="#main"
        className="sr-only z-[200] rounded-sm bg-accent-fill px-4 py-2 text-on-accent focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <SidebarNav nav={nav} collapsed={collapsed} />
      <div className={cn("flex min-h-dvh flex-col sm:pl-[var(--shell-rail)]", !collapsed && "lg:pl-[var(--shell-sidebar)]")}>
        <Toolbar nav={nav} user={user} />
        <main
          id="main"
          tabIndex={-1}
          className="page-body pb-[calc(var(--shell-tabbar)+env(safe-area-inset-bottom)+32px)] outline-none sm:pb-8"
        >
          {legacyPath && legacyLoading ? (
            // Do not flash sample data before we know whether the module is switched on.
            <div aria-busy="true" aria-label="Loading" className="grid gap-4">
              <div className="skeleton h-9 w-56 rounded-md" />
              <div className="skeleton h-80 w-full rounded-lg" />
            </div>
          ) : legacyBlocked ? (
            <div className="mx-auto mt-10 max-w-lg rounded-lg bg-surface p-6 shadow-1">
              <h1 className="text-title-2 font-bold text-fg">Module turned off</h1>
              <p className="mt-2 text-callout text-fg-2">
                This older module still shows sample data, so it is switched off by the Flagsmith flag <code className="font-mono">legacy_static_modules</code>.
                An administrator can turn it on in Flagsmith.
              </p>
            </div>
          ) : legacyPath ? (
            <>
              <div role="note" className="mb-4 flex items-center gap-2 rounded-md bg-warn-tint px-3 py-2 text-footnote font-medium text-fg">
                <AlertTriangle size={14} className="shrink-0 text-warn" aria-hidden />
                Sample data — this module is not connected yet.
              </div>
              {children}
            </>
          ) : (
            children
          )}
        </main>
      </div>
      <TabBar nav={nav} />
    </div>
  );
}
