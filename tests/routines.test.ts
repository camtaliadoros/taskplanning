import { describe, expect, it } from "vitest";
import {
  describeRoutine,
  isoWeekKey,
  missedAction,
  pickRoomiestDays,
  planRoutineCopies,
  type RoutineCopy,
  routineOccurrences,
  weeklyMinutes,
  type RoutineSchedule,
} from "@/lib/planning";

// The week of Monday 14 December 2026 to Sunday 20 December 2026.
const WEEK = "2026-12-14";

const routine = (over: Partial<RoutineSchedule>): RoutineSchedule => ({
  id: "r",
  rule: "weekly",
  interval: 1,
  times_per_period: 1,
  day_mode: "set_day",
  days_of_week: [],
  starts_on: "2026-12-01",
  active: true,
  ...over,
});

const dates = (r: RoutineSchedule, week = WEEK, ctx = {}) => routineOccurrences(r, week, ctx).map((o) => o.date);

describe("routineOccurrences: set days", () => {
  const workout = routine({ days_of_week: [1, 2, 4, 5, 6, 7] });

  it("puts a workout on every day except Wednesday, keyed by date", () => {
    const occ = routineOccurrences(workout, WEEK);
    expect(occ.map((o) => o.date)).toEqual(["2026-12-14", "2026-12-15", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(occ.every((o) => o.key === o.date && o.routineId === "r")).toBe(true);
  });

  it("makes no new copies before `from` (usually today)", () => {
    expect(dates(workout, WEEK, { from: "2026-12-18" })).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
  });

  it("starts on its start date", () => {
    expect(dates(routine({ days_of_week: [1, 7], starts_on: "2026-12-16" }))).toEqual(["2026-12-20"]);
    expect(dates(routine({ days_of_week: [1], starts_on: "2027-01-01" }))).toEqual([]);
  });

  it("runs every other week, counted from the start week", () => {
    const bedding = routine({ days_of_week: [7], interval: 2, starts_on: "2026-12-07" });
    expect(dates(bedding, "2026-12-07")).toEqual(["2026-12-13"]);
    expect(dates(bedding, "2026-12-14")).toEqual([]);
    expect(dates(bedding, "2026-12-21")).toEqual(["2026-12-27"]);
  });

  it("is idempotent: the same week gives the same keys", () => {
    expect(routineOccurrences(workout, WEEK)).toEqual(routineOccurrences(workout, WEEK));
  });

  it("makes nothing for a paused routine", () => {
    expect(dates(routine({ days_of_week: [1], active: false }))).toEqual([]);
  });
});

describe("routineOccurrences: every work day", () => {
  it("uses Monday to Friday by default, or the area's work days", () => {
    expect(dates(routine({ rule: "workday" }))).toHaveLength(5);
    expect(dates(routine({ rule: "workday" }), WEEK, { workdays: [2, 4] })).toEqual(["2026-12-15", "2026-12-17"]);
  });
});

describe("routineOccurrences: a few times a week, any day", () => {
  const washing = routine({ day_mode: "any_day", times_per_period: 2 });

  it("picks the roomiest days, spread apart, keyed by week and number", () => {
    const free = { "2026-12-14": 60, "2026-12-15": 120, "2026-12-16": 110, "2026-12-17": 30, "2026-12-19": 90 };
    const occ = routineOccurrences(washing, WEEK, { freeMinutes: free });
    // Tuesday has the most room; Wednesday is next but sits beside it, so Saturday is used.
    expect(occ).toEqual([
      { routineId: "r", key: "2026-W51-1", date: "2026-12-15" },
      { routineId: "r", key: "2026-W51-2", date: "2026-12-19" },
    ]);
  });

  it("never makes more copies than days left", () => {
    expect(dates(routine({ day_mode: "any_day", times_per_period: 3 }), WEEK, { from: "2026-12-19" })).toEqual(["2026-12-19", "2026-12-20"]);
  });
});

describe("routineOccurrences: every few days", () => {
  const plants = routine({ rule: "every_n_days", interval: 3, day_mode: "any_day", starts_on: "2026-12-10" });

  it("is due 3 days after it was last done", () => {
    expect(routineOccurrences(plants, WEEK, { lastDate: "2026-12-14" })).toEqual([{ routineId: "r", key: "2026-12-17", date: "2026-12-17" }]);
  });

  it("makes one copy at a time, so a late watering pushes the next one back", () => {
    expect(dates(plants, WEEK, { lastDate: "2026-12-14", hasOpenCopy: true })).toEqual([]);
    expect(dates(plants, WEEK, { lastDate: "2026-12-18" })).toEqual([]); // due on the 21st, next week
    expect(dates(plants, "2026-12-21", { lastDate: "2026-12-18" })).toEqual(["2026-12-21"]);
  });

  it("goes on the first open day when it is already due, and starts on its start date", () => {
    expect(dates(plants, WEEK, { from: "2026-12-15" })).toEqual(["2026-12-15"]);
    expect(dates(routine({ rule: "every_n_days", interval: 3, starts_on: "2026-12-18" }), WEEK)).toEqual(["2026-12-18"]);
  });
});

describe("routineOccurrences: monthly", () => {
  it("lands on the first chosen weekday of the month", () => {
    const r = routine({ rule: "monthly", days_of_week: [7] });
    expect(dates(r, "2026-12-28")).toEqual(["2027-01-03"]);
    expect(dates(r, WEEK)).toEqual([]);
  });

  it("any day: once, in the first week of the month, keyed by month", () => {
    const r = routine({ rule: "monthly", day_mode: "any_day" });
    expect(routineOccurrences(r, "2026-12-28", { freeMinutes: { "2027-01-02": 90 } })).toEqual([{ routineId: "r", key: "2027-01", date: "2027-01-02" }]);
  });

  it("every 2 months, counted from the start month", () => {
    const r = routine({ rule: "monthly", days_of_week: [1], interval: 2, starts_on: "2026-11-01" });
    expect(dates(r, "2026-11-02")).toEqual(["2026-11-02"]);
    expect(dates(r, "2026-11-30")).toEqual([]); // 7 December is in an off month
    expect(dates(r, "2027-01-04")).toEqual(["2027-01-04"]);
  });
});

describe("pickRoomiestDays", () => {
  it("only uses a day next to a picked one when nothing else is left", () => {
    expect(pickRoomiestDays(["2026-12-14", "2026-12-15"], 2)).toEqual(["2026-12-14", "2026-12-15"]);
    expect(pickRoomiestDays(["2026-12-14", "2026-12-15", "2026-12-16"], 2)).toEqual(["2026-12-14", "2026-12-16"]);
  });
});

describe("missedAction", () => {
  it("skips by default", () => {
    expect(missedAction({ routine_moved: false }, "skip", "2026-12-15")).toEqual({ kind: "skip" });
  });

  it("moves once to the first day with room, then skips", () => {
    const free = { "2026-12-15": 10, "2026-12-16": 60 };
    expect(missedAction({ routine_moved: false }, "move_once", "2026-12-15", 45, free)).toEqual({ kind: "move", to: "2026-12-16" });
    expect(missedAction({ routine_moved: false }, "move_once", "2026-12-15", 45)).toEqual({ kind: "move", to: "2026-12-15" });
    expect(missedAction({ routine_moved: true }, "move_once", "2026-12-15", 45, free)).toEqual({ kind: "skip" });
  });
});

describe("describeRoutine", () => {
  it("says the schedule in words", () => {
    expect(describeRoutine(routine({ days_of_week: [1, 2, 4, 5, 6, 7] }))).toBe("Every day except Wed");
    expect(describeRoutine(routine({ days_of_week: [1, 2, 3, 4, 5, 6, 7] }))).toBe("Every day");
    expect(describeRoutine(routine({ days_of_week: [5, 1, 2, 3, 4] }))).toBe("Weekdays");
    expect(describeRoutine(routine({ days_of_week: [1, 3, 5] }))).toBe("Mon, Wed, Fri");
    expect(describeRoutine(routine({ days_of_week: [7] }))).toBe("Every Sun");
    expect(describeRoutine(routine({ days_of_week: [7], interval: 2 }))).toBe("Every 2 weeks on Sun");
    expect(describeRoutine(routine({ day_mode: "any_day", times_per_period: 2 }))).toBe("2 times a week");
    expect(describeRoutine(routine({ day_mode: "any_day" }))).toBe("Once a week");
    expect(describeRoutine(routine({ rule: "every_n_days", interval: 3 }))).toBe("Every 3 days");
    expect(describeRoutine(routine({ rule: "workday" }))).toBe("Every work day");
    expect(describeRoutine(routine({ rule: "monthly", days_of_week: [1] }))).toBe("First Mon of the month");
  });
});

describe("weeklyMinutes", () => {
  it("averages a routine over a week", () => {
    expect(weeklyMinutes(routine({ days_of_week: [1, 2, 4, 5, 6, 7] }), 45)).toBe(270);
    expect(weeklyMinutes(routine({ rule: "every_n_days", interval: 3 }), 10)).toBe(23);
    expect(weeklyMinutes(routine({ day_mode: "any_day", times_per_period: 2 }), 15)).toBe(30);
    expect(weeklyMinutes(routine({ days_of_week: [7], interval: 2 }), 30)).toBe(15);
    expect(weeklyMinutes(routine({ days_of_week: [1], active: false }), 30)).toBe(0);
  });
});

describe("isoWeekKey", () => {
  it("uses ISO week years", () => {
    expect(isoWeekKey("2026-12-14")).toBe("2026-W51");
    expect(isoWeekKey("2027-01-21")).toBe("2027-W03");
  });
});

describe("planRoutineCopies", () => {
  const TODAY = "2026-12-16"; // Wednesday
  const base = { title: "", area_id: "home", duration_minutes: 10, missed_policy: "skip" as const };
  const workout = { ...routine({ id: "workout", days_of_week: [1, 2, 4, 5, 6, 7] }), ...base, title: "Workout", area_id: "personal", duration_minutes: 45 };
  const plants = { ...routine({ id: "plants", rule: "every_n_days", interval: 3, day_mode: "any_day" }), ...base, title: "Water plants" };
  const copy = (over: Partial<RoutineCopy>): RoutineCopy => ({
    id: "c",
    routine_id: "workout",
    occurrence_key: "",
    planned_date: null,
    status: "planned",
    routine_moved: false,
    done_on: null,
    ...over,
  });

  it("adds the missing copies from today, and nothing twice", () => {
    const first = planRoutineCopies({ routines: [workout], copies: [], today: TODAY, weekStarts: [WEEK] });
    expect(first.insert.map((c) => c.planned_date)).toEqual(["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(first.insert[0]).toMatchObject({ routine_id: "workout", title: "Workout", area_id: "personal", estimate_minutes: 45 });

    const saved = first.insert.map((c, i) => copy({ id: `c${i}`, occurrence_key: c.occurrence_key, planned_date: c.planned_date }));
    expect(planRoutineCopies({ routines: [workout], copies: saved, today: TODAY, weekStarts: [WEEK] })).toEqual({ skip: [], move: [], insert: [] });
  });

  it("skips yesterday's missed copy, or moves it once", () => {
    const missed = copy({ id: "old", occurrence_key: "2026-12-15", planned_date: "2026-12-15" });
    expect(planRoutineCopies({ routines: [workout], copies: [missed], today: TODAY, weekStarts: [] }).skip).toEqual(["old"]);

    const moving = { ...workout, missed_policy: "move_once" as const };
    const free = { personal: { [TODAY]: 60 } };
    expect(planRoutineCopies({ routines: [moving], copies: [missed], today: TODAY, weekStarts: [], freeMinutes: free }).move).toEqual([{ id: "old", to: TODAY }]);
    const movedBefore = { ...missed, routine_moved: true };
    expect(planRoutineCopies({ routines: [moving], copies: [movedBefore], today: TODAY, weekStarts: [], freeMinutes: free }).skip).toEqual(["old"]);
  });

  it("waters the plants 3 days after they were last done, one copy at a time", () => {
    const done = copy({ id: "d", routine_id: "plants", occurrence_key: "2026-12-14", planned_date: "2026-12-14", status: "done", done_on: "2026-12-15" });
    const plan = planRoutineCopies({ routines: [plants], copies: [done], today: TODAY, weekStarts: [WEEK, "2026-12-21"] });
    expect(plan.insert.map((c) => c.planned_date)).toEqual(["2026-12-18"]);
  });

  it("counts a skipped watering, so a missed one doesn't pile up", () => {
    const open = copy({ id: "o", routine_id: "plants", occurrence_key: "2026-12-15", planned_date: "2026-12-15" });
    const plan = planRoutineCopies({ routines: [plants], copies: [open], today: TODAY, weekStarts: [WEEK] });
    expect(plan.skip).toEqual(["o"]);
    expect(plan.insert.map((c) => c.planned_date)).toEqual(["2026-12-18"]);
  });

  it("spreads any-day routines around the time already taken", () => {
    const washing = { ...routine({ id: "wash", day_mode: "any_day", times_per_period: 1 }), ...base, duration_minutes: 30 };
    const bins = { ...routine({ id: "bins", day_mode: "any_day", times_per_period: 1 }), ...base, duration_minutes: 20 };
    const free = { home: { "2026-12-17": 40, "2026-12-18": 35 } };
    const plan = planRoutineCopies({ routines: [bins, washing], copies: [], today: TODAY, weekStarts: [WEEK], freeMinutes: free });
    // Washing (longer) takes Thursday; that leaves Friday the roomiest for the bins.
    expect(plan.insert.map((c) => [c.routine_id, c.planned_date])).toEqual([
      ["wash", "2026-12-17"],
      ["bins", "2026-12-18"],
    ]);
  });
});
