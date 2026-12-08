import { describe, expect, it } from "vitest";
import { formatHours, parseHours, toUsualWeek, weekTotal } from "@/lib/planning";

describe("parseHours", () => {
  it.each([
    ["6h", 6],
    ["30m", 0.5],
    ["1h 30m", 1.5],
    ["1h30m", 1.5],
    ["15 min", 0.25],
    ["2 hours", 2],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["", 0],
    ["–", 0],
    ["-", 0],
  ])("%s → %s", (input, hours) => {
    expect(parseHours(input)).toBe(hours);
  });

  it("returns null for text it can't read", () => {
    expect(parseHours("lots")).toBeNull();
    expect(parseHours("h")).toBeNull();
  });
});

describe("formatHours", () => {
  it.each([
    [0, "–"],
    [0.25, "15m"],
    [0.5, "30m"],
    [6, "6h"],
    [1.25, "1h 15m"],
  ])("%s → %s", (hours, text) => {
    expect(formatHours(hours)).toBe(text);
  });

  it("round-trips with parseHours", () => {
    for (const h of [0.25, 0.5, 0.75, 1, 1.5, 6, 12]) {
      expect(parseHours(formatHours(h))).toBe(h);
    }
  });
});

describe("usual week", () => {
  it("fills missing or bad days with 0 and totals the week", () => {
    const week = toUsualWeek({ tue: 6, thu: "6", fri: -1, sat: "x" });
    expect(week).toEqual({ mon: 0, tue: 6, wed: 0, thu: 6, fri: 0, sat: 0, sun: 0 });
    expect(weekTotal(week)).toBe(12);
  });
});

import { parseWindowRanges } from "@/lib/planning";

describe("parseWindowRanges", () => {
  it.each([
    ["9:30–15:30", [{ start: "09:30", end: "15:30" }]],
    ["9:30-12:00, 13:00-15:30", [{ start: "09:30", end: "12:00" }, { start: "13:00", end: "15:30" }]],
    ["After 19:30 · weekends flexible", [{ start: "19:30", end: "23:59" }]],
    ["Before 9:00", [{ start: "00:00", end: "09:00" }]],
    ["Any time", []],
  ])("%s", (label, ranges) => {
    expect(parseWindowRanges(label)).toEqual(ranges);
  });
});
