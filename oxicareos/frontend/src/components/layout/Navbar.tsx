"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Menu,
  Search,
  Bell,
  ChevronDown,
  User,
  Settings,
  LogOut,
  Activity,
  X,
} from "lucide-react";

interface NavbarProps {
  onMenuClick: () => void;
}

const breadcrumbMap: Record<string, string[]> = {
  "/dashboard": ["Dashboard"],
  "/patients": ["Clinical", "Patients"],
  "/appointments": ["Clinical", "Appointments"],
  "/doctors": ["Clinical", "Doctors & Staff"],
  "/rooms": ["Clinical", "Rooms & Beds"],
  "/billing": ["Operations", "Billing"],
  "/pharmacy": ["Operations", "Pharmacy"],
  "/lab": ["Operations", "Laboratory"],
  "/reports": ["Analytics", "Reports"],
  "/settings": ["Settings"],
};

export default function Navbar({ onMenuClick }: NavbarProps) {
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const breadcrumbs = breadcrumbMap[pathname] || ["Dashboard"];

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Close search on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSearchOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const mockNotifications = [
    { id: 1, title: "New appointment scheduled", time: "2 min ago", type: "appointment", unread: true },
    { id: 2, title: "Lab results ready — Patient #HOS-2024-0042", time: "15 min ago", type: "lab", unread: true },
    { id: 3, title: "Pharmacy: Low stock alert — Amoxicillin", time: "1 hr ago", type: "pharmacy", unread: false },
  ];

  const unreadCount = mockNotifications.filter((n) => n.unread).length;

  return (
    <>
      <header className="navbar">
        {/* Left: Menu + Breadcrumb */}
        <div style={{ display: "flex", alignItems: "center", gap: "16px", flex: 1 }}>
          <button
            id="navbar-menu-btn"
            onClick={onMenuClick}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "6px",
              borderRadius: "8px",
              color: "var(--text-tertiary)",
              display: "flex",
              transition: "all 150ms ease",
            }}
          >
            <Menu size={20} />
          </button>

          {/* Breadcrumb */}
          <nav className="breadcrumb">
            <span style={{ color: "var(--text-tertiary)", fontSize: "13px" }}>Hospital OS</span>
            {breadcrumbs.map((crumb, i) => (
              <span key={crumb} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span className="breadcrumb-sep">/</span>
                <span className={i === breadcrumbs.length - 1 ? "breadcrumb-current" : ""}>
                  {crumb}
                </span>
              </span>
            ))}
          </nav>
        </div>

        {/* Right: Search + Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {/* Search button */}
          <button
            id="navbar-search-btn"
            onClick={() => setSearchOpen(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "7px 14px",
              background: "var(--surface-2)",
              border: "1px solid var(--border-default)",
              borderRadius: "10px",
              color: "var(--text-tertiary)",
              cursor: "pointer",
              fontSize: "13px",
              fontFamily: "inherit",
              transition: "all 150ms ease",
            }}
          >
            <Search size={14} />
            <span>Search...</span>
            <kbd
              style={{
                padding: "1px 6px",
                background: "var(--surface-3)",
                border: "1px solid var(--border-default)",
                borderRadius: "5px",
                fontSize: "10px",
                fontFamily: "inherit",
                color: "var(--text-tertiary)",
              }}
            >
              ⌘K
            </kbd>
          </button>

          {/* Notifications */}
          <div ref={notifRef} style={{ position: "relative" }}>
            <button
              id="navbar-notif-btn"
              onClick={() => { setNotifOpen(!notifOpen); setProfileOpen(false); }}
              style={{
                position: "relative",
                background: "none",
                border: "1px solid var(--border-default)",
                borderRadius: "10px",
                cursor: "pointer",
                padding: "7px",
                display: "flex",
                color: "var(--text-secondary)",
                transition: "all 150ms ease",
              }}
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: "4px",
                    right: "4px",
                    width: "16px",
                    height: "16px",
                    background: "#DC2626",
                    borderRadius: "50%",
                    fontSize: "10px",
                    fontWeight: "700",
                    color: "#fff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "2px solid #fff",
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Notification popup (glass) */}
            {notifOpen && (
              <div
                className="notification-popup animate-scaleIn"
                style={{
                  position: "absolute",
                  top: "calc(100% + 8px)",
                  right: 0,
                  width: "340px",
                  zIndex: 500,
                }}
              >
                <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-default)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-heading, Manrope, sans-serif)" }}>
                    Notifications
                  </span>
                  <span
                    style={{
                      padding: "2px 8px",
                      background: "var(--primary-muted)",
                      color: "var(--primary)",
                      borderRadius: "100px",
                      fontSize: "11px",
                      fontWeight: "600",
                    }}
                  >
                    {unreadCount} new
                  </span>
                </div>
                <div>
                  {mockNotifications.map((n) => (
                    <div
                      key={n.id}
                      style={{
                        padding: "14px 20px",
                        borderBottom: "1px solid var(--border-subtle)",
                        background: n.unread ? "var(--primary-light)" : "transparent",
                        cursor: "pointer",
                        transition: "background 150ms ease",
                      }}
                    >
                      <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                        <div
                          style={{
                            width: "8px",
                            height: "8px",
                            borderRadius: "50%",
                            background: n.unread ? "var(--primary)" : "transparent",
                            marginTop: "5px",
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1 }}>
                          <p style={{ fontSize: "13px", fontWeight: n.unread ? "600" : "400", color: "var(--text-primary)", lineHeight: "1.4" }}>
                            {n.title}
                          </p>
                          <p style={{ fontSize: "11px", color: "var(--text-tertiary)", marginTop: "3px" }}>{n.time}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ padding: "12px 20px", textAlign: "center" }}>
                  <Link href="/notifications" style={{ fontSize: "13px", color: "var(--primary)", fontWeight: "600" }}>
                    View all notifications
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Divider */}
          <div style={{ width: "1px", height: "28px", background: "var(--border-default)" }} />

          {/* Profile */}
          <div ref={profileRef} style={{ position: "relative" }}>
            <button
              id="navbar-profile-btn"
              onClick={() => { setProfileOpen(!profileOpen); setNotifOpen(false); }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "5px 10px 5px 6px",
                background: "none",
                border: "1px solid var(--border-default)",
                borderRadius: "10px",
                cursor: "pointer",
                transition: "all 150ms ease",
                fontFamily: "inherit",
              }}
            >
              <div
                className="avatar-placeholder"
                style={{ width: "28px", height: "28px", fontSize: "12px" }}
              >
                AD
              </div>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)", lineHeight: "1.2" }}>
                  Admin User
                </div>
                <div style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>Administrator</div>
              </div>
              <ChevronDown size={14} color="var(--text-tertiary)" style={{ marginLeft: "2px" }} />
            </button>

            {/* Profile dropdown (glass) */}
            {profileOpen && (
              <div
                className="profile-dropdown animate-scaleIn"
                style={{
                  position: "absolute",
                  top: "calc(100% + 8px)",
                  right: 0,
                  zIndex: 500,
                }}
              >
                <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-default)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div
                      className="avatar-placeholder"
                      style={{ width: "40px", height: "40px", fontSize: "15px" }}
                    >
                      AD
                    </div>
                    <div>
                      <div style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)" }}>Admin User</div>
                      <div style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>admin@hospital.com</div>
                    </div>
                  </div>
                </div>

                <div style={{ padding: "8px" }}>
                  {[
                    { icon: User, label: "My Profile", href: "/profile" },
                    { icon: Settings, label: "Settings", href: "/settings" },
                    { icon: Activity, label: "Activity Log", href: "/activity" },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "9px 12px",
                          borderRadius: "8px",
                          fontSize: "13px",
                          fontWeight: "500",
                          color: "var(--text-secondary)",
                          textDecoration: "none",
                          transition: "all 150ms ease",
                        }}
                        onMouseEnter={(e) => {
                          (e.currentTarget as HTMLElement).style.background = "var(--surface-2)";
                          (e.currentTarget as HTMLElement).style.color = "var(--text-primary)";
                        }}
                        onMouseLeave={(e) => {
                          (e.currentTarget as HTMLElement).style.background = "transparent";
                          (e.currentTarget as HTMLElement).style.color = "var(--text-secondary)";
                        }}
                      >
                        <Icon size={15} />
                        {item.label}
                      </Link>
                    );
                  })}
                </div>

                <div style={{ padding: "8px", borderTop: "1px solid var(--border-subtle)" }}>
                  <button
                    id="profile-logout-btn"
                    onClick={() => {
                      localStorage.clear();
                      window.location.href = "/login";
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      fontSize: "13px",
                      fontWeight: "500",
                      color: "var(--error)",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      width: "100%",
                      fontFamily: "inherit",
                      transition: "all 150ms ease",
                    }}
                  >
                    <LogOut size={15} />
                    Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Search Modal (glass) */}
      {searchOpen && (
        <div
          className="search-modal-overlay"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            paddingTop: "120px",
          }}
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="search-modal animate-scaleIn"
            style={{ width: "560px", maxHeight: "60vh", overflow: "hidden" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "16px 20px", borderBottom: "1px solid var(--border-default)" }}>
              <Search size={18} color="var(--text-tertiary)" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patients, doctors, appointments..."
                style={{
                  flex: 1,
                  border: "none",
                  outline: "none",
                  fontSize: "15px",
                  color: "var(--text-primary)",
                  background: "transparent",
                  fontFamily: "inherit",
                }}
              />
              <button onClick={() => setSearchOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-tertiary)" }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: "16px 20px" }}>
              <p style={{ fontSize: "12px", color: "var(--text-tertiary)", fontWeight: "500", marginBottom: "12px" }}>QUICK LINKS</p>
              {[
                { label: "Add New Patient", href: "/patients/new" },
                { label: "Schedule Appointment", href: "/appointments/new" },
                { label: "Create Bill", href: "/billing/new" },
                { label: "View Reports", href: "/reports" },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSearchOpen(false)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    fontSize: "13px",
                    fontWeight: "500",
                    color: "var(--text-secondary)",
                    textDecoration: "none",
                    transition: "all 150ms ease",
                    marginBottom: "2px",
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--surface-2)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                >
                  <span style={{ fontSize: "16px" }}>→</span>
                  {item.label}
                </Link>
              ))}
            </div>
            <div style={{ padding: "8px 20px 12px", borderTop: "1px solid var(--border-subtle)" }}>
              <p style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>
                Press <kbd style={{ padding: "1px 5px", background: "var(--surface-3)", border: "1px solid var(--border-default)", borderRadius: "4px", fontSize: "10px" }}>ESC</kbd> to close
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
