import "server-only";
import { createClient } from "./server";
import { todayISO, toUsualWeek, weekStartISO } from "@/lib/planning";

/** Everything the Today screen and the print card need. */
export async function loadToday() {
  const supabase = await createClient(); // reads cookies, so the rest runs per request
  const today = todayISO();
  const [areas, capacityWeek, capacityDay, tasks, projects] = await Promise.all([
    supabase.from("areas").select("id, name, colour, usual_week, track_time").order("sort_order"),
    supabase.from("capacity_weeks").select("area_id, hours").eq("week_start", weekStartISO(today)),
    supabase.from("capacity_days").select("area_id, hours").eq("date", today),
    supabase.from("tasks").select("*").eq("planned_date", today).in("status", ["planned", "done"]).order("sort_order"),
    supabase.from("projects").select("id, title, area_id").order("title"),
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
  };
}

export type TodayData = Awaited<ReturnType<typeof loadToday>>;
