"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import type { Navigation } from "@/lib/navigation";
import { Sheet } from "../Sheet";
import { ListGroup, ListRow } from "../ListGroup";
import { IconButton } from "../Button";

/**
 * ⌘K / Ctrl K quick find across the pages this role can open. The full Spotlight-style
 * command palette (records, actions) is phase U5.
 */
export function QuickFind({ nav }: { nav: Navigation }) {
  const pathname = usePathname();
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const open = openedOn === pathname;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const editable = t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
      if (!editable && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setOpenedOn(window.location.pathname);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const { actions, pages } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (label: string) => !q || label.toLowerCase().includes(q);
    const all = [...nav.sections.flatMap((s) => s.items), ...nav.footer].filter(
      (i, idx, arr) => arr.findIndex((x) => x.href === i.href) === idx,
    );
    return { actions: nav.actions.filter((a) => match(a.label)), pages: all.filter((i) => match(i.label)) };
  }, [nav, query]);
  const close = () => setOpenedOn(null);

  return (
    <>
      <IconButton
        label="Search"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => {
          setQuery("");
          setOpenedOn(pathname);
        }}
      >
        <Search size={19} aria-hidden />
      </IconButton>
      <Sheet open={open} onOpenChange={(o) => setOpenedOn(o ? pathname : null)} title="Go to" size="sm">
        <label className="relative mb-4 block">
          <span className="sr-only">Search pages</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages"
            className="input pl-9"
          />
        </label>
        {actions.length === 0 && pages.length === 0 ? (
          <p className="py-6 text-center text-footnote text-fg-3">No matches</p>
        ) : (
          <div className="space-y-5">
            {actions.length > 0 && (
              <ListGroup header="Actions">
                {actions.map((i) => {
                  const Icon = i.icon;
                  return <ListRow key={i.label} href={i.href} icon={<Icon size={18} aria-hidden />} title={i.label} onSelect={close} />;
                })}
              </ListGroup>
            )}
            {pages.length > 0 && (
              <ListGroup header="Pages">
                {pages.map((i) => {
                  const Icon = i.icon;
                  return <ListRow key={i.href} href={i.href} icon={<Icon size={18} aria-hidden />} title={i.label} onSelect={close} />;
                })}
              </ListGroup>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}
