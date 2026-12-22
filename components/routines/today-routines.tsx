"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { areaStyle } from "@/components/tasks/area-style";
import type { Task } from "@/components/tasks/types";
import { addDaysISO, formatEstimate } from "@/lib/planning";

type Area = { id: string; name: string; colour: string };
export type UpcomingRoutine = { date: string; areaId: string; title: string };

/**
 * The top of Today: today's routines as a quick tick list, and a strip of the
 * next seven days so the week ahead is visible at a glance.
 */
export function TodayRoutines({
  today,
  routines,
  upcoming,
  areaById,
  onToggle,
  onOpen,
}: {
  today: string;
  routines: Task[];
  upcoming: UpcomingRoutine[];
  areaById: Map<string, Area>;
  onToggle: (t: Task) => void;
  onOpen: (t: Task) => void;
}) {
  if (routines.length === 0 && upcoming.length === 0) return null;
  const done = routines.filter((t) => t.status === "done").length;
  const sorted = [...routines].sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));

  return (
    <section aria-labelledby="routines-today" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 id="routines-today" className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">
          <RepeatIcon />
          Routines
        </h2>
        <span className="text-[13px] text-muted">
          {routines.length > 0 ? `${done} of ${routines.length} done` : <Link href="/routines" className="text-link">Edit routines</Link>}
        </span>
      </div>

      {routines.length > 0 ? (
        <ul className="flex flex-col rounded-[14px] border border-line bg-surface">
          {sorted.map((t) => {
            const area = areaById.get(t.area_id);
            const s = areaStyle(area?.name ?? "", area?.colour ?? "#5C6370");
            const isDone = t.status === "done";
            return (
              <li key={t.id} className={`flex items-center gap-1 border-b border-line pr-3 last:border-b-0 ${isDone ? "opacity-55" : ""}`}>
                <button
                  type="button"
                  onClick={() => onToggle(t)}
                  aria-label={`${isDone ? "Mark not done" : "Mark done"}: ${t.title}`}
                  className="flex size-11 flex-none items-center justify-center"
                >
                  <span
                    className="flex size-[22px] items-center justify-center rounded-md border-2 text-white"
                    style={{ borderColor: isDone ? s.dot : "var(--blocked-line)", background: isDone ? s.dot : "transparent" }}
                  >
                    {isDone ? (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    ) : null}
                  </span>
                </button>
                <button type="button" onClick={() => onOpen(t)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
                  <span className={`min-w-0 flex-1 truncate text-[15px] font-semibold ${isDone ? "line-through" : ""}`}>{t.title}</span>
                  <span className="size-2 flex-none rounded-full" style={{ background: s.dot }} aria-hidden="true" />
                  <span className="flex-none text-[13px] text-muted tabular-nums">
                    <span className="sr-only">{area?.name}, </span>
                    {formatEstimate(t.estimate_minutes)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <WeekStrip today={today} todays={routines} upcoming={upcoming} areaById={areaById} />
    </section>
  );
}

function WeekStrip({
  today,
  todays,
  upcoming,
  areaById,
}: {
  today: string;
  todays: Task[];
  upcoming: UpcomingRoutine[];
  areaById: Map<string, Area>;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i));
  return (
    <ol aria-label="Routines over the next 7 days" className="grid grid-cols-7 gap-1">
      {days.map((day, i) => {
        const items = i === 0 ? todays.map((t) => ({ areaId: t.area_id, title: t.title })) : upcoming.filter((u) => u.date === day);
        const d = parseISO(day);
        return (
          <li
            key={day}
            title={items.map((x) => x.title).join(", ")}
            className={`flex flex-col items-center gap-1 rounded-[10px] py-1.5 ${i === 0 ? "bg-chip" : ""}`}
          >
            <span className="text-[11px] font-semibold text-muted uppercase">{format(d, "EEE")}</span>
            <span className="text-sm font-bold tabular-nums">{format(d, "d")}</span>
            <span className="flex h-2 items-center gap-0.5" aria-hidden="true">
              {items.slice(0, 4).map((x, j) => {
                const a = areaById.get(x.areaId);
                return <span key={j} className="size-1.5 rounded-full" style={{ background: areaStyle(a?.name ?? "", a?.colour ?? "#5C6370").dot }} />;
              })}
            </span>
            <span className="sr-only">
              {format(d, "EEEE")}: {items.length === 0 ? "no routines" : `${items.length} ${items.length === 1 ? "routine" : "routines"}, ${items.map((x) => x.title).join(", ")}`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function RepeatIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-ink">
      <path d="M4 12a8 8 0 0 1 14-5.3L20 9" />
      <path d="M20 4v5h-5" />
      <path d="M20 12a8 8 0 0 1-14 5.3L4 15" />
      <path d="M4 20v-5h5" />
    </svg>
  );
}
