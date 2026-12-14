import { Suspense } from "react";
import { loadTimer } from "@/lib/db/timer";
import { loadToday } from "@/lib/db/today";
import { RitualCard } from "./ritual-card";
import { TodayView } from "./today-view";

export default function TodayPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading today…</p>}>
      <TodayContent />
    </Suspense>
  );
}

async function TodayContent() {
  const [data, timer] = await Promise.all([loadToday(), loadTimer()]);
  return (
    <TodayView
      {...data}
      timer={timer}
      prompt={
        <Suspense fallback={null}>
          <RitualCard />
        </Suspense>
      }
    />
  );
}
