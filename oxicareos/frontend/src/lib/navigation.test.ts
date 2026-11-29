import { describe, expect, it } from "vitest";
import { allHrefsOf, isActive, isLegacyPath, LEGACY_HREFS, navigationFor } from "./navigation";

const activeHrefs = (role: string, pathname: string, aiAssistant = true) => {
  const nav = navigationFor(role, { aiAssistant });
  const hrefs = allHrefsOf(nav);
  return {
    sidebar: nav.sections.flatMap((s) => s.items).filter((i) => isActive(i, pathname, hrefs)).map((i) => i.href),
    tabs: nav.tabs.filter((i) => isActive(i, pathname, hrefs)).map((i) => i.label),
  };
};

describe("navigation active state", () => {
  it("does not highlight /pharmacy on /pharmacy/orders", () => {
    expect(activeHrefs("PHARMACIST", "/pharmacy/orders").sidebar).toEqual(["/pharmacy/orders"]);
  });

  it("highlights the patient Care tab on appointments and diagnostics", () => {
    expect(activeHrefs("PATIENT", "/portal/appointments").tabs).toEqual(["Care"]);
    expect(activeHrefs("PATIENT", "/portal/diagnostics").tabs).toEqual(["Care"]);
  });

  it("only highlights Home on the exact portal home", () => {
    expect(activeHrefs("PATIENT", "/portal").tabs).toEqual(["Home"]);
    expect(activeHrefs("PATIENT", "/portal/history").tabs).toEqual([]);
  });

  it("does not highlight Home on a flag-hidden page", () => {
    expect(activeHrefs("PATIENT", "/portal/assistant", false).tabs).toEqual([]);
  });
});

describe("navigation contents", () => {
  it("keeps appointments and diagnostics out of the patient More sheet", () => {
    const more = navigationFor("PATIENT", { aiAssistant: true }).more.map((i) => i.href);
    expect(more).not.toContain("/portal/appointments");
    expect(more).not.toContain("/portal/diagnostics");
    expect(more).toContain("/portal/history");
    expect(more).toContain("/portal/assistant");
  });

  it("hides the AI assistant when its flag is off", () => {
    const nav = navigationFor("PATIENT", { aiAssistant: false });
    expect(nav.sections.flatMap((s) => s.items).map((i) => i.href)).not.toContain("/portal/assistant");
  });

  it("gives role-specific links and actions", () => {
    const admin = navigationFor("ADMIN", { aiAssistant: false });
    expect(admin.sections.flatMap((s) => s.items).map((i) => i.href)).toEqual(expect.arrayContaining(["/experiments", "/pharmacy/orders"]));
    expect(admin.actions.map((a) => a.href)).toEqual(["/patients/new", "/appointments/new"]);

    const lab = navigationFor("LAB_TECH", { aiAssistant: false });
    expect(lab.sections.flatMap((s) => s.items).map((i) => i.href)).not.toContain("/experiments");
    expect(lab.actions).toEqual([]);

    const doctor = navigationFor("DOCTOR", { aiAssistant: false });
    expect(doctor.tabs[0].href).toBe("/workspace");
  });

  it("never shows more than 4 tabs plus More", () => {
    for (const role of ["PATIENT", "ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "PHARMACIST", "LAB_TECH"]) {
      expect(navigationFor(role, { aiAssistant: true }).tabs.length).toBeLessThanOrEqual(4);
    }
  });
});

describe("role-gated modules", () => {
  const hrefs = (role: string, legacy?: boolean) =>
    navigationFor(role, { aiAssistant: false, legacy }).sections.flatMap((s) => s.items).map((i) => i.href);

  it("shows billing only to the desk", () => {
    expect(hrefs("ADMIN")).toContain("/billing");
    expect(hrefs("RECEPTIONIST")).toContain("/billing");
    for (const role of ["DOCTOR", "NURSE", "LAB_TECH", "PHARMACIST"]) expect(hrefs(role)).not.toContain("/billing");
  });

  it("shows appointments to desk, nursing and doctors only", () => {
    for (const role of ["ADMIN", "RECEPTIONIST", "NURSE", "DOCTOR"]) expect(hrefs(role)).toContain("/appointments");
    for (const role of ["LAB_TECH", "PHARMACIST"]) expect(hrefs(role)).not.toContain("/appointments");
  });

  it("shows the laboratory to the lab desk and nursing only", () => {
    for (const role of ["ADMIN", "LAB_TECH", "NURSE"]) expect(hrefs(role)).toContain("/lab");
    for (const role of ["DOCTOR", "RECEPTIONIST", "PHARMACIST"]) expect(hrefs(role)).not.toContain("/lab");
  });

  it("treats appointments and billing as live modules, not legacy", () => {
    expect(LEGACY_HREFS).toEqual(["/doctors", "/reports"]);
    expect(isLegacyPath("/appointments")).toBe(false);
    expect(isLegacyPath("/appointments/new")).toBe(false);
    expect(isLegacyPath("/billing")).toBe(false);
    expect(isLegacyPath("/reports")).toBe(true);
    // With the legacy flag OFF, live modules stay and legacy ones disappear.
    expect(hrefs("ADMIN", false)).toEqual(expect.arrayContaining(["/appointments", "/billing"]));
    expect(hrefs("ADMIN", false)).not.toContain("/reports");
    expect(hrefs("ADMIN", false)).not.toContain("/doctors");
  });
});
