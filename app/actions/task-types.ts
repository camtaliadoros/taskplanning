"use server";

import { createClient } from "@/lib/db/server";
import { loadTaskTypeOptions, type TaskTypeOption } from "@/lib/db/task-types";

/** Task types and their averages, for the task sheet. */
export async function getTaskTypes(): Promise<TaskTypeOption[]> {
  const supabase = await createClient();
  return loadTaskTypeOptions(supabase);
}
