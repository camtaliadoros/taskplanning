/**
 * Work cycles: an 8-week plan for Work with up to 3 mini-projects.
 *
 * Pure and framework-free. Nothing here writes anything.
 *
 * - Every week is filled only to its target (70% of its hours by default), so
 *   slack sits inside every week rather than at the end of the cycle.
 * - Routines, fixed tasks and the client-work reserve come off first; what is
 *   left of the target is the room for mini-projects.
 * - spreadCycle places tasks with a deadline on or before their due week.
 * - From week 3, cycleHealth flags mini-projects that are falling behind.
 */
import { parseISO } from "date-fns";
import { addDaysISO, type ISODate } from "./dates";
import { planMinutes } from "./plan";

export const CYCLE_WEEKS = 8;
export const MAX_CYCLE_PROJECTS = 3;
/** The on-track check starts in this cycle week. */
export const HEALTH_FROM_WEEK = 3;

/** Monday of each week in the cycle, week 1 first. */
export function cycleWeekStarts(startDate: ISODate, weeks: number): ISODate[] {
  return Array.from({ length: weeks }, (_, i) => addDaysISO(startDate, i * 7));
}

/** Last day (Sunday) of the cycle. */
export function cycleEndDate(startDate: ISODate, weeks: number): ISODate {
  return addDaysISO(startDate, weeks * 7 - 1);
}

/** Which cycle week (1-based) a date falls in: 0 before the cycle, weeks + 1 after it. */
export function cycleWeekOfDate(startDate: ISODate, weeks: number, date: ISODate): number {
  const days = Math.round((parseISO(date).getTime() - parseISO(startDate).getTime()) / 86_400_000);
  if (days < 0) return 0;
  return Math.min(weeks + 1, Math.floor(days / 7) + 1);
}

// ---------------------------------------------------------------------------
// Routines: an estimate of their minutes per week
// ---------------------------------------------------------------------------

export type RoutineEstimate = {
  duration_minutes: number;
  rule: string;
  times_per_period: number;
  interval: number;
  active: boolean;
  /** Set days, when the routine has them (any number of weekdays). */
  days_of_week?: readonly number[] | null;
};

/**
 * Typical minutes a week a routine takes. Used for the cycle grid, where the
 * weeks are in the future and no occurrences exist yet.
 */
export function routineWeekMinutes(routines: readonly RoutineEstimate[], cycleWeeks = CYCLE_WEEKS): number {
  let total = 0;
  for (const r of routines) {
    if (!r.active) continue;
    const times = Math.max(1, r.times_per_period);
    const every = Math.max(1, r.interval);
    let perWeek: number;
    switch (r.rule) {
      case "workday":
        perWeek = r.days_of_week?.length ? r.days_of_week.length : 5;
        break;
      case "weekly":
        perWeek = r.days_of_week?.length ? r.days_of_week.length : times / every;
        break;
      case "monthly":
        perWeek = (times * 12) / 52 / every;
        break;
      case "cycle":
        perWeek = times / Math.max(1, cycleWeeks);
        break;
      default:
        // custom / every N days
        perWeek = r.days_of_week?.length ? r.days_of_week.length : 7 / every;
    }
    total += perWeek * r.duration_minutes;
  }
  return Math.round(total);
}

// ---------------------------------------------------------------------------
// The capacity grid
// ---------------------------------------------------------------------------

export type CycleWeekCapacity = {
  week: number;
  weekStart: ISODate;
  hoursMinutes: number;
  /** hours × fill target. */
  targetMinutes: number;
  routineMinutes: number;
  fixedMinutes: number;
  reserveMinutes: number;
  /** What is left of the target for mini-projects. */
  roomMinutes: number;
};

export function cycleCapacity(input: {
  weekStarts: readonly ISODate[];
  /** Work hours per week. */
  hours: readonly number[];
  /** Client-work reserve hours per week. */
  reserve: readonly number[];
  routineMinutes: readonly number[];
  fixedMinutes?: readonly number[];
  fillTarget: number;
}): CycleWeekCapacity[] {
  return input.weekStarts.map((weekStart, i) => {
    const hoursMinutes = Math.max(0, Math.round((input.hours[i] ?? 0) * 60));
    const targetMinutes = Math.round(hoursMinutes * input.fillTarget);
    const reserveMinutes = Math.max(0, Math.round((input.reserve[i] ?? 0) * 60));
    // No hours means no routines that week either (a holiday).
    const routineMinutes = hoursMinutes === 0 ? 0 : Math.max(0, Math.round(input.routineMinutes[i] ?? 0));
    const fixedMinutes = Math.max(0, Math.round(input.fixedMinutes?.[i] ?? 0));
    return {
      week: i + 1,
      weekStart,
      hoursMinutes,
      targetMinutes,
      routineMinutes,
      fixedMinutes,
      reserveMinutes,
      roomMinutes: Math.max(0, targetMinutes - routineMinutes - fixedMinutes - reserveMinutes),
    };
  });
}

// ---------------------------------------------------------------------------
// spreadCycle
// ---------------------------------------------------------------------------

export type CycleProject = { id: string; slot: number | null; deadline: string | null };

export type CycleTask = {
  id: string;
  project_id: string | null;
  status: "backlog" | "planned" | "done" | "blocked" | "skipped";
  estimate_minutes: number | null;
  fixed_start: string | null;
  fixed_end: string | null;
  deadline: string | null;
  sort_order: number;
  created_at: string;
  cycle_week: number | null;
};

export type SpreadResult = {
  /** Week (1-based) for each placed task. */
  weekOf: Record<string, number>;
  /** Mini-project minutes per week (index 0 = week 1), done tasks included. */
  usedMinutes: number[];
  /** Weeks (1-based) that ended up past their room. */
  overWeeks: number[];
};

/** A task's deadline, or its project's when that is sooner. */
function effectiveDeadline(t: CycleTask, p: CycleProject | undefined): string | null {
  const d = [t.deadline, p?.deadline].filter((x): x is string => !!x).sort();
  return d[0] ?? null;
}

const projectOrder = (a: CycleProject, b: CycleProject) =>
  (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || (a.slot ?? 9) - (b.slot ?? 9) || a.id.localeCompare(b.id);

const taskOrder = (a: CycleTask, b: CycleTask) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/**
 * Spread the mini-projects' tasks across the cycle's weeks.
 *
 * Projects with the soonest deadline go first; each project's tasks keep
 * their order where they can (an earlier week with room beats going over). Each week gets a share of the work in proportion to its room,
 * so the work spreads through the cycle rather than piling into the first
 * weeks. A task with a deadline goes in or before its due week. When nothing
 * in reach has room, the task goes where there is most left and that week is
 * reported in `overWeeks`.
 *
 * Done tasks keep their week. With `fromWeek` (re-spreading a running cycle),
 * open tasks are placed from that week on.
 */
export function spreadCycle(input: {
  weekStarts: readonly ISODate[];
  room: readonly number[];
  projects: readonly CycleProject[];
  tasks: readonly CycleTask[];
  fromWeek?: number;
}): SpreadResult {
  const n = input.weekStarts.length;
  const from = Math.min(Math.max(1, input.fromWeek ?? 1), Math.max(1, n));
  const used = Array.from({ length: n }, () => 0);
  const weekOf: Record<string, number> = {};
  if (n === 0) return { weekOf, usedMinutes: used, overWeeks: [] };

  const room = input.weekStarts.map((_, i) => (i + 1 < from ? 0 : Math.max(0, input.room[i] ?? 0)));
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const mine = input.tasks.filter((t) => t.project_id && projectById.has(t.project_id) && t.status !== "blocked" && t.status !== "skipped");

  // Done tasks stay where they were.
  const open: CycleTask[] = [];
  for (const t of mine) {
    if (t.status === "done" && t.cycle_week) {
      weekOf[t.id] = t.cycle_week;
      used[t.cycle_week - 1] += planMinutes(t);
    } else if (t.status !== "done") {
      open.push(t);
    }
  }

  const total = open.reduce((s, t) => s + planMinutes(t), 0);
  const totalRoom = room.reduce((s, r) => s + r, 0);
  const share = totalRoom > 0 ? Math.min(1, total / totalRoom) : 1;
  const budget = room.map((r) => r * share);
  // Week-1-based due week for a deadline; past the cycle means no limit.
  const dueWeek = (deadline: string | null) => {
    if (!deadline) return n;
    const idx = input.weekStarts.findIndex((ws) => deadline <= addDaysISO(ws, 6));
    return idx === -1 ? n : Math.max(from, idx + 1);
  };

  for (const project of [...input.projects].sort(projectOrder)) {
    let prev = from;
    for (const t of open.filter((x) => x.project_id === project.id).sort(taskOrder)) {
      const mins = planMinutes(t);
      const due = dueWeek(effectiveDeadline(t, project));
      const lo = Math.min(prev, due);
      const hi = Math.max(lo, due);
      const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
      // A week with no room never takes work while another week in reach has some.
      const roomy = (ws: number[]) => {
        const withRoom = ws.filter((w) => room[w - 1] > 0);
        return withRoom.length > 0 ? withRoom : ws;
      };
      const inOrder = roomy(span(lo, hi));
      // Keeping the project's order is preferred, not required: an earlier week with room beats going over.
      const anyOrder = roomy(span(from, hi));
      const fitsBudget = (w: number) => used[w - 1] + mins <= budget[w - 1] + 0.5;
      const fitsRoom = (w: number) => used[w - 1] + mins <= room[w - 1];
      const week =
        inOrder.find(fitsBudget) ??
        inOrder.find(fitsRoom) ??
        anyOrder.find(fitsRoom) ??
        anyOrder.reduce((best, w) => (room[w - 1] - used[w - 1] > room[best - 1] - used[best - 1] ? w : best), anyOrder[0]);
      weekOf[t.id] = week;
      used[week - 1] += mins;
      prev = Math.max(prev, week);
    }
  }

  const overWeeks = used.flatMap((u, i) => (u > room[i] && i + 1 >= from ? [i + 1] : []));
  return { weekOf, usedMinutes: used, overWeeks };
}

/** Minutes per project per week (index 0 = week 1), from tasks' cycle weeks. */
export function projectWeekMinutes(tasks: readonly CycleTask[], projectId: string, weeks: number, weekOf?: Readonly<Record<string, number>>): number[] {
  const out = Array.from({ length: weeks }, () => 0);
  for (const t of tasks) {
    if (t.project_id !== projectId || t.status === "blocked" || t.status === "skipped") continue;
    const w = weekOf?.[t.id] ?? t.cycle_week;
    if (w && w >= 1 && w <= weeks) out[w - 1] += planMinutes(t);
  }
  return out;
}

// ---------------------------------------------------------------------------
// cycleHealth: the on-track check, from week 3
// ---------------------------------------------------------------------------

export type ProjectHealth<T extends CycleTask = CycleTask> = {
  projectId: string;
  done: number;
  total: number;
  /** Unfinished tasks the plan put in earlier weeks. */
  behind: T[];
  /** Minutes still to do. */
  remainingMinutes: number;
  /** Week (1-based) of the project's deadline, if any. */
  dueWeek: number | null;
  /** Room left from this week to the deadline (or the end), after the other projects' plans. */
  roomLeftMinutes: number;
  onTrack: boolean;
  /** The task that needs a slot this week. */
  needsSlot: T | null;
  /** A task from another project, planned this week, that could move to next week. */
  makeRoom: T | null;
};

/**
 * Compare done against planned for each mini-project. A project is behind
 * when tasks planned for earlier weeks are still open, or when what's left
 * no longer fits the room before its deadline. Returns one entry per project.
 */
export function cycleHealth<T extends CycleTask>(input: {
  currentWeek: number;
  weekStarts: readonly ISODate[];
  room: readonly number[];
  projects: readonly CycleProject[];
  tasks: readonly T[];
}): ProjectHealth<T>[] {
  const { currentWeek, weekStarts, room, projects } = input;
  const n = weekStarts.length;
  const tasks = input.tasks.filter((t) => t.status !== "blocked" && t.status !== "skipped" && !!t.project_id);
  const dueWeekOf = (d: string | null) => {
    if (!d) return null;
    const idx = weekStarts.findIndex((ws) => d <= addDaysISO(ws, 6));
    return idx === -1 ? null : idx + 1;
  };

  return projects.map((p) => {
    const mine = tasks.filter((t) => t.project_id === p.id).sort(taskOrder);
    const open = mine.filter((t) => t.status !== "done");
    const behind = open.filter((t) => t.cycle_week !== null && t.cycle_week < currentWeek);
    const remainingMinutes = open.reduce((s, t) => s + planMinutes(t), 0);
    const dueWeek = dueWeekOf(p.deadline);
    const last = Math.min(n, dueWeek ?? n);
    let roomLeft = 0;
    for (let w = Math.max(1, currentWeek); w <= last; w++) {
      const others = tasks
        .filter((t) => t.project_id !== p.id && t.status !== "done" && t.cycle_week === w)
        .reduce((s, t) => s + planMinutes(t), 0);
      roomLeft += Math.max(0, (room[w - 1] ?? 0) - others);
    }
    const fits = remainingMinutes <= roomLeft;
    const onTrack = behind.length === 0 && fits;
    const needsSlot = onTrack ? null : (behind[0] ?? open[0] ?? null);

    let makeRoom: T | null = null;
    if (needsSlot && currentWeek < n) {
      const projectById = new Map(projects.map((x) => [x.id, x]));
      const candidates = tasks.filter(
        (t) =>
          t.project_id !== p.id &&
          t.status !== "done" &&
          t.cycle_week === currentWeek &&
          !t.fixed_start &&
          !effectiveDeadline(t, projectById.get(t.project_id!)) ,
      );
      // Prefer a project with no deadline, then the latest task.
      makeRoom = candidates.sort((a, b) => taskOrder(b, a))[0] ?? null;
    }

    return {
      projectId: p.id,
      done: mine.length - open.length,
      total: mine.length,
      behind,
      remainingMinutes,
      dueWeek,
      roomLeftMinutes: roomLeft,
      onTrack,
      needsSlot,
      makeRoom,
    };
  });
}

// ---------------------------------------------------------------------------
// Brain dump and task lists: one task per line, with an optional time at the end
// ---------------------------------------------------------------------------

const TRAILING_TIME = /[\s,·–—-]+(\d+(?:[.,]\d+)?\s*h(?:ours?|rs?)?(?:\s*\d+\s*m(?:in(?:ute)?s?)?)?|\d+\s*m(?:in(?:ute)?s?)?)$/i;

/**
 * "Write page copy 1h 30m" → { title: "Write page copy", minutes: 90 }.
 * Bullets and blank lines are dropped; a line with no time has minutes null.
 */
export function parseTaskLines(text: string, maxLines = 50): { title: string; minutes: number | null }[] {
  const out: { title: string; minutes: number | null }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/^\s*(?:[-*•]|\d+[.)]|\[\s?\])\s+/, "").trim();
    if (!line) continue;
    let minutes: number | null = null;
    const m = TRAILING_TIME.exec(line);
    if (m) {
      const hours = parseTimeText(m[1]);
      if (hours !== null && hours > 0) {
        minutes = Math.min(24 * 60, Math.round(hours * 60));
        line = line.slice(0, m.index).trim();
      }
    }
    if (!line) continue;
    out.push({ title: line.slice(0, 500), minutes });
    if (out.length >= maxLines) break;
  }
  return out;
}

function parseTimeText(t: string): number | null {
  const s = t.toLowerCase().replace(",", ".").replace(/\s+/g, " ");
  const m = /^(?:(\d+(?:\.\d+)?)\s*h\w*)?\s*(?:(\d+)\s*m\w*)?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  return (m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) / 60 : 0);
}
