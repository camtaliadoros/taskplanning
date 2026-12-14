import { Suspense } from "react";
import { TimerScreen } from "@/components/timer/timer-screen";
import { loadTimer } from "@/lib/db/timer";

export default function TimerPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading the timer…</p>}>
      <TimerContent />
    </Suspense>
  );
}

async function TimerContent() {
  const data = await loadTimer();
  return <TimerScreen data={data} />;
}
