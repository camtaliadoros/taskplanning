"use client";

import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addProjectTasks,
  addTaskToProject,
  brainDump,
  createCycle,
  discardDraft,
  dropProject,
  finishCycle,
  keepAsIs,
  moveCycleTasks,
  removeTaskFromProject,
  saveCycleHours,
  saveFocusLine,
  saveProject,
  saveSpread,
  updateCycle,
  type CycleResult,
} from "@/app/actions/cycles";
import { CapacityBar } from "@/components/capacity-bar";
import { DueChip } from "@/components/tasks/chips";
import type { Task } from "@/components/tasks/types";
import type { CycleRow, ProjectRow } from "@/lib/db/types";
import {
  cycleCapacity,
  cycleEndDate,
  cycleHealth,
  fill,
  formatEstimate,
  formatHours,
  formatMinutes,
  parseHours,
  planMinutes,
  projectWeekMinutes,
  sortBacklog,
  spreadCycle,
  HEALTH_FROM_WEEK,
  MAX_CYCLE_PROJECTS,
} from "@/lib/planning";

type Focus = { body: string; starts_on: string } | null;
type Grid = { hours: number[]; reserve: number[]; routineMinutes: number[]; fixedMinutes: number[]; savedWeeks: boolean[] };

const card = "flex flex-col gap-3 rounded-2xl border border-line bg-surface p-[18px]";
const button = "min-h-11 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-fixed px-[18px] text-[15px] font-bold text-fixed-ink disabled:opacity-50";
const textLink = "min-h-9 text-[13px] font-semibold text-link hover:text-link-hover disabled:opacity-50";
const input = "h-11 rounded-lg border border-line-strong bg-surface px-3 text-[15px] text-ink";

const dayMonth = (d: string) => format(parseISO(d), "d MMM");
const hoursText = (mins: number) => (mins > 0 ? formatMinutes(mins) : "–");

/** Run a server action, show its error, and refresh. */
function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const run = (fn: () => Promise<CycleResult>, after?: (r: CycleResult) => void) => {
    setMessage("");
    start(async () => {
      const r = await fn();
      if (!r.ok) setMessage(r.error);
      after?.(r);
      router.refresh();
    });
  };
  return { pending, message, run };
}

function Alert({ message }: { message: string }) {
  return message ? (
    <p role="alert" className="rounded-xl bg-chip px-4 py-3 text-sm font-semibold">
      {message}
    </p>
  ) : null;
}

// ---------------------------------------------------------------------------
// No cycle yet
// ---------------------------------------------------------------------------

export function NewCycle({ name, start, focus }: { name: string; start: string; focus: Focus }) {
  return (
    <div className="flex max-w-3xl flex-col gap-[22px] px-4 pt-7 pb-24 sm:px-[clamp(16px,3vw,36px)] md:pb-10">
      <header className="flex flex-col gap-1">
        <span className="text-sm text-muted">8 weeks of Work · Home and Personal are planned week to week</span>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Plan a work cycle</h1>
        <p className="text-sm text-ink-soft">
          One goal, your hours week by week, and up to three mini-projects. Every week fills to about 70%, so the slack sits inside each week.
        </p>
      </header>
      <section className={card}>
        <h2 className="text-lg font-bold">1 · The goal</h2>
        <GoalForm defaults={{ name, start_date: start, goal_sentence: "", income_goal: "" }} />
      </section>
      <FocusLineCard focus={focus} />
    </div>
  );
}

function GoalForm({
  cycleId,
  isDraft = true,
  defaults,
  onDone,
}: {
  cycleId?: string;
  isDraft?: boolean;
  defaults: { name: string; start_date: string; goal_sentence: string; income_goal: string };
  onDone?: () => void;
}) {
  const { pending, message, run } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(() => (cycleId ? updateCycle(cycleId, data) : createCycle(data)), (r) => r.ok && onDone?.());
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold">
        The goal, in one sentence
        <textarea
          name="goal_sentence"
          defaultValue={defaults.goal_sentence}
          rows={2}
          maxLength={400}
          placeholder="To book 10 mini-sessions in February by launching a mini-session page and a spring email campaign."
          className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-[15px] font-normal"
        />
        <span className="text-xs font-normal text-muted">Shown at the top of every week.</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Name
          <input name="name" required defaultValue={defaults.name} className={input} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Starts (a Monday)
          <input name="start_date" type="date" required={isDraft} disabled={!isDraft} defaultValue={defaults.start_date} className={input} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Income goal (optional)
          <input name="income_goal" inputMode="decimal" defaultValue={defaults.income_goal} placeholder="£" className={input} />
        </label>
      </div>
      <Alert message={message} />
      <div className="flex gap-2.5">
        <button type="submit" disabled={pending} className={primary}>
          {cycleId ? "Save" : "Next: your hours"}
        </button>
        {onDone ? (
          <button type="button" onClick={onDone} className={button}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function FocusLineCard({ focus }: { focus: Focus }) {
  const [editing, setEditing] = useState(false);
  const { pending, message, run } = useAction();
  return (
    <section className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">Personal focus</h2>
        <span className="text-[13px] text-muted">A short line, shown under the work goal in Week</span>
      </div>
      {editing ? (
        <form
          className="flex flex-col gap-2.5 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("body") ?? "");
            run(() => saveFocusLine(text), (r) => r.ok && setEditing(false));
          }}
        >
          <input name="body" autoFocus maxLength={200} defaultValue={focus?.body ?? ""} placeholder="Early nights, a walk every day" className={`${input} flex-1`} />
          <button type="submit" disabled={pending} className={primary}>
            Save from today
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15px]">
            {focus ? (
              <>
                {focus.body} <span className="text-[13px] text-muted">· since {dayMonth(focus.starts_on)}</span>
              </>
            ) : (
              <span className="text-muted">No focus line yet.</span>
            )}
          </span>
          <button type="button" onClick={() => setEditing(true)} className={textLink}>
            {focus ? "Change" : "Add one"}
          </button>
        </div>
      )}
      <Alert message={message} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// A cycle being planned (draft) or running (active)
// ---------------------------------------------------------------------------

export function CycleView({
  cycle,
  today,
  currentWeek,
  weekStarts,
  grid,
  fillTarget,
  projects,
  tasks,
  backlog,
  kept,
  focus,
}: {
  cycle: CycleRow;
  today: string;
  currentWeek: number;
  weekStarts: string[];
  grid: Grid;
  fillTarget: number;
  projects: ProjectRow[];
  tasks: Task[];
  backlog: Task[];
  kept: string[];
  focus: Focus;
}) {
  const isDraft = cycle.status === "draft";
  const n = weekStarts.length;
  const ended = !isDraft && currentWeek > n;
  const fromWeek = isDraft ? 1 : Math.min(n, Math.max(1, currentWeek));
  const { pending, message, run } = useAction();

  // Hours grid, editable in place; the room below updates as you type.
  const [hoursText, setHoursText] = useState(() => grid.hours.map((h) => formatHours(h).replace("–", "0")));
  const [reserveText, setReserveText] = useState(() => grid.reserve.map((h, i) => formatHours(Math.min(h, grid.hours[i])).replace("–", "0")));
  const hours = hoursText.map((t) => parseHours(t) ?? 0);
  const reserve = reserveText.map((t, i) => Math.min(parseHours(t) ?? 0, hours[i]));
  const hoursChanged = hours.some((h, i) => h !== grid.hours[i]) || reserve.some((r, i) => r !== Math.min(grid.reserve[i], grid.hours[i]));
  const capacity = cycleCapacity({ weekStarts, hours, reserve, routineMinutes: grid.routineMinutes, fixedMinutes: grid.fixedMinutes, fillTarget });
  const room = capacity.map((c) => c.roomMinutes);

  // The spread: suggested for a draft (or when re-spreading), saved weeks for a running cycle.
  const [respread, setRespread] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [adjusting, setAdjusting] = useState(false);
  const cycleProjects = projects.map((p) => ({ id: p.id, slot: p.cycle_slot, deadline: p.deadline }));
  const spread = spreadCycle({ weekStarts, room, projects: cycleProjects, tasks, fromWeek });
  const proposing = isDraft || respread;
  const weekOf: Record<string, number> = {};
  for (const t of tasks) {
    const w = proposing ? spread.weekOf[t.id] : t.cycle_week;
    if (w) weekOf[t.id] = w;
  }
  Object.assign(weekOf, overrides);
  const unsaved = proposing || Object.keys(overrides).length > 0;

  const openTasks = tasks.filter((t) => t.status !== "done" && t.status !== "blocked");
  const projectMinutes = tasks.filter((t) => t.status !== "blocked").reduce((s, t) => s + planMinutes(t), 0);
  const roomTotal = room.slice(fromWeek - 1).reduce((s, r) => s + r, 0) + (isDraft ? 0 : tasks.filter((t) => t.status === "done").reduce((s, t) => s + planMinutes(t), 0));

  const health =
    !isDraft && currentWeek >= HEALTH_FROM_WEEK && currentWeek <= n
      ? cycleHealth({ currentWeek, weekStarts, room, projects: cycleProjects, tasks })
      : [];

  const steps = [
    { label: "Goal", done: !!cycle.goal_sentence },
    { label: "Hours", done: grid.savedWeeks.every(Boolean) },
    { label: "Mini-projects", done: projects.length > 0 && openTasks.length > 0 },
    { label: "Spread", done: false },
  ];

  return (
    <div className="flex flex-col gap-[22px] px-4 pt-7 pb-24 sm:px-[clamp(16px,3vw,36px)] md:pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm text-muted">
            {cycle.name} · {format(parseISO(cycle.start_date), "d MMMM")} – {format(parseISO(cycleEndDate(cycle.start_date, n)), "d MMMM yyyy")} · {n} weeks · Home and Personal
            are planned week to week
          </span>
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">
            {isDraft ? "Plan the cycle" : ended ? "The cycle has finished" : currentWeek < 1 ? "Starts soon" : `Week ${currentWeek} of ${n}`}
          </h1>
        </div>
        {isDraft ? (
          <ol aria-label="Steps" className="flex flex-wrap gap-1.5 text-[13px] font-semibold">
            {steps.map((s, i) => (
              <li key={s.label} className={`rounded-full px-3 py-1.5 ${s.done ? "bg-track text-ink-soft" : "border border-line bg-surface text-ink-soft"}`}>
                {i + 1} {s.label}
                {s.done ? " ✓" : ""}
              </li>
            ))}
          </ol>
        ) : null}
      </header>

      <GoalCard cycle={cycle} isDraft={isDraft} />
      <FocusLineCard focus={focus} />

      {ended ? (
        <section className={card}>
          <h2 className="text-lg font-bold">Close this cycle</h2>
          <p className="text-sm text-ink-soft">
            Open tasks keep their project and stay in the backlog. Do your cycle review in Notion, then plan the next one here.
          </p>
          <button type="button" disabled={pending} onClick={() => run(() => finishCycle(cycle.id))} className={`${primary} self-start`}>
            Finish the cycle
          </button>
        </section>
      ) : null}

      {health.length > 0 ? (
        <HealthSection
          cycleId={cycle.id}
          currentWeek={currentWeek}
          weeks={n}
          health={health}
          projects={projects}
          tasks={tasks}
          kept={kept}
        />
      ) : null}

      {/* Hours ---------------------------------------------------------------- */}
      <section className={card} aria-labelledby="hours-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="hours-heading" className="text-lg font-bold">
            Your work hours, week by week
          </h2>
          <span className="text-[13px] text-muted">
            Each week fills to {Math.round(fillTarget * 100)}%. Routines, fixed time and client work come first.
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            run(() => saveCycleHours(weekStarts, data));
          }}
        >
          <div className="overflow-x-auto">
            <div className="grid min-w-[940px] items-center gap-1.5" style={{ gridTemplateColumns: `190px repeat(${n}, minmax(70px, 1fr)) 76px` }}>
              <span />
              {weekStarts.map((ws, i) => (
                <span key={ws} className={`flex flex-col text-[13px] ${i + 1 === currentWeek && !isDraft ? "font-bold" : ""}`}>
                  <span className="font-bold">Week {i + 1}</span>
                  <span className="text-muted">{dayMonth(ws)}</span>
                </span>
              ))}
              <span className="text-right text-[13px] font-bold">Total</span>

              <RowLabel label="Work hours" sub="From your usual week · edit any" />
              {weekStarts.map((ws, i) => (
                <input
                  key={ws}
                  name={`hours.${ws}`}
                  aria-label={`Work hours, week ${i + 1}`}
                  value={hoursText[i]}
                  onChange={(e) => setHoursText(hoursText.map((v, j) => (j === i ? e.target.value : v)))}
                  className={`h-[38px] w-full rounded-lg border text-center text-sm font-semibold tabular-nums ${
                    hours[i] !== grid.hours[i] || !grid.savedWeeks[i] ? "border-line-strong bg-deadline-tint" : "border-line-strong bg-surface"
                  }`}
                />
              ))}
              <Total mins={hours.reduce((s, h) => s + h * 60, 0)} />

              <RowLabel label="Routines" sub="Work routines, typical week" rule />
              {capacity.map((c) => (
                <Cell key={c.week} mins={c.routineMinutes} tone="plain" />
              ))}
              <Total mins={capacity.reduce((s, c) => s + c.routineMinutes, 0)} />

              {grid.fixedMinutes.some((m) => m > 0) ? (
                <>
                  <RowLabel label="Fixed" sub="Booked shoots and calls" />
                  {capacity.map((c) => (
                    <Cell key={c.week} mins={c.fixedMinutes} tone="fixed" />
                  ))}
                  <Total mins={capacity.reduce((s, c) => s + c.fixedMinutes, 0)} />
                </>
              ) : null}

              <RowLabel label="Client work" sub="Reserve · editable" />
              {weekStarts.map((ws, i) => (
                <input
                  key={ws}
                  name={`reserve.${ws}`}
                  aria-label={`Client work reserve, week ${i + 1}`}
                  value={reserveText[i]}
                  onChange={(e) => setReserveText(reserveText.map((v, j) => (j === i ? e.target.value : v)))}
                  className="h-[38px] w-full rounded-lg border border-line-strong bg-surface text-center text-sm font-semibold tabular-nums"
                />
              ))}
              <Total mins={reserve.reduce((s, h) => s + h * 60, 0)} />

              <RowLabel label="Room for projects" sub={`${Math.round(fillTarget * 100)}% minus the above`} work />
              {capacity.map((c) => (
                <Cell key={c.week} mins={c.roomMinutes} tone="room" />
              ))}
              <Total mins={room.reduce((s, r) => s + r, 0)} work />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-[13px] text-ink-soft">
              Client work is a reserve for galleries, shoots and enquiries; client tasks draw it down. A holiday? Set that week to 0.
            </p>
            <button type="submit" disabled={pending || (!hoursChanged && grid.savedWeeks.every(Boolean))} className={button}>
              {grid.savedWeeks.every(Boolean) ? "Save hours" : "Save these hours"}
            </button>
          </div>
        </form>
      </section>

      {/* Mini-projects ---------------------------------------------------------- */}
      <ProjectsSection
        cycleId={cycle.id}
        projects={projects}
        tasks={tasks}
        backlog={backlog}
        projectMinutes={projectMinutes}
        roomMinutes={roomTotal}
      />

      {/* Spread ------------------------------------------------------------- */}
      <section className={card} aria-labelledby="spread-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="spread-heading" className="text-lg font-bold">
            Spread across the weeks
          </h2>
          <span className="text-[13px] text-muted">
            {proposing ? "Suggested · deadlines placed first" : "Your plan"} · Plan the week picks these up each week
          </span>
        </div>
        {projects.length === 0 ? (
          <p className="text-sm text-muted">Add a mini-project with some tasks, and they&apos;ll be spread here.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid min-w-[760px] items-center gap-1.5" style={{ gridTemplateColumns: `190px repeat(${n}, minmax(56px, 1fr))` }}>
              <span />
              {weekStarts.map((ws, i) => (
                <span key={ws} className="text-center text-xs font-bold text-ink-soft">
                  W{i + 1}
                </span>
              ))}
              <span className="text-sm font-semibold text-ink-soft">Routines</span>
              {capacity.map((c) => (
                <Cell key={c.week} mins={c.routineMinutes} tone="plain" />
              ))}
              <span className="text-sm font-semibold text-ink-soft">Client work</span>
              {capacity.map((c) => (
                <Cell key={c.week} mins={c.reserveMinutes} tone="plain" />
              ))}
              {projects.map((p) => (
                <ProjectSpreadRow key={p.id} project={p} mins={projectWeekMinutes(tasks, p.id, n, weekOf)} />
              ))}
              <span className="text-[13px] font-bold text-muted">Planned of hours</span>
              {capacity.map((c, i) => {
                const planned = c.routineMinutes + c.fixedMinutes + c.reserveMinutes + projects.reduce((s, p) => s + projectWeekMinutes(tasks, p.id, n, weekOf)[i], 0);
                const over = planned > c.targetMinutes && c.hoursMinutes > 0;
                return (
                  <span key={c.week} className={`rounded-md py-1 text-center text-xs font-bold tabular-nums ${over ? "hatch-over" : ""}`}>
                    {hoursText2(planned)} / {hoursText2(c.hoursMinutes)}
                  </span>
                );
              })}
            </div>
          </div>
        )}
        {spread.overWeeks.length > 0 && proposing ? (
          <p className="text-[13px] text-ink-soft">
            Week {spread.overWeeks.join(", ")} goes past its room. Trim a mini-project, add hours, or adjust by hand.
          </p>
        ) : null}

        {adjusting ? (
          <div className="flex flex-col">
            {projects.map((p) => (
              <div key={p.id} className="flex flex-col">
                <span className="pt-3 pb-1 text-xs font-bold tracking-[0.06em] text-work-ink uppercase">{p.title}</span>
                {openTasks
                  .filter((t) => t.project_id === p.id)
                  .map((t) => (
                    <label key={t.id} className="flex min-h-11 items-center gap-3 border-t border-chip text-sm">
                      <span className="min-w-0 flex-1">{t.title}</span>
                      <span className="text-ink-soft tabular-nums">{formatEstimate(planMinutes(t))}</span>
                      <select
                        aria-label={`Week for ${t.title}`}
                        value={weekOf[t.id] ?? ""}
                        onChange={(e) => setOverrides({ ...overrides, [t.id]: Number(e.target.value) })}
                        className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm"
                      >
                        <option value="" disabled>
                          Pick a week
                        </option>
                        {weekStarts.map((ws, i) =>
                          i + 1 >= fromWeek ? (
                            <option key={ws} value={i + 1}>
                              Week {i + 1} · {dayMonth(ws)}
                            </option>
                          ) : null,
                        )}
                      </select>
                    </label>
                  ))}
              </div>
            ))}
          </div>
        ) : null}

        <Alert message={message} />
        <div className="flex flex-wrap justify-end gap-2.5 pt-1.5">
          {isDraft ? (
            <button type="button" disabled={pending} onClick={() => run(() => discardDraft(cycle.id))} className={`${textLink} mr-auto`}>
              Discard this draft
            </button>
          ) : !ended ? (
            <button type="button" disabled={pending} onClick={() => run(() => finishCycle(cycle.id))} className={`${textLink} mr-auto`}>
              Finish the cycle early
            </button>
          ) : null}
          {projects.length > 0 ? (
            <button type="button" onClick={() => setAdjusting(!adjusting)} className={button}>
              {adjusting ? "Done adjusting" : "Adjust by hand"}
            </button>
          ) : null}
          {!isDraft && !respread && !ended && openTasks.length > 0 ? (
            <button type="button" onClick={() => { setRespread(true); setOverrides({}); }} className={button}>
              Re-spread from week {fromWeek}
            </button>
          ) : null}
          {isDraft ? (
            <button
              type="button"
              disabled={pending || openTasks.length === 0}
              onClick={() => run(() => saveSpread(cycle.id, weekOf, true))}
              className={primary}
            >
              Start the cycle
            </button>
          ) : unsaved ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(
                  () => saveSpread(cycle.id, weekOf, false),
                  (r) => {
                    if (r.ok) {
                      setRespread(false);
                      setOverrides({});
                    }
                  },
                )
              }
              className={primary}
            >
              Save the spread
            </button>
          ) : null}
        </div>
        {isDraft && cycle.start_date <= today ? (
          <p className="text-right text-[13px] text-muted">This cycle&apos;s start date has passed; the spread still begins at week 1. Change the start date above if you like.</p>
        ) : null}
      </section>
    </div>
  );
}

function hoursText2(mins: number) {
  return mins > 0 ? formatMinutes(mins) : "0h";
}

function RowLabel({ label, sub, rule, work }: { label: string; sub: string; rule?: boolean; work?: boolean }) {
  return (
    <span className={`flex flex-col gap-px ${rule ? "border-t border-chip pt-1.5" : ""}`}>
      <span className={`text-sm font-bold ${work ? "text-work-ink" : "text-ink-soft"}`}>{label}</span>
      <span className="text-xs text-muted">{sub}</span>
    </span>
  );
}

function Cell({ mins, tone }: { mins: number; tone: "plain" | "room" | "fixed" | "project" }) {
  const cls = {
    plain: "bg-chip text-ink-soft",
    room: "bg-work-tint text-work-ink",
    fixed: "bg-fixed text-fixed-ink",
    project: "bg-work-tint text-work-ink",
  }[tone];
  return (
    <span className={`flex h-[34px] items-center justify-center rounded-lg text-[13px] font-bold tabular-nums ${mins > 0 ? cls : "bg-ground text-muted"}`}>
      {mins > 0 ? formatMinutes(mins) : tone === "project" ? "" : "0h"}
    </span>
  );
}

function Total({ mins, work }: { mins: number; work?: boolean }) {
  return <span className={`text-right text-sm font-bold tabular-nums ${work ? "text-work-ink" : ""}`}>{hoursText(mins)}</span>;
}

function ProjectSpreadRow({ project, mins }: { project: ProjectRow; mins: number[] }) {
  return (
    <>
      <span className="truncate text-sm font-semibold">
        {project.cycle_slot ?? "·"} · {project.title}
      </span>
      {mins.map((m, i) => (
        <Cell key={i} mins={m} tone="project" />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Goal
// ---------------------------------------------------------------------------

function GoalCard({ cycle, isDraft }: { cycle: CycleRow; isDraft: boolean }) {
  const [editing, setEditing] = useState(!cycle.goal_sentence);
  if (editing) {
    return (
      <section className={card}>
        <h2 className="text-lg font-bold">The goal</h2>
        <GoalForm
          cycleId={cycle.id}
          isDraft={isDraft}
          defaults={{
            name: cycle.name,
            start_date: cycle.start_date,
            goal_sentence: cycle.goal_sentence ?? "",
            income_goal: cycle.income_goal !== null ? String(cycle.income_goal) : "",
          }}
          onDone={cycle.goal_sentence ? () => setEditing(false) : undefined}
        />
      </section>
    );
  }
  return (
    <section aria-label="Cycle goal" className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-fixed px-[22px] py-5 text-fixed-ink">
      <span className="flex flex-[1_1_480px] flex-col gap-1.5">
        <span className="text-xs font-bold tracking-[0.08em] uppercase opacity-75">This cycle&apos;s goal · shown at the top of every week</span>
        <span className="text-[21px] leading-snug font-semibold">{cycle.goal_sentence}</span>
      </span>
      <span className="flex min-w-[160px] flex-col gap-1.5">
        {cycle.income_goal !== null ? (
          <>
            <span className="text-xs font-bold tracking-[0.08em] uppercase opacity-75">Income goal</span>
            <span className="text-lg font-semibold">£{Number(cycle.income_goal).toLocaleString("en-GB")}</span>
          </>
        ) : null}
        <button type="button" onClick={() => setEditing(true)} className="min-h-9 self-start text-[13px] font-semibold underline underline-offset-2">
          Edit the goal
        </button>
      </span>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Mini-projects and the brain dump
// ---------------------------------------------------------------------------

function ProjectsSection({
  cycleId,
  projects,
  tasks,
  backlog,
  projectMinutes,
  roomMinutes,
}: {
  cycleId: string;
  projects: ProjectRow[];
  tasks: Task[];
  backlog: Task[];
  projectMinutes: number;
  roomMinutes: number;
}) {
  const [adding, setAdding] = useState(projects.length === 0);
  const [choosingDrop, setChoosingDrop] = useState(false);
  const { pending, message, run } = useAction();
  const full = projects.length >= MAX_CYCLE_PROJECTS;
  const f = fill(roomMinutes, projectMinutes, 1);
  const sorted = sortBacklog(backlog);

  return (
    <section className={card} aria-labelledby="projects-heading">
      <div className="flex flex-col gap-0.5">
        <h2 id="projects-heading" className="text-lg font-bold">
          Three mini-projects
        </h2>
        <span className="text-[13px] text-muted">Each one moves the goal forward. Break it into tasks; its size is the total.</span>
      </div>

      <div className="flex flex-col gap-1.5">
        <CapacityBar fill={f} colour="var(--work)" height={12} label={`${formatMinutes(projectMinutes)} of ${formatMinutes(roomMinutes)} room`} />
        <span className="flex flex-wrap justify-between gap-2 text-[13px] text-muted">
          <span>
            <strong className="text-ink">{formatMinutes(projectMinutes)}</strong> across {projects.length === 1 ? "one mini-project" : `${projects.length} mini-projects`}
          </span>
          <span>
            Room for {formatMinutes(roomMinutes)} ·{" "}
            {f.overMinutes > 0 ? `${formatMinutes(f.overMinutes)} more than the room` : `${formatMinutes(f.freeMinutes)} spare`}
          </span>
        </span>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(290px,1fr))] gap-3">
        {projects.map((p) => (
          <ProjectCard key={p.id} cycleId={cycleId} project={p} tasks={tasks.filter((t) => t.project_id === p.id)} backlog={sorted} />
        ))}
        {adding && !full ? (
          <div className="flex flex-col gap-2.5 rounded-[14px] border border-dashed border-work-line p-3.5">
            <span className="text-xs font-bold tracking-[0.06em] text-work-ink uppercase">New mini-project</span>
            <ProjectForm cycleId={cycleId} onDone={() => setAdding(false)} canCancel={projects.length > 0} />
          </div>
        ) : null}
      </div>

      {choosingDrop ? (
        <div className="flex flex-col gap-2 rounded-xl border-[1.5px] border-dashed border-blocked-line p-3.5">
          <span className="text-sm font-semibold">Which one goes back to the backlog? Its tasks stay in the backlog for later.</span>
          <div className="flex flex-wrap gap-2">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    () => dropProject(p.id),
                    (r) => {
                      if (r.ok) {
                        setChoosingDrop(false);
                        setAdding(true);
                      }
                    },
                  )
                }
                className={button}
              >
                {p.title}
              </button>
            ))}
            <button type="button" onClick={() => setChoosingDrop(false)} className={textLink}>
              Keep all three
            </button>
          </div>
        </div>
      ) : !adding ? (
        <button type="button" onClick={() => (full ? setChoosingDrop(true) : setAdding(true))} className={`${textLink} self-start`}>
          + Add a mini-project
        </button>
      ) : null}
      <span className="flex items-center gap-2 text-[13px] text-muted">
        Adding a fourth asks which one to drop. Ideas you don&apos;t pick stay in the backlog, sorted by impact.
      </span>
      <Alert message={message} />

      <BrainDump count={backlog.length} />
    </section>
  );
}

function ProjectForm({ cycleId, project, onDone, canCancel = true }: { cycleId: string; project?: ProjectRow; onDone: () => void; canCancel?: boolean }) {
  const { pending, message, run } = useAction();
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(() => saveProject(cycleId, project?.id ?? null, data), (r) => r.ok && onDone());
      }}
    >
      <input name="title" required autoFocus defaultValue={project?.title} placeholder="Mini-session landing page" aria-label="Mini-project name" className={input} />
      <input name="done_when" defaultValue={project?.done_when ?? ""} placeholder="Done when… (optional)" aria-label="Done when" className={input} />
      <label className="flex items-center gap-2 text-sm font-semibold">
        Deadline (optional)
        <input name="deadline" type="date" defaultValue={project?.deadline ?? ""} className={`${input} flex-1`} />
      </label>
      <Alert message={message} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={button}>
          {project ? "Save" : "Add"}
        </button>
        {canCancel ? (
          <button type="button" onClick={onDone} className={textLink}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function ProjectCard({ cycleId, project, tasks, backlog }: { cycleId: string; project: ProjectRow; tasks: Task[]; backlog: Task[] }) {
  const [editing, setEditing] = useState(false);
  const [addingTasks, setAddingTasks] = useState(tasks.length === 0);
  const [lines, setLines] = useState("");
  const { pending, message, run } = useAction();
  const visible = tasks.filter((t) => t.status !== "blocked");
  const total = visible.reduce((s, t) => s + planMinutes(t), 0);

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-work-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-[0.06em] text-work-ink uppercase">Mini-project {project.cycle_slot}</span>
        {project.deadline ? <DueChip date={project.deadline} /> : null}
      </div>
      {editing ? (
        <ProjectForm cycleId={cycleId} project={project} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex flex-col gap-0.5">
          <span className="text-[17px] leading-tight font-bold">{project.title}</span>
          {project.done_when ? <span className="text-[13px] text-muted">Done when {project.done_when.replace(/^done when\s*/i, "")}</span> : null}
          <span className="flex gap-3">
            <button type="button" onClick={() => setEditing(true)} className={textLink}>
              Edit
            </button>
          </span>
        </div>
      )}
      <ul className="flex flex-col">
        {visible.map((t) => (
          <li key={t.id} className="flex min-h-[38px] items-center gap-2.5 border-t border-chip text-sm">
            <span className={`min-w-0 flex-1 ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
            {t.cycle_week ? <span className="text-xs text-muted">W{t.cycle_week}</span> : null}
            <span className="font-semibold text-ink-soft tabular-nums">{formatEstimate(planMinutes(t))}</span>
            {t.status !== "done" ? (
              <button
                type="button"
                aria-label={`Take ${t.title} out of this mini-project`}
                disabled={pending}
                onClick={() => run(() => removeTaskFromProject(t.id))}
                className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-chip hover:text-ink"
              >
                ×
              </button>
            ) : (
              <span className="size-8" />
            )}
          </li>
        ))}
      </ul>
      {addingTasks ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addProjectTasks(cycleId, project.id, lines), (r) => {
              if (r.ok) {
                setLines("");
                setAddingTasks(false);
              }
            });
          }}
        >
          <textarea
            value={lines}
            onChange={(e) => setLines(e.target.value)}
            rows={4}
            aria-label={`Tasks for ${project.title}, one per line`}
            placeholder={"One task per line, with a time:\nWrite page copy 1h 30m\nBuild the page 2h"}
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !lines.trim()} className={button}>
              Add tasks
            </button>
            <button type="button" onClick={() => setAddingTasks(false)} className={textLink}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4">
          <button type="button" onClick={() => setAddingTasks(true)} className={textLink}>
            + Add tasks
          </button>
          {backlog.length > 0 ? (
            <select
              aria-label="Add a task from the backlog"
              value=""
              disabled={pending}
              onChange={(e) => e.target.value && run(() => addTaskToProject(cycleId, project.id, e.target.value))}
              className="h-9 max-w-[200px] rounded-lg border border-line bg-surface px-2 text-[13px] font-semibold text-link"
            >
              <option value="">+ From the backlog</option>
              {backlog.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.estimate_minutes ? ` · ${formatEstimate(t.estimate_minutes)}` : ""}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      )}
      <Alert message={message} />
      <span className="flex justify-between border-t-[1.5px] border-line pt-2 text-sm font-bold">
        <span>Total</span>
        <span className="tabular-nums">{formatMinutes(total)}</span>
      </span>
    </div>
  );
}

function BrainDump({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { pending, message, run } = useAction();
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[15px] font-bold">Brain dump</span>
        <span className="text-[13px] text-muted">
          {count} Work idea{count === 1 ? "" : "s"} in the backlog ·{" "}
          <Link href="/backlog" className="font-semibold text-link">
            see them
          </Link>
        </span>
      </div>
      {open ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => brainDump(text), (r) => {
              if (r.ok) {
                setText("");
                setOpen(false);
              }
            });
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            autoFocus
            aria-label="Work ideas, one per line"
            placeholder={"Everything on your mind for Work, one per line.\nRefresh the pricing page 2h\nAsk past clients for reviews"}
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !text.trim()} className={button}>
              Put them in the backlog
            </button>
            <button type="button" onClick={() => setOpen(false)} className={textLink}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={`${textLink} self-start`}>
          Empty your head into the backlog, then pick from it above
        </button>
      )}
      <Alert message={message} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// On-track check (from week 3)
// ---------------------------------------------------------------------------

function HealthSection({
  cycleId,
  currentWeek,
  weeks,
  health,
  projects,
  tasks,
  kept,
}: {
  cycleId: string;
  currentWeek: number;
  weeks: number;
  health: ReturnType<typeof cycleHealth<Task>>;
  projects: ProjectRow[];
  tasks: Task[];
  kept: string[];
}) {
  const { pending, message, run } = useAction();
  const [trimming, setTrimming] = useState<string | null>(null);
  const byId = new Map(projects.map((p) => [p.id, p]));

  return (
    <section className={card} aria-labelledby="health-heading">
      <h2 id="health-heading" className="text-lg font-bold">
        On-track check
      </h2>
      {health.map((h) => {
        const p = byId.get(h.projectId);
        if (!p) return null;
        const counts = `${h.done} of ${h.total} task${h.total === 1 ? "" : "s"} done`;
        if (h.onTrack || kept.includes(h.projectId)) {
          return (
            <p key={h.projectId} className="text-sm text-ink-soft">
              <strong className="text-ink">{p.title}</strong>: {counts}. {h.onTrack ? "On track." : "Kept as is this week."}
            </p>
          );
        }
        const slot = h.needsSlot;
        const moves = [
          ...(slot && slot.cycle_week !== currentWeek ? [{ id: slot.id, week: currentWeek }] : []),
          ...(h.makeRoom ? [{ id: h.makeRoom.id, week: Math.min(weeks, currentWeek + 1) }] : []),
        ];
        const open = tasks.filter((t) => t.project_id === p.id && t.status !== "done" && t.status !== "blocked");
        return (
          <div key={h.projectId} className="flex flex-col gap-2 rounded-xl border-[1.5px] border-dashed border-blocked-line p-3.5">
            <span className="text-sm leading-relaxed">
              <strong>{p.title}</strong>: {counts}
              {p.deadline ? `, due ${format(parseISO(p.deadline), "EEE d MMM")}` : ""}.{" "}
              {slot ? (
                <>
                  &ldquo;{slot.title}&rdquo; ({formatEstimate(planMinutes(slot))}) still needs a slot this week.{" "}
                  {h.makeRoom ? <>Move &ldquo;{h.makeRoom.title}&rdquo; to next week to make room?</> : moves.length > 0 ? "Put it in this week?" : ""}
                </>
              ) : (
                `${formatMinutes(h.remainingMinutes)} left and ${formatMinutes(h.roomLeftMinutes)} of room before ${p.deadline ? "the deadline" : "the end"}.`
              )}
            </span>
            <span className="flex flex-wrap gap-2">
              {moves.length > 0 ? (
                <button type="button" disabled={pending} onClick={() => run(() => moveCycleTasks(cycleId, moves))} className={button}>
                  Move it
                </button>
              ) : null}
              <button type="button" onClick={() => setTrimming(trimming === p.id ? null : p.id)} className={button}>
                Trim the project
              </button>
              <button type="button" disabled={pending} onClick={() => run(() => keepAsIs(p.id))} className={textLink}>
                Keep as is
              </button>
            </span>
            {trimming === p.id ? (
              <ul className="flex flex-col">
                <li className="pb-1 text-[13px] text-muted">Take a task out: it goes back to the backlog, out of this cycle.</li>
                {open.map((t) => (
                  <li key={t.id} className="flex min-h-10 items-center gap-2.5 border-t border-chip text-sm">
                    <span className="min-w-0 flex-1">{t.title}</span>
                    <span className="text-ink-soft tabular-nums">{formatEstimate(planMinutes(t))}</span>
                    <button type="button" disabled={pending} onClick={() => run(() => removeTaskFromProject(t.id))} className={textLink}>
                      Take out
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
      <Alert message={message} />
    </section>
  );
}
