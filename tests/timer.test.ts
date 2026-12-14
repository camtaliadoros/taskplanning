import { describe, expect, it } from "vitest";
import {
  actualSeconds,
  formatClock,
  formatDuration,
  phaseSeconds,
  timerCaption,
  timerView,
  type TimerState,
} from "@/lib/planning/timer";

const settings = { pomodoroWorkMinutes: 25, pomodoroBreakMinutes: 5, flowNudgeMinutes: 60 };
const T0 = "2026-12-14T10:00:00.000Z";
const at = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000);

function state(over: Partial<TimerState> = {}): TimerState {
  return {
    mode: "flow",
    phase: "focus",
    phase_banked_seconds: 0,
    running_since: T0,
    focus_banked_seconds: 0,
    nudge_from_seconds: 0,
    break_minutes: null,
    ...over,
  };
}

describe("phaseSeconds", () => {
  it("adds the running stretch to banked time", () => {
    expect(phaseSeconds(state({ phase_banked_seconds: 30 }), at(90))).toBe(120);
  });
  it("is just the banked time while paused", () => {
    expect(phaseSeconds(state({ phase_banked_seconds: 30, running_since: null }), at(9999))).toBe(30);
  });
  it("never goes negative if the clock is behind", () => {
    expect(phaseSeconds(state(), at(-5))).toBe(0);
  });
});

describe("timerView: flow", () => {
  const ctx = { estimateMinutes: null, priorSeconds: 0 };
  it("counts up", () => {
    const v = timerView(state(), at(4360), settings, ctx);
    expect(v.clockSeconds).toBe(4360);
    expect(v.countingDown).toBe(false);
    expect(v.phaseEndsAt).toBeNull();
  });
  it("nudges after the set minutes, and again after Keep going", () => {
    expect(timerView(state(), at(3599), settings, ctx).nudgeDue).toBe(false);
    expect(timerView(state(), at(3600), settings, ctx).nudgeDue).toBe(true);
    expect(timerView(state({ nudge_from_seconds: 3600 }), at(3700), settings, ctx).nudgeDue).toBe(false);
    expect(timerView(state({ nudge_from_seconds: 3600 }), at(7200), settings, ctx).nudgeDue).toBe(true);
  });
  it("does not nudge while paused", () => {
    expect(timerView(state({ running_since: null, phase_banked_seconds: 4000 }), at(0), settings, ctx).nudgeDue).toBe(false);
  });
  it("includes focus from before a break", () => {
    const v = timerView(state({ focus_banked_seconds: 600 }), at(60), settings, ctx);
    expect(v.focusSeconds).toBe(660);
    expect(v.clockSeconds).toBe(660);
  });
  it("fills the ring against the estimate when there is one", () => {
    const v = timerView(state(), at(1800), settings, { estimateMinutes: 60, priorSeconds: 0 });
    expect(v.progress).toBe(0.5);
  });
});

describe("timerView: pomodoro", () => {
  const ctx = { estimateMinutes: 60, priorSeconds: 0 };
  it("counts down the work block and says when it ends", () => {
    const v = timerView(state({ mode: "pomodoro" }), at(60), settings, ctx);
    expect(v.clockSeconds).toBe(24 * 60);
    expect(v.countingDown).toBe(true);
    expect(v.phaseEndsAt).toBe(at(25 * 60).toISOString());
    expect(v.blockComplete).toBe(false);
  });
  it("accounts for time before a pause when working out the end", () => {
    const v = timerView(state({ mode: "pomodoro", phase_banked_seconds: 600 }), at(0), settings, ctx);
    expect(v.phaseEndsAt).toBe(at(15 * 60).toISOString());
  });
  it("marks the block complete at zero, without going below", () => {
    const v = timerView(state({ mode: "pomodoro" }), at(26 * 60), settings, ctx);
    expect(v.blockComplete).toBe(true);
    expect(v.clockSeconds).toBe(0);
  });
  it("has no end time while paused", () => {
    expect(timerView(state({ mode: "pomodoro", running_since: null }), at(0), settings, ctx).phaseEndsAt).toBeNull();
  });
  it("counts down a break, which adds no focus time", () => {
    const s = state({ mode: "pomodoro", phase: "break", break_minutes: 5, focus_banked_seconds: 1500 });
    const v = timerView(s, at(120), settings, ctx);
    expect(v.clockSeconds).toBe(180);
    expect(v.focusSeconds).toBe(1500);
    expect(v.breakComplete).toBe(false);
    expect(timerView(s, at(300), settings, ctx).breakComplete).toBe(true);
  });
});

describe("timerView: countdown", () => {
  it("counts down from the estimate, less time already logged", () => {
    const v = timerView(state({ mode: "countdown" }), at(600), settings, { estimateMinutes: 60, priorSeconds: 1200 });
    expect(v.clockSeconds).toBe(1800);
    expect(v.countingDown).toBe(true);
    expect(v.overSeconds).toBe(0);
  });
  it("carries on calmly past zero", () => {
    const v = timerView(state({ mode: "countdown" }), at(3900), settings, { estimateMinutes: 60, priorSeconds: 0 });
    expect(v.countingDown).toBe(false);
    expect(v.clockSeconds).toBe(300);
    expect(v.overSeconds).toBe(300);
    expect(v.progress).toBe(1);
    expect(timerCaption(v, "countdown", { estimateMinutes: 60, priorSeconds: 0 })).toBe("5m past the estimate");
  });
  it("counts up when the task has no estimate", () => {
    const ctx = { estimateMinutes: null, priorSeconds: 0 };
    const v = timerView(state({ mode: "countdown" }), at(90), settings, ctx);
    expect(v.clockSeconds).toBe(90);
    expect(v.nudgeDue).toBe(false);
    expect(timerCaption(v, "countdown", ctx)).toMatch(/counting up/);
  });
});

describe("formatting", () => {
  it("formats the clock", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(75)).toBe("1:15");
    expect(formatClock(4360)).toBe("1:12:40");
  });
  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(4500)).toBe("1h 15m");
    expect(formatDuration(7200)).toBe("2h");
  });
});

describe("actualSeconds", () => {
  it("sums entries, counting an open one up to now", () => {
    const entries = [
      { started_at: T0, ended_at: at(600).toISOString() },
      { started_at: at(1000).toISOString(), ended_at: null },
    ];
    expect(actualSeconds(entries, at(1300))).toBe(900);
  });
});
