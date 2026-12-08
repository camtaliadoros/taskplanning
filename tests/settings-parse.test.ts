import { describe, expect, it } from "vitest";
import { parseSettingsForm } from "@/lib/settings/parse";

function form(entries: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) {
    for (const value of Array.isArray(v) ? v : [v]) fd.append(k, value);
  }
  return fd;
}

const base = {
  area_id: ["w"],
  "area.w.mon": "–",
  "area.w.tue": "6h",
  "area.w.wed": "",
  "area.w.thu": "6h",
  "area.w.fri": "0",
  "area.w.sat": "30m",
  "area.w.sun": "1h 15m",
  "area.w.when": "9:30–15:30",
  fill_target: "70%",
  client_reserve_hours: "3h",
  timer_default_mode: "flow",
  pomodoro_work_minutes: "25",
  pomodoro_break_minutes: "5",
  flow_nudge_minutes: "60",
  morning_checkin_time: "8:30",
  evening_review_time: "20:30",
  weekly_plan_day: "7",
};

describe("parseSettingsForm", () => {
  it("reads a valid form", () => {
    const result = parseSettingsForm(form({ ...base, timer_sound: "on" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.areas).toEqual([
      {
        id: "w",
        usual_week: { mon: 0, tue: 6, wed: 0, thu: 6, fri: 0, sat: 0.5, sun: 1.25 },
        windows_label: "9:30–15:30",
      },
    ]);
    expect(result.settings).toMatchObject({
      fill_target: 0.7,
      client_reserve_hours: 3,
      timer_sound: true,
      morning_checkin_time: "08:30",
      weekly_plan_day: 7,
    });
  });

  it("reports each bad field", () => {
    const result = parseSettingsForm(
      form({ ...base, "area.w.tue": "lots", fill_target: "150", morning_checkin_time: "25:00" }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(
      ["area.w.tue", "fill_target", "morning_checkin_time"].sort(),
    );
  });

  it("treats a missing sound checkbox as off", () => {
    const result = parseSettingsForm(form(base));
    expect(result.ok && result.settings.timer_sound).toBe(false);
  });
});
