/**
 * Weekly planning: suggest a week, place it on days, and preview moves.
 *
 * Pure and framework-free. Nothing here writes anything: every function takes
 * tasks and capacity and returns a proposal the user keeps, skips or confirms.
 *
 * Rules (from the brief):
 * - Each area is filled to its target (70% of its hours by default), so slack
 *   sits inside every week.
 * - Fixed tasks and routine occurrences are always included and never moved.
 * - Deadlines are the only urgent thing; planned days are soft.
 * - Blocked tasks are never suggested.
 * - A move that pushes another task returns a preview; nothing moves silently.
 */
import { getISODay, parseISO } from "date-fns";
import { addDaysISO, weekDaysISO, weekStartISO, type ISODate } from "./dates";
import { dayHours, taskMinutes, weekHours } from "./capacity";
import type { UsualWeek } from "./hours";
import type { Impact } from "./tasks";

/** The fields planning needs; a database task row satisfies this. */
export type PlanTask = {
  id: string;
  title: string;
  area_id: string;
  status: "backlog" | "planned" | "done" | "blocked" | "skipped";
  planned_date: string | null;
  estimate_minutes: number | null;
  fixed_start: string | null;
  fixed_end: string | null;
  deadline: string | null;
  priority: number;
  impact: Impact | null;
  created_at: string;
  sort_order: number;
  cycle_id: string | null;
  cycle_week: number | null;
  routine_id: string | null;
  skip_count: number;
};

/** A task with no estimate is planned as this many minutes, so it still takes room. */
export const DEFAULT_PLAN_MINUTES = 30;

/** Minutes a task takes for planning: its fixed slot, else its estimate, else the default. */
export function planMinutes(task: Pick<PlanTask, "estimate_minutes" | "fixed_start" | "fixed_end">): number {
  return taskMinutes(task) || DEFAULT_PLAN_MINUTES;
}

const isFixed = (t: PlanTask) => !!t.fixed_start;
const isRoutine = (t: PlanTask) => !!t.routine_id;

// ---------------------------------------------------------------------------
// suggestWeek
// ---------------------------------------------------------------------------

export type SuggestReason = "fixed" | "routine" | "deadline" | "cycle" | "planned" | "priority" | "waiting";

export type Suggestion<T extends PlanTask = PlanTask> = {
  task: T;
  reason: SuggestReason;
  minutes: number;
  /** Fixed tasks and routines are always in; they can't be skipped. */
  locked: boolean;
  /** Suggested to keep. False for an already planned task that doesn't fit. */
  keep: boolean;
};

export type AreaWeekInput = {
  id: string;
  /** This week's hours for the area, in minutes. */
  availableMinutes: number;
  /** Minutes held back for client work (Work only); counts inside the target. */
  reserveMinutes?: number;
};

export type CycleInput = { id: string; start_date: ISODate; weeks: number };

export type AreaWeekPlan<T extends PlanTask = PlanTask> = {
  areaId: string;
  availableMinutes: number;
  targetMinutes: number;
  reserveMinutes: number;
  /** In the order they were picked: locked first, then deadlines, cycle, priority. */
  suggestions: Suggestion<T>[];
  /** Backlog tasks that didn't fit, best first: for Swap and "Add from backlog". */
  more: Suggestion<T>[];
};

/** Which cycle week (1-based) `weekStart` is, or null if outside the cycle. */
export function cycleWeekOf(cycle: CycleInput, weekStart: ISODate): number | null {
  const days = Math.round((parseISO(weekStart).getTime() - parseISO(cycle.start_date).getTime()) / 86_400_000);
  const week = Math.floor(days / 7) + 1;
  return days >= 0 && week <= cycle.weeks ? week : null;
}

const IMPACT_RANK: Record<Impact, number> = { high: 0, medium: 1, low: 2 };

/** Backlog order for planning: priority (1 first), then impact, then oldest. */
export function byPriorityThenAge(a: PlanTask, b: PlanTask): number {
  return (
    a.priority - b.priority ||
    IMPACT_RANK[a.impact ?? "medium"] - IMPACT_RANK[b.impact ?? "medium"] ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Suggest what goes into a week, per area, filling each up to its target:
 * 1. Fixed tasks and routine occurrences already in the week (always in).
 *    The client-work reserve is held inside the target too.
 * 2. Tasks with a deadline in or before the week (kept even past the target:
 *    deadlines are the one urgent thing, and the bar shows the overflow).
 * 3. Tasks the cycle assigned to this week.
 * 4. Tasks already planned in the week (your own choices).
 * 5. The rest of the backlog by priority, then waiting longest.
 *
 * `tasks` may hold anything: done, blocked and tasks planned in other weeks
 * are ignored.
 */
export function suggestWeek<T extends PlanTask>(input: {
  weekStart: ISODate;
  tasks: readonly T[];
  areas: readonly AreaWeekInput[];
  fillTarget: number;
  cycles?: readonly CycleInput[];
}): AreaWeekPlan<T>[] {
  const { weekStart, tasks, areas, fillTarget, cycles = [] } = input;
  const weekEnd = addDaysISO(weekStart, 6);
  const inWeek = (d: string | null) => !!d && d >= weekStart && d <= weekEnd;
  const cycleWeek = new Map(cycles.map((c) => [c.id, cycleWeekOf(c, weekStart)]));
  const assignedHere = (t: T) => !!t.cycle_id && t.cycle_week !== null && cycleWeek.get(t.cycle_id) === t.cycle_week;

  return areas.map((area) => {
    const available = Math.max(0, Math.round(area.availableMinutes));
    const target = Math.round(available * fillTarget);
    const reserve = Math.min(Math.max(0, Math.round(area.reserveMinutes ?? 0)), target);
    const mine = tasks.filter((t) => t.area_id === area.id && t.status !== "done" && t.status !== "blocked" && t.status !== "skipped");

    const suggestions: Suggestion<T>[] = [];
    const more: Suggestion<T>[] = [];
    let used = reserve;
    const add = (task: T, reason: SuggestReason, opts: { locked?: boolean; force?: boolean } = {}) => {
      const minutes = planMinutes(task);
      const fits = used + minutes <= target;
      if (opts.locked || opts.force || fits) {
        suggestions.push({ task, reason, minutes, locked: !!opts.locked, keep: true });
        used += minutes;
      } else if (task.status === "planned") {
        // Already on a day this week but past the target: show it, suggest skipping.
        suggestions.push({ task, reason, minutes, locked: false, keep: false });
      } else {
        more.push({ task, reason, minutes, locked: false, keep: false });
      }
    };

    const planned = mine.filter((t) => t.status === "planned" && inWeek(t.planned_date));
    const backlog = mine.filter((t) => t.status === "backlog");
    const taken = new Set<string>();
    const take = (list: readonly T[], reason: SuggestReason | ((t: T) => SuggestReason), opts: { locked?: boolean; force?: boolean } = {}) => {
      for (const t of list) {
        if (taken.has(t.id)) continue;
        taken.add(t.id);
        add(t, typeof reason === "function" ? reason(t) : reason, opts);
      }
    };

    // 1. Always in.
    take(
      planned.filter((t) => isFixed(t) || isRoutine(t)).sort((a, b) => (a.fixed_start ?? a.planned_date ?? "").localeCompare(b.fixed_start ?? b.planned_date ?? "")),
      (t) => (isFixed(t) ? "fixed" : "routine"),
      { locked: true },
    );
    // 2. Deadlines in or before this week, soonest first.
    const pool = [...planned, ...backlog].filter((t) => !taken.has(t.id));
    take(
      pool.filter((t) => t.deadline && t.deadline <= weekEnd).sort((a, b) => a.deadline!.localeCompare(b.deadline!) || byPriorityThenAge(a, b)),
      "deadline",
      { force: true },
    );
    // 3. The cycle's plan for this week.
    take(pool.filter(assignedHere).sort(byPriorityThenAge), "cycle");
    // 4. Already planned in this week, in day order.
    take(
      planned.filter((t) => !taken.has(t.id)).sort((a, b) => a.planned_date!.localeCompare(b.planned_date!) || a.sort_order - b.sort_order),
      "planned",
    );
    // 5. The backlog: priority, then waiting longest.
    take(
      backlog.filter((t) => !taken.has(t.id)).sort(byPriorityThenAge),
      (t) => (t.priority === 1 || t.impact === "high" ? "priority" : "waiting"),
    );

    return { areaId: area.id, availableMinutes: available, targetMinutes: target, reserveMinutes: reserve, suggestions, more };
  });
}

/** Minutes the kept suggestions add up to (plus the reserve). */
export function keptMinutes(plan: Pick<AreaWeekPlan, "suggestions" | "reserveMinutes">, keep: (s: Suggestion) => boolean = (s) => s.keep): number {
  return plan.reserveMinutes + plan.suggestions.filter((s) => s.locked || keep(s)).reduce((sum, s) => sum + s.minutes, 0);
}

// ---------------------------------------------------------------------------
// Day capacity and placing a week's tasks on days
// ---------------------------------------------------------------------------

export type AreaDays = {
  id: string;
  usualWeek: UsualWeek;
  /** This week's hours for the area. */
  weekHours: number;
  /** Per-day overrides (capacity_days), by date. */
  dayOverrides?: Readonly<Record<string, number>>;
};

/** Available minutes for one area on one day: the day's hours, before any task. */
export function dayAvailableMinutes(area: AreaDays, date: ISODate): number {
  return Math.round(dayHours(date, area.usualWeek, area.weekHours, area.dayOverrides?.[date]) * 60);
}

/** Minutes already planned for an area on a day (done tasks count: they used the time). */
export function dayUsedMinutes(tasks: readonly PlanTask[], areaId: string, date: ISODate, exclude?: ReadonlySet<string>): number {
  return tasks
    .filter((t) => t.area_id === areaId && t.planned_date === date && t.status !== "blocked" && t.status !== "backlog" && t.status !== "skipped" && !exclude?.has(t.id))
    .reduce((sum, t) => sum + planMinutes(t), 0);
}

export type Placement = { taskId: string; date: ISODate };

/**
 * Put a week's kept tasks on days. Tasks that already have a day in the week
 * keep it; each new task goes on the day with the most free time for its area
 * (from `from` onwards), and a deadline task goes on or before its deadline when
 * it can. Fixed tasks and routines are never moved. Pure: returns placements.
 */
export function placeWeek<T extends PlanTask>(input: {
  weekStart: ISODate;
  /** Tasks to put on days, in priority order. */
  tasks: readonly T[];
  /** Everything else already on days this week (for free time). */
  existing: readonly PlanTask[];
  areas: readonly AreaDays[];
  /** First day that can take tasks (today, when planning the current week). */
  from?: ISODate;
}): Placement[] {
  const days = weekDaysISO(input.weekStart).filter((d) => !input.from || d >= input.from);
  if (days.length === 0) return [];
  const areaById = new Map(input.areas.map((a) => [a.id, a]));
  const ids = new Set(input.tasks.map((t) => t.id));
  const free = new Map<string, number>();
  const key = (areaId: string, d: string) => `${areaId}|${d}`;
  for (const a of input.areas) {
    for (const d of days) {
      free.set(key(a.id, d), dayAvailableMinutes(a, d) - dayUsedMinutes(input.existing, a.id, d, ids));
    }
  }

  const out: Placement[] = [];
  const order = [...input.tasks].sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
  for (const t of order) {
    if (isFixed(t) || isRoutine(t)) continue;
    const mins = planMinutes(t);
    if (t.planned_date && days.includes(t.planned_date)) {
      free.set(key(t.area_id, t.planned_date), (free.get(key(t.area_id, t.planned_date)) ?? 0) - mins);
      continue;
    }
    if (!areaById.has(t.area_id)) continue;
    const before = t.deadline ? days.filter((d) => d <= t.deadline!) : [];
    const candidates = before.length > 0 ? before : days;
    // Most free time wins; ties go to the earlier day.
    let best = candidates[0];
    for (const d of candidates) if ((free.get(key(t.area_id, d)) ?? 0) > (free.get(key(t.area_id, best)) ?? 0)) best = d;
    free.set(key(t.area_id, best), (free.get(key(t.area_id, best)) ?? 0) - mins);
    out.push({ taskId: t.id, date: best });
  }
  return out;
}

// ---------------------------------------------------------------------------
// previewMove
// ---------------------------------------------------------------------------

export type MoveTarget = { kind: "day"; date: ISODate } | { kind: "backlog" };

export type ChainStep<T extends PlanTask = PlanTask> = {
  task: T;
  from: ISODate;
  /** A day, or "next-week" when no day in reach has room after 3 levels. */
  to: ISODate | "next-week";
};

export type MovePreview<T extends PlanTask = PlanTask> = {
  /** True when the target day has room (or the target is the backlog). */
  fits: boolean;
  availableMinutes: number;
  /** Planned on the target day, with the moved task. */
  plannedMinutes: number;
  overMinutes: number;
  /** Free on the target day after the move (0 when over). */
  freeMinutes: number;
  /** The task suggested to make room, and where it would go. */
  bump: ChainStep<T> | null;
  /** Knock-on moves after the bump, up to 3 levels (the bump is the first). */
  chain: ChainStep<T>[];
  /** Other tasks that could be bumped instead (for "Pick another"). */
  alternatives: T[];
  /** Minutes still over on the target day after the bump (0 when it makes enough room). */
  overAfterBump: number;
  /** Fixed tasks can't be moved: the preview says so and nothing else. */
  blockedReason: "fixed" | null;
};

const MAX_CHAIN = 3;

/** Can this task be bumped to make room? Not fixed, no deadline, not a routine, not done. */
export function isBumpable(t: PlanTask): boolean {
  return !isFixed(t) && !t.deadline && !isRoutine(t) && t.status === "planned";
}

/** Bump order: lowest priority first (3 before 1), then latest in the day's order. */
function bumpOrder(a: PlanTask, b: PlanTask): number {
  return b.priority - a.priority || b.sort_order - a.sort_order;
}

/**
 * What happens if `task` moves to a day or the backlog. Over the day's
 * available minutes, it suggests one task to bump (lowest priority, no
 * deadline, not fixed, latest in the day's order) and where it goes: the next
 * day with room among `horizon`. If no day has room, the bump lands on the next
 * day and pushes again, up to 3 levels, after which it offers next week.
 */
export function previewMove<T extends PlanTask>(input: {
  task: T;
  target: MoveTarget;
  tasks: readonly T[];
  area: AreaDays;
  /** Days a bumped task may go to, in order (e.g. the rest of the week). */
  horizon: readonly ISODate[];
  /** Choose a different task to bump instead of the suggested one. */
  bumpId?: string | null;
}): MovePreview<T> {
  const { task, target, area, horizon } = input;
  const empty = { bump: null, chain: [], alternatives: [] as T[], overAfterBump: 0 };
  if (isFixed(task)) {
    return { fits: false, availableMinutes: 0, plannedMinutes: 0, overMinutes: 0, freeMinutes: 0, blockedReason: "fixed", ...empty };
  }
  if (target.kind === "backlog") {
    return { fits: true, availableMinutes: 0, plannedMinutes: 0, overMinutes: 0, freeMinutes: 0, blockedReason: null, ...empty };
  }

  // Work on a copy where the task already sits on the target day.
  let state: T[] = input.tasks.filter((t) => t.id !== task.id);
  state.push({ ...task, status: "planned", planned_date: target.date, sort_order: Number.MAX_SAFE_INTEGER });
  const available = dayAvailableMinutes(area, target.date);
  const planned = dayUsedMinutes(state, area.id, target.date);
  const over = Math.max(0, planned - available);
  const base = { availableMinutes: available, plannedMinutes: planned, overMinutes: over, freeMinutes: Math.max(0, available - planned), blockedReason: null };
  if (over === 0) return { fits: true, ...base, ...empty };

  const candidatesOn = (date: string, skip: ReadonlySet<string>) =>
    state.filter((t) => t.area_id === area.id && t.planned_date === date && isBumpable(t) && !skip.has(t.id)).sort(bumpOrder);

  const protectedIds = new Set([task.id]);
  const alternatives = candidatesOn(target.date, protectedIds);
  const first = (input.bumpId && alternatives.find((t) => t.id === input.bumpId)) || alternatives[0];
  if (!first) return { fits: false, ...base, ...empty, overAfterBump: over };

  const chain: ChainStep<T>[] = [];
  let moving: T = first;
  let from = target.date;
  for (let level = 1; ; level++) {
    const later = horizon.filter((d) => d > from);
    const mins = planMinutes(moving);
    const roomy = later.find((d) => dayUsedMinutes(state, area.id, d, new Set([moving.id])) + mins <= dayAvailableMinutes(area, d));
    if (roomy || later.length === 0 || level >= MAX_CHAIN) {
      const to = roomy ?? "next-week";
      chain.push({ task: moving, from, to });
      break;
    }
    // No day has room: it lands on the next day, which then has to push something.
    const next = later[0];
    chain.push({ task: moving, from, to: next });
    protectedIds.add(moving.id);
    state = state.map((t) => (t.id === moving.id ? { ...t, planned_date: next, sort_order: Number.MAX_SAFE_INTEGER } : t));
    if (dayUsedMinutes(state, area.id, next) <= dayAvailableMinutes(area, next)) break;
    const nextBump = candidatesOn(next, protectedIds)[0];
    if (!nextBump) break;
    moving = nextBump;
    from = next;
  }

  return {
    fits: false,
    ...base,
    bump: chain[0],
    chain,
    alternatives: alternatives.filter((t) => t.id !== first.id),
    overAfterBump: Math.max(0, over - planMinutes(first)),
  };
}

// ---------------------------------------------------------------------------
// Rollover: the evening review and the morning check-in
// ---------------------------------------------------------------------------

/** After this many pushes, the review asks "break it down or let it go?". */
export const SKIP_PROMPT_AT = 3;

/**
 * Tasks waiting for a decision. Nothing rolls automatically: an open task
 * whose planned day has passed (or is today, in the evening) waits here until
 * you decide. Routine occurrences follow their own missed rule instead, and
 * fixed tasks simply pass (they are never moved for you).
 */
export function reviewTasks<T extends PlanTask>(tasks: readonly T[], today: ISODate, when: "evening" | "morning"): T[] {
  return tasks
    .filter(
      (t) =>
        t.status === "planned" &&
        !!t.planned_date &&
        (when === "evening" ? t.planned_date <= today : t.planned_date < today) &&
        !isRoutine(t) &&
        !isFixed(t),
    )
    .sort((a, b) => a.planned_date!.localeCompare(b.planned_date!) || a.sort_order - b.sort_order);
}

/** Moving a task off its planned day to a later day or the backlog counts as a push. */
export function countsAsPush(task: Pick<PlanTask, "planned_date" | "routine_id">, to: ISODate | null): boolean {
  if (task.routine_id || !task.planned_date) return false;
  return to === null || to > task.planned_date;
}

export function shouldAskBreakDown(task: Pick<PlanTask, "skip_count">): boolean {
  return task.skip_count >= SKIP_PROMPT_AT;
}

/**
 * Days to offer when moving a task in a review: up to `count` days from
 * `from` (tomorrow, usually) where the area has any hours, with the free
 * minutes each would have left.
 */
export function dayOptions(input: {
  tasks: readonly PlanTask[];
  area: AreaDays | ((date: ISODate) => AreaDays);
  from: ISODate;
  until: ISODate;
  minutes: number;
  excludeTaskId?: string;
}): { date: ISODate; availableMinutes: number; freeMinutes: number; fits: boolean }[] {
  const out = [];
  for (let d = input.from; d <= input.until; d = addDaysISO(d, 1)) {
    const area = typeof input.area === "function" ? input.area(d) : input.area;
    const available = dayAvailableMinutes(area, d);
    const used = dayUsedMinutes(input.tasks, area.id, d, input.excludeTaskId ? new Set([input.excludeTaskId]) : undefined);
    out.push({ date: d, availableMinutes: available, freeMinutes: available - used - input.minutes, fits: used + input.minutes <= available });
  }
  return out.map((o) => ({ ...o, freeMinutes: Math.max(0, o.freeMinutes) }));
}

/** Monday of the week after `date`. */
export function nextWeekStart(date: ISODate): ISODate {
  return addDaysISO(date, 8 - getISODay(parseISO(date)));
}

// ---------------------------------------------------------------------------
// Areas with their hours across several weeks
// ---------------------------------------------------------------------------

export type PlanArea = {
  id: string;
  name: string;
  colour: string;
  usualWeek: UsualWeek;
  /** Saved hours per week_start (capacity_weeks), when there is a row. */
  savedHours: Record<string, number>;
  /** Saved client-work reserve per week_start. */
  savedReserve: Record<string, number>;
  /** Per-day overrides (capacity_days) in the loaded range. */
  dayOverrides: Record<string, number>;
};

/** An area's capacity for the week containing `date`. */
export function areaDaysFor(area: PlanArea, date: ISODate): AreaDays {
  const week = weekStartISO(date);
  return { id: area.id, usualWeek: area.usualWeek, weekHours: weekHours(area.usualWeek, area.savedHours[week]).hours, dayOverrides: area.dayOverrides };
}
