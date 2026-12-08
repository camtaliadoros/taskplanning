import { Suspense } from "react";
import { loadToday } from "@/lib/db/today";
import { PrintCard } from "./print-card";

export default function PrintTodayPage(props: PageProps<"/today/print">) {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading today…</p>}>
      <PrintContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function PrintContent({ searchParams }: { searchParams: PageProps<"/today/print">["searchParams"] }) {
  const params = await searchParams;
  const data = await loadToday();
  return <PrintCard {...data} includeWork={params.all === "1"} />;
}
