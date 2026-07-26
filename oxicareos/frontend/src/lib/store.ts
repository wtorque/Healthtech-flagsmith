import { create } from "zustand";
import { persist } from "zustand/middleware";

interface User {
  id: string;
  email: string;
  role: string;
  profile?: {
    firstName: string;
    lastName: string;
    avatar?: string;
  };
}

interface AppState {
  // Auth
  user: User | null;
  accessToken: string | null;
  setUser: (user: User | null, token: string | null) => void;
  logout: () => void;

  // UI
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;

  // Notifications
  unreadNotifications: number;
  setUnreadNotifications: (count: number) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      // Auth
      user: null,
      accessToken: null,
      setUser: (user, accessToken) => set({ user, accessToken }),
      logout: () => {
        set({ user: null, accessToken: null });
        if (typeof window !== "undefined") {
          localStorage.clear();
          window.location.href = "/login";
        }
      },

      // UI
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

      // Notifications
      unreadNotifications: 0,
      setUnreadNotifications: (unreadNotifications) => set({ unreadNotifications }),
    }),
    {
      name: "hospital-os-store",
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    }
  )
);
