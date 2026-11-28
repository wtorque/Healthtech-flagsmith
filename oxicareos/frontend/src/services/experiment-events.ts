"use client";

import { experimentApi } from "@/lib/api";
import type { Variant } from "@/types/portal";

/**
 * Browser-side experiment events. The server owns the variant (it reads the stored
 * assignment), dedupes by clientEventId, and records conversions itself when it delivers a
 * report — so this module only reports what the browser alone can observe.
 *
 * Properties must be coarse UI facts. Never pass report titles, results or record IDs:
 * the server drops anything outside its allowlist anyway.
 */
export type ClientExperimentEvent =
  | "exposure"
  | "report_list_viewed"
  | "report_search_used"
  | "report_access_started"
  | "report_access_failed";

export interface EventProperties {
  category?: string;
  surface?: "table" | "guided_card" | "inline_preview" | "download" | "dashboard";
  resultCount?: number;
  reason?: "NOT_FOUND" | "FORBIDDEN" | "UNAVAILABLE" | "NETWORK" | "RENDER" | "STORAGE";
  source?: "LAB" | "UPLOAD";
}

export async function trackExperimentEvent(
  experimentKey: string,
  eventName: ClientExperimentEvent,
  opts: { renderedVariant?: Variant; properties?: EventProperties; durationMs?: number } = {},
): Promise<void> {
  const body = { eventName, clientEventId: crypto.randomUUID(), ...opts };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await experimentApi.track(experimentKey, body);
      return;
    } catch {
      // Same clientEventId on retry, so a request that actually landed is not double-counted.
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  // Analytics must never break the patient's task: give up silently after one retry.
}
