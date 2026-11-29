"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, User, Phone, Heart, Shield, AlertCircle, CheckCircle } from "lucide-react";
import Link from "next/link";
import { firstApiError, patientApi } from "@/lib/api";
import { localDateInput } from "@/lib/utils";

const BLOOD_GROUPS = ["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG"];
const BLOOD_LABELS: Record<string, string> = {
  A_POS: "A+", A_NEG: "A−", B_POS: "B+", B_NEG: "B−",
  AB_POS: "AB+", AB_NEG: "AB−", O_POS: "O+", O_NEG: "O−",
};
const GENDERS = ["MALE", "FEMALE", "OTHER"];

export default function NewPatientPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [step, setStep] = useState(1);

  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", phone: "", gender: "MALE",
    dateOfBirth: "", bloodGroup: "", address: "", city: "", state: "",
    pincode: "", nationality: "Indian", maritalStatus: "SINGLE",
    emergencyName: "", emergencyPhone: "", emergencyRelation: "",
    allergies: "", chronicConditions: "", currentMedications: "",
    insuranceProvider: "", insurancePolicyNumber: "", insuranceGroup: "",
  });

  const set = (key: string, val: string) => setForm(f => ({ ...f, [key]: val }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName || !form.lastName || !form.phone || !form.dateOfBirth) {
      setError("Please fill all required fields.");
      return;
    }
    try {
      setLoading(true);
      setError("");
      const payload = {
        firstName: form.firstName, lastName: form.lastName,
        email: form.email || undefined,
        phone: form.phone, gender: form.gender,
        dateOfBirth: form.dateOfBirth,
        bloodGroup: form.bloodGroup || undefined,
        address: form.address, city: form.city, state: form.state,
        pincode: form.pincode, nationality: form.nationality,
        maritalStatus: form.maritalStatus,
        emergencyContactName: form.emergencyName || undefined,
        emergencyContactPhone: form.emergencyPhone || undefined,
        emergencyContactRelation: form.emergencyRelation || undefined,
        allergies: form.allergies ? form.allergies.split(",").map(s => s.trim()).filter(Boolean) : [],
        chronicConditions: form.chronicConditions ? form.chronicConditions.split(",").map(s => s.trim()).filter(Boolean) : [],
        currentMedications: form.currentMedications.trim() || undefined,
        insuranceProvider: form.insuranceProvider || undefined,
        insurancePolicyNumber: form.insurancePolicyNumber || undefined,
        insuranceGroup: form.insuranceGroup || undefined,
      };
      const res = await patientApi.create(payload);
      if (res.success) {
        setSuccess(true);
        setTimeout(() => router.push("/patients"), 2000);
      }
    } catch (err) {
      setError(firstApiError(err, "Failed to register patient. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="animate-fadeIn" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", flexDirection: "column", gap: "16px" }}>
        <div style={{ width: "64px", height: "64px", borderRadius: "50%", background: "#DCFCE7", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <CheckCircle size={32} color="#16A34A" />
        </div>
        <h2 style={{ fontSize: "22px", fontWeight: "800", color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>Patient Registered!</h2>
        <p style={{ color: "var(--text-secondary)", fontSize: "14px" }}>Redirecting to patients list...</p>
      </div>
    );
  }

  const inputStyle: React.CSSProperties = {
    width: "100%", padding: "10px 12px", borderRadius: "8px",
    border: "1.5px solid var(--border)", background: "var(--bg-secondary)",
    color: "var(--text-primary)", fontSize: "14px", outline: "none",
    boxSizing: "border-box",
  };
  const labelStyle: React.CSSProperties = {
    fontSize: "12px", fontWeight: "600", color: "var(--text-secondary)",
    marginBottom: "6px", display: "block", textTransform: "uppercase", letterSpacing: "0.04em",
  };
  const sectionStyle: React.CSSProperties = {
    background: "var(--bg-secondary)", borderRadius: "12px",
    border: "1px solid var(--border)", padding: "24px", marginBottom: "20px",
  };
  const rowStyle: React.CSSProperties = {
    display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "16px",
  };

  const steps = [
    { num: 1, label: "Personal Info", icon: <User size={14} /> },
    { num: 2, label: "Contact", icon: <Phone size={14} /> },
    { num: 3, label: "Medical", icon: <Heart size={14} /> },
    { num: 4, label: "Insurance", icon: <Shield size={14} /> },
  ];

  return (
    <div className="animate-fadeIn" style={{ maxWidth: "820px", margin: "0 auto" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "28px" }}>
        <Link href="/patients" style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "36px", height: "36px", borderRadius: "8px", border: "1.5px solid var(--border)", background: "var(--bg-secondary)", color: "var(--text-secondary)", textDecoration: "none" }}>
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 style={{ fontSize: "22px", fontWeight: "800", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", margin: 0 }}>Register New Patient</h1>
          <p style={{ fontSize: "13px", color: "var(--text-tertiary)", margin: 0 }}>Fill in the details to add a patient to the system</p>
        </div>
      </div>

      {/* Step Indicator */}
      <div style={{ display: "flex", gap: "8px", marginBottom: "28px", background: "var(--bg-secondary)", borderRadius: "12px", border: "1px solid var(--border)", padding: "8px" }}>
        {steps.map(s => (
          <button key={s.num} onClick={() => setStep(s.num)}
            style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", padding: "8px 12px", borderRadius: "8px", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: "600", transition: "all 0.2s",
              background: step === s.num ? "var(--primary)" : "transparent",
              color: step === s.num ? "white" : "var(--text-tertiary)",
            }}>
            {s.icon} <span style={{ display: "none" }} className="show-sm">{s.label}</span>
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "12px 16px", background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: "8px", marginBottom: "20px", color: "#DC2626", fontSize: "14px" }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* STEP 1: Personal Info */}
        {step === 1 && (
          <div style={sectionStyle}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "20px", display: "flex", alignItems: "center", gap: "8px" }}>
              <User size={16} color="var(--primary)" /> Personal Information
            </h3>
            <div style={rowStyle}>
              <div><label style={labelStyle}>First Name *</label><input style={inputStyle} value={form.firstName} onChange={e => set("firstName", e.target.value)} placeholder="Enter first name" required /></div>
              <div><label style={labelStyle}>Last Name *</label><input style={inputStyle} value={form.lastName} onChange={e => set("lastName", e.target.value)} placeholder="Enter last name" required /></div>
            </div>
            <div style={rowStyle}>
              <div><label style={labelStyle}>Date of Birth *</label><input type="date" max={localDateInput()} style={inputStyle} value={form.dateOfBirth} onChange={e => set("dateOfBirth", e.target.value)} required /></div>
              <div><label style={labelStyle}>Gender *</label>
                <select style={inputStyle} value={form.gender} onChange={e => set("gender", e.target.value)}>
                  {GENDERS.map(g => <option key={g} value={g}>{g.charAt(0) + g.slice(1).toLowerCase()}</option>)}
                </select>
              </div>
            </div>
            <div style={rowStyle}>
              <div><label style={labelStyle}>Blood Group</label>
                <select style={inputStyle} value={form.bloodGroup} onChange={e => set("bloodGroup", e.target.value)}>
                  <option value="">Unknown / not tested</option>
                  {BLOOD_GROUPS.map(b => <option key={b} value={b}>{BLOOD_LABELS[b]}</option>)}
                </select>
              </div>
              <div><label style={labelStyle}>Marital Status</label>
                <select style={inputStyle} value={form.maritalStatus} onChange={e => set("maritalStatus", e.target.value)}>
                  {["SINGLE","MARRIED","DIVORCED","WIDOWED"].map(s => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
                </select>
              </div>
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Email Address</label>
              <input type="email" style={inputStyle} value={form.email} onChange={e => set("email", e.target.value)} placeholder="patient@email.com (optional)" />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "8px" }}>
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>Next: Contact Info →</button>
            </div>
          </div>
        )}

        {/* STEP 2: Contact & Address */}
        {step === 2 && (
          <div style={sectionStyle}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "20px", display: "flex", alignItems: "center", gap: "8px" }}>
              <Phone size={16} color="var(--primary)" /> Contact & Address
            </h3>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Phone Number *</label>
              <input style={inputStyle} value={form.phone} onChange={e => set("phone", e.target.value)} placeholder="+91 98765 43210" required />
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Address</label>
              <input style={inputStyle} value={form.address} onChange={e => set("address", e.target.value)} placeholder="Street address" />
            </div>
            <div style={rowStyle}>
              <div><label style={labelStyle}>City</label><input style={inputStyle} value={form.city} onChange={e => set("city", e.target.value)} placeholder="Mumbai" /></div>
              <div><label style={labelStyle}>State</label><input style={inputStyle} value={form.state} onChange={e => set("state", e.target.value)} placeholder="Maharashtra" /></div>
            </div>
            <div style={rowStyle}>
              <div><label style={labelStyle}>Pincode</label><input style={inputStyle} value={form.pincode} onChange={e => set("pincode", e.target.value)} placeholder="400001" /></div>
              <div><label style={labelStyle}>Nationality</label><input style={inputStyle} value={form.nationality} onChange={e => set("nationality", e.target.value)} placeholder="Indian" /></div>
            </div>
            <div style={{ background: "var(--bg-primary)", borderRadius: "10px", border: "1px solid var(--border)", padding: "16px", marginTop: "8px" }}>
              <h4 style={{ fontSize: "13px", fontWeight: "700", color: "var(--text-secondary)", marginBottom: "12px" }}>Emergency Contact</h4>
              <div style={rowStyle}>
                <div><label style={labelStyle}>Name</label><input style={inputStyle} value={form.emergencyName} onChange={e => set("emergencyName", e.target.value)} placeholder="Emergency contact name" /></div>
                <div><label style={labelStyle}>Phone</label><input style={inputStyle} value={form.emergencyPhone} onChange={e => set("emergencyPhone", e.target.value)} placeholder="+91 98765 43210" /></div>
              </div>
              <div><label style={labelStyle}>Relation</label><input style={inputStyle} value={form.emergencyRelation} onChange={e => set("emergencyRelation", e.target.value)} placeholder="Spouse, Parent, Sibling..." /></div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: "16px" }}>
              <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>← Back</button>
              <button type="button" className="btn btn-primary" onClick={() => setStep(3)}>Next: Medical Info →</button>
            </div>
          </div>
        )}

        {/* STEP 3: Medical History */}
        {step === 3 && (
          <div style={sectionStyle}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "20px", display: "flex", alignItems: "center", gap: "8px" }}>
              <Heart size={16} color="var(--primary)" /> Medical History
            </h3>
            <p style={{ fontSize: "12px", color: "var(--text-tertiary)", marginBottom: "16px" }}>Separate multiple entries with commas</p>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Known Allergies</label>
              <input style={inputStyle} value={form.allergies} onChange={e => set("allergies", e.target.value)} placeholder="Penicillin, Shellfish, Pollen..." />
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Chronic Conditions</label>
              <input style={inputStyle} value={form.chronicConditions} onChange={e => set("chronicConditions", e.target.value)} placeholder="Diabetes, Hypertension, Asthma..." />
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Current Medications</label>
              <input style={inputStyle} value={form.currentMedications} onChange={e => set("currentMedications", e.target.value)} placeholder="Metformin 500mg, Lisinopril 10mg..." />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: "16px" }}>
              <button type="button" className="btn btn-secondary" onClick={() => setStep(2)}>← Back</button>
              <button type="button" className="btn btn-primary" onClick={() => setStep(4)}>Next: Insurance →</button>
            </div>
          </div>
        )}

        {/* STEP 4: Insurance + Submit */}
        {step === 4 && (
          <div style={sectionStyle}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "20px", display: "flex", alignItems: "center", gap: "8px" }}>
              <Shield size={16} color="var(--primary)" /> Insurance Details (Optional)
            </h3>
            <div style={{ marginBottom: "16px" }}>
              <label style={labelStyle}>Insurance Provider</label>
              <input style={inputStyle} value={form.insuranceProvider} onChange={e => set("insuranceProvider", e.target.value)} placeholder="Star Health, HDFC Ergo..." />
            </div>
            <div style={rowStyle}>
              <div><label style={labelStyle}>Policy Number</label><input style={inputStyle} value={form.insurancePolicyNumber} onChange={e => set("insurancePolicyNumber", e.target.value)} placeholder="POL-123456" /></div>
              <div><label style={labelStyle}>Group / Plan</label><input style={inputStyle} value={form.insuranceGroup} onChange={e => set("insuranceGroup", e.target.value)} placeholder="Family Plus Plan" /></div>
            </div>

            {/* Summary Preview */}
            <div style={{ background: "var(--bg-primary)", borderRadius: "10px", border: "1px solid var(--border)", padding: "16px", marginTop: "16px", marginBottom: "20px" }}>
              <h4 style={{ fontSize: "13px", fontWeight: "700", color: "var(--text-secondary)", marginBottom: "10px" }}>Registration Summary</h4>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "13px" }}>
                <div><span style={{ color: "var(--text-tertiary)" }}>Name: </span><strong style={{ color: "var(--text-primary)" }}>{form.firstName} {form.lastName}</strong></div>
                <div><span style={{ color: "var(--text-tertiary)" }}>DOB: </span><strong style={{ color: "var(--text-primary)" }}>{form.dateOfBirth || "—"}</strong></div>
                <div><span style={{ color: "var(--text-tertiary)" }}>Phone: </span><strong style={{ color: "var(--text-primary)" }}>{form.phone || "—"}</strong></div>
                <div><span style={{ color: "var(--text-tertiary)" }}>Blood: </span><strong style={{ color: "var(--text-primary)" }}>{BLOOD_LABELS[form.bloodGroup] ?? "Unknown"}</strong></div>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button type="button" className="btn btn-secondary" onClick={() => setStep(3)}>← Back</button>
              <button type="submit" className="btn btn-primary" disabled={loading} style={{ minWidth: "160px" }}>
                {loading ? "Registering..." : "✓ Register Patient"}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
