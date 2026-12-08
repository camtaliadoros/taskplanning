/**
 * Date helpers for planning. Framework-free: no imports from Next, React or Supabase.
 *
 * Dates are passed around as ISO date strings ("YYYY-MM-DD"), which is how
 * planned_date, deadline and week_start are stored. Weeks start on Monday and
 * "today" is always the calendar day in Europe/London.
 *
 * There is deliberately no urgency helper for planned days: a past planned day is not
 * urgent, it just waits for the evening review.
 */
import { addDays, format, getISODay, parseISO, startOfWeek } from "date-fns";
import { TZDate } from "@date-fns/tz";

export const APP_TIME_ZONE = "Europe/London";

export type ISODate = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function toDate(iso: ISODate): Date {
  if (!ISO_DATE.test(iso)) {
    throw new Error(`Expected a YYYY-MM-DD date, got "${iso}"`);
  }
  return parseISO(iso);
}

function toISO(date: Date): ISODate {
  return format(date, "yyyy-MM-dd");
}

/** The current calendar day in Europe/London. */
export function todayISO(now: Date = new Date()): ISODate {
  return format(new TZDate(now, APP_TIME_ZONE), "yyyy-MM-dd");
}

/** The Monday that starts the week containing `date`. */
export function weekStartISO(date: ISODate): ISODate {
  return toISO(startOfWeek(toDate(date), { weekStartsOn: 1 }));
}

/** The seven days (Monday to Sunday) of the week starting on `weekStart`. */
export function weekDaysISO(weekStart: ISODate): ISODate[] {
  const monday = toDate(weekStart);
  if (getISODay(monday) !== 1) {
    throw new Error(`Week must start on a Monday, got "${weekStart}"`);
  }
  return Array.from({ length: 7 }, (_, i) => toISO(addDays(monday, i)));
}

export function isMonday(date: ISODate): boolean {
  return getISODay(toDate(date)) === 1;
}

export function addDaysISO(date: ISODate, days: number): ISODate {
  return toISO(addDays(toDate(date), days));
}
