"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { featureApi } from "@/lib/api";

/**
 * Feature flags evaluated by the backend with Flagsmith (server-side key, pseudonymous
 * identity). The browser only receives on/off results — flags here control what UI is
 * shown, never what data a user may access. The backend enforces both.
 */
export type FeatureName =
  | "patient_ai_assistant"
  | "patient_report_access_experiment"
  | "doctor_ai_summary"
  | "diagnostic_booking"
  | "pharmacy_ordering"
  | "guest_triage_entry"
  | "ops_ai_paused"
  | "legacy_static_modules"
  | "medvi_report_explainer"
  | "medvi_medicine_safety"
  | "show_demo_button";

interface FlagState {
  flags: Partial<Record<FeatureName, { enabled: boolean; source: string }>>;
  flagsmithConfigured: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
}

const FeatureContext = createContext<FlagState>({ flags: {}, flagsmithConfigured: false, loading: true, refresh: async () => {} });

export function FeatureFlagsProvider({ children, userId }: { children: React.ReactNode; userId: string | null }) {
  const [state, setState] = useState<Omit<FlagState, "refresh">>({ flags: {}, flagsmithConfigured: false, loading: true });

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await featureApi.get();
      const data = res.data as { flags: FlagState["flags"]; flagsmithConfigured: boolean };
      setState({ flags: data.flags, flagsmithConfigured: data.flagsmithConfigured, loading: false });
    } catch {
      // Unreachable API: everything stays off, which hides optional features.
      setState((s) => ({ ...s, loading: false }));
    }
  }, [userId]);

  useEffect(() => {
    void refresh(); // eslint-disable-line react-hooks/set-state-in-effect -- initial fetch
    // Re-evaluate when the tab regains focus so dashboard toggles show up without a reload.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  return <FeatureContext.Provider value={{ ...state, refresh }}>{children}</FeatureContext.Provider>;
}

export function useFeatureFlags() {
  return useContext(FeatureContext);
}

export function useFeature(name: FeatureName): { enabled: boolean; loading: boolean } {
  const { flags, loading } = useContext(FeatureContext);
  return { enabled: Boolean(flags[name]?.enabled), loading };
}
