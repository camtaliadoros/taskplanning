/**
 * Turn the Settings form into validated updates. Pure: no Next or Supabase imports.
 */
import { parseHours, WEEKDAYS, type UsualWeek } from "@/lib/planning/hours";

export type AreaUpdate = { id: string; usual_week: UsualWeek; windows_label: string };
export type SettingsUpdate = {
  fill_target: number;
  client_reserve_hours: number;
  timer_default_mode: "pomodoro" | "flow" | "countdown";
  pomodoro_work_minutes: number;
  pomodoro_break_minutes: number;
  flow_nudge_minutes: number;
  timer_sound: boolean;
  morning_checkin_time: string;
  evening_review_time: string;
  weekly_plan_day: number;
};
export type ParsedSettings =
  | { ok: true; areas: AreaUpdate[]; settings: SettingsUpdate }
  | { ok: false; errors: Record<string, string> };

type FormLike = { get(name: string): FormDataEntryValue | null; getAll(name: string): FormDataEntryValue[] };

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const MODES = ["pomodoro", "flow", "countdown"] as const;

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function intIn(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

export function parseSettingsForm(form: FormLike): ParsedSettings {
  const errors: Record<string, string> = {};
  const areas: AreaUpdate[] = [];

  for (const raw of form.getAll("area_id")) {
    const id = String(raw);
    const week = {} as UsualWeek;
    for (const day of WEEKDAYS) {
      const field = `area.${id}.${day}`;
      const hours = parseHours(text(form, field));
      if (hours === null || hours > 24) errors[field] = "Use hours like 6h, 30m or 1h 30m.";
      else week[day] = hours;
    }
    areas.push({ id, usual_week: week, windows_label: text(form, `area.${id}.when`) || "Any time" });
  }

  const fillText = text(form, "fill_target").replace("%", "");
  const fill = intIn(fillText, 10, 100);
  if (fill === null) errors.fill_target = "Enter a percentage from 10 to 100.";

  const reserve = parseHours(text(form, "client_reserve_hours"));
  if (reserve === null || reserve > 80) errors.client_reserve_hours = "Use hours like 3h.";

  const mode = text(form, "timer_default_mode");
  if (!MODES.includes(mode as (typeof MODES)[number])) errors.timer_default_mode = "Pick a timer mode.";

  const work = intIn(text(form, "pomodoro_work_minutes"), 1, 180);
  if (work === null) errors.pomodoro_work_minutes = "Minutes from 1 to 180.";
  const brk = intIn(text(form, "pomodoro_break_minutes"), 1, 60);
  if (brk === null) errors.pomodoro_break_minutes = "Minutes from 1 to 60.";
  const nudge = intIn(text(form, "flow_nudge_minutes"), 15, 240);
  if (nudge === null) errors.flow_nudge_minutes = "Minutes from 15 to 240.";

  const morning = text(form, "morning_checkin_time");
  if (!TIME.test(morning)) errors.morning_checkin_time = "Use a time like 8:30.";
  const evening = text(form, "evening_review_time");
  if (!TIME.test(evening)) errors.evening_review_time = "Use a time like 20:30.";

  const planDay = intIn(text(form, "weekly_plan_day"), 1, 7);
  if (planDay === null) errors.weekly_plan_day = "Pick a day.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    areas,
    settings: {
      fill_target: fill! / 100,
      client_reserve_hours: reserve!,
      timer_default_mode: mode as SettingsUpdate["timer_default_mode"],
      pomodoro_work_minutes: work!,
      pomodoro_break_minutes: brk!,
      flow_nudge_minutes: nudge!,
      timer_sound: form.get("timer_sound") === "on",
      morning_checkin_time: padTime(morning),
      evening_review_time: padTime(evening),
      weekly_plan_day: planDay!,
    },
  };
}

function padTime(t: string): string {
  const [h, m] = t.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}
