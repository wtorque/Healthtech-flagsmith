"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import { useFeatureFlags } from "@/lib/features";

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";
const EVENT = "oxicare:flags-updated";

export interface FlagsUpdate {
  featureName: string;
  enabled: boolean;
  updatedAt: string;
  /** Sent to administrators only. */
  value?: string | null;
  emergency?: boolean;
}

/** Lets any component react to a live flag change. */
export function useFlagsUpdated(handler: (update: FlagsUpdate) => void) {
  useEffect(() => {
    const listen = (e: Event) => handler((e as CustomEvent<FlagsUpdate>).detail);
    window.addEventListener(EVENT, listen);
    return () => window.removeEventListener(EVENT, listen);
  }, [handler]);
}

/** One socket for the signed-in app: a flag change refreshes flags and the route without a reload. */
export function RealtimeFlags() {
  const router = useRouter();
  const { refresh } = useFeatureFlags();
  useEffect(() => {
    const socket = io(SOCKET_URL, {
      withCredentials: true,
      // Read at each (re)connect so a changed password's new token is used.
      auth: (cb) => cb({ token: localStorage.getItem("accessToken") ?? undefined }),
    });
    let later: ReturnType<typeof setTimeout>[] = [];
    socket.on("flags:updated", (update: FlagsUpdate) => {
      window.dispatchEvent(new CustomEvent(EVENT, { detail: update }));
      void refresh();
      router.refresh();
      // Flagsmith serves the old snapshot for a while after a write (about 15 s seen live): keep looking.
      later.forEach(clearTimeout);
      later = [7000, 14000, 20000, 28000].map((ms) => setTimeout(() => void refresh(), ms));
    });
    return () => {
      later.forEach(clearTimeout);
      socket.close();
    };
  }, [refresh, router]);
  return null;
}
