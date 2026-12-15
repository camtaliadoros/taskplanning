import { Suspense } from "react";
import { loadCycle } from "@/lib/db/cycles";
import { CycleView, NewCycle } from "./cycle-view";

export default function CyclePage() {
  return (
    <Suspense fallback={<p className="px-9 pt-8 text-sm text-muted">Loading your cycle…</p>}>
      <CycleContent />
    </Suspense>
  );
}

async function CycleContent() {
  const data = await loadCycle();
  if (!data.work) {
    return <p className="px-9 pt-8 text-sm text-muted">Cycles are for the Work area, and there isn&apos;t one. Add it in Settings.</p>;
  }
  if (!data.cycle) return <NewCycle name={data.newCycle.name} start={data.newCycle.start} focus={data.focus} />;
  return (
    <CycleView
      key={data.cycle.id}
      cycle={data.cycle}
      today={data.today}
      currentWeek={data.currentWeek}
      weekStarts={[...data.weekStarts]}
      grid={data.grid}
      fillTarget={Number(data.cycle.fill_target)}
      projects={[...data.projects]}
      tasks={[...data.tasks]}
      backlog={[...data.backlog]}
      kept={[...data.kept]}
      focus={data.focus}
    />
  );
}
