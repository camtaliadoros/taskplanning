"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/server";
import type { TaskStatus } from "@/lib/db/types";
import { parseBlock, parseCapture, parseTaskForm } from "@/lib/tasks/parse";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string; errors?: Record<string, string> };

const PATHS = ["/backlog", "/today", "/week", "/blocked"];
function refresh() {
  PATHS.forEach((p) => revalidatePath(p));
}

/** Quick capture: a title and an area are enough. Lands in the backlog. */
export async function createTask(formData: FormData): Promise<ActionResult> {
  const parsed = parseCapture(formData);
  if (!parsed.ok) return parsed;
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").insert(parsed.value).select("id").single();
  if (error) return { ok: false, error: "Couldn't save that task. Try again." };
  refresh();
  return { ok: true, id: data.id };
}

export async function updateTask(id: string, formData: FormData): Promise<ActionResult> {
  const parsed = parseTaskForm(formData);
  if (!parsed.ok) return { ok: false, error: "Some fields need a look.", errors: parsed.errors };

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase.from("tasks").select("status, routine_id").eq("id", id).single();
  if (readError || !current) return { ok: false, error: "That task no longer exists." };
  if (current.routine_id && !parsed.value.planned_date) {
    return { ok: false, error: "A routine needs a day. Pause the routine on the Routines page instead.", errors: { planned_date: "Pick a day." } };
  }

  let projectId = parsed.value.project_id;
  if (parsed.newProject) {
    const { data: project, error } = await supabase
      .from("projects")
      .insert({ title: parsed.newProject, area_id: parsed.value.area_id })
      .select("id")
      .single();
    if (error) return { ok: false, error: "Couldn't create that project." };
    projectId = project.id;
  }

  let taskTypeId = parsed.value.task_type_id;
  if (parsed.newTaskType) {
    const { data: existing } = await supabase
      .from("task_types")
      .select("id")
      .eq("area_id", parsed.value.area_id)
      .ilike("name", parsed.newTaskType.replace(/[%_\\]/g, "\\$&"))
      .maybeSingle();
    if (existing) taskTypeId = existing.id;
    else {
      const { data: created, error } = await supabase
        .from("task_types")
        .insert({ name: parsed.newTaskType, area_id: parsed.value.area_id })
        .select("id")
        .single();
      if (error) return { ok: false, error: "Couldn't create that type." };
      taskTypeId = created.id;
    }
  }

  // A planned day moves a backlog task into the plan; clearing it sends it back.
  let status: TaskStatus = current.status;
  if (status === "backlog" && parsed.value.planned_date) status = "planned";
  if (status === "planned" && !parsed.value.planned_date) status = "backlog";

  const { error } = await supabase
    .from("tasks")
    .update({ ...parsed.value, project_id: projectId, task_type_id: taskTypeId, status })
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't save your changes. Try again." };
  refresh();
  return { ok: true, id };
}

export async function deleteTask(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete that task." };
  refresh();
  return { ok: true };
}

export async function blockTask(id: string, formData: FormData): Promise<ActionResult> {
  const parsed = parseBlock(formData);
  if (!parsed.ok) return parsed;
  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .update({ status: "blocked", blocked_note: parsed.note, blocked_check_back: parsed.checkBack, top_pick_date: null })
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't mark it blocked." };
  refresh();
  return { ok: true, id };
}

/** Unblocking returns the task to where it was: its planned day, or the backlog. */
export async function unblockTask(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: task } = await supabase.from("tasks").select("planned_date").eq("id", id).single();
  const { error } = await supabase
    .from("tasks")
    .update({
      status: task?.planned_date ? "planned" : "backlog",
      blocked_note: null,
      blocked_check_back: null,
    })
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't unblock it." };
  refresh();
  return { ok: true, id };
}
