"use client";

import Link from "next/link";
import { areaStyle } from "@/components/tasks/area-style";
import type { TimerData } from "@/lib/db/timer";
import { formatClock } from "@/lib/planning";
import { useTimer } from "./use-timer";

/** A slim bar on Today while a timer runs, linking to the full timer. */
export function NowPlaying({ data }: { data: TimerData }) {
  const { view } = useTimer(data);
  if (!data.session || !data.task || !view) return null;
  const s = areaStyle(data.task.area?.name ?? "", data.task.area?.colour ?? "#5C6370");
  const state = view.phase === "break" ? "On a break" : view.running ? "Now playing" : "Paused";
  return (
    <Link
      href="/timer"
      className="flex items-center gap-3 rounded-[14px] border px-4 py-3"
      style={{ background: s.tint, borderColor: s.line }}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs font-semibold tracking-[0.04em] uppercase" style={{ color: s.ink }}>{state}</span>
        <span className="truncate text-[15px] font-semibold">{data.task.title}</span>
      </span>
      <span className="text-xl font-semibold tabular-nums">
        {view.overSeconds > 0 ? "+" : ""}
        {formatClock(view.clockSeconds)}
      </span>
    </Link>
  );
}
