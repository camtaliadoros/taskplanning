/**
 * Routines: which days a repeating routine falls on, and what happens when one is missed.
 * Pure and framework-free.
 *
 * Each day a routine falls on becomes one task row ("a copy") with routine_id and an
 * occurrence_key. The database allows only one row per (routine, key), so inserting the
 * same copies again does nothing: routines never stack. The keys are:
 * - a date ("2026-12-16") for routines on set days, work days, every few days and monthly on a set day;
 * - a week and a number ("2026-W51-1") for "a few times a week, any day";
 * - a month ("2026-12") for "once a month, any day".
 *
 * Copies are always planned for a day, so they never sit in the backlog. A missed copy
 * is skipped or moved once (missedAction), never flagged or counted as pushed.
 */
import { differenceInCalendarMonths, getDate, getISODay, getISOWeek, getISOWeekYear, parseISO } from "date-fns";
import { addDaysISO, weekDaysISO, weekStartISO, type ISODate } from "./dates";

export type RoutineRule = "workday" | "weekly" | "monthly" | "cycle" | "custom" | "every_n_days";
export type RoutineDayMode = "set_day" | "any_day";
export type MissedPolicy = "skip" | "move_once";

export type RoutineSchedule = {
  id: string;
  rule: RoutineRule;
  /** Every N weeks (weekly), N months (monthly) or N days (every_n_days). */
  interval: number;
  /** How many times per period, for "any day" routines. */
  times_per_period: number;
  day_mode: RoutineDayMode;
  /** ISO weekdays, Monday = 1 ... Sunday = 7. */
  days_of_week: number[];
  starts_on: ISODate;
  active: boolean;
};

export type Occurrence = { routineId: string; key: string; date: ISODate };

export type OccurrenceContext = {
  /** The first day new copies may go on, usually today. Earlier days get nothing new. */
  from?: ISODate;
  /** ISO weekdays the routine's area normally works, for "every work day". Default Monday to Friday. */
  workdays?: number[];
  /** Free minutes per day, used to place "any day" routines on the roomiest days. Missing days count as 0. */
  freeMinutes?: Record<ISODate, number>;
  /** For "every few days": the date of the last copy done or skipped. */
  lastDate?: ISODate | null;
  /** For "every few days": an open copy already exists, so no new one is made. */
  hasOpenCopy?: boolean;
};

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MON_TO_FRI = [1, 2, 3, 4, 5];

/** "2026-W51": the ISO week of a date (weeks start Monday). */
export function isoWeekKey(date: ISODate): string {
  const d = parseISO(date);
  return `${getISOWeekYear(d)}-W${String(getISOWeek(d)).padStart(2, "0")}`;
}

/** The copies of one routine in the week starting `weekStart` (a Monday). */
export function routineOccurrences(r: RoutineSchedule, weekStart: ISODate, ctx: OccurrenceContext = {}): Occurrence[] {
  if (!r.active) return [];
  const earliest = maxDate(r.starts_on, ctx.from);
  const days = weekDaysISO(weekStart).filter((d) => d >= earliest);
  if (days.length === 0) return [];
  const at = (date: ISODate, key: string = date): Occurrence => ({ routineId: r.id, key, date });
  const interval = Math.max(1, r.interval);

  switch (r.rule) {
    case "workday": {
      const workdays = ctx.workdays ?? MON_TO_FRI;
      return days.filter((d) => workdays.includes(isoDay(d))).map((d) => at(d));
    }

    case "weekly": {
      const weeksIn = weeksBetween(weekStartISO(r.starts_on), weekStart);
      if (weeksIn < 0 || weeksIn % interval !== 0) return [];
      if (r.day_mode === "set_day") {
        return days.filter((d) => r.days_of_week.includes(isoDay(d))).map((d) => at(d));
      }
      const week = isoWeekKey(weekStart);
      return pickRoomiestDays(days, r.times_per_period, ctx.freeMinutes).map((d, i) => at(d, `${week}-${i + 1}`));
    }

    case "every_n_days": {
      if (ctx.hasOpenCopy) return [];
      const due = ctx.lastDate ? addDaysISO(ctx.lastDate, interval) : r.starts_on;
      // Still due if its day has passed: it goes on the first day it can.
      const date = due < days[0] ? days[0] : due;
      return days.includes(date) ? [at(date)] : [];
    }

    case "monthly": {
      const monthOk = (d: ISODate) => {
        const months = differenceInCalendarMonths(parseISO(d), parseISO(r.starts_on));
        return months >= 0 && months % interval === 0;
      };
      // Only the first seven days of a month count, so it lands once a month.
      const firstWeek = days.filter((d) => getDate(parseISO(d)) <= 7 && monthOk(d));
      if (r.day_mode === "set_day") {
        const weekday = r.days_of_week[0];
        return firstWeek.filter((d) => isoDay(d) === weekday).map((d) => at(d));
      }
      const byMonth = new Map<string, ISODate[]>();
      for (const d of firstWeek) byMonth.set(d.slice(0, 7), [...(byMonth.get(d.slice(0, 7)) ?? []), d]);
      return [...byMonth].flatMap(([month, ds]) => pickRoomiestDays(ds, 1, ctx.freeMinutes).map((d) => at(d, month)));
    }

    // Cycle routines arrive with cycles (Phase 4); custom has no rule yet.
    case "cycle":
    case "custom":
      return [];
  }
}

/**
 * Pick `count` days with the most free time, spreading them out: a day next to one
 * already picked is only used when nothing else is left. Returned in date order.
 */
export function pickRoomiestDays(days: readonly ISODate[], count: number, freeMinutes: Record<ISODate, number> = {}): ISODate[] {
  const n = Math.min(Math.max(0, count), days.length);
  const free = (d: ISODate) => freeMinutes[d] ?? 0;
  const byRoom = [...days].sort((a, b) => free(b) - free(a) || a.localeCompare(b));
  const picked: ISODate[] = [];
  while (picked.length < n) {
    const left = byRoom.filter((d) => !picked.includes(d));
    const apart = left.find((d) => !picked.some((p) => Math.abs(daysBetween(p, d)) === 1));
    picked.push(apart ?? left[0]);
  }
  return picked.sort();
}

export type MissedAction = { kind: "skip" } | { kind: "move"; to: ISODate };

/**
 * What to do with an open routine copy whose day has passed. "Skip it" marks it skipped.
 * "Move it once" moves it to the first day from today with room for it (within a week,
 * else today), unless it was already moved, in which case it is skipped.
 */
export function missedAction(
  copy: { routine_moved: boolean },
  policy: MissedPolicy,
  today: ISODate,
  durationMinutes = 0,
  freeMinutes: Record<ISODate, number> = {},
): MissedAction {
  if (policy === "skip" || copy.routine_moved) return { kind: "skip" };
  for (let i = 0; i < 7; i++) {
    const day = addDaysISO(today, i);
    if ((freeMinutes[day] ?? 0) >= durationMinutes) return { kind: "move", to: day };
  }
  return { kind: "move", to: today };
}

/** The schedule in words: "Every day except Wed", "Every 3 days", "2 times a week". */
export function describeRoutine(r: Pick<RoutineSchedule, "rule" | "interval" | "times_per_period" | "day_mode" | "days_of_week">): string {
  const interval = Math.max(1, r.interval);
  const days = [...new Set(r.days_of_week)].filter((d) => d >= 1 && d <= 7).sort();
  switch (r.rule) {
    case "workday":
      return "Every work day";
    case "every_n_days":
      return interval === 1 ? "Every day" : `Every ${interval} days`;
    case "weekly": {
      if (r.day_mode === "set_day") {
        if (interval > 1) return `Every ${interval} weeks on ${listDays(days)}`;
        return weekdaysInWords(days);
      }
      const times = Math.max(1, r.times_per_period);
      const howOften = times === 1 ? "Once" : `${times} times`;
      return interval === 1 ? `${howOften} a week` : `${howOften} every ${interval} weeks`;
    }
    case "monthly": {
      const every = interval === 1 ? "of the month" : `every ${interval} months`;
      if (r.day_mode === "set_day" && days.length > 0) return `First ${WEEKDAY_NAMES[days[0] - 1]} ${every}`;
      return interval === 1 ? "Once a month" : `Once every ${interval} months`;
    }
    case "cycle":
      return "Each cycle";
    case "custom":
      return "Custom";
  }
}

/** Roughly how many minutes a routine takes in an average week, for area totals. */
export function weeklyMinutes(
  r: Pick<RoutineSchedule, "rule" | "interval" | "times_per_period" | "day_mode" | "days_of_week" | "active">,
  durationMinutes: number,
  workdays: number[] = MON_TO_FRI,
): number {
  if (!r.active) return 0;
  const interval = Math.max(1, r.interval);
  const perWeek = (() => {
    switch (r.rule) {
      case "workday":
        return workdays.length;
      case "weekly":
        return (r.day_mode === "set_day" ? new Set(r.days_of_week).size : Math.max(1, r.times_per_period)) / interval;
      case "every_n_days":
        return 7 / interval;
      case "monthly":
        return 12 / 52 / interval;
      case "cycle":
      case "custom":
        return 0;
    }
  })();
  return Math.round(perWeek * durationMinutes);
}

function weekdaysInWords(days: number[]): string {
  if (days.length === 7) return "Every day";
  if (days.length === 6) return `Every day except ${WEEKDAY_NAMES[[1, 2, 3, 4, 5, 6, 7].find((d) => !days.includes(d))! - 1]}`;
  if (days.join() === "1,2,3,4,5") return "Weekdays";
  if (days.join() === "6,7") return "Weekends";
  if (days.length === 1) return `Every ${WEEKDAY_NAMES[days[0] - 1]}`;
  return listDays(days);
}

function listDays(days: number[]): string {
  return days.map((d) => WEEKDAY_NAMES[d - 1]).join(", ");
}

function isoDay(date: ISODate): number {
  return getISODay(parseISO(date));
}

function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
}

function weeksBetween(fromMonday: ISODate, toMonday: ISODate): number {
  return Math.round(daysBetween(fromMonday, toMonday) / 7);
}

function maxDate(a: ISODate, b?: ISODate): ISODate {
  return b && b > a ? b : a;
}


export type RoutineToPlan = RoutineSchedule & {
  title: string;
  area_id: string;
  duration_minutes: number;
  missed_policy: MissedPolicy;
};

/** A routine copy already on the plan (any status). */
export type RoutineCopy = {
  id: string;
  routine_id: string;
  occurrence_key: string;
  planned_date: ISODate | null;
  status: string;
  routine_moved: boolean;
  /** The London day it was ticked off, for done copies. */
  done_on: ISODate | null;
};

export type NewRoutineCopy = {
  routine_id: string;
  occurrence_key: string;
  planned_date: ISODate;
  title: string;
  area_id: string;
  estimate_minutes: number;
};

export type RoutineCopyPlan = {
  /** Open copies from earlier days to mark skipped. */
  skip: string[];
  /** Open copies from earlier days to move once. */
  move: { id: string; to: ISODate }[];
  /** New copies to add. */
  insert: NewRoutineCopy[];
};

/**
 * Bring routine copies up to date for the given weeks: deal with yesterday's missed
 * copies, then add any copies that are missing. Pure; running it again on its own
 * result changes nothing, so routines never stack.
 *
 * `freeMinutes` is per area, per day: the area's hours that day minus what is planned.
 */
export function planRoutineCopies(input: {
  routines: readonly RoutineToPlan[];
  copies: readonly RoutineCopy[];
  today: ISODate;
  weekStarts: readonly ISODate[];
  workdaysByArea?: Record<string, number[]>;
  freeMinutes?: Record<string, Record<ISODate, number>>;
}): RoutineCopyPlan {
  const { routines, today } = input;
  const free: Record<string, Record<ISODate, number>> = {};
  for (const [area, days] of Object.entries(input.freeMinutes ?? {})) free[area] = { ...days };
  const take = (area: string, day: ISODate, minutes: number) => {
    free[area] = free[area] ?? {};
    free[area][day] = (free[area][day] ?? 0) - minutes;
  };

  const plan: RoutineCopyPlan = { skip: [], move: [], insert: [] };
  const byId = new Map(routines.map((r) => [r.id, r]));
  // The copies as they will stand after the missed ones are dealt with.
  const copies = input.copies.map((c) => ({ ...c }));

  for (const c of copies) {
    if (c.status !== "planned" || !c.planned_date || c.planned_date >= today) continue;
    const r = byId.get(c.routine_id);
    const action = missedAction(c, r?.missed_policy ?? "skip", today, r?.duration_minutes ?? 0, r ? free[r.area_id] : {});
    if (action.kind === "skip") {
      plan.skip.push(c.id);
      c.status = "skipped";
    } else {
      plan.move.push({ id: c.id, to: action.to });
      c.planned_date = action.to;
      c.routine_moved = true;
      if (r) take(r.area_id, action.to, r.duration_minutes);
    }
  }

  const ordered = [...routines].sort((a, b) => b.duration_minutes - a.duration_minutes || a.id.localeCompare(b.id));
  for (const r of ordered) {
    const mine = copies.filter((c) => c.routine_id === r.id);
    const keys = new Set(mine.map((c) => c.occurrence_key));
    const lastDate =
      mine
        .map((c) => (c.status === "done" ? c.done_on ?? c.planned_date : c.status === "skipped" ? c.planned_date : null))
        .filter((d): d is ISODate => !!d)
        .sort()
        .at(-1) ?? null;
    let hasOpenCopy = mine.some((c) => c.status === "planned");

    for (const weekStart of input.weekStarts) {
      const occ = routineOccurrences(r, weekStart, {
        from: today,
        workdays: input.workdaysByArea?.[r.area_id],
        freeMinutes: free[r.area_id],
        lastDate,
        hasOpenCopy,
      });
      for (const o of occ) {
        if (keys.has(o.key)) continue;
        keys.add(o.key);
        plan.insert.push({
          routine_id: r.id,
          occurrence_key: o.key,
          planned_date: o.date,
          title: r.title,
          area_id: r.area_id,
          estimate_minutes: r.duration_minutes,
        });
        take(r.area_id, o.date, r.duration_minutes);
        if (r.rule === "every_n_days") hasOpenCopy = true;
      }
    }
  }
  return plan;
}
