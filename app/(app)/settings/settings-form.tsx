"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveSettings, type SettingsState } from "@/app/actions/settings";
import { formatHours, parseHours, WEEKDAYS, type Weekday } from "@/lib/planning/hours";

export type AreaFormRow = {
  id: string;
  name: string;
  colour: string;
  trackTime: boolean;
  cells: Record<Weekday, string>;
  when: string;
};

export type SettingsFormValues = {
  fillPercent: number;
  clientReserve: string;
  timerMode: "pomodoro" | "flow" | "countdown";
  pomodoroWork: number;
  pomodoroBreak: number;
  nudge: number;
  sound: boolean;
  morning: string;
  evening: string;
  planDay: number;
};

const DAY_LABELS: Record<Weekday, string> = {
  mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun",
};
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const card = "rounded-2xl border border-line bg-surface";
const rowLabel = "flex min-h-[52px] items-center justify-between gap-3 border-t border-line text-sm";
const smallInput =
  "h-[38px] rounded-lg border border-line-strong bg-surface text-center text-sm font-semibold";

export function SettingsForm({ areas, values }: { areas: AreaFormRow[]; values: SettingsFormValues }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettings, { status: "idle" });
  const errors = state.errors ?? {};

  return (
    <form action={action} className="flex flex-col gap-[22px]">
      <section aria-labelledby="usual" className={`${card} flex flex-col gap-4 p-5`}>
        <div className="flex flex-col gap-1">
          <h2 id="usual" className="text-xl font-bold">My usual week</h2>
          <p className="text-sm text-muted">
            How many hours you normally have for each area, and when. Every new week starts from this.
          </p>
        </div>

        <ol aria-label="Where hours change" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
          <Step n={1} dark title="Usual week · here" sub="Set once" />
          <Step n={2} title="Plan the week" sub="Adjust that week, every Sunday. Work's next 8 weeks also show in the cycle." href="/week" />
          <Step n={3} title="Morning check-in" sub="Adjust today" href="/today" />
        </ol>

        <div className="overflow-x-auto">
          <div className="grid min-w-[980px] grid-cols-[130px_repeat(7,minmax(64px,1fr))_70px_minmax(180px,1.6fr)] items-center gap-1.5">
            <span />
            {WEEKDAYS.map((d) => (
              <span key={d} className="text-center text-[13px] font-bold">{DAY_LABELS[d]}</span>
            ))}
            <span className="text-right text-[13px] font-bold">Total</span>
            <span className="pl-3 text-[13px] font-bold">When</span>
            {areas.map((a) => (
              <AreaRow key={a.id} area={a} errors={errors} />
            ))}
          </div>
        </div>
        <p className="text-[13px] text-muted">
          Tracked time is on for {areas.filter((a) => a.trackTime).map((a) => a.name).join(", ") || "no areas"}.
          Type hours like 6h, 30m or 1h 30m.
        </p>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] items-start gap-4">
        <section aria-labelledby="planning" className={`${card} flex flex-col p-[18px]`}>
          <h2 id="planning" className="mb-2 text-[17px] font-bold">Planning</h2>
          <Field label="Fill each week to" hint="The rest is slack for overruns" error={errors.fill_target}>
            <input name="fill_target" defaultValue={`${values.fillPercent}%`} inputMode="numeric" className={`${smallInput} w-[72px]`} />
          </Field>
          <Field label="Client-work reserve" hint="Per work week · suggested: 3h" error={errors.client_reserve_hours}>
            <input name="client_reserve_hours" defaultValue={values.clientReserve} className={`${smallInput} w-[72px]`} />
          </Field>
          <div className={rowLabel}>
            <span className="font-semibold">Week starts on</span>
            <span className={`${smallInput} flex w-[100px] items-center justify-center bg-ground`}>Monday</span>
          </div>
        </section>

        <section aria-labelledby="timer" className={`${card} flex flex-col p-[18px]`}>
          <h2 id="timer" className="mb-2 text-[17px] font-bold">Timer</h2>
          <Field label="Default mode" error={errors.timer_default_mode}>
            <select name="timer_default_mode" defaultValue={values.timerMode} className={`${smallInput} w-[120px]`}>
              <option value="flow">Flow</option>
              <option value="pomodoro">Pomodoro</option>
              <option value="countdown">Countdown</option>
            </select>
          </Field>
          <Field label="Pomodoro work / break" hint="Minutes" error={errors.pomodoro_work_minutes ?? errors.pomodoro_break_minutes}>
            <span className="flex items-center gap-1.5">
              <input name="pomodoro_work_minutes" aria-label="Pomodoro work minutes" defaultValue={values.pomodoroWork} inputMode="numeric" className={`${smallInput} w-14`} />
              <span aria-hidden="true">/</span>
              <input name="pomodoro_break_minutes" aria-label="Pomodoro break minutes" defaultValue={values.pomodoroBreak} inputMode="numeric" className={`${smallInput} w-14`} />
            </span>
          </Field>
          <Field label="Stand-up nudge" hint="In Flow mode, every … minutes" error={errors.flow_nudge_minutes}>
            <input name="flow_nudge_minutes" defaultValue={values.nudge} inputMode="numeric" className={`${smallInput} w-[72px]`} />
          </Field>
          <Field label="Play a sound">
            <input type="checkbox" name="timer_sound" defaultChecked={values.sound} className="size-5 accent-[var(--ink)]" />
          </Field>
        </section>

        <section aria-labelledby="checkins" className={`${card} flex flex-col p-[18px]`}>
          <h2 id="checkins" className="mb-2 text-[17px] font-bold">Check-ins</h2>
          <Field label="Morning check-in from" hint="Shown at the top of Today" error={errors.morning_checkin_time}>
            <input name="morning_checkin_time" type="time" defaultValue={values.morning} className={`${smallInput} w-28`} />
          </Field>
          <Field label="Evening review from" hint="Shown at the top of Today" error={errors.evening_review_time}>
            <input name="evening_review_time" type="time" defaultValue={values.evening} className={`${smallInput} w-28`} />
          </Field>
          <Field label="Weekly plan day" error={errors.weekly_plan_day}>
            <select name="weekly_plan_day" defaultValue={values.planDay} className={`${smallInput} w-[120px]`}>
              {DAY_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>{name}</option>
              ))}
            </select>
          </Field>
        </section>
      </div>

      <div className="no-print sticky bottom-0 flex flex-wrap items-center gap-4 border-t border-line bg-ground/95 py-3 backdrop-blur">
        <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-fixed px-5 text-[15px] font-bold text-fixed-ink disabled:opacity-60">
          {pending ? "Saving…" : "Save settings"}
        </button>
        <p role="status" className="text-sm text-ink-soft">{state.message}</p>
      </div>
    </form>
  );
}

function AreaRow({ area, errors }: { area: AreaFormRow; errors: Record<string, string> }) {
  const [cells, setCells] = useState(area.cells);
  const total = WEEKDAYS.reduce((sum, d) => sum + (parseHours(cells[d]) ?? 0), 0);

  return (
    <>
      <input type="hidden" name="area_id" value={area.id} />
      <span className="flex items-center gap-2 text-[15px] font-semibold">
        <span className="size-2.5 rounded-full" style={{ background: `var(--${area.name.toLowerCase()}, ${area.colour})` }} />
        {area.name}
      </span>
      {WEEKDAYS.map((d) => {
        const field = `area.${area.id}.${d}`;
        const off = (parseHours(cells[d]) ?? 1) === 0;
        return (
          <input
            key={d}
            name={field}
            value={cells[d]}
            onChange={(e) => setCells({ ...cells, [d]: e.target.value })}
            aria-label={`${area.name} hours on ${DAY_LABELS[d]}`}
            aria-invalid={errors[field] ? true : undefined}
            title={errors[field]}
            className={`h-10 w-full rounded-lg border text-center text-sm font-semibold tabular-nums ${
              errors[field] ? "border-2 border-ink" : "border-line-strong"
            } ${off ? "bg-ground text-muted" : "bg-surface text-ink"}`}
          />
        );
      })}
      <span className="text-right text-[15px] font-bold tabular-nums">{formatHours(total)}</span>
      <input
        name={`area.${area.id}.when`}
        defaultValue={area.when}
        aria-label={`When ${area.name} time happens`}
        className="ml-3 h-10 w-[calc(100%-12px)] rounded-lg border border-line-strong bg-surface px-2.5 text-sm"
      />
    </>
  );
}

function Step({ n, title, sub, dark, href }: { n: number; title: string; sub: string; dark?: boolean; href?: string }) {
  return (
    <li className={`flex items-start gap-2.5 rounded-xl px-3.5 py-3 ${dark ? "bg-fixed text-fixed-ink" : "bg-ground"}`}>
      <span className={`flex size-6 flex-none items-center justify-center rounded-full text-[13px] font-bold ${dark ? "bg-fixed-ink text-fixed" : "bg-fixed text-fixed-ink"}`}>
        {n}
      </span>
      <span className="flex flex-col gap-0.5">
        {href ? (
          <Link href={href} className="text-sm font-bold text-link hover:text-link-hover">{title}</Link>
        ) : (
          <span className="text-sm font-bold">{title}</span>
        )}
        <span className={`text-[13px] ${dark ? "opacity-80" : "text-ink-soft"}`}>{sub}</span>
      </span>
    </li>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className={rowLabel}>
      <span className="flex flex-col">
        <span className="font-semibold">{label}</span>
        {hint ? <span className="text-xs text-muted">{hint}</span> : null}
        {error ? <span className="text-xs font-semibold text-ink">{error}</span> : null}
      </span>
      {children}
    </label>
  );
}
