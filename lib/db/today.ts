import "server-only";
import { createClient } from "./server";
import { addDaysISO, todayISO, toUsualWeek, weekStartISO } from "@/lib/planning";
import { syncRoutineCopies } from "./routines";

/** Everything the Today screen and the print card need. */
export async function loadToday() {
  const supabase = await createClient(); // reads cookies, so the rest runs per request
  const today = todayISO();
  const weekStart = weekStartISO(today);
  // Routine copies for this week and next, so the 7-day strip is complete.
  await syncRoutineCopies(supabase, today, [weekStart, addDaysISO(weekStart, 7)]);
  const [areas, capacityWeek, capacityDay, tasks, projects, upcoming] = await Promise.all([
    supabase.from("areas").select("id, name, colour, usual_week, track_time").order("sort_order"),
    supabase.from("capacity_weeks").select("area_id, hours").eq("week_start", weekStartISO(today)),
    supabase.from("capacity_days").select("area_id, hours").eq("date", today),
    supabase.from("tasks").select("*").eq("planned_date", today).in("status", ["planned", "done"]).order("sort_order"),
    supabase.from("projects").select("id, title, area_id").order("title"),
    supabase
      .from("tasks")
      .select("planned_date, area_id, title")
      .not("routine_id", "is", null)
      .in("status", ["planned", "done"])
      .gt("planned_date", today)
      .lte("planned_date", addDaysISO(today, 6)),
  ]);
  const weekRows = new Map((capacityWeek.data ?? []).map((r) => [r.area_id, Number(r.hours)]));
  const dayRows = new Map((capacityDay.data ?? []).map((r) => [r.area_id, Number(r.hours)]));
  return {
    today,
    areas: (areas.data ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      colour: a.colour,
      trackTime: a.track_time,
      usualWeek: toUsualWeek(a.usual_week),
      weekHours: weekRows.get(a.id) ?? null,
      dayHours: dayRows.get(a.id) ?? null,
    })),
    tasks: tasks.data ?? [],
    projects: projects.data ?? [],
    /** Routine copies on the next six days, for the week strip. */
    upcomingRoutines: (upcoming.data ?? []).map((t) => ({ date: t.planned_date!, areaId: t.area_id, title: t.title })),
  };
}

export type TodayData = Awaited<ReturnType<typeof loadToday>>;
