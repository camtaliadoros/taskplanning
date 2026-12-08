import type { Fill } from "@/lib/planning";

/**
 * Capacity bar from the visual system: the fill is planned time, the dark line
 * is the fill target (70% by default), and time past the available hours is a
 * soft hatch. Never red.
 */
export function CapacityBar({ fill, colour, label, height = 10 }: { fill: Fill; colour: string; label: string; height?: number }) {
  const { fillPct, overPct, targetPct } = fill.bar;
  return (
    <div
      role="img"
      aria-label={label}
      className="relative rounded-full bg-track"
      style={{ height }}
    >
      <div
        className="absolute inset-y-0 left-0 rounded-l-full"
        style={{ width: `${fillPct}%`, background: colour, borderRadius: overPct ? undefined : 9999 }}
      />
      {overPct > 0 ? (
        <div className="hatch-over absolute inset-y-0 rounded-r-full" style={{ left: `${fillPct}%`, width: `${overPct}%` }} />
      ) : null}
      {targetPct > 0 ? (
        <div className="absolute -top-1 -bottom-1 w-0.5 bg-ink" style={{ left: `${targetPct}%` }} />
      ) : null}
    </div>
  );
}
