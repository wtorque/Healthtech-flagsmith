"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface SegmentOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

/**
 * iOS-style segmented control. Implemented as a radio group: Tab focuses the selected
 * segment, arrow keys move and select (WAI-ARIA radio group pattern).
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  label,
  size = "md",
  className,
}: {
  options: SegmentOption[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

  const hasSelection = options.some((o) => o.value === value);

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const rtl = typeof document !== "undefined" && getComputedStyle(e.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    let next: number;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    else if (e.key === forward || e.key === "ArrowDown") next = (index + 1) % options.length;
    else if (e.key === back || e.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    else return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex w-full rounded-[11px] bg-surface-3 p-[3px] sm:w-auto", className)}>
      {options.map((o, i) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!hasSelection && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-semibold transition-[background-color,color,box-shadow] duration-[220ms]",
              size === "sm" ? "min-h-[28px] px-2.5 text-caption" : "min-h-[32px] px-3.5 text-footnote",
              selected
                ? "bg-surface text-fg shadow-1 ring-1 ring-fg-3 forced-colors:outline forced-colors:outline-2 forced-colors:outline-[Highlight]"
                : "text-fg-2 hover:text-fg",
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
