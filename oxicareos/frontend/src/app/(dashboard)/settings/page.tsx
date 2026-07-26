"use client";
import { useState } from "react";
import {
  User, Lock, Bell, Palette, Globe, Shield,
  Database, HelpCircle, ChevronRight, Save, Activity,
  Sun, Moon, Monitor,
} from "lucide-react";

const sections = [
  { id: "profile",       label: "Profile",          icon: User },
  { id: "security",      label: "Security",         icon: Lock },
  { id: "notifications", label: "Notifications",    icon: Bell },
  { id: "appearance",    label: "Appearance",        icon: Palette },
  { id: "localization",  label: "Localization",      icon: Globe },
  { id: "roles",         label: "Roles & Access",   icon: Shield },
  { id: "integrations",  label: "Integrations",     icon: Database },
  { id: "help",          label: "Help & Support",   icon: HelpCircle },
];

export default function SettingsPage() {
  const [activeSection, setActiveSection] = useState("profile");
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Manage your account, preferences, and system configuration</p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: "20px" }}>
        {/* Settings Sidebar */}
        <div className="card" style={{ padding: "12px", height: "fit-content" }}>
          {sections.map(s => {
            const Icon = s.icon;
            const active = activeSection === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setActiveSection(s.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  width: "100%",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  border: "none",
                  background: active ? "var(--primary-muted)" : "transparent",
                  color: active ? "var(--primary)" : "var(--text-secondary)",
                  fontSize: "14px",
                  fontWeight: "500",
                  fontFamily: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                  transition: "all 150ms ease",
                  marginBottom: "2px",
                }}
              >
                <Icon size={16} style={{ flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{s.label}</span>
                <ChevronRight size={14} style={{ opacity: active ? 1 : 0.3 }} />
              </button>
            );
          })}
        </div>

        {/* Settings Content */}
        <div className="card" style={{ padding: "28px" }}>

          {activeSection === "profile" && (
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)" }}>
                Profile Settings
              </h2>
              <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "28px" }}>
                Update your personal information and contact details
              </p>

              {/* Avatar row */}
              <div style={{ display: "flex", alignItems: "center", gap: "20px", marginBottom: "28px", paddingBottom: "28px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div className="avatar-placeholder" style={{ width: "72px", height: "72px", fontSize: "24px" }}>AD</div>
                <div>
                  <button className="btn btn-secondary btn-sm" style={{ marginRight: "10px" }}>Upload Photo</button>
                  <button className="btn btn-ghost btn-sm" style={{ color: "var(--error)" }}>Remove</button>
                  <p style={{ fontSize: "12px", color: "var(--text-tertiary)", marginTop: "8px" }}>
                    JPG, GIF or PNG. Max size 2MB.
                  </p>
                </div>
              </div>

              {/* Form grid */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>
                {[
                  { label: "First Name", placeholder: "Admin", id: "firstName" },
                  { label: "Last Name",  placeholder: "User",  id: "lastName"  },
                  { label: "Email Address", placeholder: "admin@hospital.com", id: "email" },
                  { label: "Phone Number",  placeholder: "+91 98765 43210",    id: "phone" },
                  { label: "Department",    placeholder: "Administration",      id: "dept"  },
                  { label: "Employee ID",   placeholder: "EMP-001",            id: "empId" },
                ].map(f => (
                  <div key={f.id}>
                    <label htmlFor={f.id} className="label">{f.label}</label>
                    <input id={f.id} className="input" placeholder={f.placeholder} defaultValue={f.placeholder} />
                  </div>
                ))}
                <div style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="bio" className="label">Bio</label>
                  <textarea
                    id="bio"
                    className="input"
                    rows={3}
                    placeholder="A short bio about yourself..."
                    style={{ resize: "vertical", fontFamily: "inherit" }}
                  />
                </div>
              </div>
            </div>
          )}

          {activeSection === "security" && (
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)" }}>
                Security Settings
              </h2>
              <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "28px" }}>
                Manage your password, sessions, and two-factor authentication
              </p>

              {/* Change password */}
              <div style={{ marginBottom: "28px", paddingBottom: "28px", borderBottom: "1px solid var(--border-subtle)" }}>
                <h3 style={{ fontSize: "15px", fontWeight: "600", marginBottom: "16px", color: "var(--text-primary)" }}>
                  Change Password
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "400px" }}>
                  {[
                    { label: "Current Password", id: "curPass" },
                    { label: "New Password",     id: "newPass" },
                    { label: "Confirm Password", id: "cfmPass" },
                  ].map(f => (
                    <div key={f.id}>
                      <label htmlFor={f.id} className="label">{f.label}</label>
                      <input id={f.id} className="input" type="password" placeholder="••••••••" />
                    </div>
                  ))}
                  <button className="btn btn-primary btn-sm" style={{ width: "fit-content" }}>
                    Update Password
                  </button>
                </div>
              </div>

              {/* 2FA */}
              <div>
                <h3 style={{ fontSize: "15px", fontWeight: "600", marginBottom: "8px", color: "var(--text-primary)" }}>
                  Two-Factor Authentication
                </h3>
                <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "16px" }}>
                  Add an extra layer of security to your account
                </p>
                <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                  <div
                    style={{
                      width: "44px", height: "24px", borderRadius: "100px",
                      background: "var(--surface-3)", cursor: "pointer", position: "relative",
                      transition: "all 200ms ease",
                    }}
                  >
                    <div style={{ width: "20px", height: "20px", borderRadius: "50%", background: "#fff", position: "absolute", top: "2px", left: "2px", boxShadow: "0 1px 3px rgba(0,0,0,0.2)", transition: "all 200ms ease" }} />
                  </div>
                  <span style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                    Two-factor authentication is <strong>disabled</strong>
                  </span>
                  <button className="btn btn-secondary btn-sm">Enable 2FA</button>
                </div>
              </div>
            </div>
          )}

          {activeSection === "notifications" && (
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)" }}>
                Notification Preferences
              </h2>
              <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "28px" }}>
                Choose what you want to be notified about
              </p>

              {[
                { label: "New Appointment",    desc: "Get notified when a patient books or modifies an appointment",    defaultOn: true  },
                { label: "Lab Results Ready",  desc: "Receive alerts when lab test results are available",              defaultOn: true  },
                { label: "Billing Updates",    desc: "Get notified about payment completions and overdue bills",         defaultOn: false },
                { label: "Emergency Alerts",   desc: "Critical notifications for emergency admissions",                 defaultOn: true  },
                { label: "Low Stock Alert",    desc: "Pharmacy inventory alerts when medicines hit reorder level",      defaultOn: true  },
                { label: "System Updates",     desc: "Software updates and maintenance notifications",                  defaultOn: false },
              ].map((notif, i) => (
                <div
                  key={notif.label}
                  style={{
                    display: "flex", justifyContent: "space-between", alignItems: "flex-start",
                    padding: "16px 0", borderBottom: i < 5 ? "1px solid var(--border-subtle)" : "none",
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "14px", fontWeight: "600", color: "var(--text-primary)", marginBottom: "3px" }}>
                      {notif.label}
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{notif.desc}</div>
                  </div>
                  <div
                    style={{
                      width: "44px", height: "24px", borderRadius: "100px",
                      background: notif.defaultOn ? "var(--primary)" : "var(--surface-3)",
                      cursor: "pointer", position: "relative", flexShrink: 0, marginLeft: "16px",
                    }}
                  >
                    <div
                      style={{
                        width: "20px", height: "20px", borderRadius: "50%", background: "#fff",
                        position: "absolute", top: "2px",
                        left: notif.defaultOn ? "22px" : "2px",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                        transition: "all 200ms ease",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeSection === "appearance" && (
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)" }}>
                Appearance
              </h2>
              <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "28px" }}>
                Customize how Hospital OS looks on your device
              </p>

              <div style={{ marginBottom: "28px" }}>
                <label className="label">Theme</label>
                <div style={{ display: "flex", gap: "12px", marginTop: "10px", flexWrap: "wrap" }}>
                  {[
                    { name: "Light", icon: <Sun className="w-6 h-6" /> },
                    { name: "Dark", icon: <Moon className="w-6 h-6" /> },
                    { name: "System", icon: <Monitor className="w-6 h-6" /> },
                  ].map((t, i) => (
                    <button
                      key={t.name}
                      style={{
                        padding: "14px 24px",
                        borderRadius: "12px",
                        border: `2px solid ${i === 1 ? "var(--primary)" : "var(--border-default)"}`,
                        background: i === 1 ? "var(--primary-light)" : "transparent",
                        color: i === 1 ? "var(--primary)" : "var(--text-secondary)",
                        fontSize: "14px",
                        fontWeight: "600",
                        cursor: "pointer",
                        fontFamily: "inherit",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <span style={{ color: i === 1 ? "var(--primary)" : "var(--text-tertiary)" }}>
                        {t.icon}
                      </span>
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="label">Accent Color</label>
                <div style={{ display: "flex", gap: "10px", marginTop: "10px" }}>
                  {["#2563EB", "#0D9488", "#7C3AED", "#DC2626", "#D97706"].map(c => (
                    <button
                      key={c}
                      style={{
                        width: "36px", height: "36px", borderRadius: "50%",
                        background: c, border: c === "#2563EB" ? "3px solid #0F172A" : "3px solid transparent",
                        cursor: "pointer",
                        boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {!["profile", "security", "notifications", "appearance"].includes(activeSection) && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "60px 0", gap: "16px" }}>
              <Activity size={48} color="var(--text-tertiary)" strokeWidth={1.5} />
              <h3 style={{ fontSize: "18px", fontWeight: "600", color: "var(--text-primary)" }}>
                {sections.find(s => s.id === activeSection)?.label}
              </h3>
              <p style={{ fontSize: "14px", color: "var(--text-tertiary)", textAlign: "center", maxWidth: "320px" }}>
                This section is under development. Configuration options will be available in the next release.
              </p>
            </div>
          )}

          {/* Save Button */}
          {["profile", "security", "notifications", "appearance"].includes(activeSection) && (
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "28px", paddingTop: "20px", borderTop: "1px solid var(--border-subtle)", gap: "10px" }}>
              <button className="btn btn-secondary">Discard Changes</button>
              <button id="settings-save-btn" className="btn btn-primary" onClick={handleSave}>
                <Save size={15} />
                {saved ? "Saved!" : "Save Changes"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
