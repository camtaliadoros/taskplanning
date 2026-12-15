import "server-only";
import { cookies } from "next/headers";
import { createClient } from "./server";
import type { CycleRow, ProjectRow, RoutineRow, TaskRow } from "./types";
import {
  addDaysISO,
  cycleEndDate,
  cycleWeekOfDate,
  cycleWeekStarts,
  planMinutes,
  routineWeekMinutes,
  todayISO,
  toUsualWeek,
  weekHours,
  weekStartISO,
  CYCLE_WEEKS,
  type ISODate,
} from "@/lib/planning";

export type FocusLine = { body: string; starts_on: string } | null;

/** The newest focus line that has started by `date`. */
export async function loadFocusLine(date: ISODate): Promise<FocusLine> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("focus_lines")
    .select("body, starts_on")
    .lte("starts_on", date)
    .order("starts_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

/** The active cycle covering `weekStart`, for the Week header. */
export async function loadWeekGoal(weekStart: ISODate) {
  const supabase = await createClient();
  const [{ data: cycles }, focus] = await Promise.all([
    supabase.from("cycles").select("id, name, start_date, weeks, goal_sentence").eq("status", "active"),
    loadFocusLine(addDaysISO(weekStart, 6)),
  ]);
  const cycle = (cycles ?? []).find((c) => {
    const w = cycleWeekOfDate(c.start_date, c.weeks, weekStart);
    return w >= 1 && w <= c.weeks;
  });
  return {
    goal: cycle ? { name: cycle.name, sentence: cycle.goal_sentence, week: cycleWeekOfDate(cycle.start_date, cycle.weeks, weekStart), weeks: cycle.weeks } : null,
    focus,
  };
}

/** Cookie set by "Keep as is" on an on-track check: hides it for that week. */
export const keepCookie = (projectId: string) => `cycle_keep_${projectId}`;

/**
 * Everything the Cycle screen needs: the active cycle (or the draft being
 * planned), its mini-projects and their tasks, Work's hours, reserve,
 * routines and fixed time per cycle week, and Work's loose backlog.
 */
export async function loadCycle() {
  const supabase = await createClient(); // cookies first, then the clock
  const store = await cookies();
  const today = todayISO();

  const [cycles, areas, settings, focus] = await Promise.all([
    supabase.from("cycles").select("*").order("start_date", { ascending: false }),
    supabase.from("areas").select("id, name, colour, usual_week").order("sort_order"),
    supabase.from("user_settings").select("fill_target, client_reserve_hours").maybeSingle(),
    loadFocusLine(today),
  ]);
  const all = (cycles.data ?? []) as CycleRow[];
  const cycle = all.find((c) => c.status === "active") ?? all.find((c) => c.status === "draft") ?? null;
  const work = (areas.data ?? []).find((a) => a.name === "Work") ?? null;
  const fillTarget = Number(settings.data?.fill_target ?? 0.7);
  const defaultReserve = Number(settings.data?.client_reserve_hours ?? 0);

  // Where a new cycle would start: the Monday after the last one, or next Monday.
  const lastEnd = all.filter((c) => c.status !== "draft").map((c) => cycleEndDate(c.start_date, c.weeks)).sort().at(-1);
  const nextMonday = addDaysISO(weekStartISO(today), 7);
  const suggestedStart = lastEnd && addDaysISO(lastEnd, 1) > nextMonday ? addDaysISO(lastEnd, 1) : nextMonday;
  const base = {
    today,
    focus,
    work: work ? { id: work.id, name: work.name, colour: work.colour } : null,
    fillTarget,
    newCycle: { name: `Work cycle ${all.filter((c) => c.status !== "draft").length + 1}`, start: suggestedStart },
  };
  if (!cycle || !work) return { ...base, cycle: null } as const;

  const weekStarts = cycleWeekStarts(cycle.start_date, cycle.weeks);
  const end = cycleEndDate(cycle.start_date, cycle.weeks);
  const [projects, capacity, routines, fixed, backlog] = await Promise.all([
    supabase.from("projects").select("*").eq("cycle_id", cycle.id).order("cycle_slot"),
    supabase.from("capacity_weeks").select("week_start, hours, client_reserve_hours").eq("area_id", work.id).gte("week_start", weekStarts[0]).lte("week_start", weekStarts.at(-1)!),
    supabase.from("routines").select("*").eq("area_id", work.id).eq("active", true),
    supabase.from("tasks").select("*").eq("area_id", work.id).not("fixed_start", "is", null).gte("planned_date", cycle.start_date).lte("planned_date", end),
    supabase.from("tasks").select("*").eq("area_id", work.id).eq("status", "backlog").is("project_id", null),
  ]);
  const projectRows = (projects.data ?? []) as ProjectRow[];
  const { data: projectTasks } =
    projectRows.length > 0
      ? await supabase.from("tasks").select("*").in("project_id", projectRows.map((p) => p.id)).order("sort_order").order("created_at")
      : { data: [] as TaskRow[] };

  const usualWeek = toUsualWeek(work.usual_week);
  const saved = new Map((capacity.data ?? []).map((c) => [c.week_start, c]));
  // Same rule as Plan the week: no saved reserve (or 0) means the default from Settings.
  const hours = weekStarts.map((ws) => weekHours(usualWeek, saved.get(ws)?.hours).hours);
  const reserve = weekStarts.map((ws) => {
    const r = Number(saved.get(ws)?.client_reserve_hours ?? 0);
    return r > 0 ? r : defaultReserve;
  });
  const routineMinutes = routineWeekMinutes((routines.data ?? []) as RoutineRow[], cycle.weeks);
  const fixedMinutes = weekStarts.map((ws) =>
    (fixed.data ?? []).filter((t) => t.planned_date! >= ws && t.planned_date! <= addDaysISO(ws, 6)).reduce((s, t) => s + planMinutes(t), 0),
  );

  const currentWeek = cycleWeekOfDate(cycle.start_date, cycle.weeks, today);
  const thisWeek = weekStartISO(today);
  const kept = projectRows.filter((p) => store.get(keepCookie(p.id))?.value === thisWeek).map((p) => p.id);

  return {
    ...base,
    cycle,
    weekStarts,
    currentWeek,
    grid: { hours, reserve, routineMinutes: weekStarts.map(() => routineMinutes), fixedMinutes, savedWeeks: weekStarts.map((ws) => saved.has(ws)) },
    projects: projectRows,
    tasks: (projectTasks ?? []) as TaskRow[],
    backlog: (backlog.data ?? []) as TaskRow[],
    kept,
    cycleWeeks: CYCLE_WEEKS,
  } as const;
}

export type CycleData = Awaited<ReturnType<typeof loadCycle>>;
