import { describe, expect, it } from "vitest";
import {
  addDaysISO,
  isMonday,
  todayISO,
  weekDaysISO,
  weekStartISO,
} from "@/lib/planning";

describe("todayISO", () => {
  it("uses the London calendar day in winter (GMT)", () => {
    expect(todayISO(new Date("2026-12-08T23:30:00Z"))).toBe("2026-12-08");
  });

  it("uses the London calendar day in summer (BST)", () => {
    // 23:30 UTC is 00:30 the next day in London during BST.
    expect(todayISO(new Date("2026-07-14T23:30:00Z"))).toBe("2026-07-15");
  });
});

describe("weekStartISO", () => {
  it("returns the Monday for any day in the week", () => {
    expect(weekStartISO("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStartISO("2026-12-09")).toBe("2026-12-07"); // Wednesday
    expect(weekStartISO("2026-12-13")).toBe("2026-12-07"); // Sunday
  });

  it("crosses a year boundary", () => {
    expect(weekStartISO("2027-01-01")).toBe("2026-12-28");
  });

  it("rejects malformed dates", () => {
    expect(() => weekStartISO("8 Dec 2026")).toThrow();
  });
});

describe("weekDaysISO", () => {
  it("lists Monday to Sunday", () => {
    expect(weekDaysISO("2026-12-07")).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
  });

  it("spans the clocks-change weekend without skipping a day", () => {
    expect(weekDaysISO("2027-03-22").at(-1)).toBe("2027-03-28");
  });

  it("rejects a week that does not start on Monday", () => {
    expect(() => weekDaysISO("2026-12-08")).toThrow(/Monday/);
  });
});

describe("helpers", () => {
  it("isMonday", () => {
    expect(isMonday("2026-12-07")).toBe(true);
    expect(isMonday("2026-12-08")).toBe(false);
  });

  it("addDaysISO", () => {
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysISO("2026-12-07", -1)).toBe("2026-12-06");
  });
});
