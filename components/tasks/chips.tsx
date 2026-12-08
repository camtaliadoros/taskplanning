import { checkBackLabel, deadlineLabel, fixedLabel, plannedLabel } from "@/lib/planning";
import type { TaskImpact } from "@/lib/db/types";

/**
 * Date and status chips from the visual system. Planned is neutral (it passes
 * quietly), Due is the calm warm tone, Fixed is dark, Blocked is dashed.
 */
const base = "inline-flex items-center gap-1 rounded-full px-2 py-px text-xs font-semibold whitespace-nowrap";

export function AreaDot({ colour, className = "" }: { colour: string; className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-[7px] flex-none rounded-full ${className}`} style={{ background: colour }} />;
}

export function PlannedChip({ date }: { date: string }) {
  return <span className={`${base} bg-chip text-ink-soft`}>{plannedLabel(date)}</span>;
}

export function DueChip({ date }: { date: string }) {
  return (
    <span className={`${base} bg-deadline-tint text-deadline`}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 21V4h11l-2 4 2 4H5" />
      </svg>
      {deadlineLabel(date)}
    </span>
  );
}

export function FixedChip({ start, end }: { start: string; end: string | null }) {
  return (
    <span className={`${base} bg-fixed text-fixed-ink`}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
      {fixedLabel(start, end)}
    </span>
  );
}

export function BlockedChip() {
  return <span className={`${base} border-[1.5px] border-dashed border-blocked-line text-ink-soft`}>Blocked</span>;
}

export function CheckBackText({ date }: { date: string }) {
  return <>{checkBackLabel(date)}</>;
}

const IMPACT_STYLE: Record<TaskImpact, string> = {
  high: "bg-work-tint text-link-hover",
  medium: "bg-chip text-ink-soft",
  low: "bg-ground text-muted",
};

export function ImpactChip({ impact }: { impact: TaskImpact }) {
  return (
    <span className={`${base} ${IMPACT_STYLE[impact]}`}>
      {impact[0].toUpperCase() + impact.slice(1)} impact
    </span>
  );
}
