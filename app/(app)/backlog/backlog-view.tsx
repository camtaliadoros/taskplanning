"use client";

import { useRouter } from "next/navigation";
import { useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { createTask, unblockTask } from "@/app/actions/tasks";
import { AreaDot, CheckBackText, DueChip, ImpactChip } from "@/components/tasks/chips";
import { TaskSheet } from "@/components/tasks/task-sheet";
import type { AreaOption, ProjectOption, Task } from "@/components/tasks/types";
import {
  addedLabel,
  countBy,
  filterBacklog,
  formatEstimate,
  SIZE_BUCKET_LABELS,
  sortBacklog,
  type BacklogSort,
  type SizeBucket,
} from "@/lib/planning/tasks";

const PAGE = 30;
const chip = "flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px]";
const chipOn = "border-[1.5px] border-ink bg-fixed font-bold text-fixed-ink";
const chipOff = "border border-line bg-surface font-semibold";
const dashedSelect =
  "min-h-9 rounded-full border border-dashed border-line-strong bg-transparent px-3 text-[13px] font-semibold text-ink-soft";

export function BacklogView({
  tasks,
  blocked,
  areas,
  projects,
  today,
}: {
  tasks: Task[];
  blocked: Task[];
  areas: AreaOption[];
  projects: ProjectOption[];
  today: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [optimistic, addOptimistic] = useOptimistic(tasks, (state, added: Task) => [added, ...state]);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string>("");
  const [size, setSize] = useState<SizeBucket | "">("");
  const [sort, setSort] = useState<BacklogSort>("impact");
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<Task | null>(null);
  const [captureError, setCaptureError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const counts = countBy(optimistic, (t) => t.area_id);
  const visible = sortBacklog(
    filterBacklog(optimistic, { areaId, projectId: projectId || null, size: size || null }),
    sort,
  );
  const captureArea = areaId ?? areas[0]?.id ?? "";

  function capture(formData: FormData) {
    const title = String(formData.get("title") ?? "").trim();
    if (!title || !captureArea) return;
    formData.set("area_id", captureArea);
    if (input.current) input.current.value = "";
    setCaptureError("");
    startTransition(async () => {
      addOptimistic(placeholderTask(title, captureArea));
      const result = await createTask(formData);
      if (!result.ok) {
        setCaptureError(result.error);
        if (input.current) input.current.value = title;
      }
      router.refresh();
    });
  }

  function unblock(id: string) {
    startTransition(async () => {
      await unblockTask(id);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-start gap-6 px-4 pt-7 pb-24 sm:px-[clamp(16px,3vw,36px)] md:pb-10">
      <section className="flex min-w-0 flex-[2_1_520px] flex-col gap-4">
        <header className="flex flex-col gap-0.5">
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">Backlog</h1>
          <p className="text-sm text-muted">Everything not planned yet. It stays here, out of your day, until you choose it.</p>
        </header>

        <form action={capture}>
          <label className="flex min-h-[52px] items-center gap-2.5 rounded-[14px] border-[1.5px] border-ink bg-surface pr-2 pl-4">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="text-muted">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <input
              ref={input}
              name="title"
              autoComplete="off"
              placeholder={`Add a task to ${areaById.get(captureArea)?.name ?? "the backlog"}… just the title is fine`}
              aria-label="New task title"
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
            />
            <kbd className="rounded-md bg-chip px-2 py-1 font-sans text-xs text-muted">Enter</kbd>
          </label>
          {captureError ? <p role="alert" className="mt-2 text-sm font-semibold">{captureError}</p> : null}
        </form>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filters">
          <button type="button" aria-pressed={areaId === null} onClick={() => setAreaId(null)} className={`${chip} ${areaId === null ? chipOn : chipOff}`}>
            All · {optimistic.length}
          </button>
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={areaId === a.id}
              onClick={() => { setAreaId(a.id); setProjectId(""); }}
              className={`${chip} ${areaId === a.id ? chipOn : chipOff}`}
            >
              <AreaDot colour={a.colour} className="size-2" />
              {a.name} · {counts[a.id] ?? 0}
            </button>
          ))}
          <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={dashedSelect}>
            <option value="">Any project</option>
            <option value="none">No project</option>
            {projects
              .filter((p) => !areaId || p.area_id === areaId)
              .map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
          </select>
          <select aria-label="Size" value={size} onChange={(e) => setSize(e.target.value as SizeBucket | "")} className={dashedSelect}>
            <option value="">Any size</option>
            {(Object.keys(SIZE_BUCKET_LABELS) as SizeBucket[]).map((b) => (
              <option key={b} value={b}>{SIZE_BUCKET_LABELS[b]}</option>
            ))}
          </select>
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as BacklogSort)}
            className="min-h-9 rounded-full border border-[#C5D2EA] bg-work-tint px-3 text-[13px] font-bold text-link-hover dark:border-line"
          >
            <option value="impact">Sort: high impact first</option>
            <option value="priority">Sort: priority</option>
            <option value="oldest">Sort: oldest first</option>
            <option value="newest">Sort: newest first</option>
          </select>
        </div>

        <div className="flex flex-col overflow-hidden rounded-[14px] border border-line bg-surface">
          {visible.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">
              {optimistic.length === 0 ? "Nothing here yet. Press C anywhere to capture a task." : "No tasks match these filters."}
            </p>
          ) : null}
          {visible.slice(0, shown).map((t) => {
            const area = areaById.get(t.area_id);
            const project = t.project_id ? projectById.get(t.project_id) : null;
            const saving = t.id.startsWith("optimistic-");
            return (
              <button
                key={t.id}
                type="button"
                disabled={saving}
                onClick={() => setEditing(t)}
                className="flex min-h-14 items-center gap-3 border-b border-line px-3.5 py-2 text-left last:border-b-0 hover:bg-ground disabled:opacity-60"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">{t.title}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    {area ? <AreaDot colour={area.colour} /> : null}
                    {[area?.name, project?.title, saving ? "saving…" : addedLabel(t.created_at, today)].filter(Boolean).join(" · ")}
                    {t.impact ? <ImpactChip impact={t.impact} /> : null}
                    {t.deadline ? <DueChip date={t.deadline} /> : null}
                  </span>
                </span>
                <span className="text-[13px] font-semibold text-ink-soft tabular-nums">
                  {t.estimate_minutes ? formatEstimate(t.estimate_minutes) : ""}
                </span>
              </button>
            );
          })}
          {visible.length > shown ? (
            <button type="button" onClick={() => setShown(shown + PAGE)} className="min-h-12 text-sm font-semibold text-link hover:text-link-hover">
              Show {Math.min(PAGE, visible.length - shown)} more
            </button>
          ) : null}
        </div>
      </section>

      <aside id="blocked" aria-labelledby="blocked-heading" className="flex min-w-0 flex-[1_1_300px] scroll-mt-6 flex-col gap-3">
        <header className="flex items-center gap-2 pt-1.5">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="text-ink-soft">
            <circle cx="12" cy="12" r="9" />
            <path d="M10 9v6M14 9v6" />
          </svg>
          <h2 id="blocked-heading" className="text-xl font-bold">Blocked</h2>
          <span className="text-sm text-muted">· waiting on someone</span>
        </header>
        {blocked.length === 0 ? <p className="text-sm text-muted">Nothing is blocked.</p> : null}
        {blocked.map((b) => {
          const area = areaById.get(b.area_id);
          return (
            <div key={b.id} className="flex flex-col gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-blocked-line bg-ground p-3.5">
              <button type="button" onClick={() => setEditing(b)} className="flex flex-col gap-0.5 text-left">
                <span className="text-[15px] font-semibold">{b.title}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  {area ? <AreaDot colour={area.colour} /> : null}
                  {[area?.name, b.estimate_minutes ? formatEstimate(b.estimate_minutes) : null].filter(Boolean).join(" · ")}
                </span>
              </button>
              {b.blocked_note ? <p className="rounded-lg border border-line bg-surface px-2.5 py-2 text-sm leading-snug">{b.blocked_note}</p> : null}
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 text-xs text-muted">
                  {b.blocked_check_back ? <CheckBackText date={b.blocked_check_back} /> : "No check-back date"}
                </span>
                <button type="button" onClick={() => unblock(b.id)} className="min-h-9 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-bold">
                  Unblock
                </button>
              </div>
            </div>
          );
        })}
        <p className="text-[13px] leading-normal text-muted">
          Blocked tasks never sit in your day. On their check-back date, the morning check-in asks if you&apos;re still waiting.
        </p>
      </aside>

      <TaskSheet key={editing?.id ?? "none"} task={editing} areas={areas} projects={projects} onClose={() => setEditing(null)} />
    </div>
  );
}

function placeholderTask(title: string, areaId: string): Task {
  const now = new Date().toISOString();
  return {
    id: `optimistic-${now}`,
    user_id: "",
    title,
    notes: null,
    area_id: areaId,
    project_id: null,
    task_type_id: null,
    estimate_minutes: null,
    priority: 2,
    impact: null,
    status: "backlog",
    planned_date: null,
    sort_order: 0,
    deadline: null,
    fixed_start: null,
    fixed_end: null,
    cycle_id: null,
    cycle_week: null,
    blocked_note: null,
    blocked_check_back: null,
    skip_count: 0,
    top_pick_date: null,
    completed_at: null,
    routine_id: null,
    routine_moved: false,
    occurrence_key: null,
    created_at: now,
    updated_at: now,
  };
}
