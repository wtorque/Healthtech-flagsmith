"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Calendar,
  Stethoscope,
  CreditCard,
  Pill,
  FlaskConical,
  BedDouble,
  BarChart3,
  Settings,
  Activity,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LogOut,
  MessageSquare,
} from "lucide-react";

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

const navGroups = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "Clinical",
    items: [
      { href: "/patients", label: "Patients", icon: Users },
      { href: "/appointments", label: "Appointments", icon: Calendar },
      { href: "/doctors", label: "Doctors & Staff", icon: Stethoscope },
      { href: "/rooms", label: "Rooms & Beds", icon: BedDouble },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/billing", label: "Billing", icon: CreditCard },
      { href: "/pharmacy", label: "Pharmacy", icon: Pill },
      { href: "/lab", label: "Laboratory", icon: FlaskConical },
      { href: "/chat", label: "Messages & Chat", icon: MessageSquare },
    ],
  },
  {
    label: "Analytics",
    items: [
      { href: "/reports", label: "Reports", icon: BarChart3 },
    ],
  },
];

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname.startsWith(href);
  };

  return (
    <aside
      className="sidebar"
      style={{
        width: collapsed ? "72px" : "var(--sidebar-width)",
        transition: "width 0.3s ease",
        overflow: "hidden",
      }}
    >
      {/* Logo */}
      <div
        style={{
          padding: collapsed ? "20px 0" : "20px 20px",
          display: "flex",
          alignItems: "center",
          gap: "12px",
          borderBottom: "1px solid var(--border-subtle)",
          minHeight: "var(--navbar-height)",
          justifyContent: collapsed ? "center" : "flex-start",
        }}
      >
        <div
          style={{
            width: "36px",
            height: "36px",
            borderRadius: "10px",
            background: "linear-gradient(135deg, #2563EB 0%, #0D9488 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            boxShadow: "0 4px 12px rgba(37,99,235,0.2)",
          }}
        >
          <Activity size={20} color="#fff" strokeWidth={2.5} />
        </div>
        {!collapsed && (
          <div>
            <div
              style={{
                fontSize: "16px",
                fontWeight: "800",
                fontFamily: "var(--font-manrope, Manrope, sans-serif)",
                color: "var(--text-primary)",
                letterSpacing: "-0.02em",
                lineHeight: "1.2",
              }}
            >
              Hospital OS
            </div>
            <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>
              v2.0 Enterprise
            </div>
          </div>
        )}
      </div>

      {/* Nav Groups */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          overflowX: "hidden",
          padding: "12px 0",
        }}
      >
        {navGroups.map((group) => (
          <div key={group.label} style={{ marginBottom: "8px" }}>
            {!collapsed && (
              <div className="nav-section-label">{group.label}</div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  id={`nav-${item.href.replace("/", "")}`}
                  className={`nav-item ${active ? "active" : ""}`}
                  title={collapsed ? item.label : undefined}
                  style={{
                    justifyContent: collapsed ? "center" : undefined,
                    padding: collapsed ? "10px" : undefined,
                    margin: collapsed ? "2px 8px" : undefined,
                  }}
                >
                  <Icon
                    size={18}
                    strokeWidth={active ? 2.5 : 2}
                    className="nav-icon"
                    style={{
                      color: active ? "var(--primary)" : "var(--text-tertiary)",
                      flexShrink: 0,
                    }}
                  />
                  {!collapsed && (
                    <span style={{ flex: 1, whiteSpace: "nowrap" }}>{item.label}</span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>

      {/* Bottom section */}
      <div
        style={{
          borderTop: "1px solid var(--border-subtle)",
          padding: "12px 0 8px",
        }}
      >
        <Link
          href="/settings"
          className="nav-item"
          style={{ justifyContent: collapsed ? "center" : undefined, padding: collapsed ? "10px" : undefined, margin: collapsed ? "2px 8px" : undefined }}
          title={collapsed ? "Settings" : undefined}
        >
          <Settings size={18} strokeWidth={2} style={{ color: "var(--text-tertiary)", flexShrink: 0 }} />
          {!collapsed && <span>Settings</span>}
        </Link>

        <Link
          href="/help"
          className="nav-item"
          style={{ justifyContent: collapsed ? "center" : undefined, padding: collapsed ? "10px" : undefined, margin: collapsed ? "2px 8px" : undefined }}
          title={collapsed ? "Help" : undefined}
        >
          <HelpCircle size={18} strokeWidth={2} style={{ color: "var(--text-tertiary)", flexShrink: 0 }} />
          {!collapsed && <span>Help & Support</span>}
        </Link>

        <button
          id="sidebar-logout-btn"
          onClick={() => {
            localStorage.clear();
            window.location.href = "/login";
          }}
          className="nav-item btn-ghost"
          style={{
            width: "calc(100% - 16px)",
            justifyContent: collapsed ? "center" : undefined,
            padding: collapsed ? "10px" : undefined,
            margin: collapsed ? "2px 8px" : undefined,
            border: "none",
            cursor: "pointer",
            background: "transparent",
          }}
          title={collapsed ? "Sign Out" : undefined}
        >
          <LogOut size={18} strokeWidth={2} style={{ color: "var(--text-tertiary)", flexShrink: 0 }} />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>

      {/* Collapse toggle */}
      <button
        id="sidebar-toggle-btn"
        onClick={onToggle}
        style={{
          position: "absolute",
          top: "20px",
          right: "-13px",
          width: "26px",
          height: "26px",
          borderRadius: "50%",
          background: "var(--surface-1)",
          border: "1px solid var(--border-default)",
          boxShadow: "var(--shadow-sm)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 300,
          transition: "all 0.2s ease",
          color: "var(--text-tertiary)",
        }}
      >
        {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>
    </aside>
  );
}
