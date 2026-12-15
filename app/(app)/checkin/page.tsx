import { Suspense } from "react";
import { loadPlanning } from "@/lib/db/plan";
import { addDaysISO } from "@/lib/planning";
import { CheckinView } from "./checkin-view";

export default function CheckinPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading your check-in…</p>}>
      <CheckinContent />
    </Suspense>
  );
}

async function CheckinContent() {
  const data = await loadPlanning((today) => ({ from: today, until: addDaysISO(today, 20), withPast: true }));
  return <CheckinView {...data} />;
}
