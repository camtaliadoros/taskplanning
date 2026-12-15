/**
 * Validate the routine form. Pure.
 *
 * The form asks for one of five kinds of schedule, which map onto the routines table:
 * - days:      set weekdays, every N weeks       → rule weekly, set_day, days_of_week, interval
 * - every:     every N days from the last time    → rule every_n_days, interval
 * - times:     N times a week, the planner picks  → rule weekly, any_day, times_per_period
 * - monthly:   the first chosen weekday, or any day, every N months → rule monthly
 * - workday:   every day the area works           → rule workday
 */
import type { MissedPolicy, RoutineDayMode, RoutineRule } from "@/lib/db/types";
import { parseHours } from "@/lib/planning/hours";

type FormLike = { get(name: string): FormDataEntryValue | null; getAll(name: string): FormDataEntryValue[] };

export type RoutineKind = "days" | "every" | "times" | "monthly" | "workday";
export const ROUTINE_KINDS: RoutineKind[] = ["days", "every", "times", "monthly", "workday"];

export type RoutineInput = {
  title: string;
  area_id: string;
  duration_minutes: number;
  rule: RoutineRule;
  interval: number;
  times_per_period: number;
  day_mode: RoutineDayMode;
  days_of_week: number[];
  missed_policy: MissedPolicy;
  starts_on: string;
};

export type RoutineParse = { ok: true; id: string | null; value: RoutineInput } | { ok: false; errors: Record<string, string> };

const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function whole(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

/** Which form kind a saved routine is shown as. */
export function routineKind(r: { rule: RoutineRule; day_mode: RoutineDayMode }): RoutineKind {
  if (r.rule === "every_n_days") return "every";
  if (r.rule === "monthly") return "monthly";
  if (r.rule === "workday") return "workday";
  if (r.rule === "weekly" && r.day_mode === "any_day") return "times";
  return "days";
}

export function parseRoutineForm(form: FormLike, today: string): RoutineParse {
  const errors: Record<string, string> = {};
  const idText = text(form, "id");
  const id = UUID.test(idText) ? idText : null;

  const title = text(form, "title");
  if (!title) errors.title = "Give the routine a name.";
  else if (title.length > 200) errors.title = "That name is too long.";

  const area_id = text(form, "area_id");
  if (!UUID.test(area_id)) errors.area_id = "Pick an area.";

  const hours = parseHours(text(form, "duration"));
  const duration_minutes = hours === null ? 0 : Math.round(hours * 60);
  if (duration_minutes <= 0 || duration_minutes > 24 * 60) errors.duration = "How long, like 10m, 45m or 1h 30m.";

  const kind = text(form, "kind") as RoutineKind;
  if (!ROUTINE_KINDS.includes(kind)) errors.kind = "Pick how it repeats.";

  const days = [...new Set(form.getAll("days").map((d) => Number(d)))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort();

  let rule: RoutineRule = "weekly";
  let day_mode: RoutineDayMode = "set_day";
  let interval = 1;
  let times_per_period = 1;
  let days_of_week: number[] = [];

  switch (kind) {
    case "days": {
      days_of_week = days;
      if (days.length === 0) errors.days = "Tick at least one day.";
      const weeks = whole(text(form, "every_weeks") || "1", 1, 12);
      if (weeks === null) errors.every_weeks = "Every 1 to 12 weeks.";
      interval = weeks ?? 1;
      break;
    }
    case "every": {
      rule = "every_n_days";
      day_mode = "any_day";
      const n = whole(text(form, "every_days"), 1, 90);
      if (n === null) errors.every_days = "Every 1 to 90 days.";
      interval = n ?? 1;
      break;
    }
    case "times": {
      day_mode = "any_day";
      const n = whole(text(form, "times"), 1, 7);
      if (n === null) errors.times = "1 to 7 times a week.";
      times_per_period = n ?? 1;
      break;
    }
    case "monthly": {
      rule = "monthly";
      const day = text(form, "month_day");
      if (day === "any") day_mode = "any_day";
      else {
        const d = whole(day, 1, 7);
        if (d === null) errors.month_day = "Pick a day.";
        days_of_week = d ? [d] : [];
      }
      const months = whole(text(form, "every_months") || "1", 1, 12);
      if (months === null) errors.every_months = "Every 1 to 12 months.";
      interval = months ?? 1;
      break;
    }
    case "workday":
      rule = "workday";
      day_mode = "any_day";
      break;
  }

  const missed = text(form, "missed_policy");
  const missed_policy: MissedPolicy = missed === "move_once" ? "move_once" : "skip";

  const startText = text(form, "starts_on");
  const starts_on = startText === "" ? today : startText;
  if (!DATE.test(starts_on)) errors.starts_on = "Pick a start date.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    id,
    value: { title, area_id, duration_minutes, rule, interval, times_per_period, day_mode, days_of_week, missed_policy, starts_on },
  };
}
