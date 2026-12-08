"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import type { ProjectOption, Task } from "@/components/tasks/types";
import { dayHours, formatEstimate, formatHours, isoToLondon, todayQueue, weekHours } from "@/lib/planning";
import type { TodayArea } from "../today-view";

const BLANK_ROWS = 3;

/**
 * A5 paper card for the day. Work is left off by default (it lives on the
 * work computer); ?all=1 includes it.
 */
export function PrintCard({
  today,
  areas,
  tasks,
  includeWork,
}: {
  today: string;
  areas: TodayArea[];
  tasks: Task[];
  projects: ProjectOption[];
  includeWork: boolean;
}) {
  const shown = areas.filter((a) => includeWork || a.name !== "Work");
  const q = todayQueue(tasks, today, Number.MAX_SAFE_INTEGER);
  const open = [...q.fixed, ...q.now, ...q.later];
  const heading = shown.map((a) => a.name.toLowerCase()).join(" and ");

  return (
    <div className="flex flex-1 flex-col items-center gap-4 px-4 py-6 print:p-0">
      <style>{`@page { size: A5; margin: 12mm; }`}</style>

      <div className="no-print flex w-full max-w-[148mm] flex-wrap items-center justify-between gap-2">
        <Link href="/today" className="text-sm text-link hover:text-link-hover">
          ← Back to Today
        </Link>
        <div className="flex items-center gap-3">
          <Link
            href={includeWork ? "/today/print" : "/today/print?all=1"}
            className="text-sm text-link hover:text-link-hover"
          >
            {includeWork ? "Leave Work off" : "Include Work"}
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-11 rounded-xl bg-fixed px-4 text-[15px] font-bold text-fixed-ink"
          >
            Print
          </button>
        </div>
      </div>

      <article className="w-full max-w-[148mm] rounded-xl border border-line bg-surface p-6 text-ink print:max-w-none print:rounded-none print:border-0 print:p-0">
        <header className="border-b-2 border-ink pb-2">
          <p className="text-xs font-semibold tracking-[0.08em] text-muted uppercase">
            Today · {heading.charAt(0).toUpperCase() + heading.slice(1)}
          </p>
          <h1 className="text-2xl font-bold tracking-[-0.01em]">{format(parseISO(today), "EEEE d MMMM")}</h1>
        </header>

        {shown.map((area) => {
          const week = weekHours(area.usualWeek, area.weekHours).hours;
          const hours = dayHours(today, area.usualWeek, week, area.dayHours);
          const rows = open.filter((t) => t.area_id === area.id);
          return (
            <section key={area.id} className="mt-5 break-inside-avoid">
              <h2 className="border-b border-line pb-1 text-sm font-bold">
                {area.name} · {formatHours(hours)}
              </h2>
              <ul>
                {rows.map((t) => (
                  <li key={t.id} className="flex items-baseline gap-3 border-b border-line py-2 text-[15px]">
                    <span aria-hidden className="inline-block size-4 shrink-0 translate-y-0.5 rounded-[3px] border-[1.5px] border-ink" />
                    <span className="flex-1">
                      {t.fixed_start ? <span className="mr-1.5 font-semibold tabular-nums">{isoToLondon(t.fixed_start).time}</span> : null}
                      {t.title}
                    </span>
                    <span className="text-sm text-muted tabular-nums">{formatEstimate(t.estimate_minutes)}</span>
                  </li>
                ))}
                {Array.from({ length: BLANK_ROWS }, (_, i) => (
                  <li key={`blank-${i}`} className="flex items-baseline gap-3 border-b border-line py-2 text-[15px]">
                    <span aria-hidden className="inline-block size-4 shrink-0 translate-y-0.5 rounded-[3px] border-[1.5px] border-ink" />
                    <span className="flex-1">&nbsp;</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <footer className="mt-6 text-sm text-muted">Tonight: tick what&apos;s done, then a 1-minute review in the app.</footer>
      </article>
    </div>
  );
}
