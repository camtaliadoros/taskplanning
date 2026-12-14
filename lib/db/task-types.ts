import "server-only";
import type { createClient } from "./server";
import { typeStats, type TypeStats } from "@/lib/planning";

export type TaskTypeOption = { id: string; name: string; area_id: string; stats: TypeStats | null };

type Client = Awaited<ReturnType<typeof createClient>>;

/** Task types with their averages from the last 10 tracked, completed tasks. */
export async function loadTaskTypeOptions(supabase: Client): Promise<TaskTypeOption[]> {
  const [types, recent] = await Promise.all([
    supabase.from("task_types").select("id, name, area_id").order("name"),
    supabase.from("task_type_recent").select("task_type_id, estimate_minutes, completed_at, actual_seconds"),
  ]);
  const stats = typeStats(recent.data ?? []);
  return (types.data ?? []).map((t) => ({ ...t, stats: stats.get(t.id) ?? null }));
}
