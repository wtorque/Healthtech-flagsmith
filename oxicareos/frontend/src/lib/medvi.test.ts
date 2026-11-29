import { describe, expect, it } from "vitest";
import { bookingRequest, MEDVI_ORIGIN, medicineNames, medviFrameSrc, medviMode } from "./medvi";

describe("MedVi bridge", () => {
  it("sends only embed, mode and medicine names", () => {
    const url = new URL(medviFrameSrc("medicine", ["Ecosprin 75", "Warf", "Warf", "A,B"]));
    expect([...url.searchParams.keys()]).toEqual(["embed", "mode", "drugs"]);
    expect(url.searchParams.get("drugs")).toBe("Ecosprin 75,Warf,A B");
    expect(new URL(medviFrameSrc("report", ["Warf"])).searchParams.has("drugs")).toBe(false);
    expect(medicineNames([null, "", "  Dolo  "])).toEqual(["Dolo"]);
    expect(medviMode("admin")).toBe("report");
  });

  it("accepts a booking request only from our own frame", () => {
    const frame = {};
    const ask = (origin: string, source: unknown, data: unknown) => bookingRequest({ origin, source: source as Window, data }, frame);
    const data = { type: "OPEN_OXICARE_BOOKING", urgency: "tier3" };
    expect(ask(MEDVI_ORIGIN, frame, data)).toBe("tier3");
    expect(ask(MEDVI_ORIGIN, frame, { ...data, urgency: "<x>" })).toBe("tier2");
    expect(ask("http://evil.example", frame, data)).toBeNull();
    expect(ask(MEDVI_ORIGIN, {}, data)).toBeNull();
    expect(ask(MEDVI_ORIGIN, frame, { type: "OTHER" })).toBeNull();
  });
});
