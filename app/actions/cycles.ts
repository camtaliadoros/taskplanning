"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/db/server";
import { keepCookie } from "@/lib/db/cycles";
import { isMonday, MAX_CYCLE_PROJECTS, parseHours, parseTaskLines, todayISO, weekStartISO } from "@/lib/planning";

export type CycleResult = { ok: true; id?: string } | { ok: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

function refresh() {
  ["/cycle", "/week", "/week/plan", "/backlog", "/today"].forEach((p) => revalidatePath(p));
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

async function workAreaId(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | null> {
  const { data } = await supabase.from("areas").select("id").eq("name", "Work").maybeSingle();
  return data?.id ?? null;
}

function parseGoal(f: FormData): { ok: true; value: { name: string; goal_sentence: string | null; income_goal: number | null } } | { ok: false; error: string } {
  const name = str(f, "name");
  if (!name) return { ok: false, error: "Give the cycle a name." };
  if (name.length > 120) return { ok: false, error: "That name is too long." };
  const goal = str(f, "goal_sentence");
  if (goal.length > 400) return { ok: false, error: "Keep the goal to one sentence." };
  const incomeText = str(f, "income_goal").replace(/[£,\s]/g, "");
  let income: number | null = null;
  if (incomeText) {
    income = Number(incomeText);
    if (!Number.isFinite(income) || income < 0) return { ok: false, error: "Income goal should be an amount, like 4000." };
  }
  return { ok: true, value: { name, goal_sentence: goal || null, income_goal: income } };
}

/** Start planning a new cycle (a draft until "Start the cycle"). */
export async function createCycle(formData: FormData): Promise<CycleResult> {
  const goal = parseGoal(formData);
  if (!goal.ok) return goal;
  const start = str(formData, "start_date");
  if (!DATE.test(start) || !isMonday(start)) return { ok: false, error: "Cycles start on a Monday." };
  const supabase = await createClient();
  const { data: settings } = await supabase.from("user_settings").select("fill_target").maybeSingle();
  const { data, error } = await supabase
    .from("cycles")
    .insert({ ...goal.value, start_date: start, weeks: 8, fill_target: Number(settings?.fill_target ?? 0.7), status: "draft" })
    .select("id")
    .single();
  if (error) return { ok: false, error: "Couldn't create the cycle. Try again." };
  refresh();
  return { ok: true, id: data.id };
}

/** Change the name, goal and income goal; the start date too while it's a draft. */
export async function updateCycle(id: string, formData: FormData): Promise<CycleResult> {
  const goal = parseGoal(formData);
  if (!goal.ok) return goal;
  const supabase = await createClient();
  const { data: cycle } = await supabase.from("cycles").select("status").eq("id", id).single();
  if (!cycle) return { ok: false, error: "That cycle no longer exists." };
  const start = str(formData, "start_date");
  const update: typeof goal.value & { start_date?: string } = { ...goal.value };
  if (start && cycle.status === "draft") {
    if (!DATE.test(start) || !isMonday(start)) return { ok: false, error: "Cycles start on a Monday." };
    update.start_date = start;
  }
  const { error } = await supabase.from("cycles").update(update).eq("id", id);
  if (error) return { ok: false, error: "Couldn't save the goal." };
  refresh();
  return { ok: true };
}

/** Save Work's hours and client-work reserve for each week of the cycle. */
export async function saveCycleHours(weekStarts: string[], formData: FormData): Promise<CycleResult> {
  if (weekStarts.length === 0 || weekStarts.length > 12 || weekStarts.some((w) => !DATE.test(w) || !isMonday(w))) {
    return { ok: false, error: "Weeks start on a Monday." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You've been signed out." };
  const areaId = await workAreaId(supabase);
  if (!areaId) return { ok: false, error: "There's no Work area." };
  const rows = [];
  for (const ws of weekStarts) {
    const hours = parseHours(str(formData, `hours.${ws}`));
    const reserve = parseHours(str(formData, `reserve.${ws}`));
    if (hours === null || hours > 168) return { ok: false, error: "Use hours like 12h or 4h 30m." };
    if (reserve === null) return { ok: false, error: "Use hours like 3h for client work." };
    rows.push({ user_id: user.id, area_id: areaId, week_start: ws, hours, client_reserve_hours: Math.min(reserve, hours) });
  }
  const { error } = await supabase.from("capacity_weeks").upsert(rows, { onConflict: "user_id,area_id,week_start" });
  if (error) return { ok: false, error: "Couldn't save the hours." };
  refresh();
  return { ok: true };
}

/** Add or edit a mini-project. Up to 3 per cycle. */
export async function saveProject(cycleId: string, projectId: string | null, formData: FormData): Promise<CycleResult> {
  const title = str(formData, "title");
  if (!title) return { ok: false, error: "Give the mini-project a name." };
  if (title.length > 200) return { ok: false, error: "That name is too long." };
  const deadline = str(formData, "deadline");
  if (deadline && !DATE.test(deadline)) return { ok: false, error: "That deadline isn't a date." };
  const doneWhen = str(formData, "done_when").slice(0, 300) || null;
  const supabase = await createClient();
  const fields = { title, deadline: deadline || null, done_when: doneWhen };
  if (projectId) {
    const { error } = await supabase.from("projects").update(fields).eq("id", projectId).eq("cycle_id", cycleId);
    if (error) return { ok: false, error: "Couldn't save the mini-project." };
    // A project's deadline applies to its open tasks that have none of their own.
    refresh();
    return { ok: true, id: projectId };
  }
  const areaId = await workAreaId(supabase);
  if (!areaId) return { ok: false, error: "There's no Work area." };
  const { data: taken } = await supabase.from("projects").select("cycle_slot").eq("cycle_id", cycleId);
  const used = new Set((taken ?? []).map((p) => p.cycle_slot));
  const slot = [1, 2, 3].find((s) => !used.has(s));
  if (!slot || (taken ?? []).length >= MAX_CYCLE_PROJECTS) return { ok: false, error: "A cycle has three mini-projects. Drop one to add another." };
  const { data, error } = await supabase
    .from("projects")
    .insert({ ...fields, area_id: areaId, cycle_id: cycleId, cycle_slot: slot, priority: 1 })
    .select("id")
    .single();
  if (error) return { ok: false, error: "Couldn't add the mini-project." };
  refresh();
  return { ok: true, id: data.id };
}

/**
 * Drop a mini-project from the cycle. It stays as an ordinary project, and its
 * open tasks go back to the backlog with no cycle week.
 */
export async function dropProject(projectId: string): Promise<CycleResult> {
  const supabase = await createClient();
  const { error: e1 } = await supabase.from("tasks").update({ cycle_id: null, cycle_week: null }).eq("project_id", projectId).neq("status", "done");
  const { error: e2 } = await supabase.from("projects").update({ cycle_id: null, cycle_slot: null }).eq("id", projectId);
  if (e1 || e2) return { ok: false, error: "Couldn't drop that mini-project." };
  refresh();
  return { ok: true };
}

/** Add tasks to a mini-project, one per line ("Write page copy 1h 30m"). */
export async function addProjectTasks(cycleId: string, projectId: string, text: string): Promise<CycleResult> {
  const lines = parseTaskLines(text);
  if (lines.length === 0) return { ok: false, error: "Write a task, one per line." };
  const supabase = await createClient();
  const areaId = await workAreaId(supabase);
  if (!areaId) return { ok: false, error: "There's no Work area." };
  const now = Date.now();
  const { error } = await supabase.from("tasks").insert(
    lines.map((l, i) => ({
      title: l.title,
      estimate_minutes: l.minutes,
      area_id: areaId,
      project_id: projectId,
      cycle_id: cycleId,
      priority: 1,
      sort_order: now + i,
    })),
  );
  if (error) return { ok: false, error: "Couldn't add those tasks." };
  refresh();
  return { ok: true };
}

/** Brain dump: Work ideas into the backlog, one per line. */
export async function brainDump(text: string): Promise<CycleResult> {
  const lines = parseTaskLines(text, 100);
  if (lines.length === 0) return { ok: false, error: "Write an idea, one per line." };
  const supabase = await createClient();
  const areaId = await workAreaId(supabase);
  if (!areaId) return { ok: false, error: "There's no Work area." };
  const { error } = await supabase.from("tasks").insert(lines.map((l) => ({ title: l.title, estimate_minutes: l.minutes, area_id: areaId })));
  if (error) return { ok: false, error: "Couldn't save those ideas." };
  refresh();
  return { ok: true };
}

/** Move a backlog task into a mini-project. */
export async function addTaskToProject(cycleId: string, projectId: string, taskId: string): Promise<CycleResult> {
  if (!UUID.test(taskId)) return { ok: false, error: "Pick a task." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .update({ project_id: projectId, cycle_id: cycleId, sort_order: Date.now() })
    .eq("id", taskId)
    .neq("status", "done");
  if (error) return { ok: false, error: "Couldn't add that task." };
  refresh();
  return { ok: true };
}

/** Take a task out of its mini-project (and the cycle). It stays in the backlog or on its day. */
export async function removeTaskFromProject(taskId: string): Promise<CycleResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update({ project_id: null, cycle_id: null, cycle_week: null }).eq("id", taskId).neq("status", "done");
  if (error) return { ok: false, error: "Couldn't take that task out." };
  refresh();
  return { ok: true };
}

/**
 * Save which cycle week each task is in. Starts the cycle when `start` is set.
 * Only the cycle week changes: planned days are left alone, and Plan the week
 * picks the tasks up when their week comes.
 */
export async function saveSpread(cycleId: string, weekOf: Record<string, number>, start: boolean): Promise<CycleResult> {
  const supabase = await createClient();
  const { data: cycle } = await supabase.from("cycles").select("id, weeks, status").eq("id", cycleId).single();
  if (!cycle) return { ok: false, error: "That cycle no longer exists." };
  const { data: projects } = await supabase.from("projects").select("id").eq("cycle_id", cycleId);
  const projectIds = (projects ?? []).map((p) => p.id);
  const { data: tasks } = projectIds.length
    ? await supabase.from("tasks").select("id, status").in("project_id", projectIds)
    : { data: [] as { id: string; status: string }[] };
  const allowed = new Set((tasks ?? []).filter((t) => t.status !== "done").map((t) => t.id));

  const byWeek = new Map<number, string[]>();
  for (const [id, week] of Object.entries(weekOf)) {
    if (!allowed.has(id)) continue;
    if (!Number.isInteger(week) || week < 1 || week > cycle.weeks) return { ok: false, error: "A task has a week outside the cycle." };
    byWeek.set(week, [...(byWeek.get(week) ?? []), id]);
  }
  for (const [week, ids] of byWeek) {
    const { error } = await supabase.from("tasks").update({ cycle_id: cycleId, cycle_week: week }).in("id", ids);
    if (error) return { ok: false, error: "Couldn't save the spread." };
  }
  if (start && cycle.status === "draft") {
    const { error } = await supabase.from("cycles").update({ status: "active" }).eq("id", cycleId);
    if (error) return { ok: false, error: "Another cycle is still running. Finish it first, then start this one." };
  }
  refresh();
  return { ok: true };
}

/** Move cycle tasks to other weeks (the on-track check's "Move it"). */
export async function moveCycleTasks(cycleId: string, moves: { id: string; week: number }[]): Promise<CycleResult> {
  const supabase = await createClient();
  for (const m of moves) {
    if (!Number.isInteger(m.week) || m.week < 1 || m.week > 12) return { ok: false, error: "That week is outside the cycle." };
    const { error } = await supabase.from("tasks").update({ cycle_week: m.week }).eq("id", m.id).eq("cycle_id", cycleId).is("fixed_start", null);
    if (error) return { ok: false, error: "Couldn't move that task." };
  }
  refresh();
  return { ok: true };
}

/** "Keep as is": hide a project's on-track check until next week. */
export async function keepAsIs(projectId: string): Promise<CycleResult> {
  const store = await cookies();
  const week = weekStartISO(todayISO());
  store.set(keepCookie(projectId), week, { path: "/", maxAge: 60 * 60 * 24 * 8, sameSite: "lax", httpOnly: true });
  revalidatePath("/cycle");
  return { ok: true };
}

/** Finish the cycle. Open tasks keep their project and stay in the backlog. */
export async function finishCycle(cycleId: string): Promise<CycleResult> {
  const supabase = await createClient();
  const { error: e1 } = await supabase.from("tasks").update({ cycle_week: null }).eq("cycle_id", cycleId).neq("status", "done");
  const { error: e2 } = await supabase.from("cycles").update({ status: "done" }).eq("id", cycleId);
  if (e1 || e2) return { ok: false, error: "Couldn't finish the cycle." };
  refresh();
  return { ok: true };
}

/** Throw away a draft cycle. Its mini-projects stay as ordinary projects. */
export async function discardDraft(cycleId: string): Promise<CycleResult> {
  const supabase = await createClient();
  const { data: cycle } = await supabase.from("cycles").select("status").eq("id", cycleId).single();
  if (!cycle || cycle.status !== "draft") return { ok: false, error: "Only a draft can be discarded." };
  // Clear slots and weeks first: the delete then unlinks projects and tasks from the cycle.
  const { error: e1 } = await supabase.from("projects").update({ cycle_slot: null }).eq("cycle_id", cycleId);
  const { error: e2 } = await supabase.from("tasks").update({ cycle_week: null }).eq("cycle_id", cycleId);
  const { error: e3 } = await supabase.from("cycles").delete().eq("id", cycleId);
  if (e1 || e2 || e3) return { ok: false, error: "Couldn't discard the draft." };
  refresh();
  return { ok: true };
}

/** Save the personal focus line, starting today. */
export async function saveFocusLine(text: string): Promise<CycleResult> {
  const body = text.trim();
  if (!body) return { ok: false, error: "Write a short line." };
  if (body.length > 200) return { ok: false, error: "Keep it short: 200 characters at most." };
  const supabase = await createClient();
  const { error } = await supabase.from("focus_lines").insert({ body, starts_on: todayISO() });
  if (error) return { ok: false, error: "Couldn't save the focus line." };
  refresh();
  return { ok: true };
}
