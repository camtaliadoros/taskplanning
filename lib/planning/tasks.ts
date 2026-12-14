/**
 * Pure helpers for listing tasks: estimates, sorting, filtering and labels.
 * Framework-free. Nothing here ever labels a planned day as late.
 */
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { APP_TIME_ZONE, type ISODate } from "./dates";

export type Impact = "high" | "medium" | "low";

/** The fields the list helpers need; a database row satisfies this. */
export type ListTask = {
  id: string;
  title: string;
  area_id: string;
  project_id: string | null;
  estimate_minutes: number | null;
  priority: number;
  impact: Impact | null;
  deadline: string | null;
  created_at: string;
};

/**
 * The stops on the size slider, smallest first. Half day is 4h and a full day
 * is 8h. Any other number of minutes can still be typed in the task sheet.
 */
export const SIZE_STEPS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480] as const;

/** The slider stop nearest to an estimate; -1 for no estimate. */
export function sizeStepIndex(minutes: number | null | undefined): number {
  if (!minutes || minutes <= 0) return -1;
  let best = 0;
  SIZE_STEPS.forEach((step, i) => {
    if (Math.abs(step - minutes) < Math.abs(SIZE_STEPS[best] - minutes)) best = i;
  });
  return best;
}

export function formatEstimate(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "No estimate";
  if (minutes === 240) return "Half day";
  if (minutes === 480) return "Full day";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export type SizeBucket = "quick" | "hour" | "long" | "none";

export function sizeBucket(minutes: number | null): SizeBucket {
  if (!minutes) return "none";
  if (minutes <= 15) return "quick";
  if (minutes <= 60) return "hour";
  return "long";
}

export const SIZE_BUCKET_LABELS: Record<SizeBucket, string> = {
  quick: "15m or less",
  hour: "Up to 1h",
  long: "Longer",
  none: "No estimate",
};

const IMPACT_RANK: Record<Impact, number> = { high: 0, medium: 1, low: 2 };

export type BacklogSort = "impact" | "priority" | "oldest" | "newest";

/**
 * Sort a backlog. "impact" (the default) is high impact first, then priority,
 * then oldest first, as in the brief. A task with no impact sorts as medium.
 */
export function sortBacklog<T extends ListTask>(tasks: readonly T[], sort: BacklogSort = "impact"): T[] {
  const byAge = (a: T, b: T) => a.created_at.localeCompare(b.created_at);
  const impact = (t: T) => IMPACT_RANK[t.impact ?? "medium"];
  const compare: Record<BacklogSort, (a: T, b: T) => number> = {
    impact: (a, b) => impact(a) - impact(b) || a.priority - b.priority || byAge(a, b),
    priority: (a, b) => a.priority - b.priority || impact(a) - impact(b) || byAge(a, b),
    oldest: byAge,
    newest: (a, b) => byAge(b, a),
  };
  return [...tasks].sort(compare[sort]);
}

export type BacklogFilter = {
  areaId?: string | null;
  projectId?: string | null; // "none" = tasks without a project
  size?: SizeBucket | null;
  query?: string;
};

export function filterBacklog<T extends ListTask>(tasks: readonly T[], f: BacklogFilter): T[] {
  const q = f.query?.trim().toLowerCase();
  return tasks.filter(
    (t) =>
      (!f.areaId || t.area_id === f.areaId) &&
      (!f.projectId || (f.projectId === "none" ? t.project_id === null : t.project_id === f.projectId)) &&
      (!f.size || sizeBucket(t.estimate_minutes) === f.size) &&
      (!q || t.title.toLowerCase().includes(q)),
  );
}

export function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
}

export function totalMinutes(tasks: readonly { estimate_minutes: number | null }[]): number {
  return tasks.reduce((sum, t) => sum + (t.estimate_minutes ?? 0), 0);
}

/** "added yesterday", "added 3 weeks ago", from a created_at timestamp. */
export function addedLabel(createdAt: string, today: ISODate): string {
  const created = format(new TZDate(new Date(createdAt), APP_TIME_ZONE), "yyyy-MM-dd");
  const days = differenceInCalendarDays(parseISO(today), parseISO(created));
  if (days <= 0) return "added today";
  if (days === 1) return "added yesterday";
  if (days < 7) return `added ${days} days ago`;
  if (days < 14) return "added 1 week ago";
  if (days < 60) return `added ${Math.floor(days / 7)} weeks ago`;
  return `added ${Math.floor(days / 30)} months ago`;
}

/** "Due 15 Dec" — the deadline chip. Deadlines are the only dated urgency. */
export function deadlineLabel(deadline: ISODate): string {
  return `Due ${format(parseISO(deadline), "d MMM")}`;
}

/** "Planned Tue" — soft and neutral, whether the day has passed or not. */
export function plannedLabel(planned: ISODate): string {
  return `Planned ${format(parseISO(planned), "EEE d MMM")}`;
}

/** "Check back Thu 3 Dec" */
export function checkBackLabel(date: ISODate): string {
  return `Check back ${format(parseISO(date), "EEE d MMM")}`;
}

/** London wall-clock date + time → UTC ISO timestamp, for fixed_start / fixed_end. */
export function londonToISO(date: ISODate, time: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, APP_TIME_ZONE).getTime()).toISOString();
}

/** UTC timestamp → { date, time } on the London clock. */
export function isoToLondon(iso: string): { date: ISODate; time: string } {
  const z = new TZDate(new Date(iso), APP_TIME_ZONE);
  return { date: format(z, "yyyy-MM-dd"), time: format(z, "HH:mm") };
}

/** "Fixed 10:00–11:30" */
export function fixedLabel(start: string, end: string | null): string {
  const s = isoToLondon(start).time;
  return end ? `Fixed ${s}–${isoToLondon(end).time}` : `Fixed ${s}`;
}
