import { Suspense } from "react";
import { loadPlanning } from "@/lib/db/plan";
import { createClient } from "@/lib/db/server";
import { addDaysISO, todayISO, weekStartISO } from "@/lib/planning";
import { PlanView } from "./plan-view";

export default function PlanWeekPage({ searchParams }: PageProps<"/week/plan">) {
  return (
    <Suspense fallback={<p className="px-9 pt-8 text-sm text-muted">Loading suggestions…</p>}>
      <PlanContent searchParams={searchParams} />
    </Suspense>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function PlanContent({ searchParams }: Pick<PageProps<"/week/plan">, "searchParams">) {
  const params = await searchParams;
  const supabase = await createClient(); // cookies first, then the clock
  const today = todayISO();
  const thisWeek = weekStartISO(today);
  const asked = typeof params.week === "string" && DATE.test(params.week) ? weekStartISO(params.week) : addDaysISO(thisWeek, 7);
  // Planning is for this week or a week ahead, never a past week.
  const weekStart = asked < thisWeek ? thisWeek : asked;
  const [data, cycles] = await Promise.all([
    loadPlanning(() => ({ from: weekStart, until: addDaysISO(weekStart, 6), withBacklog: true })),
    supabase.from("cycles").select("id, start_date, weeks").eq("status", "active"),
  ]);
  return <PlanView key={weekStart} weekStart={weekStart} {...data} cycles={cycles.data ?? []} />;
}
