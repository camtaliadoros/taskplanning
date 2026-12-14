import "server-only";
import { createClient } from "./server";
import type { TimerSessionRow } from "./types";
import { actualSeconds, todayISO, todayQueue, type TimerSettings } from "@/lib/planning";

export type TimerTask = {
  id: string;
  title: string;
  estimate_minutes: number | null;
  area: { name: string; colour: string; trackTime: boolean } | null;
};

export type TimerData = {
  /** Server time when this was loaded, so the browser can correct for a wrong clock. */
  serverNow: string;
  today: string;
  session: TimerSessionRow | null;
  task: TimerTask | null;
  /** Time logged on this task before the current session. */
  priorSeconds: number;
  settings: TimerSettings & { defaultMode: TimerSessionRow["mode"]; sound: boolean };
  /** Today's open tasks in queue order (fixed first), excluding the one being timed. */
  queue: TimerTask[];
};

/** Everything the timer, /now and the Today banner need. */
export async function loadTimer(): Promise<TimerData> {
  const supabase = await createClient(); // reads cookies first, so the rest runs per request
  const today = todayISO();
  const [session, settings, areas, tasks] = await Promise.all([
    supabase.from("timer_sessions").select("*").maybeSingle(),
    supabase
      .from("user_settings")
      .select("timer_default_mode, pomodoro_work_minutes, pomodoro_break_minutes, flow_nudge_minutes, timer_sound")
      .maybeSingle(),
    supabase.from("areas").select("id, name, colour, track_time"),
    supabase.from("tasks").select("*").eq("planned_date", today).in("status", ["planned", "done"]).order("sort_order"),
  ]);

  const areaById = new Map((areas.data ?? []).map((a) => [a.id, { name: a.name, colour: a.colour, trackTime: a.track_time }]));
  const toTimerTask = (t: { id: string; title: string; estimate_minutes: number | null; area_id: string }): TimerTask => ({
    id: t.id,
    title: t.title,
    estimate_minutes: t.estimate_minutes,
    area: areaById.get(t.area_id) ?? null,
  });

  const s = session.data ?? null;
  let task: TimerTask | null = null;
  let priorSeconds = 0;
  if (s) {
    const [taskRow, entries] = await Promise.all([
      supabase.from("tasks").select("id, title, estimate_minutes, area_id").eq("id", s.task_id).maybeSingle(),
      supabase.from("time_entries").select("started_at, ended_at").eq("task_id", s.task_id).lt("started_at", s.started_at),
    ]);
    task = taskRow.data ? toTimerTask(taskRow.data) : null;
    priorSeconds = actualSeconds(entries.data ?? [], new Date());
  }

  const q = todayQueue(tasks.data ?? [], today);
  const queue = [...q.fixed.filter((t) => t.status !== "done"), ...q.now, ...q.later]
    .filter((t) => t.id !== s?.task_id)
    .map(toTimerTask);

  const st = settings.data;
  return {
    serverNow: new Date().toISOString(),
    today,
    session: s,
    task,
    priorSeconds,
    settings: {
      defaultMode: st?.timer_default_mode ?? "flow",
      pomodoroWorkMinutes: st?.pomodoro_work_minutes ?? 25,
      pomodoroBreakMinutes: st?.pomodoro_break_minutes ?? 5,
      flowNudgeMinutes: st?.flow_nudge_minutes ?? 60,
      sound: st?.timer_sound ?? false,
    },
    queue,
  };
}
