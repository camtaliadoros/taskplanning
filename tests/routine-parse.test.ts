import { describe, expect, it } from "vitest";
import { parseRoutineForm, routineKind } from "@/lib/routines/parse";

const AREA = "11111111-1111-1111-1111-111111111111";
const TODAY = "2026-12-15";

function form(entries: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) {
    for (const value of Array.isArray(v) ? v : [v]) fd.append(k, value);
  }
  return fd;
}

const base = { title: "Workout", area_id: AREA, duration: "45m", missed_policy: "skip" };

describe("parseRoutineForm", () => {
  it("reads set days: every day except Wednesday", () => {
    const r = parseRoutineForm(form({ ...base, kind: "days", days: ["1", "2", "4", "5", "6", "7"] }), TODAY);
    expect(r).toEqual({
      ok: true,
      id: null,
      value: {
        title: "Workout",
        area_id: AREA,
        duration_minutes: 45,
        rule: "weekly",
        interval: 1,
        times_per_period: 1,
        day_mode: "set_day",
        days_of_week: [1, 2, 4, 5, 6, 7],
        missed_policy: "skip",
        starts_on: TODAY,
      },
    });
  });

  it("reads every few days, times a week, every few weeks and monthly", () => {
    const every = parseRoutineForm(form({ ...base, kind: "every", every_days: "3", duration: "10m" }), TODAY);
    expect(every.ok && every.value).toMatchObject({ rule: "every_n_days", interval: 3, day_mode: "any_day", duration_minutes: 10 });

    const times = parseRoutineForm(form({ ...base, kind: "times", times: "2", missed_policy: "move_once" }), TODAY);
    expect(times.ok && times.value).toMatchObject({ rule: "weekly", day_mode: "any_day", times_per_period: 2, missed_policy: "move_once" });

    const fortnightly = parseRoutineForm(form({ ...base, kind: "days", days: "7", every_weeks: "2", duration: "30m" }), TODAY);
    expect(fortnightly.ok && fortnightly.value).toMatchObject({ rule: "weekly", interval: 2, days_of_week: [7] });

    const monthly = parseRoutineForm(form({ ...base, kind: "monthly", month_day: "1" }), TODAY);
    expect(monthly.ok && monthly.value).toMatchObject({ rule: "monthly", day_mode: "set_day", days_of_week: [1], interval: 1 });

    const anyDay = parseRoutineForm(form({ ...base, kind: "monthly", month_day: "any" }), TODAY);
    expect(anyDay.ok && anyDay.value).toMatchObject({ rule: "monthly", day_mode: "any_day", days_of_week: [] });
  });

  it("keeps the id when editing, and a chosen start date", () => {
    const id = "22222222-2222-2222-2222-222222222222";
    const r = parseRoutineForm(form({ ...base, id, kind: "workday", starts_on: "2027-01-04", duration: "1h 30m" }), TODAY);
    expect(r.ok && r.id).toBe(id);
    expect(r.ok && r.value).toMatchObject({ rule: "workday", starts_on: "2027-01-04", duration_minutes: 90 });
  });

  it("explains what needs fixing", () => {
    const r = parseRoutineForm(form({ title: "", area_id: "x", duration: "soon", kind: "days" }), TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["area_id", "days", "duration", "title"]);
    const every = parseRoutineForm(form({ ...base, kind: "every", every_days: "0" }), TODAY);
    expect(!every.ok && every.errors.every_days).toBeTruthy();
  });
});

describe("routineKind", () => {
  it("maps saved routines back to the form's kinds", () => {
    expect(routineKind({ rule: "weekly", day_mode: "set_day" })).toBe("days");
    expect(routineKind({ rule: "weekly", day_mode: "any_day" })).toBe("times");
    expect(routineKind({ rule: "every_n_days", day_mode: "any_day" })).toBe("every");
    expect(routineKind({ rule: "monthly", day_mode: "set_day" })).toBe("monthly");
    expect(routineKind({ rule: "workday", day_mode: "any_day" })).toBe("workday");
  });
});
