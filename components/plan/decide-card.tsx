"use client";

import { useState } from "react";
import type { Move } from "@/app/actions/review";
import { areaStyle } from "@/components/tasks/area-style";
import { DueChip } from "@/components/tasks/chips";
import type { Task } from "@/components/tasks/types";
import {
  addDaysISO,
  areaDaysFor,
  dayAvailableMinutes,
  dayUsedMinutes,
  formatEstimate,
  formatMinutes,
  nextWeekStart,
  planMinutes,
  previewMove,
  shouldAskBreakDown,
  type PlanArea,
} from "@/lib/planning";
import { MovePreviewPanel, dayLabel } from "./move-preview";

export type Decision =
  | { kind: "keep" }
  | { kind: "done" }
  | { kind: "move"; to: string | null; bumps: Move[]; ready: boolean; over?: boolean }
  | { kind: "blocked"; note: string; checkBack: string }
  | { kind: "letgo" }
  | { kind: "breakdown"; titles: string[] };

/** Is this decision complete enough to apply? */
export function isReady(d: Decision | undefined): boolean {
  if (!d) return false;
  if (d.kind === "move") return d.ready;
  if (d.kind === "breakdown") return d.titles.some((t) => t.trim());
  return true;
}

/** Tasks as they would be after the other cards' decisions: for honest previews. */
export function applyDecisions(tasks: readonly Task[], decisions: Readonly<Record<string, Decision>>, exceptId?: string): Task[] {
  const moves = new Map<string, string | null>();
  const gone = new Set<string>();
  for (const [id, d] of Object.entries(decisions)) {
    if (id === exceptId || !isReady(d)) continue;
    if (d.kind === "move") {
      moves.set(id, d.to);
      d.bumps.forEach((b) => moves.set(b.id, b.to));
    } else if (d.kind === "blocked" || d.kind === "letgo" || d.kind === "breakdown") gone.add(id);
  }
  return tasks
    .filter((t) => !gone.has(t.id))
    .map((t) => {
      if (decisions[t.id]?.kind === "done" && t.id !== exceptId) return { ...t, status: "done" as const };
      if (!moves.has(t.id)) return t;
      const to = moves.get(t.id)!;
      return { ...t, planned_date: to, status: to ? ("planned" as const) : ("backlog" as const) };
    });
}

type Mode = "evening" | "past" | "today";

/**
 * One task waiting for a decision, in the evening review or morning check-in.
 * Picking a day previews it against that day's hours; a full day suggests a
 * bump the user must accept (or go over). Nothing is saved here.
 */
export function DecideCard({
  task,
  area,
  today,
  tasks,
  mode,
  decision,
  onDecide,
}: {
  task: Task;
  area: PlanArea;
  today: string;
  /** All tasks, with the other cards' decisions applied. */
  tasks: Task[];
  mode: Mode;
  decision: Decision | undefined;
  onDecide: (d: Decision | undefined) => void;
}) {
  const s = areaStyle(area.name, area.colour);
  const [moving, setMoving] = useState(mode !== "today" || (decision?.kind === "move"));
  const [bumpId, setBumpId] = useState<string | null>(null);
  const [breaking, setBreaking] = useState(decision?.kind === "breakdown");
  const first = mode === "evening" ? addDaysISO(today, 1) : today;
  const until = addDaysISO(first, 6);
  const nextMonday = nextWeekStart(today);
  const mins = planMinutes(task);

  // Days with hours for this area, from `first` on.
  const days: { date: string; free: number }[] = [];
  for (let d = first; d <= until && days.length < 5; d = addDaysISO(d, 1)) {
    if (mode === "today" && d === today) continue;
    const a = areaDaysFor(area, d);
    const available = dayAvailableMinutes(a, d);
    if (available <= 0) continue;
    days.push({ date: d, free: available - dayUsedMinutes(tasks, area.id, d, new Set([task.id])) });
  }
  // "Next week": its first day with room, else its Monday.
  let nextWeekDay = nextMonday;
  for (let d = nextMonday; d <= addDaysISO(nextMonday, 6); d = addDaysISO(d, 1)) {
    const a = areaDaysFor(area, d);
    if (dayUsedMinutes(tasks, area.id, d, new Set([task.id])) + mins <= dayAvailableMinutes(a, d)) {
      nextWeekDay = d;
      break;
    }
  }

  const target = decision?.kind === "move" ? decision.to : undefined;
  const preview =
    target
      ? previewMove({
          task,
          target: { kind: "day", date: target },
          tasks,
          area: areaDaysFor(area, target),
          horizon: Array.from({ length: 13 }, (_, i) => addDaysISO(target, i + 1)),
          bumpId,
        })
      : null;

  function choose(to: string | null) {
    setBumpId(null);
    if (to === null) return onDecide({ kind: "move", to: null, bumps: [], ready: true });
    const p = previewMove({
      task,
      target: { kind: "day", date: to },
      tasks,
      area: areaDaysFor(area, to),
      horizon: Array.from({ length: 13 }, (_, i) => addDaysISO(to, i + 1)),
    });
    onDecide({ kind: "move", to, bumps: [], ready: p.fits });
  }

  function acceptBump() {
    if (!preview || decision?.kind !== "move") return;
    const bumps = preview.chain.map((c) => ({ id: c.task.id, to: c.to === "next-week" ? nextWeekStart(c.from) : c.to }));
    onDecide({ ...decision, bumps, ready: true });
  }

  const pill = (on: boolean, dashed = false) =>
    `min-h-9 rounded-full px-3 text-[13px] font-semibold ${
      on ? "border-[1.5px] border-ink bg-fixed text-fixed-ink" : dashed ? "border border-dashed border-line-strong text-muted" : "border border-line bg-surface"
    }`;

  const k = decision?.kind;
  const isMoveTo = (to: string | null) => decision?.kind === "move" && decision.to === to;

  return (
    <div className={`flex flex-col gap-2.5 rounded-2xl bg-surface p-3.5 ${decision && k !== "keep" ? "border-[1.5px] border-ink" : "border border-line"}`}>
      <span className="flex flex-col gap-1">
        <span className={`text-base font-semibold ${k === "done" || k === "letgo" ? "line-through opacity-60" : ""}`}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <span className="size-2 rounded-full" style={{ background: s.dot }} />
          {area.name} · {formatEstimate(task.estimate_minutes)}
          {mode === "past" || (mode === "evening" && task.planned_date !== today) ? ` · planned for ${dayLabel(task.planned_date!, today)}` : ""}
          {task.deadline ? <DueChip date={task.deadline} /> : null}
        </span>
      </span>

      {mode === "today" ? (
        <span className="grid grid-cols-3 gap-1.5">
          <button type="button" aria-pressed={!decision || k === "keep"} onClick={() => { setMoving(false); onDecide(undefined); }} className={`min-h-10 rounded-[10px] text-sm font-semibold ${!decision || k === "keep" ? "bg-fixed text-fixed-ink" : "border border-line"}`}>
            Keep
          </button>
          <button type="button" aria-pressed={moving && k === "move"} onClick={() => setMoving(true)} className={`min-h-10 rounded-[10px] text-sm font-semibold ${k === "move" ? "bg-fixed text-fixed-ink" : "border border-line"}`}>
            {decision?.kind === "move" ? (decision.to ? dayLabel(decision.to, today) : "Backlog") : "Move"}
          </button>
          <button type="button" aria-pressed={k === "blocked"} onClick={() => { setMoving(false); onDecide({ kind: "blocked", note: "", checkBack: "" }); }} className={`min-h-10 rounded-[10px] text-sm font-semibold ${k === "blocked" ? "bg-fixed text-fixed-ink" : "border border-line"}`}>
            Blocked
          </button>
        </span>
      ) : null}

      {mode !== "today" || (moving && k !== "blocked") ? (
        <span className="flex flex-wrap gap-1.5" role="group" aria-label={`What happens to ${task.title}`}>
          {mode !== "today" ? (
            <button type="button" aria-pressed={k === "done"} onClick={() => onDecide({ kind: "done" })} className={pill(k === "done")}>
              Done
            </button>
          ) : null}
          {days.map((d) => (
            <button key={d.date} type="button" aria-pressed={isMoveTo(d.date)} onClick={() => choose(d.date)} className={pill(isMoveTo(d.date))}>
              {dayLabel(d.date, today)}
            </button>
          ))}
          {!days.some((d) => d.date === first) && first !== today ? (
            <span className={pill(false, true)} aria-disabled="true">{dayLabel(first, today)} · no {area.name.toLowerCase()} hours</span>
          ) : null}
          {!days.some((d) => d.date === nextWeekDay) ? (
            <button type="button" aria-pressed={isMoveTo(nextWeekDay)} onClick={() => choose(nextWeekDay)} className={pill(isMoveTo(nextWeekDay))}>
              Next week
            </button>
          ) : null}
          <button type="button" aria-pressed={isMoveTo(null)} onClick={() => choose(null)} className={pill(isMoveTo(null))}>
            Backlog
          </button>
          {mode !== "today" ? (
            <button type="button" aria-pressed={k === "blocked"} onClick={() => onDecide({ kind: "blocked", note: "", checkBack: "" })} className={pill(k === "blocked")}>
              Blocked
            </button>
          ) : null}
        </span>
      ) : null}

      {decision?.kind === "move" && decision.to && preview ? (
        preview.fits ? (
          <span className="text-[13px] font-semibold text-[var(--personal-ink)]">
            Fits {dayLabel(decision.to, today) === "Tomorrow" ? "tomorrow" : `on ${dayLabel(decision.to, today)}`} · {formatMinutes(preview.freeMinutes)} still free
          </span>
        ) : (
          <MovePreviewPanel
            preview={preview}
            date={decision.to}
            today={today}
            colour={s.dot}
            movingTitle={task.title}
            accepted={decision.ready ? (decision.bumps.length > 0 ? "bump" : "over") : null}
            onAccept={acceptBump}
            onPickAnother={(id) => {
              setBumpId(id);
              onDecide({ ...decision, bumps: [], ready: false });
            }}
            onGoOver={() => onDecide({ ...decision, bumps: [], ready: true, over: true })}
          />
        )
      ) : null}
      {decision?.kind === "move" && decision.to === null ? <span className="text-[13px] text-muted">Back to the backlog, ready for next week&apos;s plan.</span> : null}

      {decision?.kind === "blocked" ? (
        <span className="flex flex-col gap-2 rounded-xl border-[1.5px] border-dashed border-blocked-line p-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">
            <span>
              What is it waiting on? <span className="font-normal">(optional)</span>
            </span>
            <input
              value={decision.note}
              onChange={(e) => onDecide({ ...decision, note: e.target.value })}
              placeholder="e.g. client to choose images"
              className="h-10 rounded-lg border border-line-strong bg-surface px-2.5 text-[15px] font-normal text-ink"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-muted">
            Check back
            <input
              type="date"
              min={addDaysISO(today, 1)}
              value={decision.checkBack}
              onChange={(e) => onDecide({ ...decision, checkBack: e.target.value })}
              className="h-10 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
            />
          </label>
        </span>
      ) : null}

      {mode !== "today" && shouldAskBreakDown(task) ? (
        <span className="flex flex-col gap-2 rounded-xl bg-ground p-3">
          <span className="text-sm">
            Moved {task.skip_count} times. <strong>Break it down or let it go?</strong>
          </span>
          {breaking && decision?.kind === "breakdown" ? (
            <span className="flex flex-col gap-1.5">
              {[0, 1, 2].map((i) => (
                <input
                  key={i}
                  value={decision.titles[i] ?? ""}
                  onChange={(e) => {
                    const titles = [...decision.titles];
                    titles[i] = e.target.value;
                    onDecide({ kind: "breakdown", titles });
                  }}
                  aria-label={`Smaller task ${i + 1}`}
                  placeholder={i === 0 ? "A smaller first step" : "Another step (optional)"}
                  className="h-10 rounded-lg border border-line-strong bg-surface px-2.5 text-[15px]"
                />
              ))}
              <span className="text-xs text-muted">They go to the backlog in the same area. The original is removed.</span>
            </span>
          ) : null}
          <span className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={k === "breakdown"}
              onClick={() => {
                setBreaking(true);
                onDecide({ kind: "breakdown", titles: [] });
              }}
              className={`min-h-10 rounded-[10px] text-sm font-semibold ${k === "breakdown" ? "bg-fixed text-fixed-ink" : "border border-line-strong bg-surface"}`}
            >
              Break it down
            </button>
            <button
              type="button"
              aria-pressed={k === "letgo"}
              onClick={() => onDecide({ kind: "letgo" })}
              className={`min-h-10 rounded-[10px] text-sm font-semibold ${k === "letgo" ? "bg-fixed text-fixed-ink" : "border border-line-strong bg-surface"}`}
            >
              Let it go
            </button>
          </span>
          {k === "letgo" ? <span className="text-xs text-muted">It will be deleted when you finish.</span> : null}
        </span>
      ) : null}
    </div>
  );
}
