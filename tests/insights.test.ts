import { describe, expect, it } from "vitest";
import { MIN_SAMPLES, ratioLabel, roundEstimate, typeStats, type TypeSample } from "@/lib/planning/insights";

const sample = (type: string, day: number, actualMin: number, estimate: number | null = 60): TypeSample => ({
  task_type_id: type,
  estimate_minutes: estimate,
  completed_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`,
  actual_seconds: actualMin * 60,
});

describe("typeStats", () => {
  it("averages actual time and compares it with estimates", () => {
    const s = typeStats([sample("a", 1, 60), sample("a", 2, 90), sample("a", 3, 90)]).get("a")!;
    expect(s.count).toBe(3);
    expect(s.avgActualMinutes).toBe(80);
    expect(s.avgEstimateMinutes).toBe(60);
    expect(s.ratio).toBeCloseTo(80 / 60);
    expect(s.suggestedMinutes).toBe(80);
  });

  it(`suggests nothing until there are ${MIN_SAMPLES} tasks`, () => {
    expect(typeStats([sample("a", 1, 60), sample("a", 2, 60)]).get("a")!.suggestedMinutes).toBeNull();
  });

  it("uses only the 10 most recent", () => {
    const old = Array.from({ length: 5 }, (_, i) => sample("a", i + 1, 600));
    const recent = Array.from({ length: 10 }, (_, i) => sample("a", i + 10, 30));
    const s = typeStats([...old, ...recent]).get("a")!;
    expect(s.count).toBe(10);
    expect(s.avgActualMinutes).toBe(30);
  });

  it("leaves tasks without an estimate out of the comparison only", () => {
    const s = typeStats([sample("a", 1, 30, null), sample("a", 2, 60, 30), sample("a", 3, 30, null)]).get("a")!;
    expect(s.avgActualMinutes).toBe(40);
    expect(s.avgEstimateMinutes).toBe(30);
    expect(s.ratio).toBe(2);
  });

  it("keeps types apart and skips untimed tasks", () => {
    const stats = typeStats([sample("a", 1, 30), sample("b", 1, 90), sample("c", 1, 0)]);
    expect(stats.get("a")!.avgActualMinutes).toBe(30);
    expect(stats.get("b")!.avgActualMinutes).toBe(90);
    expect(stats.has("c")).toBe(false);
  });
});

describe("roundEstimate", () => {
  it("rounds to 5 minutes under two hours and 15 above", () => {
    expect(roundEstimate(42)).toBe(40);
    expect(roundEstimate(2)).toBe(5);
    expect(roundEstimate(229)).toBe(225);
    expect(roundEstimate(233)).toBe(240);
  });
});

describe("ratioLabel", () => {
  it("is calm either way", () => {
    expect(ratioLabel(null)).toMatch(/No estimates/);
    expect(ratioLabel(1.05)).toBe("About as estimated");
    expect(ratioLabel(1.4)).toBe("Takes about 40% longer than estimated");
    expect(ratioLabel(0.75)).toBe("Takes about 25% less than estimated");
  });
});
