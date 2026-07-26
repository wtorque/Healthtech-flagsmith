"use client";

import { useState } from "react";
import Sidebar from "@/components/layout/Sidebar";
import Navbar from "@/components/layout/Navbar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="page-wrapper">
      <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} />
      <div
        className="main-content"
        style={{
          marginLeft: sidebarCollapsed ? "72px" : "var(--sidebar-width)",
          transition: "margin-left 0.3s ease",
        }}
      >
        <Navbar
          onMenuClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        />
        <main className="page-body">{children}</main>
      </div>
    </div>
  );
}
