import { Suspense } from "react";
import { createClient } from "@/lib/db/server";
import { todayISO, toUsualWeek, WEEKDAYS } from "@/lib/planning";
import { RoutinesView, type RoutineArea } from "./routines-view";

export default function RoutinesPage() {
  return (
    <div className="flex flex-col gap-5 px-4 pt-7 pb-10 sm:px-[clamp(16px,3vw,36px)]">
      <header className="flex flex-col gap-1">
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Routines</h1>
        <p className="text-sm text-muted">
          Things that repeat. They&rsquo;re planned for you first, and the rest of your plan fits around them.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Loading your routines…</p>}>
        <RoutinesContent />
      </Suspense>
    </div>
  );
}

async function RoutinesContent() {
  const supabase = await createClient(); // reads cookies first, so the rest runs per request
  const today = todayISO();
  const [areas, routines] = await Promise.all([
    supabase.from("areas").select("id, name, colour, usual_week").order("sort_order"),
    supabase.from("routines").select("*").order("created_at"),
  ]);

  const rows: RoutineArea[] = (areas.data ?? []).map((a) => {
    const week = toUsualWeek(a.usual_week);
    const workdays = WEEKDAYS.map((d, i) => (week[d] > 0 ? i + 1 : 0)).filter((d) => d > 0);
    return { id: a.id, name: a.name, colour: a.colour, workdays: workdays.length > 0 ? workdays : [1, 2, 3, 4, 5] };
  });

  return <RoutinesView today={today} areas={rows} routines={routines.data ?? []} />;
}
