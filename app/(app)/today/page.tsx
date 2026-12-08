import { Suspense } from "react";
import { loadToday } from "@/lib/db/today";
import { TodayView } from "./today-view";

export default function TodayPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading today…</p>}>
      <TodayContent />
    </Suspense>
  );
}

async function TodayContent() {
  const data = await loadToday();
  return <TodayView {...data} />;
}
