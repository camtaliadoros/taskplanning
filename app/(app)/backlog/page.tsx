import { Suspense } from "react";
import { createClient } from "@/lib/db/server";
import { todayISO } from "@/lib/planning";
import { BacklogView } from "./backlog-view";

export default function BacklogPage() {
  return (
    <Suspense fallback={<p className="px-9 pt-8 text-sm text-muted">Loading your backlog…</p>}>
      <BacklogContent />
    </Suspense>
  );
}

async function BacklogContent() {
  const supabase = await createClient();
  const [tasks, blocked, areas, projects] = await Promise.all([
    supabase.from("tasks").select("*").eq("status", "backlog"),
    supabase.from("tasks").select("*").eq("status", "blocked").order("blocked_check_back", { nullsFirst: false }),
    supabase.from("areas").select("id, name, colour").order("sort_order"),
    supabase.from("projects").select("id, title, area_id").order("title"),
  ]);
  return (
    <BacklogView
      tasks={tasks.data ?? []}
      blocked={blocked.data ?? []}
      areas={areas.data ?? []}
      projects={projects.data ?? []}
      today={todayISO()}
    />
  );
}
