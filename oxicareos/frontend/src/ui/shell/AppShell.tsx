"use client";

import { useMemo } from "react";
import { navigationFor } from "@/lib/navigation";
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
  const nav = useMemo(() => navigationFor(user.role, { aiAssistant }), [user.role, aiAssistant]);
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
          {children}
        </main>
      </div>
      <TabBar nav={nav} />
    </div>
  );
}
