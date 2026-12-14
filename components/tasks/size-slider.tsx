"use client";

import { formatEstimate, SIZE_STEPS, sizeStepIndex } from "@/lib/planning/tasks";

/**
 * Pick a task size by sliding through set stops (15m up to a full day).
 * The far left is "No size". Arrow keys move one stop at a time.
 */
export function SizeSlider({
  value,
  onChange,
  label = "Size",
}: {
  value: number | null;
  onChange: (minutes: number | null) => void;
  label?: string;
}) {
  const index = sizeStepIndex(value);
  const text = value ? formatEstimate(value) : "No size";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <input
        type="range"
        min={-1}
        max={SIZE_STEPS.length - 1}
        step={1}
        value={index}
        onChange={(e) => {
          const i = Number(e.target.value);
          onChange(i < 0 ? null : SIZE_STEPS[i]);
        }}
        aria-label={label}
        aria-valuetext={text}
        className="h-9 min-w-0 flex-1 cursor-pointer accent-[var(--ink)]"
      />
      <output aria-hidden="true" className={`w-[4.75rem] shrink-0 text-right text-[13px] font-semibold ${value ? "" : "text-muted"}`}>
        {text}
      </output>
    </div>
  );
}
