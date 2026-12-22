"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/server";
import { todayISO } from "@/lib/planning";
import { parseRoutineForm } from "@/lib/routines/parse";

export type RoutineState = { status: "idle" | "saved" | "error"; message?: string; errors?: Record<string, string>; id?: string };

const PATHS = ["/routines", "/today", "/week"];
function refresh() {
  PATHS.forEach((p) => revalidatePath(p));
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Clear a routine's copies from today on that haven't been done, so they are made
 * again from the new schedule. Done and skipped copies stay as they were.
 */
async function clearUpcomingCopies(supabase: Supabase, routineId: string) {
  return supabase
    .from("tasks")
    .delete()
    .eq("routine_id", routineId)
    .eq("status", "planned")
    .gte("planned_date", todayISO());
}

export async function saveRoutine(_prev: RoutineState, formData: FormData): Promise<RoutineState> {
  const supabase = await createClient();
  const parsed = parseRoutineForm(formData, todayISO());
  if (!parsed.ok) return { status: "error", message: "Some fields need a look.", errors: parsed.errors };

  if (parsed.id) {
    const { error } = await supabase.from("routines").update(parsed.value).eq("id", parsed.id);
    if (error) return { status: "error", message: "Couldn't save that routine. Try again." };
    const cleared = await clearUpcomingCopies(supabase, parsed.id);
    if (cleared.error) return { status: "error", message: "Saved, but couldn't update the days ahead. Try again." };
    // Keep the name, area and length of copies already on the plan in step.
    await supabase
      .from("tasks")
      .update({ title: parsed.value.title, area_id: parsed.value.area_id, estimate_minutes: parsed.value.duration_minutes })
      .eq("routine_id", parsed.id)
      .eq("status", "planned");
    refresh();
    return { status: "saved", message: `Saved ${parsed.value.title}.`, id: parsed.id };
  }

  const { data, error } = await supabase.from("routines").insert(parsed.value).select("id").single();
  if (error) return { status: "error", message: "Couldn't save that routine. Try again." };
  refresh();
  return { status: "saved", message: `Added ${parsed.value.title}.`, id: data.id };
}

/** Pause or resume a routine. Pausing clears its copies from today on. */
export async function setRoutineActive(id: string, active: boolean): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.from("routines").update({ active }).eq("id", id);
  if (error) return { ok: false, error: "Couldn't change that routine. Try again." };
  if (!active) await clearUpcomingCopies(supabase, id);
  refresh();
  return { ok: true };
}

/**
 * Delete a routine. Copies not yet done go with it; done copies stay as ordinary
 * finished tasks (so time tracked on them is kept).
 */
export async function deleteRoutine(id: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const open = await supabase.from("tasks").delete().eq("routine_id", id).neq("status", "done");
  if (open.error) return { ok: false, error: "Couldn't delete that routine. Try again." };
  // A done copy keeps its place in history but stops being a routine copy.
  const done = await supabase.from("tasks").update({ occurrence_key: null, routine_moved: false }).eq("routine_id", id);
  if (done.error) return { ok: false, error: "Couldn't delete that routine. Try again." };
  const { error } = await supabase.from("routines").delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete that routine. Try again." };
  refresh();
  return { ok: true };
}
