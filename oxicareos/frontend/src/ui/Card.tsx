import * as React from "react";
import { cn } from "@/lib/utils";

/** Solid content surface. Never glass: clinical content must stay crisp (design §11). */
export function Card({
  className,
  padded = true,
  as: As = "section",
  ...props
}: React.HTMLAttributes<HTMLElement> & { padded?: boolean; as?: "section" | "div" | "article" }) {
  return <As className={cn("rounded-lg bg-surface shadow-1", padded && "p-5", className)} {...props} />;
}

export function CardHeader({ title, action, className }: { title: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-center justify-between gap-3", className)}>
      <h2 className="text-headline font-semibold text-fg">{title}</h2>
      {action}
    </div>
  );
}
