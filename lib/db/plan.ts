import "server-only";
import { createClient } from "./server";
import type { TaskRow } from "./types";
import { todayISO, toUsualWeek, weekStartISO, type ISODate, type PlanArea } from "@/lib/planning";

export type PlanSettings = {
  fillTarget: number;
  clientReserveHours: number;
  morningTime: string;
  eveningTime: string;
  planDay: number;
};

/**
 * Everything planning screens need for the days `from`..`until`: areas with
 * their hours, settings, and every open or done task planned in the range
 * plus the backlog (and, with `withPast`, open tasks from earlier days).
 */
export async function loadPlanning(rangeFor: (today: ISODate) => { from: ISODate; until: ISODate; withPast?: boolean; withBacklog?: boolean }) {
  const supabase = await createClient(); // reads cookies first, so todayISO() runs per request
  const today = todayISO();
  const range = rangeFor(today);
  const firstWeek = weekStartISO(range.from);
  const lastWeek = weekStartISO(range.until);

  let planned = supabase.from("tasks").select("*").in("status", ["planned", "done"]).lte("planned_date", range.until);
  planned = range.withPast ? planned.or(`status.eq.planned,planned_date.gte.${range.from}`) : planned.gte("planned_date", range.from);

  const [areas, settings, weeks, days, plannedTasks, backlog, blocked, projects] = await Promise.all([
    supabase.from("areas").select("id, name, colour, usual_week").order("sort_order"),
    supabase.from("user_settings").select("*").maybeSingle(),
    supabase.from("capacity_weeks").select("area_id, week_start, hours, client_reserve_hours").gte("week_start", firstWeek).lte("week_start", lastWeek),
    supabase.from("capacity_days").select("area_id, date, hours").gte("date", range.from).lte("date", range.until),
    planned.order("planned_date").order("sort_order"),
    range.withBacklog ? supabase.from("tasks").select("*").eq("status", "backlog") : Promise.resolve({ data: [] as TaskRow[] }),
    supabase.from("tasks").select("*").eq("status", "blocked"),
    supabase.from("projects").select("id, title, area_id").order("title"),
  ]);

  // Past days only matter for open tasks waiting for a decision.
  const tasks = (plannedTasks.data ?? []).filter((t) => t.planned_date! >= range.from || t.status === "planned");

  const s = settings.data;
  return {
    today,
    settings: {
      fillTarget: Number(s?.fill_target ?? 0.7),
      clientReserveHours: Number(s?.client_reserve_hours ?? 0),
      morningTime: (s?.morning_checkin_time ?? "08:30").slice(0, 5),
      eveningTime: (s?.evening_review_time ?? "20:30").slice(0, 5),
      planDay: Number(s?.weekly_plan_day ?? 7),
    } satisfies PlanSettings,
    areas: (areas.data ?? []).map(
      (a): PlanArea => ({
        id: a.id,
        name: a.name,
        colour: a.colour,
        usualWeek: toUsualWeek(a.usual_week),
        savedHours: Object.fromEntries((weeks.data ?? []).filter((w) => w.area_id === a.id).map((w) => [w.week_start, Number(w.hours)])),
        savedReserve: Object.fromEntries((weeks.data ?? []).filter((w) => w.area_id === a.id).map((w) => [w.week_start, Number(w.client_reserve_hours)])),
        dayOverrides: Object.fromEntries((days.data ?? []).filter((d) => d.area_id === a.id).map((d) => [d.date, Number(d.hours)])),
      }),
    ),
    tasks,
    backlog: backlog.data ?? [],
    blocked: blocked.data ?? [],
    projects: projects.data ?? [],
  };
}

export type PlanningData = Awaited<ReturnType<typeof loadPlanning>>;
