"use client";

import * as Popover from "@radix-ui/react-popover";
import { LogOut } from "lucide-react";
import { signOut, type SessionUser } from "@/lib/session";
import { ThemeSwitcher } from "../theme/ThemeSwitcher";

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Administrator",
  DOCTOR: "Doctor",
  NURSE: "Nurse",
  RECEPTIONIST: "Reception",
  PHARMACIST: "Pharmacist",
  LAB_TECH: "Lab technician",
  PATIENT: "Patient",
};

export function AccountButton({ user }: { user: SessionUser }) {
  const name = user.profile ? `${user.profile.firstName} ${user.profile.lastName}` : user.email;
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <Popover.Root>
      <Popover.Trigger
        className="flex size-11 items-center justify-center rounded-full sm:size-9 bg-accent-tint text-footnote font-bold text-accent-fg transition-transform duration-[120ms] active:scale-95"
        aria-label={`Account: ${name}`}
      >
        {initials}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Account"
          className="z-[80] w-[min(300px,calc(100vw-24px))] rounded-lg bg-surface p-2 shadow-2 outline-none animate-[scaleIn_160ms_both] forced-colors:border forced-colors:border-[CanvasText]"
        >
          <div className="px-3 py-2">
            <div className="truncate text-headline font-semibold text-fg">{name}</div>
            <div className="truncate text-footnote text-fg-3">
              {ROLE_LABEL[user.role] ?? user.role} · {user.email}
            </div>
          </div>
          <div className="px-3 pb-3 pt-1">
            <div className="mb-1.5 text-caption font-semibold text-fg-3">Appearance</div>
            <ThemeSwitcher className="w-full" />
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center gap-2.5 rounded-sm px-3 py-2.5 text-callout text-critical hover:bg-surface-2"
          >
            <LogOut size={17} aria-hidden /> Sign out
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
