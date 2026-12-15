/**
 * Today's queue: fixed items pinned, then up to three tasks at a time.
 * Pure. Only today's planned tasks appear; a task planned for an earlier day
 * is not pulled in here (it waits for the evening review, without any flag).
 */
import type { ISODate } from "./dates";

export type TodayTask = {
  id: string;
  status: "backlog" | "planned" | "done" | "blocked" | "skipped";
  planned_date: string | null;
  fixed_start: string | null;
  top_pick_date: string | null;
  sort_order: number;
  completed_at: string | null;
};

export type TodayQueue<T> = {
  /** Fixed items for today, by start time. */
  fixed: T[];
  /** The next tasks to do: top picks first, then the planned order. */
  now: T[];
  /** The rest of today's open tasks, shown on request. */
  later: T[];
  /** Finished today. */
  done: T[];
  total: number;
};

export const AT_A_TIME = 3;

export function todayQueue<T extends TodayTask>(tasks: readonly T[], today: ISODate, atATime = AT_A_TIME): TodayQueue<T> {
  const mine = tasks.filter((t) => t.planned_date === today && t.status !== "blocked" && t.status !== "skipped");
  const fixed = mine.filter((t) => t.fixed_start).sort((a, b) => a.fixed_start!.localeCompare(b.fixed_start!));
  const flexible = mine.filter((t) => !t.fixed_start);
  const open = flexible
    .filter((t) => t.status !== "done")
    .sort((a, b) => topRank(a, today) - topRank(b, today) || a.sort_order - b.sort_order);
  const done = flexible
    .filter((t) => t.status === "done")
    .sort((a, b) => (a.completed_at ?? "").localeCompare(b.completed_at ?? ""));
  return {
    fixed,
    now: open.slice(0, atATime),
    later: open.slice(atATime),
    done,
    total: flexible.length,
  };
}

function topRank(t: TodayTask, today: ISODate): number {
  return t.top_pick_date === today ? 0 : 1;
}

/** Pick a task for "Just pick one for me": the first top pick, else the shortest open task. */
export function pickOne<T extends TodayTask & { estimate_minutes: number | null }>(queue: TodayQueue<T>, today: ISODate): T | null {
  const open = [...queue.now, ...queue.later];
  if (open.length === 0) return null;
  const top = open.find((t) => t.top_pick_date === today);
  if (top) return top;
  return [...open].sort((a, b) => (a.estimate_minutes ?? 999) - (b.estimate_minutes ?? 999))[0];
}
