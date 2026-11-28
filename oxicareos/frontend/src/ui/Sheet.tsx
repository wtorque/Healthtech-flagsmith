"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sheet: bottom sheet with grabber on compact screens (iOS / One UI), centred panel on
 * larger screens. Radix Dialog supplies focus trap, Esc to close, and aria wiring.
 * Drag-to-dismiss lands in U2.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  // Radix restores focus to its Trigger; our sheets open from custom buttons (or ⌘K),
  // so remember what had focus and return there on close (WCAG 2.4.3).
  const returnFocus = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (open && typeof document !== "undefined") returnFocus.current = document.activeElement as HTMLElement | null;
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-scrim animate-[fadeIn_220ms_both]" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus.current?.focus?.();
          }}
          className={cn(
            "forced-colors:border forced-colors:border-[CanvasText]",
            "fixed z-[100] flex max-h-[92dvh] flex-col bg-surface shadow-2 outline-none",
            "inset-x-0 bottom-0 rounded-t-xl pb-[env(safe-area-inset-bottom)] animate-[sheetUp_320ms_cubic-bezier(0.2,0.8,0.2,1)_both]",
            "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-48px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:pb-0 sm:animate-[scaleIn_220ms_both]",
            size === "sm" && "sm:max-w-md",
            size === "md" && "sm:max-w-xl",
            size === "lg" && "sm:max-w-3xl",
          )}
        >
          <div className="mx-auto mt-2 h-[5px] w-9 shrink-0 rounded-full bg-surface-4 sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-3 sm:pt-5">
            <div className="min-w-0">
              <Dialog.Title className="text-title-2 font-bold text-fg">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-footnote text-fg-2">{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="flex size-11 shrink-0 sm:size-8 items-center justify-center rounded-full bg-surface-2 text-fg-2 hover:bg-surface-3" aria-label="Close">
              <X size={16} aria-hidden />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer && <div className="border-t-[0.5px] border-sep px-5 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
