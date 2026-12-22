"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { moveTask, saveWeekHours } from "@/app/actions/plan";
import { applyMoves } from "@/app/actions/review";
import { MovePreviewPanel } from "@/components/plan/move-preview";
import { CapacityBar } from "@/components/capacity-bar";
import { areaStyle } from "@/components/tasks/area-style";
import { AreaDot } from "@/components/tasks/chips";
import { TaskSheet } from "@/components/tasks/task-sheet";
import type { ProjectOption, Task } from "@/components/tasks/types";
import {
  addDaysISO,
  checkBackLabel,
  deadlineLabel,
  fill,
  formatEstimate,
  formatHours,
  formatMinutes,
  isoToLondon,
  nextWeekStart,
  previewMove,
  sortBacklog,
  sumMinutes,
  weekDaysISO,
  weekHours,
  weekStartISO,
  type UsualWeek,
} from "@/lib/planning";

export type WeekArea = { id: string; name: string; colour: string; usualWeek: UsualWeek; savedHours: number | null; dayOverrides: Record<string, number> };

const BACKLOG = "backlog";

export function WeekView({
  weekStart,
  today,
  fillTarget,
  areas,
  tasks,
  backlog,
  blocked,
  projects,
  goal = null,
  focus = null,
}: {
  goal?: { name: string; sentence: string | null; week: number; weeks: number } | null;
  focus?: { body: string } | null;
  weekStart: string;
  today: string;
  fillTarget: number;
  areas: WeekArea[];
  tasks: Task[];
  backlog: Task[];
  blocked: Task[];
  projects: ProjectOption[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Task | null>(null);
  const [showHours, setShowHours] = useState(false);
  const [all, applyMove] = useOptimistic([...tasks, ...backlog], (state, move: { id: string; date: string | null }) =>
    state.map((t) =>
      t.id === move.id
        ? { ...t, planned_date: move.date, status: move.date ? ("planned" as const) : ("backlog" as const), sort_order: Date.now() }
        : t,
    ),
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const days = weekDaysISO(weekStart);
  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const planned = all.filter((t) => t.planned_date && t.planned_date >= days[0] && t.planned_date <= days[6]);
  const tray = sortBacklog(all.filter((t) => t.status === "backlog"));
  const isThisWeek = weekStart === weekStartISO(today);

  function move(id: string, date: string | null) {
    const task = all.find((t) => t.id === id);
    if (!task || (task.planned_date ?? null) === date) return;
    setMessage("");
    startTransition(async () => {
      applyMove({ id, date });
      const result = await moveTask(id, date);
      if (!result.ok) setMessage(result.error);
      router.refresh();
    });
  }

  /** A drop onto a full day waits here for the user to confirm what happens. */
  const [asking, setAsking] = useState<{ id: string; date: string; bumpId: string | null } | null>(null);

  function areaDays(areaId: string) {
    const a = areaById.get(areaId)!;
    return { id: a.id, usualWeek: a.usualWeek, weekHours: weekHours(a.usualWeek, a.savedHours).hours, dayOverrides: a.dayOverrides };
  }

  function previewFor(id: string, date: string, bumpId: string | null) {
    const task = all.find((t) => t.id === id);
    if (!task || !areaById.has(task.area_id)) return null;
    return previewMove({
      task,
      target: { kind: "day", date },
      tasks: all,
      area: areaDays(task.area_id),
      // A bumped task goes later this week, or next week.
      horizon: days.filter((d) => d > date && d >= today),
      bumpId,
    });
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over) return;
    const target = String(e.over.id);
    const id = String(e.active.id);
    const task = all.find((t) => t.id === id);
    if (target === BACKLOG) {
      if (task?.routine_id) return setMessage("Routines don't go in the backlog. Pause the routine on the Routines page instead.");
      return move(id, null);
    }
    if (!task || task.planned_date === target) return;
    const p = previewFor(id, target, null);
    if (p && !p.fits) setAsking({ id, date: target, bumpId: null });
    else move(id, target);
  }

  function confirmBump() {
    if (!asking) return;
    const p = previewFor(asking.id, asking.date, asking.bumpId);
    if (!p) return;
    const moves = [{ id: asking.id, to: asking.date }, ...p.chain.map((c) => ({ id: c.task.id, to: c.to === "next-week" ? nextWeekStart(c.from) : c.to }))];
    setAsking(null);
    setMessage("");
    startTransition(async () => {
      moves.forEach((m) => applyMove({ id: m.id, date: m.to }));
      const result = await applyMoves(moves);
      if (!result.ok) setMessage(result.error);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-[18px] px-4 pt-7 pb-24 sm:px-[clamp(16px,3vw,36px)] md:pb-10">
      <WeekHeader weekStart={weekStart} today={today} />
      <GoalBanner goal={goal} focus={focus} />

      <section aria-label="Hours this week" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        {areas.map((a) => {
          const { hours } = weekHours(a.usualWeek, a.savedHours);
          const plannedMins = sumMinutes(planned.filter((t) => t.area_id === a.id));
          const f = fill(hours * 60, plannedMins, fillTarget);
          const s = areaStyle(a.name, a.colour);
          return (
            <div key={a.id} className="flex flex-col gap-2.5 rounded-[14px] border px-4 py-3.5" style={{ background: s.tint, borderColor: s.line }}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[15px] font-bold" style={{ color: s.ink }}>
                  <span className="size-3 rounded" style={{ background: s.dot }} />
                  {a.name}
                </span>
                <span className="text-[13px] text-ink-soft">
                  <strong className="text-ink">{formatHours(hours).replace("–", "0h")}</strong> this week
                </span>
              </div>
              <CapacityBar
                fill={f}
                colour={s.dot}
                height={8}
                label={`${a.name}: ${formatMinutes(plannedMins)} planned of ${formatHours(hours)}, target ${formatMinutes(f.targetMinutes)}`}
              />
              <span className="text-[13px] text-ink-soft">
                {formatMinutes(plannedMins)} planned ·{" "}
                {f.overMinutes > 0 ? `${formatMinutes(f.overMinutes)} more than your hours` : `${formatMinutes(f.freeMinutes)} free`}
              </span>
            </div>
          );
        })}
      </section>

      <div className="-mt-1.5 flex flex-wrap items-center justify-between gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft">
          <Star /> Today&apos;s top 3, picked in the morning check-in
        </span>
        <button type="button" onClick={() => setShowHours(!showHours)} aria-expanded={showHours} className="min-h-9 text-[13px] font-semibold text-link hover:text-link-hover">
          {showHours ? "Close" : "Change this week's hours"}
        </button>
      </div>

      {showHours ? <HoursPanel weekStart={weekStart} areas={areas} onDone={() => setShowHours(false)} /> : null}

      {message ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-sm font-semibold">{message}</p> : null}

      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="overflow-x-auto pb-1.5">
          <div className="grid min-w-[1150px] grid-cols-[repeat(7,minmax(160px,1fr))] gap-2.5">
            {days.map((d) => {
              const dayTasks = planned
                .filter((t) => t.planned_date === d)
                .sort((a, b) => fixedFirst(a, b));
              return (
                <DayColumn key={d} date={d} isToday={d === today} totalMinutes={sumMinutes(dayTasks)}>
                  {dayTasks.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      area={areaById.get(t.area_id)}
                      canPull={isThisWeek && !t.routine_id && !!t.planned_date && t.planned_date > today}
                      onPull={() => move(t.id, today)}
                      onOpen={() => setEditing(t)}
                    />
                  ))}
                </DayColumn>
              );
            })}
          </div>
        </div>

        <BacklogTray>
          {tray.slice(0, 16).map((t) => (
            <TaskCard key={t.id} task={t} area={areaById.get(t.area_id)} onOpen={() => setEditing(t)} />
          ))}
          {tray.length === 0 ? <p className="text-sm text-muted">The backlog is empty.</p> : null}
          {tray.length > 16 ? (
            <Link href="/backlog" className="self-center text-sm font-semibold text-link">{tray.length - 16} more in the Backlog</Link>
          ) : null}
        </BacklogTray>
      </DndContext>

      {blocked.length > 0 ? (
        <section aria-label="Blocked" className="flex flex-wrap items-center gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-blocked-line px-3.5 py-3">
          <span className="mr-1.5 flex items-center gap-2 text-[13px] font-bold tracking-[0.04em] text-muted uppercase">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M10 9v6M14 9v6" />
            </svg>
            Blocked · {blocked.length}
          </span>
          {blocked.map((b) => (
            <button key={b.id} type="button" onClick={() => setEditing(b)} className="rounded-[10px] border border-line bg-surface px-3 py-2 text-left text-[13px]">
              <strong>{b.title}</strong>{" "}
              <span className="text-muted">
                {b.blocked_note ? ` · ${b.blocked_note}` : ""}
                {b.blocked_check_back ? ` · ${checkBackLabel(b.blocked_check_back).replace("Check", "check")}` : ""}
              </span>
            </button>
          ))}
        </section>
      ) : null}

      <TaskSheet key={editing?.id ?? "none"} task={editing} areas={areas} projects={projects} onClose={() => setEditing(null)} />

      {asking
        ? (() => {
            const p = previewFor(asking.id, asking.date, asking.bumpId);
            const task = all.find((t) => t.id === asking.id);
            const area = task ? areaById.get(task.area_id) : undefined;
            if (!p || !task || !area) return null;
            return (
              <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={() => setAsking(null)}>
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="move-heading"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.key === "Escape" && setAsking(null)}
                  className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-surface p-4 shadow-xl"
                >
                  <h2 id="move-heading" className="text-base font-bold">
                    That day is full
                  </h2>
                  <MovePreviewPanel
                    preview={p}
                    date={asking.date}
                    today={today}
                    colour={areaStyle(area.name, area.colour).dot}
                    movingTitle={task.title}
                    onAccept={confirmBump}
                    onPickAnother={(bumpId) => setAsking({ ...asking, bumpId })}
                    onGoOver={() => {
                      setAsking(null);
                      move(asking.id, asking.date);
                    }}
                  />
                  <button type="button" autoFocus onClick={() => setAsking(null)} className="min-h-11 text-sm font-semibold text-link">
                    Cancel, leave it where it was
                  </button>
                </div>
              </div>
            );
          })()
        : null}
    </div>
  );
}

/** The work cycle's goal at the top of the week, with the personal focus line under it. */
function GoalBanner({ goal, focus }: { goal: { name: string; sentence: string | null; week: number; weeks: number } | null; focus: { body: string } | null }) {
  if (!goal && !focus) return null;
  return (
    <section aria-label="Goal and focus" className="flex flex-col gap-1.5 rounded-2xl bg-fixed px-5 py-4 text-fixed-ink">
      {goal ? (
        <Link href="/cycle" className="flex flex-col gap-1">
          <span className="text-xs font-bold tracking-[0.08em] uppercase opacity-75">
            Work goal · week {goal.week} of {goal.weeks}
          </span>
          <span className="text-[17px] leading-snug font-semibold">{goal.sentence || goal.name}</span>
        </Link>
      ) : null}
      {focus ? (
        <span className="text-sm opacity-85">
          <span className="font-bold">Personal focus:</span> {focus.body}
        </span>
      ) : null}
    </section>
  );
}

function WeekHeader({ weekStart, today }: { weekStart: string; today: string }) {
  const current = weekStartISO(today);
  const title =
    weekStart === current ? "This week" : weekStart === addDaysISO(current, 7) ? "Next week" : weekStart === addDaysISO(current, -7) ? "Last week" : `Week of ${format(parseISO(weekStart), "d MMM")}`;
  const end = addDaysISO(weekStart, 6);
  const range = `${format(parseISO(weekStart), "d MMMM")} – ${format(parseISO(end), "d MMMM")}`;
  const arrow = "flex size-11 items-center justify-center rounded-[10px] border border-line bg-surface text-ink";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link href={`/week?week=${addDaysISO(weekStart, -7)}`} aria-label="Previous week" className={arrow}>
        <Chevron d="M15 6l-6 6 6 6" />
      </Link>
      <div className="flex flex-col">
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">{title}</h1>
        <span className="text-sm text-muted">{range}</span>
      </div>
      <Link href={`/week?week=${addDaysISO(weekStart, 7)}`} aria-label="Next week" className={arrow}>
        <Chevron d="M9 6l6 6-6 6" />
      </Link>
      {weekStart !== current ? (
        <Link href="/week" className="ml-1 min-h-11 content-center text-sm font-semibold text-link">Back to this week</Link>
      ) : null}
      {weekStart >= current ? (
        <Link href={`/week/plan?week=${weekStart}`} className="ml-auto flex min-h-11 items-center rounded-xl bg-fixed px-4 text-sm font-bold text-fixed-ink">
          Plan the week
        </Link>
      ) : null}
    </div>
  );
}

function DayColumn({ date, isToday, totalMinutes, children }: { date: string; isToday: boolean; totalMinutes: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: date });
  const own = useRef<HTMLElement | null>(null);
  const d = parseISO(date);
  // On a phone the week scrolls sideways: start with today in view.
  useEffect(() => {
    const el = own.current;
    const scroller = el?.parentElement?.parentElement;
    if (isToday && el && scroller && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft = el.offsetLeft - scroller.offsetLeft;
    }
  }, [isToday]);
  return (
    <section
      ref={(node) => {
        setNodeRef(node);
        own.current = node;
      }}
      aria-label={format(d, "EEEE d MMMM")}
      className={`flex min-h-[440px] flex-col gap-2 rounded-2xl p-2.5 ${
        isToday ? "border-[1.5px] border-ink bg-surface" : "border border-transparent bg-day"
      } ${isOver ? "outline-2 outline-offset-2 outline-link" : ""}`}
    >
      <header className="flex items-baseline gap-1.5 px-1 pt-0.5 pb-1.5">
        <span className="text-sm font-bold">{format(d, "EEE")}</span>
        <span className="text-sm text-muted">{format(d, "d")}</span>
        {isToday ? (
          <span className="ml-auto rounded-full bg-fixed px-2 py-0.5 text-[11px] font-bold tracking-[0.06em] text-fixed-ink uppercase">Today</span>
        ) : totalMinutes > 0 ? (
          <span className="ml-auto text-xs text-muted">{formatMinutes(totalMinutes)}</span>
        ) : null}
      </header>
      {children}
    </section>
  );
}

function BacklogTray({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: BACKLOG });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby="tray-heading"
      className={`flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5 ${isOver ? "outline-2 outline-offset-2 outline-link" : ""}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="tray-heading" className="text-base font-bold">From the backlog</h2>
        <span className="text-[13px] text-muted">Drag a task onto a day to plan it. Drag it back here to unplan it.</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">{children}</div>
    </section>
  );
}

function TaskCard({
  task,
  area,
  canPull,
  onPull,
  onOpen,
}: {
  task: Task;
  area: WeekArea | undefined;
  canPull?: boolean;
  onPull?: () => void;
  onOpen: () => void;
}) {
  const s = areaStyle(area?.name ?? "", area?.colour ?? "#5C6370");
  const fixed = !!task.fixed_start;
  const done = task.status === "done";
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, disabled: fixed || done });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  if (task.routine_id && !fixed) {
    // Routines are quieter than tasks: one line, a repeat mark, the area's colour as a dot.
    return (
      <button
        ref={setNodeRef}
        type="button"
        {...listeners}
        {...attributes}
        onClick={onOpen}
        style={style}
        aria-roledescription={done ? undefined : "Draggable routine"}
        aria-label={`Routine: ${task.title}${done ? ", done" : ""}`}
        className={`flex items-center gap-1.5 rounded-[10px] border border-line bg-surface px-2.5 py-1.5 text-left text-xs ${
          done ? "opacity-50" : "cursor-grab touch-none active:cursor-grabbing"
        } ${isDragging ? "z-20 shadow-lg" : ""}`}
      >
        <RepeatMark colour={s.dot} />
        <span className={`min-w-0 flex-1 truncate font-semibold ${done ? "line-through" : ""}`}>{task.title}</span>
        <span className="flex-none text-ink-soft tabular-nums">{formatEstimate(task.estimate_minutes)}</span>
      </button>
    );
  }

  if (fixed) {
    const start = isoToLondon(task.fixed_start!).time;
    const end = task.fixed_end ? `–${isoToLondon(task.fixed_end).time}` : "";
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex flex-col gap-1 rounded-[10px] bg-fixed px-2.5 py-2 text-left text-fixed-ink"
        style={{ boxShadow: `inset 0 -4px 0 ${s.dot}` }}
      >
        <span className="flex items-center gap-1 text-[11px] font-bold tracking-[0.05em] uppercase opacity-80">
          <Lock /> {area?.name} · Fixed
        </span>
        <span className="text-sm leading-tight font-semibold">{task.title}</span>
        <span className="text-xs opacity-80">{start}{end}</span>
      </button>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={{ ...style, background: s.tint, borderColor: s.line }}
      className={`group relative flex flex-col gap-1 rounded-[10px] border px-2.5 py-2 ${done ? "opacity-50" : ""} ${isDragging ? "z-20 shadow-lg" : ""}`}
    >
      <button
        type="button"
        {...listeners}
        {...attributes}
        onClick={onOpen}
        aria-roledescription={done ? undefined : "Draggable task"}
        aria-label={`${task.title}${done ? ", done" : ""}`}
        className={`flex flex-col gap-1 text-left ${done ? "" : "cursor-grab touch-none active:cursor-grabbing"}`}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.05em] uppercase" style={{ color: s.ink }}>
          <span className="size-2 rounded-[3px]" style={{ background: s.dot }} />
          {area?.name}
          {task.top_pick_date && task.top_pick_date === task.planned_date ? (
            <span className="ml-auto" role="img" aria-label="Top 3 today"><Star /></span>
          ) : null}
        </span>
        <span className={`text-sm leading-tight font-semibold ${done ? "line-through" : ""}`}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
          {task.estimate_minutes ? formatEstimate(task.estimate_minutes) : null}
          {task.deadline ? (
            <span className="rounded-full bg-surface px-1.5 py-px font-semibold text-deadline">{deadlineLabel(task.deadline)}</span>
          ) : null}
        </span>
      </button>
      {canPull && !done ? (
        <button
          type="button"
          onClick={onPull}
          className="flex min-h-[30px] items-center gap-1 self-start rounded-lg border border-work-line bg-surface px-2.5 text-xs font-bold text-work-ink focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
        >
          <Chevron d="M15 6l-6 6 6 6" size={12} /> Pull to today
        </button>
      ) : null}
    </div>
  );
}

function HoursPanel({ weekStart, areas, onDone }: { weekStart: string; areas: WeekArea[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <form
      action={(fd) =>
        startTransition(async () => {
          const result = await saveWeekHours(weekStart, fd);
          if (result.ok) {
            router.refresh();
            onDone();
          } else setError(result.error);
        })
      }
      aria-labelledby="hours-heading"
      className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="hours-heading" className="text-base font-bold">This week&apos;s hours</h2>
        <span className="text-[13px] text-muted">
          Filled in from <Link href="/settings" className="text-link">your usual week</Link>. Change anything that&apos;s different.
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
        {areas.map((a) => {
          const { hours, fromUsual } = weekHours(a.usualWeek, a.savedHours);
          const usual = weekHours(a.usualWeek, null).hours;
          return (
            <label key={a.id} className="flex items-center gap-3 rounded-xl bg-ground px-3 py-2.5">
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
      {error ? <p role="alert" className="text-sm font-semibold">{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-fixed px-5 text-[15px] font-bold text-fixed-ink disabled:opacity-60">
          {pending ? "Saving…" : "Save hours"}
        </button>
        <button type="button" onClick={onDone} className="min-h-11 rounded-xl border border-line-strong bg-surface px-4 text-[15px] font-semibold">Cancel</button>
      </div>
    </form>
  );
}

function fixedFirst(a: Task, b: Task): number {
  if (a.fixed_start && b.fixed_start) return a.fixed_start.localeCompare(b.fixed_start);
  if (a.fixed_start) return -1;
  if (b.fixed_start) return 1;
  return a.sort_order - b.sort_order;
}

function RepeatMark({ colour }: { colour: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
      <path d="M4 12a8 8 0 0 1 14-5.3L20 9" />
      <path d="M20 4v5h-5" />
      <path d="M20 12a8 8 0 0 1-14 5.3L4 15" />
      <path d="M4 20v-5h5" />
    </svg>
  );
}

function Star() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z" fill="currentColor" />
    </svg>
  );
}

function Lock() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function Chevron({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
