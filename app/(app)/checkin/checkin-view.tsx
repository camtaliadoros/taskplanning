"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveDayHours } from "@/app/actions/plan";
import { markRitualDone, setTopPick, stillWaiting } from "@/app/actions/review";
import { unblockTask } from "@/app/actions/tasks";
import { DecideCard, applyDecisions, isReady, type Decision } from "@/components/plan/decide-card";
import { saveDecisions } from "@/components/plan/save-decisions";
import { areaStyle } from "@/components/tasks/area-style";
import type { Task } from "@/components/tasks/types";
import {
  addDaysISO,
  areaDaysFor,
  dayAvailableMinutes,
  dayUsedMinutes,
  formatEstimate,
  formatMinutes,
  isoToLondon,
  reviewTasks,
  type PlanArea,
} from "@/lib/planning";

const STEP = 30;
const MAX_PICKS = 3;

/**
 * Morning check-in: how much time you really have, anything left from earlier
 * days, a quick keep / move / blocked pass over today, today's top 3, and
 * blocked tasks due a check. Nothing is saved until "Start my day".
 */
export function CheckinView({ today, areas, tasks, blocked }: { today: string; areas: PlanArea[]; tasks: Task[]; blocked: Task[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const usual = Object.fromEntries(areas.map((a) => [a.id, dayAvailableMinutes(areaDaysFor(a, today), today)]));
  const [hours, setHours] = useState<Record<string, number>>(usual);
  const initialPicks = tasks.filter((t) => t.top_pick_date === today && t.status !== "done").map((t) => t.id);
  const [picks, setPicks] = useState<string[]>(initialPicks);
  const [checked, setChecked] = useState<Record<string, string>>({});

  // Areas with today's hours as set above, so previews use them.
  const liveAreas = areas.map((a) => ({ ...a, dayOverrides: { ...a.dayOverrides, [today]: hours[a.id] / 60 } }));
  const areaById = new Map(liveAreas.map((a) => [a.id, a]));

  const past = reviewTasks(tasks, today, "morning");
  const todays = tasks.filter((t) => t.planned_date === today && t.status === "planned" && !t.routine_id);
  const fixedToday = todays.filter((t) => t.fixed_start).sort((a, b) => a.fixed_start!.localeCompare(b.fixed_start!));
  const flexibleToday = todays.filter((t) => !t.fixed_start);
  const after = applyDecisions(tasks, decisions);
  const pickable = after.filter((t) => t.planned_date === today && t.status === "planned" && !t.fixed_start);
  const checkBacks = blocked.filter((t) => t.blocked_check_back && t.blocked_check_back <= today && !checked[t.id]);

  const decide = (id: string) => (d: Decision | undefined) =>
    setDecisions((all) => {
      const next = { ...all };
      if (d) next[id] = d;
      else delete next[id];
      return next;
    });

  function togglePick(id: string) {
    setMessage("");
    setPicks((p) => {
      if (p.includes(id)) return p.filter((x) => x !== id);
      if (p.length >= MAX_PICKS) {
        setMessage("You have 3 top picks. Unstar one first.");
        return p;
      }
      return [...p, id];
    });
  }

  function checkBack(t: Task, unblocked: boolean) {
    setMessage("");
    startTransition(async () => {
      const result = unblocked ? await unblockTask(t.id) : await stillWaiting(t.id, addDaysISO(today, 3));
      if (!result.ok) setMessage(result.error ?? "Couldn't update that task.");
      else setChecked((c) => ({ ...c, [t.id]: unblocked ? "Unblocked. It's back where it was." : "Fine. We'll ask again in 3 days." }));
    });
  }

  function start() {
    setMessage("");
    startTransition(async () => {
      for (const a of areas) {
        if (hours[a.id] !== usual[a.id]) {
          const r = await saveDayHours(today, a.id, formatMinutes(hours[a.id]));
          if (!r.ok) return setMessage(r.error);
        }
      }
      const error = await saveDecisions(decisions);
      if (error) {
        setMessage(error);
        router.refresh();
        return;
      }
      const stillToday = new Set(applyDecisions(tasks, decisions).filter((t) => t.planned_date === today && t.status === "planned").map((t) => t.id));
      const keep = picks.filter((id) => stillToday.has(id));
      for (const id of initialPicks.filter((id) => !keep.includes(id))) {
        if (stillToday.has(id)) await setTopPick(id, today, false);
      }
      for (const id of keep.filter((id) => !initialPicks.includes(id))) {
        const r = await setTopPick(id, today, true);
        if (!r.ok) return setMessage(r.error);
      }
      await markRitualDone("checkin");
      router.push("/today");
    });
  }

  const sectionTitle = "text-[13px] font-semibold tracking-[0.06em] text-muted uppercase";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-5 pt-5 pb-44 md:pb-36">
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
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Good morning</h1>
      </header>

      <section className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4">
        <h2 className="mb-1.5 text-base font-bold">How much time do you really have?</h2>
        {areas.map((a, i) => {
          const s = areaStyle(a.name, a.colour);
          const m = hours[a.id];
          const btn = "flex size-11 items-center justify-center rounded-xl border border-line bg-surface text-xl disabled:opacity-40";
          return (
            <div key={a.id} className={`flex min-h-[52px] items-center gap-2.5 ${i > 0 ? "border-t border-line" : ""}`}>
              <span className="size-2 rounded-full" style={{ background: s.dot }} />
              <span className="flex flex-1 flex-col">
                <span className="text-[15px] font-semibold">{a.name}</span>
                <span className="text-xs text-muted">{m === usual[a.id] ? "As planned" : `Planned ${formatMinutes(usual[a.id])}`}</span>
              </span>
              <button type="button" aria-label={`Less ${a.name.toLowerCase()} time`} disabled={m <= 0} onClick={() => setHours({ ...hours, [a.id]: Math.max(0, m - STEP) })} className={btn}>
                −
              </button>
              <span className="w-14 text-center text-[17px] font-bold tabular-nums" aria-live="polite">{formatMinutes(m)}</span>
              <button type="button" aria-label={`More ${a.name.toLowerCase()} time`} disabled={m >= 16 * 60} onClick={() => setHours({ ...hours, [a.id]: m + STEP })} className={btn}>
                +
              </button>
            </div>
          );
        })}
      </section>

      {message ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-sm font-semibold">{message}</p> : null}

      {past.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className={sectionTitle}>From earlier days</h2>
          <span className="-mt-1 text-[13px] text-muted">Not reviewed yet. Decide where each one goes.</span>
          {past.map((t) => {
            const area = areaById.get(t.area_id);
            return area ? (
              <DecideCard key={t.id} task={t} area={area} today={today} tasks={applyDecisions(tasks, decisions, t.id)} mode="past" decision={decisions[t.id]} onDecide={decide(t.id)} />
            ) : null;
          })}
        </section>
      ) : null}

      {todays.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className={sectionTitle}>Today&apos;s plan</h2>
          {flexibleToday.map((t) => {
            const area = areaById.get(t.area_id);
            return area ? (
              <DecideCard key={t.id} task={t} area={area} today={today} tasks={applyDecisions(tasks, decisions, t.id)} mode="today" decision={decisions[t.id]} onDecide={decide(t.id)} />
            ) : null;
          })}
          {fixedToday.map((t) => (
            <div key={t.id} className="flex items-center gap-2.5 rounded-[14px] bg-chip px-3.5 py-3">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
              <span className="flex-1 text-sm font-semibold">
                {t.title} · {isoToLondon(t.fixed_start!).time}
              </span>
              <span className="text-xs font-semibold text-muted">Fixed</span>
            </div>
          ))}
        </section>
      ) : past.length === 0 ? (
        <p className="rounded-[14px] border border-line bg-surface px-4 py-5 text-center text-[15px] text-ink-soft">
          Nothing planned for today yet. <Link href="/week" className="font-semibold text-link">Plan from the Week view</Link>.
        </p>
      ) : null}

      {pickable.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className={`${sectionTitle} flex items-center gap-1.5`}>
            <Star fill="currentColor" size={14} /> Pick today&apos;s top 3
          </h2>
          <span className="-mt-1 text-[13px] text-muted">
            These show first on Today and on your printed card. {picks.filter((id) => pickable.some((t) => t.id === id)).length} of 3 picked.
          </span>
          {pickable.map((t) => {
            const a = areaById.get(t.area_id);
            const s = areaStyle(a?.name ?? "", a?.colour ?? "#5C6370");
            const on = picks.includes(t.id);
            return (
              <div key={t.id} className={`flex items-center gap-2 rounded-xl border py-1 pr-1 pl-3 ${on ? "" : "opacity-75"}`} style={{ background: s.tint, borderColor: s.line }}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold">{t.title}</span>
                  <span className="text-xs font-bold tracking-[0.04em] uppercase" style={{ color: s.ink }}>
                    {a?.name} · <span className="font-semibold tracking-normal normal-case">{formatEstimate(t.estimate_minutes)}</span>
                  </span>
                </span>
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${on ? "Remove from" : "Add to"} top 3: ${t.title}`}
                  onClick={() => togglePick(t.id)}
                  className="flex size-11 items-center justify-center rounded-[10px]"
                >
                  <Star fill={on ? "var(--ink)" : "transparent"} size={22} stroke />
                </button>
              </div>
            );
          })}
        </section>
      ) : null}

      {checkBacks.length > 0 || Object.keys(checked).length > 0 ? (
        <section className="flex flex-col gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-blocked-line p-3.5">
          <span className="flex items-center gap-2 text-xs font-semibold tracking-[0.04em] text-muted uppercase">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M10 9v6M14 9v6" />
            </svg>
            Check back today
          </span>
          {Object.values(checked).map((note, i) => (
            <span key={i} role="status" className="text-[13px] text-muted">{note}</span>
          ))}
          {checkBacks.map((t) => (
            <div key={t.id} className="flex flex-col gap-2">
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">Still waiting on {t.title}?</span>
                {t.blocked_note ? <span className="text-[13px] text-muted">{t.blocked_note}</span> : null}
              </span>
              <span className="grid grid-cols-2 gap-2">
                <button type="button" disabled={pending} onClick={() => checkBack(t, false)} className="min-h-11 rounded-[10px] border border-line bg-surface text-sm font-semibold">
                  Still waiting
                </button>
                <button type="button" disabled={pending} onClick={() => checkBack(t, true)} className="min-h-11 rounded-[10px] border border-line bg-surface text-sm font-semibold">
                  It&apos;s unblocked
                </button>
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <footer className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-5 pt-3.5 pb-6 md:left-56">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2.5">
          <span className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted">
            <span>{Object.values(decisions).some(isReady) || areas.some((a) => hours[a.id] !== usual[a.id]) ? "Day re-fitted" : "Today as planned"}</span>
            <span className="font-semibold text-ink tabular-nums">
              {liveAreas
                .filter((a) => hours[a.id] > 0)
                .map((a) => `${a.name} ${formatMinutes(dayUsedMinutes(after, a.id, today))} of ${formatMinutes(hours[a.id])}`)
                .join(" · ")}
            </span>
          </span>
          <button type="button" onClick={start} disabled={pending} className="min-h-[52px] rounded-[14px] bg-fixed text-base font-bold text-fixed-ink disabled:opacity-60">
            {pending ? "Saving…" : "Start my day"}
          </button>
        </div>
      </footer>
    </div>
  );
}

function Star({ fill, size, stroke }: { fill: string; size: number; stroke?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"
        fill={fill}
        stroke={stroke ? "var(--ink)" : undefined}
        strokeWidth={stroke ? 1.6 : undefined}
        strokeLinejoin="round"
      />
    </svg>
  );
}
