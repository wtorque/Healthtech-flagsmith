"use client";

import { useCallback, useEffect, useState } from "react";
import { experimentApi } from "@/lib/api";
import { onSessionEnd } from "@/lib/session";
import { trackExperimentEvent, type ClientExperimentEvent, type EventProperties } from "@/services/experiment-events";
import type { ExperimentAssignment, Variant } from "@/types/portal";

// Per-tab cache so navigating back to a page does not re-request the assignment.
const cache = new Map<string, Promise<ExperimentAssignment>>();
onSessionEnd(() => cache.clear());

const CONTROL: Variant = "A";

/**
 * Resolves the user's variant for an experiment (assignment is decided and stored by the
 * backend via Flagsmith, so it is stable across sessions and devices).
 *
 * While loading, `variant` is null — render a skeleton, not the control UI, so users never
 * see one variant flash before the other. On any error the control experience is shown and
 * nothing is tracked.
 */
export function useExperiment(experimentKey: string) {
  const [assignment, setAssignment] = useState<ExperimentAssignment | null>(null);

  useEffect(() => {
    let cancelled = false;
    let pending = cache.get(experimentKey);
    if (!pending) {
      pending = experimentApi
        .assignment(experimentKey)
        .then((r) => r.data as ExperimentAssignment)
        .catch(() => ({ experimentKey, version: 0, variant: CONTROL, tracked: false, reason: "ERROR", source: "DEFAULT" }));
      cache.set(experimentKey, pending);
    }
    pending.then((a) => !cancelled && setAssignment(a));
    return () => {
      cancelled = true;
    };
  }, [experimentKey]);

  const track = useCallback(
    (eventName: ClientExperimentEvent, properties?: EventProperties) => {
      if (!assignment?.tracked) return;
      void trackExperimentEvent(experimentKey, eventName, {
        properties,
        renderedVariant: eventName === "exposure" ? assignment.variant : undefined,
      });
    },
    [assignment, experimentKey],
  );

  return {
    loading: assignment === null,
    variant: assignment?.variant ?? null,
    tracked: Boolean(assignment?.tracked),
    assignment,
    track,
  };
}
