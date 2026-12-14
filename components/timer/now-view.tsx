"use client";

import Link from "next/link";
import { finishTimer, pauseTimer, resumeTimer, startTimer } from "@/app/actions/timer";
import { areaStyle } from "@/components/tasks/area-style";
import type { TimerData } from "@/lib/db/timer";
import { formatClock, timerCaption } from "@/lib/planning";
import { CheckIcon, PauseIcon, PlayIcon, SkipIcon } from "./icons";
import { useTimer } from "./use-timer";

/**
 * The compact view: current task, time, and Done / Next. Next starts the next task in
 * today's queue without marking this one done.
 */
export function NowView({ data }: { data: TimerData }) {
  const { view, pending, error, act } = useTimer(data);
  const session = data.session;
  const task = data.task;
  const next = data.queue[0];

  if (!session || !view || !task) {
    return (
      <div className="flex min-h-full flex-1 flex-col justify-center gap-3 p-4">
        <span className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Nothing running</span>
        {next ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => act(() => startTimer(next.id, data.settings.defaultMode))}
            className="flex min-h-12 items-center gap-2 rounded-xl bg-fixed px-4 text-left text-[15px] font-bold text-fixed-ink disabled:opacity-60"
          >
            <PlayIcon size={18} />
            <span className="truncate">Start: {next.title}</span>
          </button>
        ) : (
          <Link href="/today" target="_blank" className="text-[15px] font-semibold text-link">Open Today</Link>
        )}
        {error ? <p role="alert" className="text-sm font-semibold">{error}</p> : null}
      </div>
    );
  }

  const s = areaStyle(task.area?.name ?? "", task.area?.colour ?? "#5C6370");
  const caption = view.running || view.phase === "break" ? timerCaption(view, session.mode, { estimateMinutes: task.estimate_minutes, priorSeconds: data.priorSeconds }) : "Paused";

  return (
    <div className="flex min-h-full flex-1 flex-col justify-center gap-3 p-4" style={{ borderTop: `4px solid ${s.dot}` }}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <span className="size-2 rounded-full" style={{ background: s.dot }} />
          {task.area?.name}
        </span>
        <span className="truncate text-[17px] font-bold">{task.title}</span>
      </div>
      <div className="flex items-baseline gap-2">
        <span role="timer" className="text-[40px] leading-none font-semibold tabular-nums">
          {view.overSeconds > 0 ? "+" : ""}
          {formatClock(view.clockSeconds)}
        </span>
        <span className="truncate text-[13px] text-muted">{caption}</span>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending || view.phase === "break"}
          onClick={() => act(view.running ? pauseTimer : resumeTimer)}
          aria-label={view.running ? "Pause" : "Resume"}
          className="flex size-12 flex-none items-center justify-center rounded-full border border-line-strong bg-surface disabled:opacity-50"
        >
          {view.running && view.phase === "focus" ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => act(finishTimer)}
          className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-full bg-fixed font-bold text-fixed-ink disabled:opacity-60"
        >
          <CheckIcon /> Done
        </button>
        {next ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => act(() => startTimer(next.id, session.mode))}
            aria-label={`Next: ${next.title}`}
            title={`Next: ${next.title}`}
            className="flex size-12 flex-none items-center justify-center rounded-full border border-line-strong bg-surface disabled:opacity-60"
          >
            <SkipIcon />
          </button>
        ) : null}
      </div>
      {next ? <p className="truncate text-[13px] text-muted">Up next: {next.title}</p> : null}
      {error ? <p role="alert" className="text-sm font-semibold">{error}</p> : null}
    </div>
  );
}
