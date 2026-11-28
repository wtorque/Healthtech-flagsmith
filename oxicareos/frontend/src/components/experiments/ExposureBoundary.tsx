"use client";

import { useEffect, useRef } from "react";

/**
 * Records an exposure only when the variant UI is actually on screen with its content —
 * not when the page merely loaded. `ready` should be true once the variant has rendered
 * real data (or a real empty state); while loading or erroring nothing is recorded.
 * The backend also dedupes exposures, so remounts cannot inflate counts.
 */
export function ExposureBoundary({
  ready,
  onExposure,
  children,
}: {
  ready: boolean;
  onExposure: () => void;
  children: React.ReactNode;
}) {
  const fired = useRef(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ready || fired.current || !ref.current) return;
    const el = ref.current;
    const fire = () => {
      if (fired.current) return;
      fired.current = true;
      onExposure();
    };
    if (typeof IntersectionObserver === "undefined") {
      fire();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          fire();
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready, onExposure]);

  return <div ref={ref}>{children}</div>;
}
