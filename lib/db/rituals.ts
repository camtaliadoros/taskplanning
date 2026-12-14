import "server-only";
import { format, getISODay, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { cookies } from "next/headers";
import { createClient } from "./server";
import { APP_TIME_ZONE, todayISO } from "@/lib/planning";

export type RitualPrompt =
  | { kind: "checkin"; waiting: number }
  | { kind: "review"; waiting: number }
  | { kind: "plan"; waiting: number }
  | null;

/**
 * Which ritual Today should offer: the morning check-in from its time until
 * the evening review's time, then the evening review; on the weekly plan day,
 * planning next week once both are done. Each disappears once done today.
 */
export async function loadRitualPrompt(): Promise<RitualPrompt> {
  const store = await cookies();
  const supabase = await createClient();
  const now = new Date();
  const today = todayISO(now);
  const time = format(new TZDate(now, APP_TIME_ZONE), "HH:mm");
  const [settings, waiting] = await Promise.all([
    supabase.from("user_settings").select("morning_checkin_time, evening_review_time, weekly_plan_day").maybeSingle(),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("status", "planned").lt("planned_date", today).is("routine_id", null),
  ]);
  const morning = (settings.data?.morning_checkin_time ?? "08:30").slice(0, 5);
  const evening = (settings.data?.evening_review_time ?? "20:30").slice(0, 5);
  const planDay = Number(settings.data?.weekly_plan_day ?? 7);
  const count = waiting.count ?? 0;
  const done = (kind: string) => store.get(`ritual_${kind}`)?.value === today;

  if (time >= evening && !done("review")) return { kind: "review", waiting: count };
  if (time >= morning && time < evening && !done("checkin")) return { kind: "checkin", waiting: count };
  if (getISODay(parseISO(today)) === planDay && !done("plan")) return { kind: "plan", waiting: count };
  if (count > 0) return { kind: "checkin", waiting: count };
  return null;
}
