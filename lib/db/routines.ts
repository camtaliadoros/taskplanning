import "server-only";
import type { createClient } from "./server";
import {
  addDaysISO,
  dayHours,
  planRoutineCopies,
  taskMinutes,
  todayISO,
  toUsualWeek,
  WEEKDAYS,
  weekHours,
  weekDaysISO,
  type ISODate,
  type RoutineCopy,
} from "@/lib/planning";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** How far back to look for the last done or skipped copy ("every 3 days" counts from it). */
const HISTORY_DAYS = 120;

/**
 * Make sure routine copies are on the plan for the given weeks, and deal with missed
 * ones from earlier days. Runs when Today or the Week opens, so no background job is
 * needed. Safe to run any number of times: the database allows one copy per
 * (routine, occurrence), and planRoutineCopies only adds what is missing.
 */
export async function syncRoutineCopies(supabase: Supabase, today: ISODate, weekStarts: ISODate[]): Promise<void> {
  const weeks = weekStarts.filter((w) => addDaysISO(w, 6) >= today);
  const { data: routines } = await supabase.from("routines").select("*").eq("active", true);

  const first = weeks[0] ?? today;
  const last = weeks.length > 0 ? addDaysISO(weeks[weeks.length - 1], 6) : today;
  const [areas, capWeeks, capDays, planned, copies] = await Promise.all([
    supabase.from("areas").select("id, usual_week"),
    supabase.from("capacity_weeks").select("area_id, hours, week_start").in("week_start", weeks.length > 0 ? weeks : [first]),
    supabase.from("capacity_days").select("area_id, hours, date").gte("date", first).lte("date", last),
    supabase
      .from("tasks")
      .select("area_id, planned_date, estimate_minutes, fixed_start, fixed_end")
      .in("status", ["planned", "done"])
      .gte("planned_date", first)
      .lte("planned_date", last),
    supabase
      .from("tasks")
      .select("id, routine_id, occurrence_key, planned_date, status, routine_moved, completed_at")
      .not("routine_id", "is", null)
      .not("occurrence_key", "is", null)
      .gte("planned_date", addDaysISO(today, -HISTORY_DAYS)),
  ]);

  // Free minutes per area per day: the day's hours minus what is already planned.
  const workdaysByArea: Record<string, number[]> = {};
  const freeMinutes: Record<string, Record<ISODate, number>> = {};
  for (const a of areas.data ?? []) {
    const usual = toUsualWeek(a.usual_week);
    workdaysByArea[a.id] = WEEKDAYS.map((d, i) => (usual[d] > 0 ? i + 1 : 0)).filter((d) => d > 0);
    freeMinutes[a.id] = {};
    for (const w of weeks) {
      const saved = capWeeks.data?.find((c) => c.area_id === a.id && c.week_start === w)?.hours;
      const week = weekHours(usual, saved === undefined ? null : Number(saved)).hours;
      for (const day of weekDaysISO(w)) {
        const override = capDays.data?.find((c) => c.area_id === a.id && c.date === day)?.hours;
        const busy = (planned.data ?? [])
          .filter((t) => t.area_id === a.id && t.planned_date === day)
          .reduce((sum, t) => sum + taskMinutes(t), 0);
        freeMinutes[a.id][day] = dayHours(day, usual, week, override === undefined ? null : Number(override)) * 60 - busy;
      }
    }
  }

  const existing: RoutineCopy[] = (copies.data ?? []).map((c) => ({
    id: c.id,
    routine_id: c.routine_id!,
    occurrence_key: c.occurrence_key!,
    planned_date: c.planned_date,
    status: c.status,
    routine_moved: c.routine_moved,
    done_on: c.completed_at ? todayISO(new Date(c.completed_at)) : null,
  }));

  const plan = planRoutineCopies({
    routines: routines ?? [],
    copies: existing,
    today,
    weekStarts: weeks,
    workdaysByArea,
    freeMinutes,
  });

  if (plan.skip.length > 0) {
    await supabase.from("tasks").update({ status: "skipped", top_pick_date: null }).in("id", plan.skip).eq("status", "planned");
  }
  for (const m of plan.move) {
    await supabase.from("tasks").update({ planned_date: m.to, routine_moved: true }).eq("id", m.id).eq("status", "planned");
  }
  if (plan.insert.length > 0) {
    const rows = plan.insert.map((c) => ({ ...c, status: "planned" as const, sort_order: -1 }));
    const { error } = await supabase.from("tasks").insert(rows);
    // Another tab may have added some at the same moment: add the rest one by one.
    if (error?.code === "23505") {
      for (const row of rows) await supabase.from("tasks").insert(row);
    }
  }
}
