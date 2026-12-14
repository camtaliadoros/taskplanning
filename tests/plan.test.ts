import { describe, expect, it } from "vitest";
import {
  countsAsPush,
  cycleWeekOf,
  dayOptions,
  keptMinutes,
  nextWeekStart,
  placeWeek,
  previewMove,
  reviewTasks,
  shouldAskBreakDown,
  suggestWeek,
  type AreaDays,
  type PlanTask,
} from "@/lib/planning";

// Week of Mon 7 Dec 2026.
const WEEK = "2026-12-07";
let n = 0;
const t = (over: Partial<PlanTask>): PlanTask => ({
  id: `t${++n}`,
  title: "Task",
  area_id: "work",
  status: "backlog",
  planned_date: null,
  estimate_minutes: 60,
  fixed_start: null,
  fixed_end: null,
  deadline: null,
  priority: 2,
  impact: null,
  created_at: `2026-11-${String(10 + (n % 18)).padStart(2, "0")}T09:00:00Z`,
  sort_order: n,
  cycle_id: null,
  cycle_week: null,
  routine_id: null,
  skip_count: 0,
  ...over,
});

const ids = (xs: { task: PlanTask }[]) => xs.map((x) => x.task.id);

describe("suggestWeek", () => {
  it("fills to 70% in the brief's order and skips blocked and done tasks", () => {
    const tasks = [
      t({ id: "old-low", priority: 3, created_at: "2026-10-01T00:00:00Z" }),
      t({ id: "p1", priority: 1 }),
      t({ id: "due", deadline: "2026-12-10", priority: 3 }),
      t({ id: "fixed", status: "planned", planned_date: "2026-12-08", fixed_start: "2026-12-08T13:00:00Z", fixed_end: "2026-12-08T15:00:00Z" }),
      t({ id: "cycle", cycle_id: "c1", cycle_week: 2 }),
      t({ id: "blocked", status: "blocked", priority: 1 }),
      t({ id: "done", status: "done", priority: 1 }),
      t({ id: "home", area_id: "home", priority: 1 }),
    ];
    // 10h available → 7h target; reserve 1h.
    const [work] = suggestWeek({
      weekStart: WEEK,
      tasks,
      areas: [{ id: "work", availableMinutes: 600, reserveMinutes: 60 }],
      fillTarget: 0.7,
      cycles: [{ id: "c1", start_date: "2026-11-30", weeks: 8 }],
    });
    expect(work.targetMinutes).toBe(420);
    expect(ids(work.suggestions)).toEqual(["fixed", "due", "cycle", "p1", "old-low"]);
    expect(work.suggestions[0]).toMatchObject({ reason: "fixed", locked: true, minutes: 120 });
    expect(work.suggestions.map((s) => s.reason)).toEqual(["fixed", "deadline", "cycle", "priority", "waiting"]);
    // reserve 60 + 120 + 60 * 4 = 420: exactly the target.
    expect(keptMinutes(work)).toBe(420);
    expect(ids(work.suggestions)).not.toContain("blocked");
  });

  it("stops at the target and offers the rest as more", () => {
    const tasks = [t({ id: "a", priority: 1 }), t({ id: "b", priority: 2 }), t({ id: "c", priority: 3, estimate_minutes: 15 })];
    const [work] = suggestWeek({ weekStart: WEEK, tasks, areas: [{ id: "work", availableMinutes: 120 }], fillTarget: 0.7 });
    // Target 84m: a (60) fits, b (60) doesn't, c (15) does.
    expect(ids(work.suggestions)).toEqual(["a", "c"]);
    expect(ids(work.more)).toEqual(["b"]);
  });

  it("keeps deadlines even past the target, and suggests skipping planned tasks that don't fit", () => {
    const tasks = [
      t({ id: "planned", status: "planned", planned_date: "2026-12-09" }),
      t({ id: "due-big", deadline: "2026-12-11", estimate_minutes: 240 }),
    ];
    const [work] = suggestWeek({ weekStart: WEEK, tasks, areas: [{ id: "work", availableMinutes: 120 }], fillTarget: 0.7 });
    expect(work.suggestions.map((s) => [s.task.id, s.keep])).toEqual([
      ["due-big", true],
      ["planned", false],
    ]);
  });

  it("ignores tasks planned in other weeks and deadlines after the week", () => {
    const tasks = [
      t({ id: "next-week", status: "planned", planned_date: "2026-12-15" }),
      t({ id: "later-deadline", deadline: "2026-12-20", priority: 3 }),
    ];
    const [work] = suggestWeek({ weekStart: WEEK, tasks, areas: [{ id: "work", availableMinutes: 600 }], fillTarget: 0.7 });
    expect(ids(work.suggestions)).toEqual(["later-deadline"]);
    expect(work.suggestions[0].reason).toBe("waiting");
  });

  it("counts a task with no estimate as 30 minutes", () => {
    const [work] = suggestWeek({
      weekStart: WEEK,
      tasks: [t({ id: "x", estimate_minutes: null })],
      areas: [{ id: "work", availableMinutes: 600 }],
      fillTarget: 0.7,
    });
    expect(work.suggestions[0].minutes).toBe(30);
  });
});

describe("cycleWeekOf", () => {
  it("counts weeks from the cycle start", () => {
    const c = { id: "c", start_date: "2026-11-30", weeks: 8 };
    expect(cycleWeekOf(c, "2026-11-30")).toBe(1);
    expect(cycleWeekOf(c, WEEK)).toBe(2);
    expect(cycleWeekOf(c, "2026-11-23")).toBeNull();
    expect(cycleWeekOf(c, "2027-01-25")).toBeNull();
  });
});

// Work: 2h Mon–Fri (10h a week).
const work: AreaDays = { id: "work", usualWeek: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 0, sun: 0 }, weekHours: 10 };

describe("placeWeek", () => {
  it("spreads new tasks to the freest days, keeps planned days, and places deadlines before they're due", () => {
    const existing = [t({ id: "mon", status: "planned", planned_date: "2026-12-07", estimate_minutes: 120 })];
    const tasks = [
      t({ id: "keep-day", status: "planned", planned_date: "2026-12-09" }),
      t({ id: "due-tue", deadline: "2026-12-08" }),
      t({ id: "a" }),
      t({ id: "b" }),
    ];
    const placed = Object.fromEntries(placeWeek({ weekStart: WEEK, tasks, existing, areas: [work] }).map((p) => [p.taskId, p.date]));
    expect(placed["keep-day"]).toBeUndefined();
    expect(placed["due-tue"]).toBe("2026-12-08");
    expect(placed.a).toBe("2026-12-10");
    expect(placed.b).toBe("2026-12-11");
  });

  it("never places before `from` and never moves fixed tasks", () => {
    const tasks = [t({ id: "a" }), t({ id: "f", fixed_start: "2026-12-08T10:00:00Z" })];
    const placed = placeWeek({ weekStart: WEEK, tasks, existing: [], areas: [work], from: "2026-12-10" });
    expect(placed).toEqual([{ taskId: "a", date: "2026-12-10" }]);
  });
});

describe("previewMove", () => {
  const horizon = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];

  it("fits when the day has room", () => {
    const task = t({ id: "m", estimate_minutes: 60 });
    const p = previewMove({ task, target: { kind: "day", date: "2026-12-08" }, tasks: [task], area: work, horizon });
    expect(p).toMatchObject({ fits: true, overMinutes: 0, freeMinutes: 60, bump: null });
  });

  it("suggests bumping the lowest priority, latest task without a deadline, to the next day with room", () => {
    const tasks = [
      t({ id: "hi", status: "planned", planned_date: "2026-12-08", priority: 1, sort_order: 1 }),
      t({ id: "low-early", status: "planned", planned_date: "2026-12-08", priority: 3, sort_order: 2, estimate_minutes: 30 }),
      t({ id: "low-late", status: "planned", planned_date: "2026-12-08", priority: 3, sort_order: 3, estimate_minutes: 30 }),
      t({ id: "wed-full", status: "planned", planned_date: "2026-12-09", estimate_minutes: 120 }),
    ];
    const task = t({ id: "m", estimate_minutes: 30 });
    const p = previewMove({ task, target: { kind: "day", date: "2026-12-08" }, tasks: [...tasks, task], area: work, horizon });
    expect(p.fits).toBe(false);
    expect(p.overMinutes).toBe(30);
    expect(p.bump).toMatchObject({ task: { id: "low-late" }, from: "2026-12-08", to: "2026-12-10" });
    expect(p.chain).toHaveLength(1);
    expect(p.overAfterBump).toBe(0);
    expect(p.alternatives.map((x) => x.id)).toEqual(["low-early", "hi"]);
  });

  it("lets you pick another task to bump", () => {
    const tasks = [
      t({ id: "a", status: "planned", planned_date: "2026-12-08", priority: 3 }),
      t({ id: "b", status: "planned", planned_date: "2026-12-08", priority: 1 }),
    ];
    const task = t({ id: "m" });
    const p = previewMove({ task, target: { kind: "day", date: "2026-12-08" }, tasks: [...tasks, task], area: work, horizon, bumpId: "b" });
    expect(p.bump?.task.id).toBe("b");
  });

  it("never bumps fixed, deadline or routine tasks, and never moves a fixed task", () => {
    const tasks = [
      t({ id: "fixed", status: "planned", planned_date: "2026-12-08", fixed_start: "2026-12-08T09:00:00Z", fixed_end: "2026-12-08T10:00:00Z", priority: 3 }),
      t({ id: "due", status: "planned", planned_date: "2026-12-08", deadline: "2026-12-20", priority: 3 }),
    ];
    const task = t({ id: "m" });
    const p = previewMove({ task, target: { kind: "day", date: "2026-12-08" }, tasks: [...tasks, task], area: work, horizon });
    expect(p.fits).toBe(false);
    expect(p.bump).toBeNull();
    const fixed = previewMove({ task: tasks[0], target: { kind: "day", date: "2026-12-09" }, tasks, area: work, horizon });
    expect(fixed.blockedReason).toBe("fixed");
  });

  it("follows knock-on effects up to 3 levels, then offers next week", () => {
    const full = (date: string, id: string) => t({ id, status: "planned", planned_date: date, estimate_minutes: 120, priority: 3 });
    const tasks = [full("2026-12-08", "tue"), full("2026-12-09", "wed"), full("2026-12-10", "thu"), full("2026-12-11", "fri")];
    const task = t({ id: "m", estimate_minutes: 60 });
    const p = previewMove({ task, target: { kind: "day", date: "2026-12-08" }, tasks: [...tasks, task], area: work, horizon });
    expect(p.chain.map((c) => [c.task.id, c.from, c.to])).toEqual([
      ["tue", "2026-12-08", "2026-12-09"],
      ["wed", "2026-12-09", "2026-12-10"],
      ["thu", "2026-12-10", "next-week"],
    ]);
  });

  it("is always fine to move to the backlog", () => {
    const task = t({ id: "m", status: "planned", planned_date: "2026-12-08" });
    expect(previewMove({ task, target: { kind: "backlog" }, tasks: [task], area: work, horizon }).fits).toBe(true);
  });
});

describe("review and rollover", () => {
  const tasks = [
    t({ id: "yesterday", status: "planned", planned_date: "2026-12-07" }),
    t({ id: "today", status: "planned", planned_date: "2026-12-08" }),
    t({ id: "tomorrow", status: "planned", planned_date: "2026-12-09" }),
    t({ id: "done", status: "done", planned_date: "2026-12-07" }),
    t({ id: "routine", status: "planned", planned_date: "2026-12-07", routine_id: "r" }),
    t({ id: "fixed", status: "planned", planned_date: "2026-12-08", fixed_start: "2026-12-08T10:00:00Z" }),
  ];

  it("shows today and earlier in the evening, only earlier days in the morning", () => {
    expect(reviewTasks(tasks, "2026-12-08", "evening").map((x) => x.id)).toEqual(["yesterday", "today"]);
    expect(reviewTasks(tasks, "2026-12-08", "morning").map((x) => x.id)).toEqual(["yesterday"]);
  });

  it("counts a push only when a task moves later or to the backlog, never for routines", () => {
    const task = { planned_date: "2026-12-08", routine_id: null };
    expect(countsAsPush(task, "2026-12-09")).toBe(true);
    expect(countsAsPush(task, null)).toBe(true);
    expect(countsAsPush(task, "2026-12-08")).toBe(false);
    expect(countsAsPush({ planned_date: "2026-12-08", routine_id: "r" }, "2026-12-09")).toBe(false);
  });

  it("asks to break it down or let it go at 3 pushes", () => {
    expect(shouldAskBreakDown({ skip_count: 2 })).toBe(false);
    expect(shouldAskBreakDown({ skip_count: 3 })).toBe(true);
  });

  it("lists days with their free time", () => {
    const opts = dayOptions({ tasks, area: work, from: "2026-12-09", until: "2026-12-13", minutes: 60 });
    expect(opts.map((o) => [o.date, o.freeMinutes, o.fits])).toEqual([
      ["2026-12-09", 0, true],
      ["2026-12-10", 60, true],
      ["2026-12-11", 60, true],
      ["2026-12-12", 0, false],
      ["2026-12-13", 0, false],
    ]);
  });

  it("finds next Monday", () => {
    expect(nextWeekStart("2026-12-08")).toBe("2026-12-14");
    expect(nextWeekStart("2026-12-13")).toBe("2026-12-14");
    expect(nextWeekStart("2026-12-14")).toBe("2026-12-21");
  });
});
