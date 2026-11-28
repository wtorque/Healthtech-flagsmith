import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** iOS inset-grouped list: rounded group, hairline separators inset past the icon. */
export function ListGroup({
  header,
  footer,
  className,
  children,
}: {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      {header && <div className="mb-1.5 px-4 text-footnote font-medium uppercase tracking-wide text-fg-3">{header}</div>}
      <ul className="overflow-hidden rounded-md bg-surface shadow-1">{children}</ul>
      {footer && <div className="mt-1.5 px-4 text-footnote text-fg-3">{footer}</div>}
    </div>
  );
}

export interface ListRowProps {
  icon?: React.ReactNode;
  /** Icon tile colour token class, e.g. "bg-accent" (One UI / iOS settings style). */
  iconTile?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  href?: string;
  onClick?: () => void;
  /** Called when a link row is activated (e.g. to close the sheet it lives in). */
  onSelect?: () => void;
  chevron?: boolean;
  selected?: boolean;
  className?: string;
}

export function ListRow({ icon, iconTile, title, subtitle, trailing, href, onClick, onSelect, chevron, selected, className }: ListRowProps) {
  const interactive = Boolean(href || onClick);
  const body = (
    <>
      {icon && (
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-[9px]",
            iconTile ? cn(iconTile, "text-white") : "text-fg-2",
          )}
          aria-hidden
        >
          {icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 items-center gap-3 border-b-[0.5px] border-sep py-3 pr-4 group-last/row:border-b-0">
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-callout", selected ? "font-semibold text-accent-fg" : "text-fg")}>{title}</span>
          {subtitle && <span className="mt-0.5 block truncate text-footnote text-fg-3">{subtitle}</span>}
        </span>
        {trailing && <span className="shrink-0 text-callout text-fg-3">{trailing}</span>}
        {(chevron ?? interactive) && <ChevronRight size={16} className="shrink-0 text-fg-3" aria-hidden />}
      </span>
    </>
  );
  const rowClass = cn(
    "flex w-full items-center gap-3 pl-4 text-left",
    interactive && "transition-colors duration-[120ms] hover:bg-surface-2 active:bg-surface-3",
    selected && "bg-accent-tint",
    className,
  );
  return (
    <li className="group/row">
      {href ? (
        <Link href={href} className={rowClass} aria-current={selected ? "page" : undefined} onClick={onSelect}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={rowClass}>
          {body}
        </button>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
    </li>
  );
}
