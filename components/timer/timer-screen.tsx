"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  finishTimer,
  keepGoing,
  pauseTimer,
  resumeTimer,
  setTimerMode,
  startBreak,
  endBreak,
  startTimer,
  stopTimer,
} from "@/app/actions/timer";
import { areaStyle } from "@/components/tasks/area-style";
import type { TimerData, TimerTask } from "@/lib/db/timer";
import type { TimerMode } from "@/lib/db/types";
import { formatClock, formatDuration, formatEstimate, MIN_SAMPLES, timerCaption } from "@/lib/planning";
import { CheckIcon, PauseIcon, PlayIcon, SkipIcon } from "./icons";
import { useTimer } from "./use-timer";

const MODES: { value: TimerMode; label: string }[] = [
  { value: "pomodoro", label: "Pomodoro" },
  { value: "flow", label: "Flow" },
  { value: "countdown", label: "Countdown" },
];

const RING_R = 116;
const RING_C = 2 * Math.PI * RING_R;

export function TimerScreen({ data }: { data: TimerData }) {
  const router = useRouter();
  const { view, pending, error, act } = useTimer(data);
  const [switching, setSwitching] = useState(false);
  const [finished, setFinished] = useState<string | null>(null);
  const [idleMode, setIdleMode] = useState<TimerMode>(data.settings.defaultMode);
  const session = data.session;
  const task = data.task;

  function onDone() {
    const title = task?.title ?? null;
    act(finishTimer, (r) => {
      if (r.ok) setFinished(title);
    });
  }

  function onStart(t: TimerTask, mode: TimerMode) {
    setSwitching(false);
    setFinished(null);
    act(() => startTimer(t.id, mode));
  }

  function onPauseResume() {
    if (!view) return;
    act(view.running ? pauseTimer : resumeTimer);
  }

  // Keyboard: Space pauses or resumes, D marks done.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(el.tagName))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!session || pending) return;
      if (e.key === " ") {
        e.preventDefault();
        act(view?.running ? pauseTimer : resumeTimer);
      } else if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        onDone();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const header = (
    <div className="flex items-center justify-between">
      <Link href="/today" className="inline-flex min-h-11 items-center gap-1 text-[15px] font-semibold text-link hover:text-link-hover">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Today
      </Link>
      <span className="flex items-center gap-3">
        <span className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">{session ? "Now playing" : "Timer"}</span>
        <Link href="/now" target="_blank" className="min-h-11 content-center text-[13px] font-semibold text-link hover:text-link-hover">
          Compact view
        </Link>
      </span>
    </div>
  );

  if (!session || !view || !task) {
    const [next, ...rest] = data.queue;
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 pt-5 pb-28 md:pb-10">
        {header}
        {finished ? (
          <p role="status" className="rounded-[14px] border border-line bg-surface px-4 py-3.5 text-[15px]">
            <span className="font-semibold">Done:</span> {finished}
          </p>
        ) : null}
        <ModePicker value={idleMode} onChange={setIdleMode} />
        {next ? (
          <>
            <div className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
              <span className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Up next</span>
              <AreaChip task={next} start />
              <span className="text-xl font-bold">{next.title}</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => onStart(next, idleMode)}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-fixed text-[17px] font-bold text-fixed-ink disabled:opacity-60"
              >
                <PlayIcon /> Start
              </button>
            </div>
            {rest.length ? <TaskList tasks={rest} onStart={(t) => onStart(t, idleMode)} disabled={pending} label="Also today" /> : null}
          </>
        ) : (
          <p className="rounded-[14px] border border-line bg-surface px-4 py-6 text-center text-[15px] text-ink-soft">
            Nothing left for today. <Link href="/week" className="font-semibold text-link">Plan from the Week view</Link>, or start a task from the{" "}
            <Link href="/backlog" className="font-semibold text-link">Backlog</Link>.
          </p>
        )}
        {error ? <p role="alert" className="text-sm font-semibold">{error}</p> : null}
      </div>
    );
  }

  const s = areaStyle(task.area?.name ?? "", task.area?.colour ?? "#5C6370");
  const ctx = { estimateMinutes: task.estimate_minutes, priorSeconds: data.priorSeconds };
  const caption = timerCaption(view, session.mode, ctx);
  const onBreak = view.phase === "break";
  const ringColour = onBreak ? "var(--personal)" : s.dot;
  const upNext = data.queue[0];

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-[18px] px-5 pt-5 pb-28 md:pb-10">
      {header}
      <ModePicker value={session.mode} onChange={(m) => act(() => setTimerMode(m))} disabled={pending} />

      <div className="flex flex-col items-center gap-1.5 pt-1 text-center">
        <AreaChip task={task} suffix={data.taskType?.name} />
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{task.title}</h1>
      </div>

      <div className="relative size-[260px] self-center">
        <svg width="260" height="260" viewBox="0 0 260 260" aria-hidden="true" className="absolute inset-0">
          <circle cx="130" cy="130" r={RING_R} fill="none" stroke="var(--track)" strokeWidth="10" />
          <circle
            cx="130"
            cy="130"
            r={RING_R}
            fill="none"
            stroke={ringColour}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${(view.progress * RING_C).toFixed(1)} ${RING_C.toFixed(1)}`}
            transform="rotate(-90 130 130)"
            style={{ transition: "stroke-dasharray 0.9s linear" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <span role="timer" aria-live="off" className="text-[52px] font-semibold tracking-[-0.02em] tabular-nums">
            {view.overSeconds > 0 ? "+" : ""}
            {formatClock(view.clockSeconds)}
          </span>
          <span className="px-6 text-sm text-muted">{view.running || onBreak ? caption : "Paused"}</span>
        </div>
      </div>

      {data.taskType?.stats && data.taskType.stats.count >= MIN_SAMPLES ? (
        <p className="text-center text-[13px] text-muted">
          Your last {data.taskType.stats.count} {data.taskType.name.toLowerCase()} tasks took {formatDuration(data.taskType.stats.avgActualMinutes * 60)} on average
        </p>
      ) : null}
      <p className="text-center text-[13px] text-muted">
        {data.priorSeconds > 0 || session.tracked
          ? `${formatDuration(view.taskSeconds)} on this task so far${task.estimate_minutes ? ` · estimate ${formatEstimate(task.estimate_minutes)}` : ""}`
          : "Focus only: this area doesn't log time"}
      </p>

      {onBreak ? (
        <Notice icon="cup">
          <span className="text-sm leading-snug">{view.breakComplete ? "Break's over." : "Break time. Step away for a few minutes."}</span>
          <span className="flex gap-2">
            <SoftButton onClick={() => act(() => endBreak(true))} disabled={pending}>
              {view.breakComplete ? "Start again" : "Skip break"}
            </SoftButton>
          </span>
        </Notice>
      ) : view.nudgeDue ? (
        <Notice icon="cup">
          <span className="text-sm leading-snug">
            {formatDuration(view.focusSeconds - session.nudge_from_seconds)} in. Stand up, stretch, have some water?
          </span>
          <span className="flex gap-2">
            <SoftButton onClick={() => act(() => startBreak(5))} disabled={pending}>Take 5</SoftButton>
            <TextButton onClick={() => act(keepGoing)} disabled={pending}>Keep going</TextButton>
          </span>
        </Notice>
      ) : null}

      {error ? <p role="alert" className="text-center text-sm font-semibold">{error}</p> : null}

      <div className="flex-1" />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onPauseResume}
          disabled={pending || onBreak}
          aria-label={view.running && !onBreak ? "Pause (Space)" : "Resume (Space)"}
          className="flex size-[60px] flex-none items-center justify-center rounded-full border border-line-strong bg-surface text-ink disabled:opacity-50"
        >
          {view.running && !onBreak ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={pending}
          aria-keyshortcuts="D"
          className="flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-full bg-fixed text-[17px] font-bold text-fixed-ink disabled:opacity-60"
        >
          <CheckIcon /> Done
        </button>
        <button
          type="button"
          onClick={() => setSwitching(!switching)}
          aria-expanded={switching}
          aria-label="Switch task"
          className="flex size-[60px] flex-none items-center justify-center rounded-full border border-line-strong bg-surface text-ink"
        >
          <SkipIcon />
        </button>
      </div>

      {switching ? (
        <div className="flex flex-col gap-2">
          {data.queue.length ? (
            <TaskList tasks={data.queue} onStart={(t) => onStart(t, session.mode)} disabled={pending} label="Switch to" />
          ) : (
            <p className="text-center text-sm text-muted">No other tasks today.</p>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setSwitching(false);
              act(stopTimer, () => router.push("/today"));
            }}
            className="min-h-11 text-[15px] font-semibold text-link hover:text-link-hover"
          >
            Stop the timer, don&apos;t mark done
          </button>
        </div>
      ) : upNext ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-track px-3.5 py-3 text-sm">
          <span className="text-muted">Up next</span>
          <span className="truncate font-semibold">
            {upNext.title}
            {upNext.estimate_minutes ? ` · ${formatEstimate(upNext.estimate_minutes)}` : ""}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ModePicker({ value, onChange, disabled }: { value: TimerMode; onChange: (m: TimerMode) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Timer mode" className="grid grid-cols-3 gap-1 rounded-xl bg-track p-1">
      {MODES.map((m) => {
        const on = m.value === value;
        return (
          <button
            key={m.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => !on && onChange(m.value)}
            className={`min-h-10 rounded-[9px] text-sm ${on ? "bg-surface font-bold text-ink shadow-[0_1px_2px_rgba(31,35,40,0.12)]" : "font-semibold text-ink-soft"}`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

function AreaChip({ task, start, suffix }: { task: TimerTask; start?: boolean; suffix?: string }) {
  const s = areaStyle(task.area?.name ?? "", task.area?.colour ?? "#5C6370");
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full ${start ? "self-start" : "self-center"} px-2.5 py-1 text-[13px] font-semibold`} style={{ background: s.tint, color: s.ink }}>
      <span className="size-2 rounded-full" style={{ background: s.dot }} />
      {task.area?.name ?? "Task"}
      {suffix ? ` · ${suffix}` : ""}
    </span>
  );
}

function TaskList({ tasks, onStart, disabled, label }: { tasks: TimerTask[]; onStart: (t: TimerTask) => void; disabled: boolean; label: string }) {
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</h2>
      <ul className="flex flex-col gap-2">
        {tasks.map((t) => {
          const s = areaStyle(t.area?.name ?? "", t.area?.colour ?? "#5C6370");
          return (
            <li key={t.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onStart(t)}
                className="flex w-full items-center gap-3 rounded-[14px] border px-3 py-2.5 text-left disabled:opacity-60"
                style={{ background: s.tint, borderColor: s.line }}
              >
                <span className="flex size-9 flex-none items-center justify-center rounded-full bg-surface text-ink">
                  <PlayIcon size={16} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-semibold">{t.title}</span>
                  <span className="text-[13px] text-muted">
                    {t.area?.name}
                    {t.estimate_minutes ? ` · ${formatEstimate(t.estimate_minutes)}` : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Notice({ children }: { icon: "cup"; children: React.ReactNode }) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-[14px] border border-line bg-surface p-3.5">
      <span className="flex size-9 flex-none items-center justify-center rounded-[10px]" style={{ background: "var(--personal-tint)", color: "var(--personal-ink)" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" />
          <path d="M16 10h2a2 2 0 0 1 0 4h-2" />
          <path d="M9 3v3M12 3v3" />
        </svg>
      </span>
      <span className="flex flex-1 flex-col gap-2.5">{children}</span>
    </div>
  );
}

function SoftButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="min-h-10 rounded-[10px] border border-line bg-surface px-3.5 text-sm font-semibold text-ink disabled:opacity-60" />;
}

function TextButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="min-h-10 rounded-[10px] px-3.5 text-sm font-semibold text-link hover:text-link-hover disabled:opacity-60" />;
}
