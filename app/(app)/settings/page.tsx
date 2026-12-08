import { Suspense } from "react";
import { createClient } from "@/lib/db/server";
import { formatHours, toUsualWeek } from "@/lib/planning";
import { SettingsForm, type AreaFormRow, type SettingsFormValues } from "./settings-form";

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-[22px] px-4 pt-7 pb-10 sm:px-[clamp(16px,3vw,36px)]">
      <header className="flex flex-col gap-1">
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Settings</h1>
        <p className="text-sm text-muted">
          Set these once. Change them when life changes, like a new term or childcare pattern.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Loading your settings…</p>}>
        <SettingsContent />
      </Suspense>
    </div>
  );
}

async function SettingsContent() {
  const supabase = await createClient();
  const [{ data: areas }, { data: settings }] = await Promise.all([
    supabase.from("areas").select("*").order("sort_order"),
    supabase.from("user_settings").select("*").maybeSingle(),
  ]);

  const rows: AreaFormRow[] = (areas ?? []).map((a) => {
    const week = toUsualWeek(a.usual_week);
    const windows = (a.default_windows ?? {}) as { label?: string };
    return {
      id: a.id,
      name: a.name,
      colour: a.colour,
      trackTime: a.track_time,
      cells: Object.fromEntries(Object.entries(week).map(([d, h]) => [d, formatHours(h)])),
      when: windows.label ?? "Any time",
    } as AreaFormRow;
  });

  const values: SettingsFormValues = {
    fillPercent: Math.round(Number(settings?.fill_target ?? 0.7) * 100),
    clientReserve: formatHours(Number(settings?.client_reserve_hours ?? 3)),
    timerMode: settings?.timer_default_mode ?? "flow",
    pomodoroWork: settings?.pomodoro_work_minutes ?? 25,
    pomodoroBreak: settings?.pomodoro_break_minutes ?? 5,
    nudge: settings?.flow_nudge_minutes ?? 60,
    sound: settings?.timer_sound ?? false,
    morning: (settings?.morning_checkin_time ?? "08:30").slice(0, 5),
    evening: (settings?.evening_review_time ?? "20:30").slice(0, 5),
    planDay: settings?.weekly_plan_day ?? 7,
  };

  return <SettingsForm areas={rows} values={values} />;
}
