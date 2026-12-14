import "server-only";
import { createClient } from "./server";
import type { TimerSessionRow } from "./types";
import { actualSeconds, todayISO, todayQueue, typeStats, type TimerSettings, type TypeStats } from "@/lib/planning";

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
  /** The task's type and its recent average, when it has one. */
  taskType: { name: string; stats: TypeStats | null } | null;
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
  let taskType: TimerData["taskType"] = null;
  if (s) {
    const [taskRow, entries] = await Promise.all([
      supabase.from("tasks").select("id, title, estimate_minutes, area_id, task_type_id").eq("id", s.task_id).maybeSingle(),
      supabase.from("time_entries").select("started_at, ended_at").eq("task_id", s.task_id).lt("started_at", s.started_at),
    ]);
    task = taskRow.data ? toTimerTask(taskRow.data) : null;
    priorSeconds = actualSeconds(entries.data ?? [], new Date());
    const typeId = taskRow.data?.task_type_id;
    if (typeId) {
      const [type, recent] = await Promise.all([
        supabase.from("task_types").select("name").eq("id", typeId).maybeSingle(),
        supabase.from("task_type_recent").select("task_type_id, estimate_minutes, completed_at, actual_seconds").eq("task_type_id", typeId),
      ]);
      if (type.data) taskType = { name: type.data.name, stats: typeStats(recent.data ?? []).get(typeId) ?? null };
    }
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
    taskType,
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
