import { describe, expect, it } from "vitest";
import { localDateInput } from "./utils";

describe("localDateInput", () => {
  it("uses the local calendar day, not UTC", () => {
    // 00:30 local time on 5 Jan is still 4 Jan in UTC for any timezone ahead of UTC.
    expect(localDateInput(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
    expect(localDateInput(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });
});
