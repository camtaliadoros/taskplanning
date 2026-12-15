"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markRitualDone } from "@/app/actions/review";
import { DecideCard, applyDecisions, isReady, type Decision } from "@/components/plan/decide-card";
import { saveDecisions } from "@/components/plan/save-decisions";
import type { Task } from "@/components/tasks/types";
import { reviewTasks, type PlanArea } from "@/lib/planning";

/**
 * Evening review: today's open tasks (and any from earlier days) wait here
 * until you decide. Nothing moves until you press Finish.
 */
export function ReviewView({ today, areas, tasks }: { today: string; areas: PlanArea[]; tasks: Task[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [message, setMessage] = useState("");
  const [showDone, setShowDone] = useState(false);

  const items = reviewTasks(tasks, today, "evening");
  const doneToday = tasks.filter((t) => t.status === "done" && t.planned_date === today);
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const decided = items.filter((t) => isReady(decisions[t.id])).length;

  function finish() {
    setMessage("");
    startTransition(async () => {
      const error = await saveDecisions(decisions);
      if (error) {
        setMessage(error);
        router.refresh();
        return;
      }
      await markRitualDone("review");
      router.push("/today");
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3.5 px-5 pt-5 pb-40 md:pb-32">
      <div className="flex items-center justify-between">
        <Link href="/today" className="flex min-h-11 items-center gap-1 text-[15px] font-semibold text-link">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
          Today
        </Link>
        <span className="text-[13px] text-muted">About 2 minutes</span>
      </div>
      <header className="flex flex-col gap-1">
        <span className="text-sm font-medium text-muted">{format(parseISO(today), "EEEE d MMMM")}</span>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Evening review</h1>
      </header>

      <div className="flex flex-col gap-2 rounded-[14px] border border-line bg-surface px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 flex-none items-center justify-center rounded-full bg-fixed text-fixed-ink">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <span className="flex-1 text-[15px] font-semibold">
            {doneToday.length === 0 ? "Nothing ticked off today, and that's fine" : `${doneToday.length} ${doneToday.length === 1 ? "task" : "tasks"} done today`}
          </span>
          {doneToday.length > 0 ? (
            <button type="button" onClick={() => setShowDone(!showDone)} aria-expanded={showDone} className="min-h-9 text-sm font-semibold text-link">
              {showDone ? "Hide" : "See them"}
            </button>
          ) : null}
        </div>
        {showDone ? (
          <ul className="flex flex-col gap-1 pl-9 text-sm text-ink-soft">
            {doneToday.map((t) => (
              <li key={t.id}>{t.title}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {items.length > 0 ? (
        <h2 className="mt-1.5 text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">What happens to these?</h2>
      ) : (
        <p className="rounded-[14px] border border-line bg-surface px-4 py-6 text-center text-[15px] text-ink-soft">
          Nothing left to decide. Enjoy your evening.
        </p>
      )}

      {message ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-sm font-semibold">{message}</p> : null}

      {items.map((t) => {
        const area = areaById.get(t.area_id);
        if (!area) return null;
        return (
          <DecideCard
            key={t.id}
            task={t}
            area={area}
            today={today}
            tasks={applyDecisions(tasks, decisions, t.id)}
            mode="evening"
            decision={decisions[t.id]}
            onDecide={(d) =>
              setDecisions((all) => {
                const next = { ...all };
                if (d) next[t.id] = d;
                else delete next[t.id];
                return next;
              })
            }
          />
        );
      })}

      <footer className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-2.5 border-t border-line bg-surface px-5 pt-3.5 pb-6 md:left-56">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2.5">
          <span className="text-center text-[13px] text-muted">
            {items.length > 0 ? `${decided} of ${items.length} decided · ` : ""}nothing moves until you finish
          </span>
          <button type="button" onClick={finish} disabled={pending} className="min-h-[52px] rounded-[14px] bg-fixed text-base font-bold text-fixed-ink disabled:opacity-60">
            {pending ? "Saving…" : "Finish review"}
          </button>
        </div>
      </footer>
    </div>
  );
}
