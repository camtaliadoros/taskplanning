/**
 * The focus timer, as pure functions. Framework-free.
 *
 * The running timer is stored in the database (timer_sessions). These functions turn
 * that stored state plus "now" into what the screen shows: the clock, the ring, whether
 * a Pomodoro block or break has run out, and whether a Flow nudge is due. The browser
 * ticks by calling timerView again each second; nothing here writes anything.
 *
 * Overtime in Countdown is shown calmly: the clock counts on past the estimate, with
 * no warning colour or wording.
 */

export type TimerModeName = "pomodoro" | "flow" | "countdown";

export type TimerState = {
  mode: TimerModeName;
  phase: "focus" | "break";
  phase_banked_seconds: number;
  running_since: string | null;
  focus_banked_seconds: number;
  nudge_from_seconds: number;
  break_minutes: number | null;
};

export type TimerSettings = {
  pomodoroWorkMinutes: number;
  pomodoroBreakMinutes: number;
  flowNudgeMinutes: number;
};

export type TimerContext = {
  /** The task's estimate, for Countdown and the "of about" caption. */
  estimateMinutes: number | null;
  /** Time already logged on this task before this session (closed entries from earlier sessions). */
  priorSeconds: number;
};

export type TimerView = {
  running: boolean;
  phase: "focus" | "break";
  /** Seconds run in the current phase. */
  phaseSeconds: number;
  /** Focus seconds in this session (breaks excluded). */
  focusSeconds: number;
  /** Focus time on the task overall: earlier sessions plus this one. */
  taskSeconds: number;
  /** The big number, in seconds (always zero or more). */
  clockSeconds: number;
  /** Whether the clock counts down to a target. */
  countingDown: boolean;
  /** 0..1 for the ring. */
  progress: number;
  /** Seconds past the estimate in Countdown; 0 otherwise. */
  overSeconds: number;
  /** When the current Pomodoro block or break runs out, if running and it has one. */
  phaseEndsAt: string | null;
  /** A Pomodoro work block has run its length: time for a break. */
  blockComplete: boolean;
  /** A break has run its length. */
  breakComplete: boolean;
  /** Flow (or any focus run): a stand-up nudge is due. */
  nudgeDue: boolean;
};

export function phaseSeconds(state: Pick<TimerState, "phase_banked_seconds" | "running_since">, now: Date): number {
  if (!state.running_since) return state.phase_banked_seconds;
  const since = Date.parse(state.running_since);
  return state.phase_banked_seconds + Math.max(0, Math.floor((now.getTime() - since) / 1000));
}

/** Length of the current phase in seconds, or null if it has no set length. */
export function phaseLengthSeconds(state: TimerState, settings: TimerSettings): number | null {
  if (state.phase === "break") return (state.break_minutes ?? settings.pomodoroBreakMinutes) * 60;
  if (state.mode === "pomodoro") return settings.pomodoroWorkMinutes * 60;
  return null;
}

export function timerView(state: TimerState, now: Date, settings: TimerSettings, ctx: TimerContext): TimerView {
  const running = state.running_since !== null;
  const inPhase = phaseSeconds(state, now);
  const focusSeconds = state.focus_banked_seconds + (state.phase === "focus" ? inPhase : 0);
  const taskSeconds = ctx.priorSeconds + focusSeconds;
  const length = phaseLengthSeconds(state, settings);

  let phaseEndsAt: string | null = null;
  if (running && length !== null) {
    const start = Date.parse(state.running_since!) - state.phase_banked_seconds * 1000;
    phaseEndsAt = new Date(start + length * 1000).toISOString();
  }

  const base = {
    running,
    phase: state.phase,
    phaseSeconds: inPhase,
    focusSeconds,
    taskSeconds,
    phaseEndsAt,
    overSeconds: 0,
    blockComplete: false,
    breakComplete: false,
    nudgeDue: false,
  };

  if (state.phase === "break") {
    const len = length!;
    return {
      ...base,
      clockSeconds: Math.max(0, len - inPhase),
      countingDown: true,
      progress: clamp01(inPhase / len),
      breakComplete: inPhase >= len,
    };
  }

  if (state.mode === "pomodoro") {
    const len = length!;
    return {
      ...base,
      clockSeconds: Math.max(0, len - inPhase),
      countingDown: true,
      progress: clamp01(inPhase / len),
      blockComplete: inPhase >= len,
    };
  }

  if (state.mode === "countdown" && ctx.estimateMinutes) {
    const target = ctx.estimateMinutes * 60;
    const left = target - taskSeconds;
    return {
      ...base,
      clockSeconds: Math.abs(left),
      countingDown: left > 0,
      progress: clamp01(taskSeconds / target),
      overSeconds: Math.max(0, -left),
    };
  }

  // Flow, or Countdown on a task with no estimate: count up.
  const nudgeEvery = settings.flowNudgeMinutes * 60;
  const target = ctx.estimateMinutes ? ctx.estimateMinutes * 60 : null;
  return {
    ...base,
    clockSeconds: focusSeconds,
    countingDown: false,
    progress: target ? clamp01(taskSeconds / target) : clamp01((focusSeconds - state.nudge_from_seconds) / nudgeEvery),
    nudgeDue: state.mode === "flow" && running && focusSeconds - state.nudge_from_seconds >= nudgeEvery,
  };
}

/** 75 → "1:15", 4360 → "1:12:40". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Rounded to whole minutes for captions: 0 → "0m", 4500 → "1h 15m". */
export function formatDuration(totalSeconds: number): string {
  const minutes = Math.round(Math.max(0, totalSeconds) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** A task's actual time: the sum of its closed entries (a running entry counts up to now). */
export function actualSeconds(
  entries: readonly { started_at: string; ended_at: string | null }[],
  now: Date,
): number {
  return entries.reduce((sum, e) => {
    const end = e.ended_at ? Date.parse(e.ended_at) : now.getTime();
    return sum + Math.max(0, Math.floor((end - Date.parse(e.started_at)) / 1000));
  }, 0);
}

/** The gentle line under the clock. */
export function timerCaption(view: TimerView, mode: TimerModeName, ctx: TimerContext): string {
  if (view.phase === "break") return view.breakComplete ? "Break's over. Start when you're ready" : "Break";
  if (mode === "pomodoro") return view.blockComplete ? "Time for a break" : "Focus block";
  if (mode === "countdown") {
    if (!ctx.estimateMinutes) return "No estimate yet, so counting up";
    if (view.overSeconds > 0) return `${formatDuration(view.overSeconds)} past the estimate`;
    return `left of ${formatDuration(ctx.estimateMinutes * 60)}`;
  }
  if (ctx.estimateMinutes) return `of about ${formatDuration(ctx.estimateMinutes * 60)}`;
  return "Flow";
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
