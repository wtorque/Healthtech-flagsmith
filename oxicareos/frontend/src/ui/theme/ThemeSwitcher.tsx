"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Monitor, Sun, Moon } from "lucide-react";
import { SegmentedControl } from "../SegmentedControl";

const subscribe = () => () => {};

/** System · Light · Dark. Rendered only after hydration so the selection is accurate. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <SegmentedControl
      className={className}
      label="Appearance"
      value={mounted ? (theme ?? "system") : "system"}
      onChange={setTheme}
      options={[
        { value: "system", label: "System", icon: <Monitor size={14} aria-hidden /> },
        { value: "light", label: "Light", icon: <Sun size={14} aria-hidden /> },
        { value: "dark", label: "Dark", icon: <Moon size={14} aria-hidden /> },
      ]}
    />
  );
}
