import { setTaskDone } from "@/app/actions/plan";
import { applyMoves, breakDown } from "@/app/actions/review";
import { blockTask, deleteTask } from "@/app/actions/tasks";
import { isReady, type Decision } from "./decide-card";

/**
 * Save the decisions from a review, one task at a time. Moves count as pushes
 * (skip_count). Returns the first error, if any; earlier decisions stay saved.
 */
export async function saveDecisions(decisions: Readonly<Record<string, Decision>>): Promise<string | null> {
  for (const [id, d] of Object.entries(decisions)) {
    if (!isReady(d)) continue;
    let result: { ok: boolean; error?: string };
    switch (d.kind) {
      case "keep":
        continue;
      case "done":
        result = await setTaskDone(id, true);
        break;
      case "move":
        result = await applyMoves([{ id, to: d.to }, ...d.bumps], { push: true });
        break;
      case "blocked": {
        const fd = new FormData();
        fd.set("blocked_note", d.note);
        if (d.checkBack) fd.set("blocked_check_back", d.checkBack);
        result = await blockTask(id, fd);
        break;
      }
      case "letgo":
        result = await deleteTask(id);
        break;
      case "breakdown":
        result = await breakDown(id, d.titles);
        break;
    }
    if (!result.ok) return result.error ?? "Couldn't save one of your choices.";
  }
  return null;
}
