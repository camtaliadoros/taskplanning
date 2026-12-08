"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/server";
import { parseWindowRanges } from "@/lib/planning";
import { parseSettingsForm } from "@/lib/settings/parse";

export type SettingsState = { status: "idle" | "saved" | "error"; message?: string; errors?: Record<string, string> };

export async function saveSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const parsed = parseSettingsForm(formData);
  if (!parsed.ok) return { status: "error", message: "Some values need a look.", errors: parsed.errors };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "error", message: "You've been signed out. Sign in again to save." };

  for (const area of parsed.areas) {
    const { error } = await supabase
      .from("areas")
      .update({ usual_week: area.usual_week, default_windows: { label: area.windows_label, ranges: parseWindowRanges(area.windows_label) } })
      .eq("id", area.id);
    if (error) return { status: "error", message: "Couldn't save your usual week. Try again." };
  }

  const { error } = await supabase
    .from("user_settings")
    .upsert({ user_id: user.id, ...parsed.settings });
  if (error) return { status: "error", message: "Couldn't save your preferences. Try again." };

  revalidatePath("/settings");
  return { status: "saved", message: "Saved. New weeks start from this." };
}
