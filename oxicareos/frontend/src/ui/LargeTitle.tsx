"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { setPageTitle } from "./page-title-store";

/**
 * iOS large title. When it scrolls out of view the toolbar shows a compact title.
 * Use once per page as the page heading (renders the page's <h1>).
 */
export function LargeTitle({
  title,
  subtitle,
  actions,
  className,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  const ref = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    setPageTitle({ title, largeTitleVisible: true });
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setPageTitle({ largeTitleVisible: entry.isIntersecting }),
      // The toolbar covers the top 56px; treat the title as hidden once under it.
      { rootMargin: "-56px 0px 0px 0px", threshold: 0 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setPageTitle({ title: "", largeTitleVisible: true });
    };
  }, [title]);

  return (
    <header className={cn("mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
      <div className="min-w-0">
        <h1 ref={ref} className="text-[1.75rem] font-bold leading-tight tracking-[-0.02em] text-fg sm:text-large-title">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-callout text-fg-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
