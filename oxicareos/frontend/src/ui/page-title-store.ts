"use client";

import { useSyncExternalStore } from "react";

/**
 * Shares the current page's title with the toolbar and whether the large title is still
 * on screen, so the toolbar can fade in a compact title when it scrolls away (iOS pattern).
 */
let state = { title: "", largeTitleVisible: true };
const listeners = new Set<() => void>();

export function setPageTitle(next: Partial<typeof state>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function usePageTitle() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}
