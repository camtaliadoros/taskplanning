import type { Metadata } from "next";
import { Suspense } from "react";
import { NowView } from "@/components/timer/now-view";
import { loadTimer } from "@/lib/db/timer";

export const metadata: Metadata = { title: "Now playing" };

/** Compact "now playing" view for a side tab or second screen. No navigation. */
export default function NowPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted">Loading…</p>}>
      <NowContent />
    </Suspense>
  );
}

async function NowContent() {
  const data = await loadTimer();
  return <NowView data={data} />;
}
