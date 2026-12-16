/**
 * Validate task forms (quick capture and the edit sheet). Pure.
 */
import { londonToISO } from "@/lib/planning/tasks";
import type { TaskImpact } from "@/lib/db/types";

type FormLike = { get(name: string): FormDataEntryValue | null };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f-]{36}$/i;
const IMPACTS: TaskImpact[] = ["high", "medium", "low"];

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export type CaptureInput = { title: string; area_id: string; estimate_minutes: number | null };

export function parseCapture(form: FormLike): { ok: true; value: CaptureInput } | { ok: false; error: string } {
  const title = text(form, "title");
  const area = text(form, "area_id");
  if (!title) return { ok: false, error: "Give the task a title." };
  if (title.length > 500) return { ok: false, error: "That title is too long." };
  if (!UUID.test(area)) return { ok: false, error: "Pick an area." };
  const est = parseEstimate(text(form, "estimate_minutes"));
  if (est === undefined) return { ok: false, error: "Estimate should be minutes, like 30." };
  return { ok: true, value: { title, area_id: area, estimate_minutes: est } };
}

/** "" → null, "45" → 45, anything else → undefined (invalid). */
function parseEstimate(value: string): number | null | undefined {
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n > 0 && n <= 24 * 60 ? n : undefined;
}

export type TaskUpdate = {
  title: string;
  notes: string | null;
  area_id: string;
  project_id: string | null;
  task_type_id: string | null;
  estimate_minutes: number | null;
  priority: number;
  impact: TaskImpact | null;
  deadline: string | null;
  planned_date: string | null;
  fixed_start: string | null;
  fixed_end: string | null;
};

export function parseTaskForm(
  form: FormLike,
): { ok: true; value: TaskUpdate; newProject: string | null; newTaskType: string | null } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  const title = text(form, "title");
  if (!title) errors.title = "Give the task a title.";

  const area = text(form, "area_id");
  if (!UUID.test(area)) errors.area_id = "Pick an area.";

  const projectRaw = text(form, "project_id");
  const newProject = projectRaw === "new" ? text(form, "new_project") : null;
  if (projectRaw === "new" && !newProject) errors.project_id = "Name the new project.";
  const project = projectRaw && projectRaw !== "new" ? projectRaw : null;
  if (project && !UUID.test(project)) errors.project_id = "Pick a project.";

  const typeRaw = text(form, "task_type_id");
  const newTaskType = typeRaw === "new" ? text(form, "new_task_type") : null;
  if (typeRaw === "new" && !newTaskType) errors.task_type_id = "Name the new type.";
  if (newTaskType && newTaskType.length > 80) errors.task_type_id = "Keep the type name short.";
  const taskType = typeRaw && typeRaw !== "new" ? typeRaw : null;
  if (taskType && !UUID.test(taskType)) errors.task_type_id = "Pick a type.";

  const estimate = parseEstimate(text(form, "estimate_minutes"));
  if (estimate === undefined) errors.estimate_minutes = "Minutes, like 30.";

  const priority = Number(text(form, "priority") || "2");
  if (![1, 2, 3].includes(priority)) errors.priority = "Pick 1, 2 or 3.";

  const impactRaw = text(form, "impact");
  const impact = impactRaw ? (impactRaw as TaskImpact) : null;
  if (impact && !IMPACTS.includes(impact)) errors.impact = "Pick an impact.";

  const deadline = text(form, "deadline") || null;
  if (deadline && !DATE.test(deadline)) errors.deadline = "Pick a date.";

  const planned = text(form, "planned_date") || null;
  if (planned && !DATE.test(planned)) errors.planned_date = "Pick a date.";

  const fixedDate = text(form, "fixed_date");
  const fixedStart = text(form, "fixed_start");
  const fixedEnd = text(form, "fixed_end");
  let fixed_start: string | null = null;
  let fixed_end: string | null = null;
  if (fixedDate || fixedStart || fixedEnd) {
    if (!DATE.test(fixedDate) || !TIME.test(fixedStart)) {
      errors.fixed = "A fixed time needs a date and a start time.";
    } else {
      fixed_start = londonToISO(fixedDate, fixedStart);
      if (fixedEnd) {
        if (!TIME.test(fixedEnd) || fixedEnd <= fixedStart) errors.fixed = "End must be after the start.";
        else fixed_end = londonToISO(fixedDate, fixedEnd);
      }
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    newProject,
    newTaskType,
    value: {
      title,
      notes: text(form, "notes") || null,
      area_id: area,
      project_id: project,
      task_type_id: taskType,
      estimate_minutes: estimate ?? null,
      priority,
      impact,
      deadline,
      // A fixed task's day comes from its fixed time (the database enforces this too).
      planned_date: fixed_start ? fixedDate : planned,
      fixed_start,
      fixed_end,
    },
  };
}

export function parseBlock(form: FormLike): { ok: true; note: string | null; checkBack: string | null } | { ok: false; error: string } {
  // What it's waiting on is optional: some blocks don't need explaining.
  const note = text(form, "blocked_note") || null;
  const checkBack = text(form, "blocked_check_back") || null;
  if (checkBack && !DATE.test(checkBack)) return { ok: false, error: "Pick a check-back date." };
  return { ok: true, note, checkBack };
}
