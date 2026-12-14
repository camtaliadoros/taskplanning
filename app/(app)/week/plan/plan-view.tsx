"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { saveWeekHours } from "@/app/actions/plan";
import { markRitualDone, savePlan } from "@/app/actions/review";
import { CapacityBar } from "@/components/capacity-bar";
import { areaStyle } from "@/components/tasks/area-style";
import { AreaDot } from "@/components/tasks/chips";
import type { Task } from "@/components/tasks/types";
import type { PlanSettings } from "@/lib/db/plan";
import {
  addDaysISO,
  areaDaysFor,
  fill,
  formatEstimate,
  formatHours,
  formatMinutes,
  isoToLondon,
  placeWeek,
  suggestWeek,
  weekHours,
  weekStartISO,
  type CycleInput,
  type PlanArea,
  type Suggestion,
  type SuggestReason,
} from "@/lib/planning";

type S = Suggestion<Task>;

const REASON_TONE: Record<SuggestReason, "fixed" | "due" | "cycle" | "plain"> = {
  fixed: "fixed",
  routine: "fixed",
  deadline: "due",
  cycle: "cycle",
  planned: "plain",
  priority: "plain",
  waiting: "plain",
};

export function PlanView({
  weekStart,
  today,
  settings,
  areas,
  tasks,
  backlog,
  cycles,
}: {
  weekStart: string;
  today: string;
  settings: PlanSettings;
  areas: PlanArea[];
  tasks: Task[];
  backlog: Task[];
  cycles: CycleInput[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [areaId, setAreaId] = useState(areas[0]?.id ?? "");
  /** The user's choices: task id → keep (true) or skip (false). */
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  /** Tasks added from "more", per area, in the order added. */
  const [added, setAdded] = useState<string[]>([]);
  const [showMore, setShowMore] = useState(false);

  const weekEnd = addDaysISO(weekStart, 6);
  const thisWeek = weekStartISO(today);

  const reserveFor = (a: PlanArea) => {
    const saved = a.savedReserve[weekStart];
    const hours = saved && saved > 0 ? saved : a.name === "Work" ? settings.clientReserveHours : 0;
    return Math.round(hours * 60);
  };

  const plans = useMemo(
    () =>
      suggestWeek({
        weekStart,
        tasks: [...tasks, ...backlog],
        areas: areas.map((a) => ({
          id: a.id,
          availableMinutes: weekHours(a.usualWeek, a.savedHours[weekStart]).hours * 60,
          reserveMinutes: reserveFor(a),
        })),
        fillTarget: settings.fillTarget,
        cycles,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekStart, tasks, backlog, areas, settings, cycles],
  );

  const isKept = (s: S) => s.locked || (choice[s.task.id] ?? s.keep);
  /** Suggestions plus anything added from the rest of the backlog. */
  const cardsFor = (areaPlan: (typeof plans)[number]): S[] => [
    ...areaPlan.suggestions,
    ...added.map((id) => areaPlan.more.find((m) => m.task.id === id)).filter((m): m is S => !!m),
  ];
  const keptFor = (areaPlan: (typeof plans)[number]) => cardsFor(areaPlan).filter(isKept);
  const minutesFor = (areaPlan: (typeof plans)[number]) => areaPlan.reserveMinutes + keptFor(areaPlan).reduce((n, s) => n + s.minutes, 0);

  // Where each kept task will land. Recomputed as choices change.
  const placement = useMemo(() => {
    const keep = plans.flatMap((p) => keptFor(p).filter((s) => !s.locked).map((s) => s.task));
    const keepIds = new Set(keep.map((t) => t.id));
    const existing = tasks.filter((t) => t.planned_date && t.planned_date >= weekStart && t.planned_date <= weekEnd && !keepIds.has(t.id) && (t.fixed_start || t.routine_id || t.status === "done"));
    const placed = placeWeek({
      weekStart,
      tasks: keep,
      existing,
      areas: areas.map((a) => areaDaysFor(a, weekStart)),
      from: weekStart === thisWeek ? today : undefined,
    });
    return new Map(placed.map((p) => [p.taskId, p.date]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans, choice, added]);

  const plan = plans.find((p) => p.areaId === areaId) ?? plans[0];
  const area = areas.find((a) => a.id === plan?.areaId);
  if (!plan || !area) {
    return <p className="px-9 pt-8 text-sm text-muted">Add an area in Settings to start planning.</p>;
  }

  const cards = cardsFor(plan);
  const more = plan.more.filter((m) => !added.includes(m.task.id));
  const planned = minutesFor(plan);
  const f = fill(plan.availableMinutes, planned, settings.fillTarget);
  const style = areaStyle(area.name, area.colour);

  function swap(s: S) {
    const next = more[0];
    setChoice((c) => ({ ...c, [s.task.id]: false, ...(next ? { [next.task.id]: true } : {}) }));
    if (next) setAdded((a) => [...a, next.task.id]);
    else setMessage("Nothing else in the backlog for this area.");
  }

  function save() {
    setMessage("");
    const keep: { id: string; date: string }[] = [];
    const unplan: string[] = [];
    for (const p of plans) {
      for (const s of cardsFor(p)) {
        if (s.locked) continue;
        const inWeek = s.task.status === "planned" && !!s.task.planned_date && s.task.planned_date >= weekStart && s.task.planned_date <= weekEnd;
        if (isKept(s)) {
          const date = inWeek ? s.task.planned_date! : placement.get(s.task.id);
          if (date && !inWeek) keep.push({ id: s.task.id, date });
        } else if (inWeek) unplan.push(s.task.id);
      }
    }
    startTransition(async () => {
      const result = await savePlan(weekStart, keep, unplan);
      if (!result.ok) return setMessage(result.error);
      await markRitualDone("plan");
      router.push(`/week?week=${weekStart}`);
    });
  }

  const title = weekStart === thisWeek ? "This week" : weekStart === addDaysISO(thisWeek, 7) ? "Next week" : `Week of ${format(parseISO(weekStart), "d MMM")}`;

  return (
    <div className="flex flex-col gap-5 px-4 pt-7 pb-24 sm:px-[clamp(16px,3vw,36px)] md:pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm text-muted">
            {title} · {format(parseISO(weekStart), "d")}–{format(parseISO(weekEnd), "d MMMM")}
          </span>
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">Plan the week</h1>
        </div>
        <span className="flex flex-wrap items-center gap-3 text-sm text-muted">
          Keep, skip or swap. About 10 minutes.
          {weekStart === thisWeek ? (
            <Link href={`/week/plan?week=${addDaysISO(thisWeek, 7)}`} className="font-semibold text-link">Plan next week instead</Link>
          ) : (
            <Link href={`/week/plan?week=${thisWeek}`} className="font-semibold text-link">Plan this week instead</Link>
          )}
        </span>
      </header>

      <HoursStep weekStart={weekStart} areas={areas} />

      <h2 className="-mb-2 text-base font-bold">2. Choose what goes in</h2>

      <div role="tablist" aria-label="Area" className="flex flex-wrap gap-1.5">
        {plans.map((p) => {
          const a = areas.find((x) => x.id === p.areaId)!;
          const selected = p.areaId === plan.areaId;
          return (
            <button
              key={p.areaId}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => {
                setAreaId(p.areaId);
                setShowMore(false);
              }}
              className={`flex min-h-10 items-center gap-2 rounded-full px-4 text-sm ${
                selected ? "border-[1.5px] border-ink bg-fixed font-bold text-fixed-ink" : "border border-line bg-surface font-semibold"
              }`}
            >
              <AreaDot colour={areaStyle(a.name, a.colour).dot} className="size-2" />
              {a.name}
            </button>
          );
        })}
      </div>

      {message ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-sm font-semibold">{message}</p> : null}

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Suggested tasks" className="flex min-w-0 flex-[2_1_480px] flex-col gap-2.5">
          {cards.length === 0 ? (
            <p className="rounded-[14px] border border-line bg-surface px-4 py-6 text-center text-[15px] text-ink-soft">
              Nothing to suggest for {area.name}. The backlog is empty or the week has no hours.
            </p>
          ) : null}
          {cards.map((s) => (
            <Card
              key={s.task.id}
              s={s}
              kept={isKept(s)}
              day={placement.get(s.task.id) ?? (s.task.planned_date && s.task.planned_date >= weekStart && s.task.planned_date <= weekEnd ? s.task.planned_date : null)}
              canSwap={more.length > 0}
              onKeep={(keep) => setChoice((c) => ({ ...c, [s.task.id]: keep }))}
              onSwap={() => swap(s)}
            />
          ))}
          {more.length > 0 ? (
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => setShowMore(!showMore)} aria-expanded={showMore} className="min-h-10 self-start px-1 text-sm font-semibold text-link">
                {showMore ? "Close" : `+ Add from backlog · ${more.length}`}
              </button>
              {showMore ? (
                <ul className="flex flex-col gap-1.5">
                  {more.slice(0, 12).map((m) => (
                    <li key={m.task.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setAdded((a) => [...a, m.task.id]);
                          setChoice((c) => ({ ...c, [m.task.id]: true }));
                        }}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 text-left text-sm"
                      >
                        <span className="font-semibold">{m.task.title}</span>
                        <span className="text-muted">{formatMinutes(m.minutes)} · Add</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </section>

        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3.5 rounded-2xl border border-line bg-surface p-[18px] md:sticky md:top-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">{area.name} {title.toLowerCase()}</h2>
            <span className="text-[13px] text-muted">
              <strong className="text-ink">{formatHours(plan.availableMinutes / 60).replace("–", "0h")}</strong> this week
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <CapacityBar
              fill={f}
              colour={style.dot}
              height={12}
              label={`${formatMinutes(planned)} planned of ${formatMinutes(plan.availableMinutes)}, target ${formatMinutes(f.targetMinutes)}`}
            />
            <span className="flex justify-between text-xs text-muted">
              <span>0h</span>
              <span>Target {formatMinutes(f.targetMinutes)} ({Math.round(settings.fillTarget * 100)}%)</span>
              <span>{formatMinutes(plan.availableMinutes)}</span>
            </span>
          </div>
          <p className="text-[15px]">
            <strong className="tabular-nums">{formatMinutes(planned)}</strong> planned ·{" "}
            {f.overMinutes > 0
              ? `${formatMinutes(f.overMinutes)} more than your hours`
              : `${formatMinutes(f.freeMinutes)} left for things that run long`}
          </p>
          {plan.reserveMinutes > 0 ? (
            <p className="-mt-2 text-[13px] text-muted">Includes {formatMinutes(plan.reserveMinutes)} kept free for client work.</p>
          ) : null}

          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <h3 className="text-xs font-bold tracking-[0.06em] text-muted uppercase">How suggestions are picked</h3>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-ink-soft">
              <li>Fixed items and routines</li>
              <li>Real deadlines</li>
              <li>This cycle&apos;s plan</li>
              <li>Already on a day</li>
              <li>Priority, then waiting longest</li>
            </ol>
          </div>

          <div className="flex flex-wrap gap-2 text-[13px]">
            {plans
              .filter((p) => p.areaId !== plan.areaId)
              .map((p) => {
                const a = areas.find((x) => x.id === p.areaId)!;
                const s = areaStyle(a.name, a.colour);
                return (
                  <button
                    key={p.areaId}
                    type="button"
                    onClick={() => setAreaId(p.areaId)}
                    className="min-h-8 rounded-full px-2.5 font-semibold"
                    style={{ background: s.tint, color: s.ink }}
                  >
                    {a.name} {formatMinutes(minutesFor(p))} of {formatMinutes(p.targetMinutes)}
                  </button>
                );
              })}
          </div>

          <button type="button" onClick={save} disabled={pending} className="min-h-12 rounded-xl bg-fixed text-[15px] font-bold text-fixed-ink disabled:opacity-60">
            {pending ? "Saving…" : "Save the plan"}
          </button>
          <p className="-mt-1.5 text-center text-xs text-muted">Saves every area. Nothing moves until you save.</p>
        </aside>
      </div>
    </div>
  );
}

function Card({
  s,
  kept,
  day,
  canSwap,
  onKeep,
  onSwap,
}: {
  s: S;
  kept: boolean;
  day: string | null | undefined;
  canSwap: boolean;
  onKeep: (keep: boolean) => void;
  onSwap: () => void;
}) {
  const t = s.task;
  const tone = REASON_TONE[s.reason];
  const reason =
    s.reason === "fixed"
      ? "Fixed"
      : s.reason === "routine"
        ? "Routine"
        : s.reason === "deadline"
          ? `Deadline · ${format(parseISO(t.deadline!), "EEE d MMM")}`
          : s.reason === "cycle"
            ? `Cycle plan · week ${t.cycle_week}`
            : s.reason === "planned"
              ? "Already on a day"
              : s.reason === "priority"
                ? "Priority · high"
                : "Waiting longest";
  const minutes = formatEstimate(t.estimate_minutes) === "No estimate" ? "No estimate (counted as 30m)" : formatEstimate(t.estimate_minutes);
  const when = t.fixed_start
    ? `${format(parseISO(isoToLondon(t.fixed_start).date), "EEE d MMM")} · ${isoToLondon(t.fixed_start).time}${t.fixed_end ? `–${isoToLondon(t.fixed_end).time}` : ""}`
    : day
      ? `${kept ? "Goes on" : "Was on"} ${format(parseISO(day), "EEEE")}`
      : null;

  if (s.locked) {
    return (
      <div className="flex flex-wrap items-center gap-3.5 rounded-[14px] bg-fixed px-4 py-3.5 text-fixed-ink">
        <span className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
          <span className="self-start rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold">{reason}</span>
          <span className="text-base font-semibold">{t.title}</span>
          <span className="text-[13px] opacity-75">{[when, formatMinutes(s.minutes)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex items-center gap-1.5 text-[13px] font-semibold opacity-75">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          Always included
        </span>
      </div>
    );
  }

  const tag =
    tone === "due" ? "bg-deadline-tint text-deadline" : tone === "cycle" ? "bg-work-tint text-[var(--work-ink)]" : "bg-chip text-ink-soft";
  const seg = (on: boolean) => `min-h-9 rounded-lg px-3.5 text-[13px] font-bold ${on ? "bg-fixed text-fixed-ink" : "text-ink-soft"}`;

  return (
    <div className={`flex flex-wrap items-center gap-3.5 rounded-[14px] border border-line bg-surface px-4 py-3.5 ${kept ? "" : "opacity-60"}`}>
      <span className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
        <span className={`self-start rounded-full px-2 py-0.5 text-xs font-bold ${tag}`}>{reason}</span>
        <span className={`text-base font-semibold ${kept ? "" : "line-through"}`}>{t.title}</span>
        <span className="text-[13px] text-muted">{[minutes, when, t.skip_count > 0 ? `pushed ${t.skip_count}×` : null].filter(Boolean).join(" · ")}</span>
      </span>
      <span role="group" aria-label={`Choice for ${t.title}`} className="flex gap-1 rounded-[10px] bg-chip p-[3px]">
        <button type="button" aria-pressed={kept} onClick={() => onKeep(true)} className={seg(kept)}>Keep</button>
        <button type="button" aria-pressed={!kept} onClick={() => onKeep(false)} className={seg(!kept)}>Skip</button>
        <button type="button" onClick={onSwap} disabled={!canSwap} className={`${seg(false)} disabled:opacity-40`}>Swap</button>
      </span>
    </div>
  );
}

function HoursStep({ weekStart, areas }: { weekStart: string; areas: PlanArea[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState("");
  return (
    <form
      action={(fd) =>
        startTransition(async () => {
          const result = await saveWeekHours(weekStart, fd);
          setStatus(result.ok ? "Saved. Suggestions updated." : result.error);
          if (result.ok) router.refresh();
        })
      }
      aria-labelledby="hours-heading"
      className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="hours-heading" className="text-base font-bold">1. This week&apos;s hours</h2>
        <span className="text-[13px] text-muted">
          Filled in from <Link href="/settings" className="text-link">your usual week</Link>. Change anything that&apos;s different.
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
        {areas.map((a) => {
          const { hours, fromUsual } = weekHours(a.usualWeek, a.savedHours[weekStart]);
          const usual = weekHours(a.usualWeek, null).hours;
          const differs = !fromUsual && hours !== usual;
          return (
            <label key={a.id} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${differs ? "border border-[var(--hatch-a)] bg-deadline-tint/50" : "bg-ground"}`}>
              <input type="hidden" name="area_id" value={a.id} />
              <span className="flex flex-1 flex-col">
                <span className="flex items-center gap-1.5 text-sm font-bold">
                  <AreaDot colour={areaStyle(a.name, a.colour).dot} className="size-2" />
                  {a.name}
                </span>
                <span className="text-xs text-muted">{fromUsual ? "Usual week" : `Usually ${formatHours(usual)}`}</span>
              </span>
              <input
                name={`hours.${a.id}`}
                defaultValue={formatHours(hours).replace("–", "0")}
                aria-label={`${a.name} hours this week`}
                className="h-[38px] w-16 rounded-lg border border-line-strong bg-surface text-center text-[15px] font-bold"
              />
            </label>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="min-h-10 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold disabled:opacity-60">
          {pending ? "Saving…" : "Update hours"}
        </button>
        {status ? <span role="status" className="text-[13px] text-muted">{status}</span> : null}
      </div>
    </form>
  );
}
