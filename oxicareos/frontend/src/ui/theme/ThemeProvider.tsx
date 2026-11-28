"use client";

import { ThemeProvider as NextThemes } from "next-themes";

/**
 * Theme model (docs/ui-architecture.md §5, decision D1): follows the OS by default,
 * with a per-device Light / Dark override. next-themes always writes the RESOLVED theme
 * (`light` / `dark`) to `data-theme`, including for "system"; the prefers-color-scheme
 * block in globals.css only covers the moment before its pre-paint script runs.
 * When a strict CSP is added, pass a per-request `nonce` here (security review L1).
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      enableColorScheme={false}
      disableTransitionOnChange
      storageKey="oxicare-theme"
      value={{ light: "light", dark: "dark" }}
    >
      {children}
    </NextThemes>
  );
}
