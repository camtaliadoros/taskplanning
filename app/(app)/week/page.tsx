import { Suspense } from "react";
import { loadWeekGoal } from "@/lib/db/cycles";
import { syncRoutineCopies } from "@/lib/db/routines";
import { createClient } from "@/lib/db/server";
import { addDaysISO, todayISO, toUsualWeek, weekStartISO } from "@/lib/planning";
import { WeekView } from "./week-view";

export default function WeekPage({ searchParams }: PageProps<"/week">) {
  return (
    <Suspense fallback={<p className="px-9 pt-8 text-sm text-muted">Loading your week…</p>}>
      <WeekContent searchParams={searchParams} />
    </Suspense>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function WeekContent({ searchParams }: Pick<PageProps<"/week">, "searchParams">) {
  const params = await searchParams;
  const today = todayISO();
  const requested = typeof params.week === "string" && DATE.test(params.week) ? params.week : today;
  const weekStart = weekStartISO(requested);
  const weekEnd = addDaysISO(weekStart, 6);

  const supabase = await createClient();
  await syncRoutineCopies(supabase, today, [weekStart]);
  const [areas, settings, capacity, capacityDays, tasks, backlog, blocked, projects, header] = await Promise.all([
    supabase.from("areas").select("id, name, colour, usual_week").order("sort_order"),
    supabase.from("user_settings").select("fill_target").maybeSingle(),
    supabase.from("capacity_weeks").select("area_id, hours").eq("week_start", weekStart),
    supabase.from("capacity_days").select("area_id, date, hours").gte("date", weekStart).lte("date", addDaysISO(weekEnd, 7)),
    supabase
      .from("tasks")
      .select("*")
      .in("status", ["planned", "done"])
      .gte("planned_date", weekStart)
      .lte("planned_date", weekEnd)
      .order("sort_order"),
    supabase.from("tasks").select("*").eq("status", "backlog"),
    supabase.from("tasks").select("*").eq("status", "blocked"),
    supabase.from("projects").select("id, title, area_id").order("title"),
    loadWeekGoal(weekStart),
  ]);

  const savedHours = new Map((capacity.data ?? []).map((c) => [c.area_id, Number(c.hours)]));

  return (
    <WeekView
      weekStart={weekStart}
      today={today}
      fillTarget={Number(settings.data?.fill_target ?? 0.7)}
      areas={(areas.data ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        colour: a.colour,
        usualWeek: toUsualWeek(a.usual_week),
        savedHours: savedHours.get(a.id) ?? null,
        dayOverrides: Object.fromEntries((capacityDays.data ?? []).filter((d) => d.area_id === a.id).map((d) => [d.date, Number(d.hours)])),
      }))}
      tasks={tasks.data ?? []}
      backlog={backlog.data ?? []}
      blocked={blocked.data ?? []}
      projects={projects.data ?? []}
      goal={header.goal}
      focus={header.focus}
    />
  );
}
