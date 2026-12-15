"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/server";
import { isMonday, parseHours } from "@/lib/planning";

export type PlanResult = { ok: true } | { ok: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function refresh() {
  ["/week", "/today", "/backlog"].forEach((p) => revalidatePath(p));
}

/**
 * Put a task on a day, or back in the backlog (date null).
 * Fixed tasks never move, and done tasks stay where they were done.
 */
export async function moveTask(id: string, date: string | null): Promise<PlanResult> {
  if (date !== null && !DATE.test(date)) return { ok: false, error: "That isn't a valid day." };
  const supabase = await createClient();
  const { data: task } = await supabase
    .from("tasks")
    .select("status, fixed_start, planned_date, routine_id")
    .eq("id", id)
    .single();
  if (!task) return { ok: false, error: "That task no longer exists." };
  if (task.routine_id && date === null) return { ok: false, error: "Routines don't go in the backlog. Pause the routine on the Routines page instead." };
  if (task.fixed_start) return { ok: false, error: "Fixed tasks stay at their time. Edit the task to change it." };
  if (task.status === "done") return { ok: false, error: "That task is already done." };
  if (task.status === "blocked") return { ok: false, error: "Unblock the task before planning it." };

  const update =
    date === null
      ? { status: "backlog" as const, planned_date: null, top_pick_date: null }
      : {
          status: "planned" as const,
          planned_date: date,
          sort_order: Date.now(),
          // A top pick belongs to its day; moving the task clears it.
          ...(task.planned_date !== date ? { top_pick_date: null } : {}),
        };
  const { error } = await supabase.from("tasks").update(update).eq("id", id);
  if (error) return { ok: false, error: "Couldn't move that task. Try again." };
  refresh();
  return { ok: true };
}

/** Save this week's hours per area (Plan the week). Creates the rows on first save. */
export async function saveWeekHours(weekStart: string, formData: FormData): Promise<PlanResult> {
  if (!DATE.test(weekStart) || !isMonday(weekStart)) return { ok: false, error: "Weeks start on a Monday." };
  const rows: { week_start: string; area_id: string; hours: number }[] = [];
  for (const raw of formData.getAll("area_id")) {
    const areaId = String(raw);
    const hours = parseHours(String(formData.get(`hours.${areaId}`) ?? ""));
    if (hours === null || hours > 168) return { ok: false, error: "Use hours like 12h or 4h 30m." };
    rows.push({ week_start: weekStart, area_id: areaId, hours });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You've been signed out." };
  const { error } = await supabase
    .from("capacity_weeks")
    .upsert(rows.map((r) => ({ ...r, user_id: user.id })), { onConflict: "user_id,area_id,week_start" });
  if (error) return { ok: false, error: "Couldn't save this week's hours." };
  refresh();
  return { ok: true };
}

/** Tick a task done, or untick it back to planned. */
export async function setTaskDone(id: string, done: boolean): Promise<PlanResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .update(done ? { status: "done", completed_at: new Date().toISOString() } : { status: "planned", completed_at: null })
    .eq("id", id)
    .in("status", done ? ["planned"] : ["done"]);
  if (error) return { ok: false, error: "Couldn't update that task." };
  refresh();
  return { ok: true };
}

/** Change today's hours for one area (a per-day override of the week). */
export async function saveDayHours(date: string, areaId: string, text: string): Promise<PlanResult> {
  if (!DATE.test(date)) return { ok: false, error: "That isn't a valid day." };
  const hours = parseHours(text);
  if (hours === null || hours > 24) return { ok: false, error: "Use hours like 2h or 45m." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You've been signed out." };
  const { error } = await supabase
    .from("capacity_days")
    .upsert({ user_id: user.id, date, area_id: areaId, hours }, { onConflict: "user_id,area_id,date" });
  if (error) return { ok: false, error: "Couldn't save today's hours." };
  refresh();
  return { ok: true };
}
