"use client";

import { format, parseISO } from "date-fns";
import { CapacityBar } from "@/components/capacity-bar";
import type { Task } from "@/components/tasks/types";
import { addDaysISO, fill, formatMinutes, planMinutes, type MovePreview } from "@/lib/planning";

/** "Today", "Tomorrow", "Thursday", or "Mon 21 Dec" further out. */
export function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDaysISO(today, 1)) return "Tomorrow";
  if (date > today && date <= addDaysISO(today, 6)) return format(parseISO(date), "EEEE");
  return format(parseISO(date), "EEE d MMM");
}

/**
 * What a move does to a full day, from previewMove: the bar, the suggested
 * bump and any knock-on moves, with accept / pick another / go over. Nothing
 * moves until one of these is pressed (and, in the reviews, until Finish).
 */
export function MovePreviewPanel({
  preview,
  date,
  today,
  colour,
  movingTitle,
  onAccept,
  onPickAnother,
  onGoOver,
  accepted,
}: {
  preview: MovePreview<Task>;
  date: string;
  today: string;
  colour: string;
  movingTitle: string;
  onAccept: () => void;
  onPickAnother: (id: string) => void;
  onGoOver: () => void;
  /** "bump" or "over" once chosen. */
  accepted?: "bump" | "over" | null;
}) {
  const f = fill(preview.availableMinutes, preview.plannedMinutes, 1);
  const where = (to: string) => (to === "next-week" ? "next week" : dayLabel(to, today));
  const bump = preview.bump;

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-ground p-3">
      <span className="flex justify-between text-[13px]">
        <span className="font-bold">{dayLabel(date, today)}</span>
        <span className="text-muted">{formatMinutes(preview.availableMinutes)} available</span>
      </span>
      <CapacityBar
        fill={f}
        colour={colour}
        height={10}
        label={`${formatMinutes(preview.plannedMinutes)} planned of ${formatMinutes(preview.availableMinutes)}, ${formatMinutes(preview.overMinutes)} over`}
      />
      <p className="text-sm leading-[1.45]">
        With <strong>{movingTitle}</strong> that&apos;s {formatMinutes(preview.overMinutes)} more than you have.
        {bump ? (
          <>
            {" "}Move <strong>{bump.task.title}</strong> ({formatMinutes(planMinutes(bump.task))}) to {where(bump.to)} instead?
            {preview.overAfterBump > 0 ? ` That still leaves ${formatMinutes(preview.overAfterBump)} over.` : ""}
          </>
        ) : (
          " Everything else that day is fixed or has a deadline, so nothing can make room."
        )}
      </p>
      {preview.chain.length > 1 ? (
        <ul className="flex flex-col gap-1 text-[13px] text-ink-soft">
          <li className="font-semibold text-ink">That would also move:</li>
          {preview.chain.slice(1).map((c) => (
            <li key={c.task.id}>
              {c.task.title}: {dayLabel(c.from, today)} → {where(c.to)}
            </li>
          ))}
        </ul>
      ) : null}
      {accepted ? (
        <p className="text-[13px] font-semibold text-[var(--personal-ink)]">
          {accepted === "bump" && bump ? `${bump.task.title} will move to ${where(bump.to)}.` : `Going ${formatMinutes(preview.overMinutes)} over.`}
        </p>
      ) : (
        <span className="flex flex-col gap-1.5">
          {bump ? (
            <button type="button" onClick={onAccept} className="min-h-11 rounded-[10px] bg-fixed text-sm font-bold text-fixed-ink">
              Move it to {where(bump.to)}
            </button>
          ) : null}
          <span className="grid grid-cols-2 gap-1.5">
            {preview.alternatives.length > 0 ? (
              <label className="relative flex min-h-11 items-center justify-center rounded-[10px] border border-line-strong bg-surface text-sm font-semibold">
                Pick another
                <select
                  aria-label="Pick another task to move"
                  value=""
                  onChange={(e) => e.target.value && onPickAnother(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                >
                  <option value="">Pick another</option>
                  {preview.alternatives.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({formatMinutes(planMinutes(t))})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              type="button"
              onClick={onGoOver}
              className={`min-h-11 rounded-[10px] border border-line-strong bg-surface text-sm font-semibold ${preview.alternatives.length > 0 ? "" : "col-span-2"}`}
            >
              Go {formatMinutes(preview.overMinutes)} over
            </button>
          </span>
        </span>
      )}
    </div>
  );
}
