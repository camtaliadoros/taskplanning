import { describe, expect, it } from "vitest";
import {
  cycleCapacity,
  cycleEndDate,
  cycleHealth,
  cycleWeekOfDate,
  cycleWeekStarts,
  parseTaskLines,
  projectWeekMinutes,
  routineWeekMinutes,
  spreadCycle,
  type CycleTask,
} from "@/lib/planning";

const START = "2027-01-04";
const WEEKS = cycleWeekStarts(START, 8);

let seq = 0;
function task(p: Partial<CycleTask> & { project_id: string }): CycleTask {
  seq++;
  return {
    id: `t${seq}`,
    status: "backlog",
    estimate_minutes: 60,
    fixed_start: null,
    fixed_end: null,
    deadline: null,
    sort_order: seq,
    created_at: `2026-12-01T00:00:${String(seq).padStart(2, "0")}Z`,
    cycle_week: null,
    ...p,
  };
}

describe("cycle dates", () => {
  it("lists the Mondays and the last day", () => {
    expect(WEEKS).toHaveLength(8);
    expect(WEEKS[0]).toBe("2027-01-04");
    expect(WEEKS[7]).toBe("2027-02-22");
    expect(cycleEndDate(START, 8)).toBe("2027-02-28");
  });
  it("finds the week of a date", () => {
    expect(cycleWeekOfDate(START, 8, "2027-01-03")).toBe(0);
    expect(cycleWeekOfDate(START, 8, "2027-01-10")).toBe(1);
    expect(cycleWeekOfDate(START, 8, "2027-01-11")).toBe(2);
    expect(cycleWeekOfDate(START, 8, "2027-03-01")).toBe(9);
  });
});

describe("routineWeekMinutes", () => {
  const base = { times_per_period: 1, interval: 1, active: true };
  it("adds up typical minutes per week", () => {
    expect(routineWeekMinutes([{ ...base, rule: "workday", duration_minutes: 15 }])).toBe(75);
    expect(routineWeekMinutes([{ ...base, rule: "weekly", duration_minutes: 30, times_per_period: 2 }])).toBe(60);
    expect(routineWeekMinutes([{ ...base, rule: "cycle", duration_minutes: 80 }])).toBe(10);
    expect(routineWeekMinutes([{ ...base, rule: "every_n_days", duration_minutes: 10, interval: 7 }])).toBe(10);
  });
  it("uses set days when there are some, and skips paused routines", () => {
    expect(routineWeekMinutes([{ ...base, rule: "weekly", duration_minutes: 45, days_of_week: [1, 2, 4, 5, 6, 7] }])).toBe(270);
    expect(routineWeekMinutes([{ ...base, rule: "workday", duration_minutes: 15, active: false }])).toBe(0);
  });
});

describe("cycleCapacity", () => {
  it("takes routines, fixed time and the reserve off the 70% target", () => {
    const grid = cycleCapacity({
      weekStarts: WEEKS.slice(0, 3),
      hours: [12, 6, 0],
      reserve: [3, 1, 0],
      routineMinutes: [120, 120, 120],
      fixedMinutes: [0, 60, 0],
      fillTarget: 0.7,
    });
    expect(grid[0]).toMatchObject({ week: 1, targetMinutes: 504, reserveMinutes: 180, roomMinutes: 504 - 120 - 180 });
    expect(grid[1].roomMinutes).toBe(252 - 120 - 60 - 60);
    // A week with no hours has no routines and no room.
    expect(grid[2]).toMatchObject({ routineMinutes: 0, roomMinutes: 0 });
  });
  it("never goes below zero", () => {
    const [w] = cycleCapacity({ weekStarts: [START], hours: [2], reserve: [2], routineMinutes: [60], fillTarget: 0.7 });
    expect(w.roomMinutes).toBe(0);
  });
});

describe("spreadCycle", () => {
  const room = [240, 240, 240, 240, 240, 0, 240, 240];

  it("spreads work through the cycle instead of piling it at the start", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = Array.from({ length: 7 }, () => task({ project_id: "a", estimate_minutes: 120 }));
    const r = spreadCycle({ weekStarts: WEEKS, room, projects, tasks });
    const weeks = tasks.map((t) => r.weekOf[t.id]);
    expect(new Set(weeks).size).toBeGreaterThan(4);
    expect(weeks).not.toContain(6); // the holiday week has no room
    expect(r.overWeeks).toEqual([]);
    // Order inside a project is kept.
    expect([...weeks].sort((x, y) => x - y)).toEqual(weeks);
  });

  it("puts tasks with a deadline in or before their due week, soonest project first", () => {
    const projects = [
      { id: "late", slot: 1, deadline: null },
      { id: "soon", slot: 2, deadline: "2027-01-29" }, // week 4
    ];
    const tasks = [
      ...Array.from({ length: 4 }, () => task({ project_id: "late", estimate_minutes: 180 })),
      ...Array.from({ length: 4 }, () => task({ project_id: "soon", estimate_minutes: 90 })),
    ];
    const r = spreadCycle({ weekStarts: WEEKS, room, projects, tasks });
    for (const t of tasks.filter((x) => x.project_id === "soon")) expect(r.weekOf[t.id]).toBeLessThanOrEqual(4);
    expect(Object.keys(r.weekOf)).toHaveLength(8);
  });

  it("respects a task's own deadline", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = [task({ project_id: "a" }), task({ project_id: "a", deadline: "2027-01-12" })];
    const r = spreadCycle({ weekStarts: WEEKS, room, projects, tasks });
    expect(r.weekOf[tasks[1].id]).toBeLessThanOrEqual(2);
  });

  it("uses an earlier week with room rather than going over at the end", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = [task({ project_id: "a", estimate_minutes: 30 }), task({ project_id: "a", estimate_minutes: 200 }), task({ project_id: "a", estimate_minutes: 200 })];
    const r = spreadCycle({ weekStarts: WEEKS.slice(0, 3), room: [240, 0, 240], projects, tasks, fromWeek: 1 });
    expect(r.overWeeks).toEqual([]);
  });

  it("reports weeks that end up past their room", () => {
    const projects = [{ id: "a", slot: 1, deadline: "2027-01-08" }];
    const tasks = [task({ project_id: "a", estimate_minutes: 200 }), task({ project_id: "a", estimate_minutes: 200 })];
    const r = spreadCycle({ weekStarts: WEEKS, room, projects, tasks });
    expect(r.weekOf[tasks[0].id]).toBe(1);
    expect(r.weekOf[tasks[1].id]).toBe(1);
    expect(r.overWeeks).toEqual([1]);
  });

  it("keeps done tasks in their week and re-spreads open ones from a later week", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = [task({ project_id: "a", status: "done", cycle_week: 1 }), task({ project_id: "a", cycle_week: 1 }), task({ project_id: "a" })];
    const r = spreadCycle({ weekStarts: WEEKS, room, projects, tasks, fromWeek: 3 });
    expect(r.weekOf[tasks[0].id]).toBe(1);
    expect(r.weekOf[tasks[1].id]).toBeGreaterThanOrEqual(3);
    expect(r.weekOf[tasks[2].id]).toBeGreaterThanOrEqual(r.weekOf[tasks[1].id]);
    expect(r.usedMinutes[0]).toBe(60);
  });

  it("ignores blocked tasks and tasks outside the projects", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = [task({ project_id: "a", status: "blocked" }), task({ project_id: "other" })];
    expect(spreadCycle({ weekStarts: WEEKS, room, projects, tasks }).weekOf).toEqual({});
  });

  it("sums minutes per project per week", () => {
    const tasks = [task({ project_id: "a", cycle_week: 2 }), task({ project_id: "a", cycle_week: 2, estimate_minutes: 30 })];
    expect(projectWeekMinutes(tasks, "a", 8)).toEqual([0, 90, 0, 0, 0, 0, 0, 0]);
    expect(projectWeekMinutes(tasks, "a", 8, { [tasks[0].id]: 5 })).toEqual([0, 30, 0, 0, 60, 0, 0, 0]);
  });
});

describe("cycleHealth", () => {
  const room = Array(8).fill(240);

  it("is on track when earlier weeks are done and the rest fits", () => {
    const projects = [{ id: "a", slot: 1, deadline: null }];
    const tasks = [task({ project_id: "a", status: "done", cycle_week: 1 }), task({ project_id: "a", cycle_week: 4 })];
    const [h] = cycleHealth({ currentWeek: 3, weekStarts: WEEKS, room, projects, tasks });
    expect(h).toMatchObject({ onTrack: true, done: 1, total: 2, needsSlot: null });
  });

  it("flags open tasks from earlier weeks and offers a task to move", () => {
    const projects = [
      { id: "page", slot: 1, deadline: "2027-01-29" },
      { id: "emails", slot: 2, deadline: null },
    ];
    const build = task({ project_id: "page", cycle_week: 2, estimate_minutes: 120 });
    const plan = task({ project_id: "emails", cycle_week: 4 });
    const tasks = [task({ project_id: "page", status: "done", cycle_week: 1 }), build, plan];
    const [page, emails] = cycleHealth({ currentWeek: 4, weekStarts: WEEKS, room, projects, tasks });
    expect(page.onTrack).toBe(false);
    expect(page.behind.map((t) => t.id)).toEqual([build.id]);
    expect(page.needsSlot?.id).toBe(build.id);
    expect(page.makeRoom?.id).toBe(plan.id);
    expect(page.dueWeek).toBe(4);
    expect(emails.onTrack).toBe(true);
  });

  it("flags a project whose remaining work no longer fits before its deadline", () => {
    const projects = [{ id: "a", slot: 1, deadline: "2027-01-24" }]; // week 3
    const tasks = [task({ project_id: "a", cycle_week: 3, estimate_minutes: 300 })];
    const [h] = cycleHealth({ currentWeek: 3, weekStarts: WEEKS, room, projects, tasks });
    expect(h.onTrack).toBe(false);
    expect(h.roomLeftMinutes).toBe(240);
  });

  it("never suggests moving a fixed task or one with a deadline", () => {
    const projects = [
      { id: "a", slot: 1, deadline: null },
      { id: "b", slot: 2, deadline: null },
    ];
    const tasks = [
      task({ project_id: "a", cycle_week: 1 }),
      task({ project_id: "b", cycle_week: 3, deadline: "2027-02-01" }),
      task({ project_id: "b", cycle_week: 3, fixed_start: "2027-01-20T10:00:00Z", fixed_end: "2027-01-20T11:00:00Z" }),
    ];
    const [h] = cycleHealth({ currentWeek: 3, weekStarts: WEEKS, room, projects, tasks });
    expect(h.onTrack).toBe(false);
    expect(h.makeRoom).toBeNull();
  });
});

describe("parseTaskLines", () => {
  it("reads one task per line with an optional time", () => {
    expect(
      parseTaskLines("- Write page copy 1h 30m\n\n* Pick 12 example images 1h\nBuild the page, 2h\nSet up booking form 45m\n1. Think about pricing"),
    ).toEqual([
      { title: "Write page copy", minutes: 90 },
      { title: "Pick 12 example images", minutes: 60 },
      { title: "Build the page", minutes: 120 },
      { title: "Set up booking form", minutes: 45 },
      { title: "Think about pricing", minutes: null },
    ]);
  });
  it("keeps numbers that are part of the title", () => {
    expect(parseTaskLines("Plan the 3 emails")).toEqual([{ title: "Plan the 3 emails", minutes: null }]);
    expect(parseTaskLines("1.5h")).toEqual([{ title: "1.5h", minutes: null }]);
  });
});
