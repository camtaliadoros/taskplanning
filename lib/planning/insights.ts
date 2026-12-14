/**
 * Task-type averages: how long a kind of task really takes. Pure, framework-free.
 *
 * Input is each type's most recent completed, tracked tasks (the task_type_recent view
 * gives the last 10). Averages are never stored; they are worked out here each time.
 */

/** A type needs this many tracked, completed tasks before its average pre-fills estimates. */
export const MIN_SAMPLES = 3;
/** Averages look at this many of a type's most recent tasks. */
export const RECENT_LIMIT = 10;

export type TypeSample = {
  task_type_id: string;
  estimate_minutes: number | null;
  completed_at: string;
  actual_seconds: number;
};

export type TypeStats = {
  /** Tasks counted (most recent first, at most RECENT_LIMIT). */
  count: number;
  avgActualMinutes: number;
  /** Average estimate over the counted tasks that had one, or null if none did. */
  avgEstimateMinutes: number | null;
  /** Average of actual ÷ estimate over tasks that had an estimate; 1.2 means 20% longer. */
  ratio: number | null;
  /** The estimate to pre-fill, once there are enough samples. */
  suggestedMinutes: number | null;
};

export function typeStats(samples: readonly TypeSample[]): Map<string, TypeStats> {
  const byType = new Map<string, TypeSample[]>();
  for (const s of samples) {
    if (s.actual_seconds <= 0) continue;
    const list = byType.get(s.task_type_id) ?? [];
    list.push(s);
    byType.set(s.task_type_id, list);
  }
  const out = new Map<string, TypeStats>();
  for (const [id, list] of byType) {
    const recent = [...list].sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, RECENT_LIMIT);
    const avgActual = mean(recent.map((s) => s.actual_seconds / 60));
    const withEstimate = recent.filter((s) => s.estimate_minutes && s.estimate_minutes > 0);
    const avgEstimate = withEstimate.length ? mean(withEstimate.map((s) => s.estimate_minutes!)) : null;
    const ratio = withEstimate.length ? mean(withEstimate.map((s) => s.actual_seconds / 60 / s.estimate_minutes!)) : null;
    out.set(id, {
      count: recent.length,
      avgActualMinutes: avgActual,
      avgEstimateMinutes: avgEstimate,
      ratio,
      suggestedMinutes: recent.length >= MIN_SAMPLES ? roundEstimate(avgActual) : null,
    });
  }
  return out;
}

/** Round to a friendly estimate: nearest 5 minutes under 2 hours, nearest 15 above. Never 0. */
export function roundEstimate(minutes: number): number {
  const step = minutes < 120 ? 5 : 15;
  return Math.max(step, Math.round(minutes / step) * step);
}

/** A calm one-liner comparing actual time with the estimate. */
export function ratioLabel(ratio: number | null): string {
  if (ratio === null) return "No estimates to compare yet";
  const pct = Math.round((ratio - 1) * 100);
  if (Math.abs(pct) < 10) return "About as estimated";
  return pct > 0 ? `Takes about ${pct}% longer than estimated` : `Takes about ${-pct}% less than estimated`;
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}
