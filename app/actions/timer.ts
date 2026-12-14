"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/server";
import type { TimerMode } from "@/lib/db/types";

export type TimerResult = { ok: true; taskId?: string | null } | { ok: false; error: string };

const MODES: readonly TimerMode[] = ["pomodoro", "flow", "countdown"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh() {
  ["/today", "/timer", "/now", "/week", "/backlog"].forEach((p) => revalidatePath(p));
}

function at(value: string | null | undefined): string | null {
  if (!value) return null;
  return Number.isNaN(Date.parse(value)) ? null : new Date(value).toISOString();
}

async function run(fn: (s: Awaited<ReturnType<typeof createClient>>) => PromiseLike<{ error: { message: string } | null; data?: unknown }>, fallback: string): Promise<TimerResult> {
  const supabase = await createClient();
  const { error, data } = await fn(supabase);
  if (error) {
    // Messages raised by the timer functions are written for people; others are not.
    const friendly = /^(That task|Only)/.test(error.message) ? error.message : fallback;
    return { ok: false, error: friendly };
  }
  refresh();
  return { ok: true, taskId: typeof data === "string" ? data : undefined };
}

/** Start the timer on a task. Closes any timer already running. */
export async function startTimer(taskId: string, mode: TimerMode): Promise<TimerResult> {
  if (!UUID.test(taskId) || !MODES.includes(mode)) return { ok: false, error: "Couldn't start the timer." };
  return run((s) => s.rpc("timer_start", { p_task_id: taskId, p_mode: mode }), "Couldn't start the timer. Try again.");
}

export async function pauseTimer(): Promise<TimerResult> {
  return run((s) => s.rpc("timer_pause"), "Couldn't pause. Try again.");
}

export async function resumeTimer(): Promise<TimerResult> {
  return run((s) => s.rpc("timer_resume"), "Couldn't resume. Try again.");
}

/** Start a break. `endedAt` is when the focus block ended, if the browser knows it exactly. */
export async function startBreak(minutes: number, endedAt?: string | null): Promise<TimerResult> {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 1 || m > 60) return { ok: false, error: "Breaks are 1 to 60 minutes." };
  return run((s) => s.rpc("timer_start_break", { p_minutes: m, p_at: at(endedAt) }), "Couldn't start the break.");
}

/** End a break: carry straight on (skip), or wait paused because it ran out. */
export async function endBreak(carryOn: boolean, endedAt?: string | null): Promise<TimerResult> {
  return run((s) => s.rpc("timer_end_break", { p_run: carryOn, p_at: at(endedAt) }), "Couldn't end the break.");
}

export async function keepGoing(): Promise<TimerResult> {
  return run((s) => s.rpc("timer_keep_going"), "Couldn't save that.");
}

export async function setTimerMode(mode: TimerMode): Promise<TimerResult> {
  if (!MODES.includes(mode)) return { ok: false, error: "Pick a timer mode." };
  return run((s) => s.rpc("timer_set_mode", { p_mode: mode }), "Couldn't change the mode.");
}

/** Done: mark the task complete and stop. Returns the task id. */
export async function finishTimer(): Promise<TimerResult> {
  return run((s) => s.rpc("timer_finish", { p_done: true }), "Couldn't finish. Try again.");
}

/** Stop without completing the task (Switch). */
export async function stopTimer(): Promise<TimerResult> {
  return run((s) => s.rpc("timer_finish", { p_done: false }), "Couldn't stop the timer.");
}
