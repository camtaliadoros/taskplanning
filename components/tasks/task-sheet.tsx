"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { blockTask, deleteTask, unblockTask, updateTask } from "@/app/actions/tasks";
import { isoToLondon, SIZE_PRESETS } from "@/lib/planning/tasks";
import type { AreaOption, ProjectOption, Task } from "./types";

const label = "flex flex-col gap-1.5 text-sm font-semibold";
const field = "h-11 rounded-lg border border-line-strong bg-surface px-3 text-[15px] font-normal";
const hint = "text-xs font-normal text-muted";

/**
 * Edit a task. Planned day, deadline and fixed time are separate fields with
 * separate meanings: planned is soft, a deadline is the only urgent date, and
 * a fixed time is never moved by the app.
 */
export function TaskSheet({
  task,
  areas,
  projects,
  onClose,
}: {
  task: Task | null;
  areas: AreaOption[];
  projects: ProjectOption[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [areaId, setAreaId] = useState(task?.area_id ?? "");
  const [projectChoice, setProjectChoice] = useState(task?.project_id ?? "");
  const [estimate, setEstimate] = useState(task?.estimate_minutes?.toString() ?? "");

  useEffect(() => {
    if (task) dialog.current?.showModal();
    else dialog.current?.close();
  }, [task]);

  if (!task) return <dialog ref={dialog} className="hidden" />;

  const fixed = task.fixed_start ? isoToLondon(task.fixed_start) : null;
  const fixedEnd = task.fixed_end ? isoToLondon(task.fixed_end).time : "";
  const areaProjects = projects.filter((p) => p.area_id === areaId);

  function run(action: () => Promise<{ ok: boolean; error?: string; errors?: Record<string, string> }>) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        router.refresh();
        onClose();
      } else {
        setMessage(result.error ?? "Something went wrong.");
        setErrors(result.errors ?? {});
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="task-sheet-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(640px,calc(100vw-32px))] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/30"
    >
      <form action={(fd) => run(() => updateTask(task.id, fd))} className="flex flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="task-sheet-title" className="text-lg font-bold">Edit task</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex size-11 items-center justify-center rounded-lg text-muted hover:text-ink">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <label className={label}>
          Title
          <input name="title" defaultValue={task.title} required className={field} />
          <FieldError text={errors.title} />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Area
            <select name="area_id" value={areaId} onChange={(e) => { setAreaId(e.target.value); setProjectChoice(""); }} className={field}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            Project
            <select name="project_id" value={projectChoice} onChange={(e) => setProjectChoice(e.target.value)} className={field}>
              <option value="">No project</option>
              {areaProjects.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
              <option value="new">New project…</option>
            </select>
            {projectChoice === "new" ? (
              <input name="new_project" placeholder="Project name" aria-label="New project name" className={field} />
            ) : null}
            <FieldError text={errors.project_id} />
          </label>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-semibold">Estimate</legend>
          <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
            {SIZE_PRESETS.map((s) => (
              <button
                key={s.minutes}
                type="button"
                aria-pressed={estimate === String(s.minutes)}
                onClick={() => setEstimate(String(s.minutes))}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${
                  estimate === String(s.minutes) ? "border-[1.5px] border-ink bg-chip" : "border border-line-strong bg-surface"
                }`}
              >
                {s.label}
              </button>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">Estimate in minutes</span>
              <input
                name="estimate_minutes"
                value={estimate}
                onChange={(e) => setEstimate(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                className={`${field} w-20 text-center`}
              />
              <span className="text-muted">min</span>
            </label>
          </div>
          <FieldError text={errors.estimate_minutes} />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Priority
            <select name="priority" defaultValue={task.priority} className={field}>
              <option value={1}>1 · Most important</option>
              <option value={2}>2 · Normal</option>
              <option value={3}>3 · Nice to do</option>
            </select>
          </label>
          <label className={label}>
            Impact
            <select name="impact" defaultValue={task.impact ?? ""} className={field}>
              <option value="">Not set</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
        </div>

        <label className={label}>
          Notes
          <textarea name="notes" defaultValue={task.notes ?? ""} rows={3} className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-[15px] font-normal" />
        </label>

        <section aria-labelledby="dates-heading" className="flex flex-col gap-3 rounded-xl bg-ground p-4">
          <h3 id="dates-heading" className="text-sm font-bold">Dates</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>
              Planned day
              <span className={hint}>A soft intention. Easy to move.</span>
              <input type="date" name="planned_date" defaultValue={task.planned_date ?? ""} disabled={!!fixed} className={field} />
            </label>
            <label className={label}>
              Deadline
              <span className={hint}>Only for real deadlines.</span>
              <input type="date" name="deadline" defaultValue={task.deadline ?? ""} className={field} />
            </label>
          </div>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-semibold">Fixed time</legend>
            <span className={hint}>Locked to its time. Nothing ever moves it. Leave empty if it can happen any time.</span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input type="date" name="fixed_date" aria-label="Fixed date" defaultValue={fixed?.date ?? ""} className={field} />
              <input type="time" name="fixed_start" aria-label="Fixed start time" defaultValue={fixed?.time ?? ""} className={`${field} w-32`} />
              <span aria-hidden="true">to</span>
              <input type="time" name="fixed_end" aria-label="Fixed end time" defaultValue={fixedEnd} className={`${field} w-32`} />
            </div>
            <FieldError text={errors.fixed} />
          </fieldset>
        </section>

        {message ? <p role="alert" className="text-sm font-semibold">{message}</p> : null}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-fixed px-5 text-[15px] font-bold text-fixed-ink disabled:opacity-60">
            {pending ? "Saving…" : "Save"}
          </button>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line-strong bg-surface px-4 text-[15px] font-semibold">
            Cancel
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => run(() => deleteTask(task.id))}
            className="min-h-11 px-3 text-sm font-semibold text-muted hover:text-ink"
          >
            Delete task
          </button>
        </div>
      </form>

      <BlockSection task={task} onRun={run} />
    </dialog>
  );
}

function BlockSection({
  task,
  onRun,
}: {
  task: Task;
  onRun: (action: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  if (task.status === "blocked") {
    return (
      <div className="flex flex-wrap items-center gap-3 border-t border-line p-5">
        <span className="flex-1 text-sm text-ink-soft">Blocked: {task.blocked_note}</span>
        <button type="button" onClick={() => onRun(() => unblockTask(task.id))} className="min-h-11 rounded-xl border border-line-strong bg-surface px-4 text-sm font-bold">
          Unblock
        </button>
      </div>
    );
  }
  return (
    <details className="border-t border-line">
      <summary className="flex min-h-12 cursor-pointer items-center px-5 text-sm font-semibold">Waiting on someone? Mark blocked</summary>
      <form action={(fd) => onRun(() => blockTask(task.id, fd))} className="flex flex-col gap-3 px-5 pb-5">
        <label className={label}>
          What are you waiting on?
          <input name="blocked_note" required className={field} placeholder="Waiting on the client to pick images" />
        </label>
        <label className={label}>
          Check back on
          <input type="date" name="blocked_check_back" className={`${field} w-48`} />
        </label>
        <button type="submit" className="min-h-11 self-start rounded-xl border-[1.5px] border-dashed border-blocked-line px-4 text-sm font-bold">
          Mark blocked
        </button>
      </form>
    </details>
  );
}

function FieldError({ text }: { text?: string }) {
  return text ? <span className="text-xs font-semibold text-ink">{text}</span> : null;
}
