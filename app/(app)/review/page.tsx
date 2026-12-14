import { Suspense } from "react";
import { loadPlanning } from "@/lib/db/plan";
import { addDaysISO } from "@/lib/planning";
import { ReviewView } from "./review-view";

export default function ReviewPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading your review…</p>}>
      <ReviewContent />
    </Suspense>
  );
}

async function ReviewContent() {
  const data = await loadPlanning((today) => ({ from: today, until: addDaysISO(today, 20), withPast: true }));
  return <ReviewView {...data} />;
}
