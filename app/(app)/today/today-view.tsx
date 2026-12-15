"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { saveDayHours, setTaskDone } from "@/app/actions/plan";
import { startTimer } from "@/app/actions/timer";
import { CapacityBar } from "@/components/capacity-bar";
import { areaStyle } from "@/components/tasks/area-style";
import { DueChip } from "@/components/tasks/chips";
import { TaskSheet } from "@/components/tasks/task-sheet";
import { TodayRoutines, type UpcomingRoutine } from "@/components/routines/today-routines";
import type { ProjectOption, Task } from "@/components/tasks/types";
import { PlayIcon } from "@/components/timer/icons";
import { NowPlaying } from "@/components/timer/now-playing";
import type { TimerData } from "@/lib/db/timer";
import {
  dayHours,
  fill,
  formatEstimate,
  formatHours,
  formatMinutes,
  isoToLondon,
  pickOne,
  sumMinutes,
  todayQueue,
  weekHours,
  type UsualWeek,
} from "@/lib/planning";

export type TodayArea = {
  id: string;
  name: string;
  colour: string;
  trackTime: boolean;
  usualWeek: UsualWeek;
  weekHours: number | null;
  dayHours: number | null;
};

export function TodayView({
  today,
  areas,
  tasks,
  projects,
  timer,
  prompt,
  upcomingRoutines = [],
}: {
  prompt?: React.ReactNode;
  upcomingRoutines?: UpcomingRoutine[];
  today: string;
  areas: TodayArea[];
  tasks: Task[];
  projects: ProjectOption[];
  timer: TimerData;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [showLater, setShowLater] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [editing, setEditing] = useState<Task | null>(null);
  const [message, setMessage] = useState("");
  const [items, toggle] = useOptimistic(tasks, (state, id: string) =>
    state.map((t) =>
      t.id === id
        ? t.status === "done"
          ? { ...t, status: "planned" as const, completed_at: null }
          : { ...t, status: "done" as const, completed_at: new Date().toISOString() }
        : t,
    ),
  );

  // Routines get their own tick list; the "3 at a time" queue is for tasks.
  const q = todayQueue(items.filter((t) => !t.routine_id), today);
  const routines = items.filter((t) => t.routine_id && t.planned_date === today && (t.status === "planned" || t.status === "done"));
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const doneCount = q.done.length;

  function onToggle(task: Task) {
    setMessage("");
    startTransition(async () => {
      toggle(task.id);
      const result = await setTaskDone(task.id, task.status !== "done");
      if (!result.ok) setMessage(result.error);
      router.refresh();
    });
  }

  function onStart(task: Task) {
    setMessage("");
    startTransition(async () => {
      const result = await startTimer(task.id, timer.settings.defaultMode);
      if (!result.ok) setMessage(result.error);
      else router.push("/timer");
    });
  }

  const timingId = timer.session?.task_id ?? null;

  function onPick() {
    const t = pickOne(q, today);
    if (!t) return;
    setHighlight(t.id);
    if (!q.now.some((x) => x.id === t.id)) setShowLater(true);
    requestAnimationFrame(() => document.getElementById(`task-${t.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3.5 px-5 pt-7 pb-28 md:pb-10">
      <header className="flex items-end justify-between">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-muted">{format(parseISO(today), "EEEE d MMMM")}</span>
          <h1 className="text-[32px] font-bold tracking-[-0.02em]">Today</h1>
        </div>
        <Link
          href="/today/print"
          aria-label="Print today's card"
          className="flex size-11 items-center justify-center rounded-xl border border-line bg-surface text-ink"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 9V3h10v6" />
            <rect x="3" y="9" width="18" height="8" rx="2" />
            <path d="M7 14h10v7H7z" />
          </svg>
        </Link>
      </header>

      <NowPlaying data={timer} />

      {prompt}

      <section aria-label="Today's hours" className="grid grid-cols-[repeat(auto-fit,minmax(100px,1fr))] gap-2">
        {areas.map((a) => (
          <AreaHours key={a.id} area={a} today={today} plannedMinutes={sumMinutes(items.filter((t) => t.area_id === a.id))} />
        ))}
      </section>

      <TodayRoutines today={today} routines={routines} upcoming={upcomingRoutines} areaById={areaById} onToggle={onToggle} onOpen={setEditing} />

      {q.fixed.map((t) => {
        const a = areaById.get(t.area_id);
        const start = isoToLondon(t.fixed_start!).time;
        const end = t.fixed_end ? `–${isoToLondon(t.fixed_end).time}` : "";
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => setEditing(t)}
            className={`flex items-center gap-3 rounded-[14px] bg-fixed px-4 py-3.5 text-left text-fixed-ink ${t.status === "done" ? "opacity-55" : ""}`}
          >
            <span className="flex size-9 flex-none items-center justify-center rounded-[10px] bg-white/15">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            </span>
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-xs font-semibold tracking-[0.04em] uppercase opacity-80">Fixed · {start}{end}</span>
              <span className="text-base font-semibold">{t.title}</span>
            </span>
            <span className="text-[13px] opacity-80">{a?.name}</span>
          </button>
        );
      })}

      <div className="flex items-baseline justify-between pt-1">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className="text-ink">
            <path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z" fill="currentColor" />
          </svg>
          Up next
        </h2>
        <span className="text-[13px] text-muted">{doneCount} of {q.total} done</span>
      </div>

      {message ? <p role="alert" className="text-sm font-semibold">{message}</p> : null}

      <ul className="flex flex-col gap-2">
        {q.now.map((t) => (
          <TaskRow key={t.id} task={t} area={areaById.get(t.area_id)} highlight={highlight === t.id} timing={timingId === t.id} onToggle={onToggle} onOpen={setEditing} onStart={onStart} />
        ))}
        {showLater
          ? q.later.map((t) => (
              <TaskRow key={t.id} task={t} area={areaById.get(t.area_id)} highlight={highlight === t.id} timing={timingId === t.id} onToggle={onToggle} onOpen={setEditing} onStart={onStart} />
            ))
          : null}
      </ul>

      {q.now.length === 0 ? (
        <p className="rounded-[14px] border border-line bg-surface px-4 py-6 text-center text-[15px] text-ink-soft">
          {q.total === 0 ? (
            <>Nothing planned for today. <Link href="/week" className="font-semibold text-link">Plan from the Week view</Link>.</>
          ) : (
            "That's everything for today."
          )}
        </p>
      ) : null}

      {q.later.length > 0 ? (
        <button type="button" onClick={() => setShowLater(!showLater)} className="min-h-11 text-[15px] font-semibold text-link hover:text-link-hover">
          {showLater ? "Show less" : `Also today · ${q.later.length} more`}
        </button>
      ) : null}

      {q.now.length + q.later.length > 1 ? (
        <button
          type="button"
          onClick={onPick}
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-line-strong text-[15px] font-semibold"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h3c5 0 5 10 10 10h3" />
            <path d="M4 17h3c1.5 0 2.6-.9 3.5-2.2" />
            <path d="M13.5 9.2C14.4 7.9 15.5 7 17 7h3" />
            <path d="M17 4l3 3-3 3" />
            <path d="M17 14l3 3-3 3" />
          </svg>
          Just pick one for me
        </button>
      ) : null}

      {q.done.length > 0 ? (
        <details className="rounded-[14px] border border-line bg-surface">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-ink-soft">Done today · {q.done.length}</summary>
          <ul className="flex flex-col gap-2 px-2 pb-2">
            {q.done.map((t) => (
              <TaskRow key={t.id} task={t} area={areaById.get(t.area_id)} onToggle={onToggle} onOpen={setEditing} />
            ))}
          </ul>
        </details>
      ) : null}

      <TaskSheet key={editing?.id ?? "none"} task={editing} areas={areas} projects={projects} onClose={() => setEditing(null)} />
    </div>
  );
}

function TaskRow({
  task,
  area,
  highlight,
  timing,
  onToggle,
  onOpen,
  onStart,
}: {
  task: Task;
  area: TodayArea | undefined;
  highlight?: boolean;
  timing?: boolean;
  onToggle: (t: Task) => void;
  onOpen: (t: Task) => void;
  onStart?: (t: Task) => void;
}) {
  const s = areaStyle(area?.name ?? "", area?.colour ?? "#5C6370");
  const done = task.status === "done";
  return (
    <li
      id={`task-${task.id}`}
      className={`flex items-center gap-1 rounded-[14px] border py-2 pr-2 pl-1 ${done ? "opacity-55" : ""} ${highlight ? "ring-2 ring-ink ring-offset-2 ring-offset-ground" : ""}`}
      style={{ background: s.tint, borderColor: s.line }}
    >
      <button
        type="button"
        onClick={() => onToggle(task)}
        aria-label={`${done ? "Mark not done" : "Mark done"}: ${task.title}`}
        className="flex size-11 flex-none items-center justify-center"
      >
        <span
          className="flex size-6 items-center justify-center rounded-full border-2 text-white"
          style={{ borderColor: done ? s.dot : "var(--blocked-line)", background: done ? s.dot : "transparent" }}
        >
          {done ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : null}
        </span>
      </button>
      <button type="button" onClick={() => onOpen(task)} className="flex min-w-0 flex-1 flex-col gap-1 py-1 text-left">
        <span className={`text-base font-semibold ${done ? "line-through" : ""}`}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <span className="size-2 rounded-full" style={{ background: s.dot }} />
          {area?.name}
          {task.estimate_minutes ? ` · ${formatEstimate(task.estimate_minutes)}` : ""}
          {task.deadline ? <DueChip date={task.deadline} /> : null}
        </span>
      </button>
      {onStart && !done ? (
        timing ? (
          <Link href="/timer" aria-label={`Open the timer: ${task.title}`} className="flex size-11 flex-none items-center justify-center rounded-full text-[13px] font-semibold" style={{ color: s.ink }}>
            <span className="size-2.5 animate-pulse rounded-full" style={{ background: s.dot }} />
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => onStart(task)}
            aria-label={`Start the timer: ${task.title}`}
            className="flex size-11 flex-none items-center justify-center rounded-full bg-surface/70 text-ink"
          >
            <PlayIcon size={18} />
          </button>
        )
      ) : null}
    </li>
  );
}

function AreaHours({ area, today, plannedMinutes }: { area: TodayArea; today: string; plannedMinutes: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const week = weekHours(area.usualWeek, area.weekHours).hours;
  const hours = dayHours(today, area.usualWeek, week, area.dayHours);
  const f = fill(hours * 60, plannedMinutes, 1);
  const s = areaStyle(area.name, area.colour);

  if (editing) {
    return (
      <form
        className="flex flex-col gap-1.5 rounded-xl border border-ink bg-surface px-3 py-2.5"
        action={(fd) =>
          startTransition(async () => {
            const result = await saveDayHours(today, area.id, String(fd.get("hours") ?? ""));
            if (result.ok) {
              setEditing(false);
              router.refresh();
            } else setError(result.error);
          })
        }
      >
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {area.name} hours today
          <input name="hours" autoFocus defaultValue={formatHours(hours).replace("–", "0")} className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-[15px] font-semibold text-ink" />
        </label>
        {error ? <span className="text-xs font-semibold">{error}</span> : null}
        <span className="flex gap-1.5">
          <button type="submit" disabled={pending} className="min-h-9 flex-1 rounded-lg bg-fixed text-[13px] font-bold text-fixed-ink">Save</button>
          <button type="button" onClick={() => setEditing(false)} className="min-h-9 rounded-lg px-2 text-[13px] font-semibold text-muted">Cancel</button>
        </span>
      </form>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={`${area.name}: ${formatMinutes(plannedMinutes)} planned of ${formatHours(hours)} today. Change today's hours`}
      className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-left"
    >
      <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
        <span className="size-2 rounded-full" style={{ background: s.dot }} />
        {area.name}
      </span>
      <span className="text-[15px] font-semibold tabular-nums">
        {formatMinutes(plannedMinutes)} <span className="font-medium text-muted">/ {formatHours(hours).replace("–", "0h")}</span>
      </span>
      <CapacityBar fill={f} colour={s.dot} height={4} label="" />
    </button>
  );
}
