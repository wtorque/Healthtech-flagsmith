"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { allHrefsOf, isActive, type Navigation } from "@/lib/navigation";
import { signOut } from "@/lib/session";
import { Sheet } from "../Sheet";
import { ListGroup, ListRow } from "../ListGroup";
import { ThemeSwitcher } from "../theme/ThemeSwitcher";

/**
 * Floating glass tab bar for compact screens: up to 4 tabs + More (iOS / One UI).
 * Active state = accent colour + tinted pill behind the icon + aria-current, so it is
 * never conveyed by colour alone (WCAG 1.4.1).
 */
export function TabBar({ nav }: { nav: Navigation }) {
  const pathname = usePathname();
  // Tied to the path it was opened on, so navigating from inside the sheet closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const moreOpen = openedOn === pathname;
  const setMoreOpen = (open: boolean) => setOpenedOn(open ? pathname : null);
  const hrefs = allHrefsOf(nav);
  const moreActive = nav.more.some((i) => isActive(i, pathname, hrefs));

  const tabCls = (active: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[0.65625rem] font-semibold transition-colors duration-[120ms]",
      active ? "text-accent-fg" : "text-fg-2",
    );
  const pillCls = (active: boolean) =>
    cn(
      "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-[220ms]",
      active && "bg-accent-tint forced-colors:outline forced-colors:outline-2 forced-colors:outline-[Highlight]",
    );

  return (
    <>
      <nav
        aria-label="Main"
        className="material-glass fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+8px)] z-40 flex h-[var(--shell-tabbar)] items-stretch gap-1 rounded-xl border-[0.5px] border-sep px-1.5 shadow-2 sm:hidden forced-colors:border-[CanvasText]"
      >
        {nav.tabs.map((t) => {
          const active = isActive(t, pathname, hrefs);
          const Icon = t.icon;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={tabCls(active)}>
              <span className={pillCls(active)} aria-hidden>
                <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
              </span>
              <span className="max-w-full truncate">{t.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setMoreOpen(true)} className={tabCls(moreActive)} aria-haspopup="dialog">
          <span className={pillCls(moreActive)} aria-hidden>
            <Ellipsis size={21} strokeWidth={moreActive ? 2.4 : 1.9} />
          </span>
          <span>More</span>
        </button>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="More">
        <div className="space-y-5">
          {nav.more.length > 0 && (
            <ListGroup>
              {nav.more.map((i) => {
                const Icon = i.icon;
                return (
                  <ListRow
                    key={i.href}
                    href={i.href}
                    icon={<Icon size={18} aria-hidden />}
                    title={i.label}
                    selected={isActive(i, pathname, hrefs)}
                    onSelect={() => setMoreOpen(false)}
                  />
                );
              })}
            </ListGroup>
          )}
          <div>
            <div className="mb-1.5 px-4 text-footnote font-medium uppercase tracking-wide text-fg-3" id="more-appearance">
              Appearance
            </div>
            <ThemeSwitcher className="w-full" />
          </div>
          <ListGroup>
            <ListRow icon={<LogOut size={18} aria-hidden />} title="Sign out" onClick={() => void signOut()} chevron={false} />
          </ListGroup>
        </div>
      </Sheet>
    </>
  );
}
