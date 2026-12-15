"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/db/server";
import { countsAsPush, isMonday, todayISO } from "@/lib/planning";

export type ReviewResult = { ok: true } | { ok: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PATHS = ["/week", "/week/plan", "/today", "/backlog", "/blocked", "/review", "/checkin"];
function refresh() {
  PATHS.forEach((p) => revalidatePath(p));
}

export type Move = { id: string; to: string | null };

/**
 * Apply moves the user has confirmed (a task and anything it bumps). Fixed
 * tasks never move and done tasks stay put. With `push`, a move to a later day
 * or the backlog adds one to the task's skip count.
 */
export async function applyMoves(moves: Move[], opts: { push?: boolean } = {}): Promise<ReviewResult> {
  if (moves.length === 0) return { ok: true };
  if (moves.length > 20 || moves.some((m) => m.to !== null && !DATE.test(m.to))) return { ok: false, error: "That isn't a valid day." };
  const supabase = await createClient();
  const { data: rows, error: readError } = await supabase
    .from("tasks")
    .select("id, status, fixed_start, planned_date, routine_id, skip_count")
    .in("id", moves.map((m) => m.id));
  if (readError || !rows || rows.length !== new Set(moves.map((m) => m.id)).size) return { ok: false, error: "One of those tasks no longer exists." };
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const m of moves) {
    const t = byId.get(m.id)!;
    if (t.fixed_start) return { ok: false, error: "Fixed tasks stay at their time. Edit the task to change it." };
    if (t.status === "blocked") return { ok: false, error: "Unblock the task before planning it." };
  }
  for (const m of moves) {
    const t = byId.get(m.id)!;
    if (t.status === "done") continue;
    const pushed = opts.push && countsAsPush(t, m.to);
    const base = pushed ? { skip_count: t.skip_count + 1 } : {};
    const update =
      m.to === null
        ? { ...base, status: "backlog" as const, planned_date: null, top_pick_date: null }
        : {
            ...base,
            status: "planned" as const,
            planned_date: m.to,
            sort_order: Date.now(),
            ...(t.planned_date !== m.to ? { top_pick_date: null } : {}),
          };
    const { error } = await supabase.from("tasks").update(update).eq("id", m.id);
    if (error) return { ok: false, error: "Couldn't move that task. Try again." };
  }
  refresh();
  return { ok: true };
}

/**
 * Save a week's plan: put kept tasks on their days, and send skipped tasks
 * that were planned in this week back to the backlog.
 */
export async function savePlan(weekStart: string, keep: { id: string; date: string }[], unplan: string[]): Promise<ReviewResult> {
  if (!DATE.test(weekStart) || !isMonday(weekStart)) return { ok: false, error: "Weeks start on a Monday." };
  if (keep.some((k) => !DATE.test(k.date))) return { ok: false, error: "That isn't a valid day." };
  const supabase = await createClient();
  const ids = [...keep.map((k) => k.id), ...unplan];
  if (ids.length === 0) return { ok: true };
  const { data: rows } = await supabase.from("tasks").select("id, status, fixed_start, routine_id").in("id", ids);
  const ok = new Map((rows ?? []).map((r) => [r.id, r.status !== "done" && r.status !== "blocked" && !r.fixed_start && !r.routine_id]));
  let order = Date.now();
  for (const k of keep) {
    if (!ok.get(k.id)) continue;
    const { error } = await supabase.from("tasks").update({ status: "planned", planned_date: k.date, sort_order: order++ }).eq("id", k.id);
    if (error) return { ok: false, error: "Couldn't save the plan. Try again." };
  }
  for (const id of unplan) {
    if (!ok.get(id)) continue;
    const { error } = await supabase.from("tasks").update({ status: "backlog", planned_date: null, top_pick_date: null }).eq("id", id);
    if (error) return { ok: false, error: "Couldn't save the plan. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Star a task as one of a day's top 3, or unstar it. */
export async function setTopPick(id: string, date: string, on: boolean): Promise<ReviewResult> {
  if (!DATE.test(date)) return { ok: false, error: "That isn't a valid day." };
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update({ top_pick_date: on ? date : null }).eq("id", id);
  if (error) return { ok: false, error: on ? "You already have 3 top picks for today." : "Couldn't update that task." };
  refresh();
  return { ok: true };
}

/** A blocked task is still blocked: check back again in a few days. */
export async function stillWaiting(id: string, checkBack: string): Promise<ReviewResult> {
  if (!DATE.test(checkBack) || checkBack <= todayISO()) return { ok: false, error: "Pick a day after today." };
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update({ blocked_check_back: checkBack }).eq("id", id).eq("status", "blocked");
  if (error) return { ok: false, error: "Couldn't update that task." };
  refresh();
  return { ok: true };
}

/**
 * Break a task that keeps getting pushed into smaller ones. The new tasks go
 * to the backlog in the same area and project; the original is removed.
 */
export async function breakDown(id: string, titles: string[]): Promise<ReviewResult> {
  const clean = titles.map((t) => t.trim()).filter(Boolean).slice(0, 6);
  if (clean.length === 0) return { ok: false, error: "Add at least one smaller task." };
  if (clean.some((t) => t.length > 200)) return { ok: false, error: "Keep each title under 200 characters." };
  const supabase = await createClient();
  const { data: task } = await supabase.from("tasks").select("area_id, project_id, task_type_id, priority, impact, deadline, fixed_start").eq("id", id).single();
  if (!task) return { ok: false, error: "That task no longer exists." };
  if (task.fixed_start) return { ok: false, error: "Fixed tasks can't be broken down here." };
  const { error } = await supabase.from("tasks").insert(
    clean.map((title) => ({
      title,
      area_id: task.area_id,
      project_id: task.project_id,
      task_type_id: task.task_type_id,
      priority: task.priority,
      impact: task.impact,
      deadline: task.deadline,
    })),
  );
  if (error) return { ok: false, error: "Couldn't add the smaller tasks." };
  const { error: delError } = await supabase.from("tasks").delete().eq("id", id);
  if (delError) return { ok: false, error: "Added the smaller tasks, but couldn't remove the original." };
  refresh();
  return { ok: true };
}

/**
 * Remember that today's check-in or review is done, so Today stops offering
 * it. A cookie is enough for one person; it resets each day by its value.
 */
export async function markRitualDone(kind: "checkin" | "review" | "plan"): Promise<void> {
  const store = await cookies();
  store.set(`ritual_${kind}`, todayISO(), { path: "/", maxAge: 60 * 60 * 36, sameSite: "lax", httpOnly: true });
  revalidatePath("/today");
}
