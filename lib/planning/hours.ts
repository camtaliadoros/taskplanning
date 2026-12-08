/**
 * Parse and format hour amounts the way the Settings and planning screens show
 * them: "6h", "30m", "1h 30m", "1.5", "–" (none). Framework-free.
 */

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type UsualWeek = Record<Weekday, number>;

/** Returns hours, or null when the text can't be read. Empty or a dash is 0. */
export function parseHours(input: string): number | null {
  const text = input.trim().toLowerCase().replace(",", ".");
  if (text === "" || text === "-" || text === "–" || text === "—" || text === "0") return 0;

  const plain = /^(\d+(?:\.\d+)?)$/.exec(text);
  if (plain) return round2(Number(plain[1]));

  const parts = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/.exec(text);
  if (parts && (parts[1] || parts[2])) {
    const h = parts[1] ? Number(parts[1]) : 0;
    const m = parts[2] ? Number(parts[2]) : 0;
    return round2(h + m / 60);
  }
  return null;
}

/** 0 → "–", 0.5 → "30m", 6 → "6h", 1.25 → "1h 15m". */
export function formatHours(hours: number): string {
  if (!hours || hours <= 0) return "–";
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function weekTotal(week: UsualWeek): number {
  return round2(WEEKDAYS.reduce((sum, d) => sum + (week[d] ?? 0), 0));
}

/** Read a usual_week JSON value safely; unknown or bad values become 0. */
export function toUsualWeek(value: unknown): UsualWeek {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(
    WEEKDAYS.map((d) => {
      const n = Number(source[d]);
      return [d, Number.isFinite(n) && n > 0 ? n : 0];
    }),
  ) as UsualWeek;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type TimeRange = { start: string; end: string };

/**
 * Read time ranges out of a free-text "When" label:
 * "9:30–15:30" → [{09:30, 15:30}], "After 19:30" → [{19:30, 23:59}], "Any time" → [].
 */
export function parseWindowRanges(label: string): TimeRange[] {
  const ranges: TimeRange[] = [];
  const pad = (t: string) => t.padStart(5, "0");
  for (const m of label.matchAll(/(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/g)) {
    ranges.push({ start: pad(m[1]), end: pad(m[2]) });
  }
  for (const m of label.matchAll(/after\s+(\d{1,2}:\d{2})/gi)) {
    ranges.push({ start: pad(m[1]), end: "23:59" });
  }
  for (const m of label.matchAll(/before\s+(\d{1,2}:\d{2})/gi)) {
    ranges.push({ start: "00:00", end: pad(m[1]) });
  }
  return ranges;
}
