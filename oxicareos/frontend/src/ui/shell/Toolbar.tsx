"use client";

import type { Navigation } from "@/lib/navigation";
import { BrandIcon } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { usePageTitle } from "../page-title-store";
import { NotificationsButton } from "./NotificationsButton";
import { AccountButton } from "./AccountButton";
import { QuickFind } from "./QuickFind";

/**
 * Glass toolbar (chrome only). Shows a compact page title once the page's LargeTitle has
 * scrolled under it; on compact screens shows the brand mark while the large title is visible.
 */
export function Toolbar({ nav, user }: { nav: Navigation; user: SessionUser }) {
  const { title, largeTitleVisible } = usePageTitle();
  const showCompactTitle = Boolean(title) && !largeTitleVisible;

  return (
    <header className="material-glass sticky top-0 z-30 flex h-[calc(var(--shell-toolbar)+env(safe-area-inset-top))] items-center gap-2 border-b-[0.5px] border-sep px-3 pt-[env(safe-area-inset-top)] sm:px-5 forced-colors:border-[CanvasText]">
      <div className="relative min-w-0 flex-1">
        <span
          className={cn(
            "flex items-center gap-2 transition-opacity duration-[220ms] sm:hidden",
            showCompactTitle ? "pointer-events-none opacity-0" : "opacity-100",
          )}
          aria-hidden={showCompactTitle}
        >
          <span className="flex size-7 items-center justify-center rounded-[8px] bg-accent-fill text-on-accent">
            <BrandIcon size={16} strokeWidth={2.4} aria-hidden />
          </span>
          <span className="text-headline font-bold text-fg">OxicareOS</span>
        </span>
        <span
          className={cn(
            "absolute inset-y-0 left-0 flex max-w-full items-center truncate text-headline font-semibold text-fg transition-opacity duration-[220ms]",
            showCompactTitle ? "opacity-100" : "pointer-events-none opacity-0",
          )}
          // Always hidden from assistive tech: the page's <h1> already carries this title.
          aria-hidden="true"
        >
          {title}
        </span>
      </div>
      <QuickFind nav={nav} />
      <NotificationsButton />
      <AccountButton user={user} />
    </header>
  );
}
