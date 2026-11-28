"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

export type ButtonVariant = "filled" | "tinted" | "plain" | "gray" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  filled: "bg-accent-fill text-on-accent hover:bg-accent-fill-hover",
  tinted: "bg-accent-tint text-accent-fg hover:bg-accent/20",
  plain: "bg-transparent text-accent-fg hover:bg-surface-2",
  gray: "bg-surface-2 text-fg hover:bg-surface-3",
  destructive: "bg-critical-fill text-on-critical hover:opacity-90",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-[30px] px-3 text-footnote rounded-sm gap-1.5",
  md: "min-h-[40px] px-4 text-callout rounded-sm gap-2",
  lg: "min-h-[50px] px-6 text-headline rounded-md gap-2",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Render the child element (e.g. a Next <Link>) with button styling. */
  asChild?: boolean;
  fullWidth?: boolean;
}

export const buttonClasses = (variant: ButtonVariant = "filled", size: ButtonSize = "md", extra?: string) =>
  cn(
    "inline-flex items-center justify-center whitespace-nowrap font-semibold select-none",
    "transition-[background-color,color,transform,opacity] duration-[120ms] active:scale-[0.97]",
    "disabled:pointer-events-none disabled:opacity-45",
    VARIANTS[variant],
    SIZES[size],
    extra,
  );

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "filled", size = "md", loading, asChild, fullWidth, className, disabled, children, ...props },
  ref,
) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      className={buttonClasses(variant, size, cn(fullWidth && "w-full", className))}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && !asChild ? (
        <>
          <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
          <span>{children}</span>
        </>
      ) : (
        children
      )}
    </Comp>
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: icon-only buttons need an accessible name. */
  label: string;
  variant?: "plain" | "gray" | "tinted";
  badge?: number;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = "plain", badge, className, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      title={label}
      className={cn(
        "relative inline-flex size-11 items-center sm:size-10 justify-center rounded-full transition-[background-color,transform] duration-[120ms] active:scale-95",
        variant === "plain" && "text-fg-2 hover:bg-surface-2 hover:text-fg",
        variant === "gray" && "bg-surface-2 text-fg hover:bg-surface-3",
        variant === "tinted" && "bg-accent-tint text-accent-fg",
        className,
      )}
      {...props}
    >
      {children}
      {badge ? (
        <span
          aria-hidden
          className="absolute right-1 top-1 flex min-w-[18px] items-center justify-center rounded-full bg-critical-fill px-1 text-[0.625rem] font-bold leading-[18px] text-on-critical"
        >
          {badge > 9 ? "9+" : badge}
        </span>
      ) : null}
    </button>
  );
});
