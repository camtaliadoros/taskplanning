"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { deleteRoutine, saveRoutine, setRoutineActive, type RoutineState } from "@/app/actions/routines";
import { areaStyle } from "@/components/tasks/area-style";
import type { RoutineRow } from "@/lib/db/types";
import { describeRoutine, formatMinutes, parseHours, weeklyMinutes } from "@/lib/planning";
import { routineKind, type RoutineKind } from "@/lib/routines/parse";

export type RoutineArea = { id: string; name: string; colour: string; workdays: number[] };

const DAYS = [
  { n: 1, short: "M", name: "Monday" },
  { n: 2, short: "T", name: "Tuesday" },
  { n: 3, short: "W", name: "Wednesday" },
  { n: 4, short: "T", name: "Thursday" },
  { n: 5, short: "F", name: "Friday" },
  { n: 6, short: "S", name: "Saturday" },
  { n: 7, short: "S", name: "Sunday" },
];

const KINDS: { kind: RoutineKind; label: string }[] = [
  { kind: "days", label: "On set days" },
  { kind: "every", label: "Every few days" },
  { kind: "times", label: "Times a week" },
  { kind: "monthly", label: "Monthly" },
  { kind: "workday", label: "Every work day" },
];

/** Chip colours for each kind of schedule, from the theme tokens. */
const KIND_CHIP: Record<RoutineKind, string> = {
  days: "bg-chip text-ink-soft",
  times: "bg-chip text-ink-soft",
  every: "bg-[var(--work-tint)] text-[var(--work-ink)]",
  workday: "bg-[var(--work-tint)] text-[var(--work-ink)]",
  monthly: "bg-[var(--home-tint)] text-[var(--home-ink)]",
};

const card = "rounded-2xl border border-line bg-surface";
const input = "h-11 rounded-[10px] border border-line-strong bg-surface px-3 text-[15px] text-ink";
const label = "flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft";

export function RoutinesView({ today, areas, routines }: { today: string; areas: RoutineArea[]; routines: RoutineRow[] }) {
  const [editing, setEditing] = useState<RoutineRow | null>(null);
  const [formKey, setFormKey] = useState(0);

  function edit(r: RoutineRow | null) {
    setEditing(r);
    setFormKey((k) => k + 1);
  }

  return (
    <>
      <div className="flex items-center gap-3 rounded-xl bg-personal-tint px-3.5 py-3 text-sm leading-snug">
        <RepeatIcon />
        <span>
          Missed one? It never doubles up. That copy is skipped, or moved once if you choose, and the next one comes round as
          normal.
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[2_1_480px] flex-col gap-[18px]">
          {routines.length === 0 ? (
            <p className={`${card} p-5 text-sm text-muted`}>
              No routines yet. Add the things you do on repeat, like a workout, watering the plants or changing the bedding.
            </p>
          ) : (
            areas.map((area) => (
              <AreaGroup
                key={area.id}
                area={area}
                routines={routines.filter((r) => r.area_id === area.id)}
                editingId={editing?.id ?? null}
                onEdit={edit}
              />
            ))
          )}
        </div>

        <RoutineForm key={formKey} today={today} areas={areas} routine={editing} onDone={() => edit(null)} />
      </div>
    </>
  );
}

function AreaGroup({
  area,
  routines,
  editingId,
  onEdit,
}: {
  area: RoutineArea;
  routines: RoutineRow[];
  editingId: string | null;
  onEdit: (r: RoutineRow) => void;
}) {
  if (routines.length === 0) return null;
  const style = areaStyle(area.name, area.colour);
  const weekly = routines.reduce((sum, r) => sum + weeklyMinutes(r, r.duration_minutes, area.workdays), 0);
  return (
    <section aria-labelledby={`area-${area.id}`} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`area-${area.id}`} className="flex items-center gap-2 text-[17px] font-bold">
          <span className="size-2.5 rounded-full" style={{ background: style.dot }} aria-hidden="true" />
          {area.name}
        </h2>
        <span className="text-[13px] text-muted">{weekly > 0 ? `About ${formatMinutes(weekly)} a week` : "Paused"}</span>
      </div>
      <ul className={`${card} overflow-hidden`}>
        {routines.map((r) => {
          const kind = routineKind(r);
          return (
            <li
              key={r.id}
              className={`flex min-h-14 items-center gap-3.5 border-b border-line px-3.5 py-2 last:border-b-0 ${
                editingId === r.id ? "bg-ground" : ""
              } ${r.active ? "" : "opacity-60"}`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-[15px] font-semibold">{r.title}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span className={`rounded-full px-2.5 py-[3px] font-bold ${KIND_CHIP[kind]}`}>{describeRoutine(r)}</span>
                  {r.active ? (r.missed_policy === "move_once" ? "If missed, moved once" : "If missed, skipped") : "Paused"}
                </span>
              </span>
              <span className="w-14 text-right text-sm font-semibold text-ink-soft tabular-nums">{formatMinutes(r.duration_minutes)}</span>
              <button
                type="button"
                onClick={() => onEdit(r)}
                aria-label={`Edit ${r.title}`}
                className="flex size-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-soft hover:text-ink"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20h4L19 9l-4-4L4 16z" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RoutineForm({
  today,
  areas,
  routine,
  onDone,
}: {
  today: string;
  areas: RoutineArea[];
  routine: RoutineRow | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<RoutineState, FormData>(saveRoutine, { status: "idle" });
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const errors = state.errors ?? {};

  const [areaId, setAreaId] = useState(routine?.area_id ?? areas.find((a) => a.name === "Home")?.id ?? areas[0]?.id ?? "");
  const [kind, setKind] = useState<RoutineKind>(routine ? routineKind(routine) : "days");
  const [days, setDays] = useState<number[]>(routine?.rule === "weekly" ? routine.days_of_week : []);
  const [everyWeeks, setEveryWeeks] = useState(String(routine?.rule === "weekly" ? routine.interval : 1));
  const [everyDays, setEveryDays] = useState(String(routine?.rule === "every_n_days" ? routine.interval : 3));
  const [times, setTimes] = useState(String(routine?.rule === "weekly" && routine.day_mode === "any_day" ? routine.times_per_period : 2));
  const [monthDay, setMonthDay] = useState(routine?.rule === "monthly" ? (routine.day_mode === "any_day" ? "any" : String(routine.days_of_week[0] ?? 1)) : "1");
  const [everyMonths, setEveryMonths] = useState(String(routine?.rule === "monthly" ? routine.interval : 1));
  const [duration, setDuration] = useState(routine ? formatMinutes(routine.duration_minutes) : "");

  const panel = useRef<HTMLElement>(null);
  // On a phone the form sits below the list: bring it into view when editing.
  useEffect(() => {
    if (routine && panel.current && panel.current.getBoundingClientRect().top > window.innerHeight) {
      panel.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [routine]);

  // After a new routine is saved, clear the form for the next one.
  useEffect(() => {
    if (state.status === "saved" && !routine) onDone();
  }, [state, routine, onDone]);

  const area = areas.find((a) => a.id === areaId);
  const preview = previewSchedule(kind, { days, everyWeeks, everyDays, times, monthDay, everyMonths });
  const hours = parseHours(duration);
  const minutes = hours ? Math.round(hours * 60) : 0;
  const weekly = area && minutes ? weeklyMinutes({ ...preview, active: true }, minutes, area.workdays) : 0;

  function toggleDay(n: number) {
    setDays((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n].sort()));
  }

  function pause() {
    if (!routine) return;
    startTransition(async () => {
      const result = await setRoutineActive(routine.id, !routine.active);
      if (!result.ok) setMessage(result.error ?? "");
      else onDone();
      router.refresh();
    });
  }

  function remove() {
    if (!routine) return;
    startTransition(async () => {
      const result = await deleteRoutine(routine.id);
      if (!result.ok) setMessage(result.error ?? "");
      else onDone();
      router.refresh();
    });
  }

  const chip = (on: boolean) =>
    `min-h-9 rounded-full px-3 text-[13px] font-semibold ${on ? "border-[1.5px] border-ink bg-ink text-surface" : "border border-line bg-surface text-ink"}`;
  const small = `${input} w-16 text-center`;

  return (
    <aside ref={panel} aria-labelledby="routine-form" className={`${card} flex min-w-0 flex-[1_1_300px] flex-col gap-4 p-[18px]`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="routine-form" className="text-[17px] font-bold">
          {routine ? `Edit ${routine.title}` : "New routine"}
        </h2>
        {routine && (
          <button type="button" onClick={onDone} className="min-h-9 text-sm font-semibold text-link hover:text-link-hover">
            New instead
          </button>
        )}
      </div>

      <form action={action} className="flex flex-col gap-4">
        {routine && <input type="hidden" name="id" value={routine.id} />}
        <input type="hidden" name="kind" value={kind} />

        <label className={label}>
          What
          <input name="title" defaultValue={routine?.title ?? ""} placeholder="Water the plants" className={input} aria-invalid={!!errors.title} />
          <FieldError text={errors.title} />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className={label}>
            Area
            <select name="area_id" value={areaId} onChange={(e) => setAreaId(e.target.value)} className={input}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <FieldError text={errors.area_id} />
          </label>
          <label className={label}>
            How long
            <input
              name="duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="45m"
              className={input}
              aria-invalid={!!errors.duration}
            />
            <FieldError text={errors.duration} />
          </label>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-[13px] font-semibold text-ink-soft">Repeats</legend>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)} className={chip(kind === k.kind)}>
                {k.label}
              </button>
            ))}
          </div>
        </fieldset>

        {kind === "days" && (
          <fieldset className="flex flex-col gap-2.5">
            <legend className="pb-2 text-[13px] font-semibold text-ink-soft">Which days</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS.map((d) => {
                const on = days.includes(d.n);
                return (
                  <label
                    key={d.n}
                    className={`flex h-11 cursor-pointer items-center justify-center rounded-[10px] text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink ${
                      on ? "bg-ink text-surface" : "border border-line bg-surface text-ink"
                    }`}
                  >
                    <input type="checkbox" name="days" value={d.n} checked={on} onChange={() => toggleDay(d.n)} className="sr-only" />
                    <span aria-hidden="true">{d.short}</span>
                    <span className="sr-only">{d.name}</span>
                  </label>
                );
              })}
            </div>
            <FieldError text={errors.days} />
            <label className="flex items-center gap-2 text-sm">
              Every
              <input name="every_weeks" value={everyWeeks} onChange={(e) => setEveryWeeks(e.target.value)} inputMode="numeric" className={small} />
              {everyWeeks === "1" ? "week" : "weeks"}
            </label>
            <FieldError text={errors.every_weeks} />
          </fieldset>
        )}

        {kind === "every" && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Every
            <input name="every_days" value={everyDays} onChange={(e) => setEveryDays(e.target.value)} inputMode="numeric" className={small} />
            days, counted from the last time you did it
            <FieldError text={errors.every_days} />
          </label>
        )}

        {kind === "times" && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <input name="times" value={times} onChange={(e) => setTimes(e.target.value)} inputMode="numeric" className={small} />
            times a week, on the days with the most free time
            <FieldError text={errors.times} />
          </label>
        )}

        {kind === "monthly" && (
          <div className="flex flex-col gap-2.5 text-sm">
            <label className="flex flex-wrap items-center gap-2">
              On the first
              <select name="month_day" value={monthDay} onChange={(e) => setMonthDay(e.target.value)} className={`${input} w-auto`}>
                {DAYS.map((d) => (
                  <option key={d.n} value={d.n}>
                    {d.name}
                  </option>
                ))}
                <option value="any">free day</option>
              </select>
              of the month
            </label>
            <FieldError text={errors.month_day} />
            <label className="flex items-center gap-2">
              Every
              <input name="every_months" value={everyMonths} onChange={(e) => setEveryMonths(e.target.value)} inputMode="numeric" className={small} />
              {everyMonths === "1" ? "month" : "months"}
            </label>
            <FieldError text={errors.every_months} />
          </div>
        )}

        {kind === "workday" && (
          <p className="text-sm text-muted">
            On each day {area?.name ?? "this area"} has hours in your usual week.
          </p>
        )}

        <fieldset className="flex flex-col gap-1.5">
          <legend className="pb-2 text-[13px] font-semibold text-ink-soft">If it&rsquo;s missed</legend>
          <label className="flex min-h-10 items-center gap-2.5 text-sm">
            <input type="radio" name="missed_policy" value="skip" defaultChecked={routine?.missed_policy !== "move_once"} className="size-[18px] accent-[var(--ink)]" />
            Skip it
          </label>
          <label className="flex min-h-10 items-center gap-2.5 text-sm">
            <input type="radio" name="missed_policy" value="move_once" defaultChecked={routine?.missed_policy === "move_once"} className="size-[18px] accent-[var(--ink)]" />
            Move it once, to the next free day
          </label>
        </fieldset>

        <label className={label}>
          Starts
          <input type="date" name="starts_on" defaultValue={routine?.starts_on ?? today} className={input} />
          <FieldError text={errors.starts_on} />
        </label>

        <p className="text-[13px] text-muted" aria-live="polite">
          {weekly > 0 && area
            ? `${describeRoutine(preview)}. Adds about ${formatMinutes(weekly)} to a ${area.name} week, before anything else is planned.`
            : " "}
        </p>

        <button type="submit" disabled={pending} className="min-h-12 rounded-xl bg-ink text-[15px] font-bold text-surface disabled:opacity-60">
          {pending ? "Saving…" : routine ? "Save changes" : "Save routine"}
        </button>
        {(state.message || message) && (
          <p role="status" className="text-sm text-ink-soft">
            {message || state.message}
          </p>
        )}
      </form>

      {routine && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <button type="button" onClick={pause} disabled={busy} className="min-h-10 flex-1 rounded-[10px] border border-line bg-surface px-3 text-sm font-semibold">
            {routine.active ? "Pause" : "Resume"}
          </button>
          <button type="button" onClick={remove} disabled={busy} className="min-h-10 flex-1 rounded-[10px] border border-line bg-surface px-3 text-sm font-semibold text-ink-soft">
            Delete
          </button>
        </div>
      )}
    </aside>
  );
}

/** The schedule the form currently describes, for the live preview line. */
function previewSchedule(
  kind: RoutineKind,
  v: { days: number[]; everyWeeks: string; everyDays: string; times: string; monthDay: string; everyMonths: string },
) {
  const num = (s: string) => Math.max(1, Number.parseInt(s, 10) || 1);
  switch (kind) {
    case "days":
      return { rule: "weekly" as const, day_mode: "set_day" as const, days_of_week: v.days, interval: num(v.everyWeeks), times_per_period: 1 };
    case "every":
      return { rule: "every_n_days" as const, day_mode: "any_day" as const, days_of_week: [], interval: num(v.everyDays), times_per_period: 1 };
    case "times":
      return { rule: "weekly" as const, day_mode: "any_day" as const, days_of_week: [], interval: 1, times_per_period: num(v.times) };
    case "monthly":
      return {
        rule: "monthly" as const,
        day_mode: v.monthDay === "any" ? ("any_day" as const) : ("set_day" as const),
        days_of_week: v.monthDay === "any" ? [] : [num(v.monthDay)],
        interval: num(v.everyMonths),
        times_per_period: 1,
      };
    case "workday":
      return { rule: "workday" as const, day_mode: "any_day" as const, days_of_week: [], interval: 1, times_per_period: 1 };
  }
}

function FieldError({ text }: { text?: string }) {
  if (!text) return null;
  return <span className="text-xs font-semibold text-ink">{text}</span>;
}

function RepeatIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--personal-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M4 12a8 8 0 0 1 14-5.3L20 9" />
      <path d="M20 4v5h-5" />
      <path d="M20 12a8 8 0 0 1-14 5.3L4 15" />
      <path d="M4 20v-5h5" />
    </svg>
  );
}
