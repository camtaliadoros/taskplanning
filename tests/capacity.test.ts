import { describe, expect, it } from "vitest";
import { dayHours, fill, formatMinutes, sumMinutes, taskMinutes, weekHours, type UsualWeek } from "@/lib/planning";

const work: UsualWeek = { mon: 0, tue: 6, wed: 0, thu: 6, fri: 0, sat: 0, sun: 0 };

describe("taskMinutes", () => {
  it("uses the fixed slot length for fixed tasks", () => {
    expect(taskMinutes({ estimate_minutes: 15, fixed_start: "2026-12-10T10:00:00Z", fixed_end: "2026-12-10T11:30:00Z" })).toBe(90);
  });
  it("falls back to the estimate, then 0", () => {
    expect(taskMinutes({ estimate_minutes: 45, fixed_start: null, fixed_end: null })).toBe(45);
    expect(taskMinutes({ estimate_minutes: null, fixed_start: "2026-12-10T10:00:00Z", fixed_end: null })).toBe(0);
    expect(sumMinutes([{ estimate_minutes: 30, fixed_start: null, fixed_end: null }, { estimate_minutes: null, fixed_start: null, fixed_end: null }])).toBe(30);
  });
});

describe("weekHours", () => {
  it("uses a saved week, else the usual week", () => {
    expect(weekHours(work, 8)).toEqual({ hours: 8, fromUsual: false });
    expect(weekHours(work, 0)).toEqual({ hours: 0, fromUsual: false });
    expect(weekHours(work, null)).toEqual({ hours: 12, fromUsual: true });
  });
});

describe("dayHours", () => {
  it("spreads the week across the usual days", () => {
    expect(dayHours("2026-12-08", work, 12)).toBe(6); // Tuesday
    expect(dayHours("2026-12-09", work, 12)).toBe(0); // Wednesday
    expect(dayHours("2026-12-10", work, 6)).toBe(3); // Thursday, a short week
  });
  it("lets a day override win", () => {
    expect(dayHours("2026-12-09", work, 12, 2)).toBe(2);
  });
  it("spreads evenly when the usual week is empty", () => {
    const none: UsualWeek = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };
    expect(dayHours("2026-12-09", none, 7)).toBe(1);
  });
});

describe("fill", () => {
  it("describes room left", () => {
    const f = fill(720, 505, 0.7);
    expect(f).toMatchObject({ targetMinutes: 504, freeMinutes: 215, overMinutes: 0 });
    expect(f.bar).toEqual({ fillPct: 70.1, overPct: 0, targetPct: 70, availablePct: 100 });
  });
  it("shows going over as a hatch past the available hours", () => {
    const f = fill(600, 720, 0.7);
    expect(f.overMinutes).toBe(120);
    expect(f.freeMinutes).toBe(0);
    expect(f.bar.fillPct + f.bar.overPct).toBe(100);
    expect(f.bar.availablePct).toBe(83.3);
  });
  it("copes with no hours", () => {
    expect(fill(0, 0, 0.7).bar.fillPct).toBe(0);
  });
});

describe("formatMinutes", () => {
  it.each([[0, "0m"], [45, "45m"], [60, "1h"], [505, "8h 25m"]])("%s → %s", (m, s) => expect(formatMinutes(m)).toBe(s));
});
