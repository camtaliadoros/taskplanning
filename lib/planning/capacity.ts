/**
 * Capacity: how much time an area has in a week or a day, and how full it is.
 * Pure and framework-free. Fixed tasks always consume their time.
 */
import { getISODay, parseISO } from "date-fns";
import { type ISODate } from "./dates";
import { WEEKDAYS, weekTotal, type UsualWeek } from "./hours";

export type CapacityTask = {
  estimate_minutes: number | null;
  fixed_start: string | null;
  fixed_end: string | null;
};

/** Minutes a task takes: a fixed slot's length, else its estimate, else 0. */
export function taskMinutes(task: CapacityTask): number {
  if (task.fixed_start && task.fixed_end) {
    const mins = Math.round((Date.parse(task.fixed_end) - Date.parse(task.fixed_start)) / 60000);
    if (mins > 0) return mins;
  }
  return task.estimate_minutes ?? 0;
}

export function sumMinutes(tasks: readonly CapacityTask[]): number {
  return tasks.reduce((sum, t) => sum + taskMinutes(t), 0);
}

/** Week hours for an area: the saved row for that week, else the usual week. */
export function weekHours(usualWeek: UsualWeek, saved: number | null | undefined): { hours: number; fromUsual: boolean } {
  if (saved !== null && saved !== undefined) return { hours: Number(saved), fromUsual: false };
  return { hours: weekTotal(usualWeek), fromUsual: true };
}

/**
 * Hours for one day. A per-day override wins. Otherwise the week's hours are
 * spread across the days the area normally has time, in the same proportions
 * as the usual week (so a week cut from 12h to 6h halves each work day).
 */
export function dayHours(date: ISODate, usualWeek: UsualWeek, weekHoursValue: number, override?: number | null): number {
  if (override !== null && override !== undefined) return Number(override);
  const usualTotal = weekTotal(usualWeek);
  const day = WEEKDAYS[getISODay(parseISO(date)) - 1];
  if (usualTotal > 0) return round2((usualWeek[day] / usualTotal) * weekHoursValue);
  return round2(weekHoursValue / 7);
}

export type Fill = {
  availableMinutes: number;
  targetMinutes: number;
  plannedMinutes: number;
  /** Minutes left before reaching the available hours (never negative). */
  freeMinutes: number;
  /** Minutes planned beyond the available hours. */
  overMinutes: number;
  /** For the bar: percentages of the bar's full width. */
  bar: { fillPct: number; overPct: number; targetPct: number; availablePct: number };
};

/**
 * How full an area is. The bar's width is the available hours, or the planned
 * time when that is more; the dark line marks the fill target (70% by default),
 * and anything past the available hours shows as a soft hatch.
 */
export function fill(availableMinutes: number, plannedMinutes: number, fillTarget: number): Fill {
  const available = Math.max(0, Math.round(availableMinutes));
  const planned = Math.max(0, Math.round(plannedMinutes));
  const target = Math.round(available * fillTarget);
  const scale = Math.max(available, planned, 1);
  const within = Math.min(planned, available);
  return {
    availableMinutes: available,
    targetMinutes: target,
    plannedMinutes: planned,
    freeMinutes: Math.max(0, available - planned),
    overMinutes: Math.max(0, planned - available),
    bar: {
      fillPct: pct(within / scale),
      overPct: pct((planned - within) / scale),
      targetPct: pct(target / scale),
      availablePct: pct(available / scale),
    },
  };
}

/** "8h 25m", "45m", "0m" */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r === 0 ? `${h}h` : `${h}h ${r}m`;
}

function pct(x: number): number {
  return Math.round(x * 1000) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
