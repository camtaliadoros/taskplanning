import Link from "next/link";
import { Suspense } from "react";
import { areaStyle } from "@/components/tasks/area-style";
import { createClient } from "@/lib/db/server";
import { loadTaskTypeOptions, type TaskTypeOption } from "@/lib/db/task-types";
import {
  actualSeconds,
  formatDuration,
  formatEstimate,
  londonToISO,
  MIN_SAMPLES,
  ratioLabel,
  RECENT_LIMIT,
  todayISO,
  weekStartISO,
} from "@/lib/planning";

export default function InsightsPage() {
  return (
    <Suspense fallback={<p className="px-5 pt-8 text-sm text-muted">Loading insights…</p>}>
      <InsightsContent />
    </Suspense>
  );
}

async function InsightsContent() {
  const supabase = await createClient(); // reads cookies first, so the rest runs per request
  const weekStart = weekStartISO(todayISO());
  const [areas, types, week] = await Promise.all([
    supabase.from("areas").select("id, name, colour, track_time").order("sort_order"),
    loadTaskTypeOptions(supabase),
    supabase
      .from("time_entries")
      .select("task_id, started_at, ended_at")
      .gte("started_at", londonToISO(weekStart, "00:00")),
  ]);

  const entries = week.data ?? [];
  const taskIds = [...new Set(entries.map((e) => e.task_id))];
  const { data: weekTasks } = taskIds.length
    ? await supabase.from("tasks").select("id, area_id").in("id", taskIds)
    : { data: [] as { id: string; area_id: string }[] };
  const areaOfTask = new Map((weekTasks ?? []).map((t) => [t.id, t.area_id]));

  const now = new Date();
  const weekByArea = new Map<string, number>();
  for (const e of entries) {
    const areaId = areaOfTask.get(e.task_id);
    if (!areaId) continue;
    weekByArea.set(areaId, (weekByArea.get(areaId) ?? 0) + actualSeconds([e], now));
  }

  const areaList = areas.data ?? [];
  const tracked = areaList.filter((a) => a.track_time);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 pt-7 pb-28 md:px-9 md:pb-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">Insights</h1>
        <p className="text-[15px] text-ink-soft">
          How long things really take, from your tracked time. Each type looks at its last {RECENT_LIMIT} finished tasks.
        </p>
      </header>

      {tracked.length ? (
        <section aria-label="Tracked this week" className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
          {tracked.map((a) => {
            const s = areaStyle(a.name, a.colour);
            return (
              <div key={a.id} className="flex flex-col gap-1 rounded-xl border border-line bg-surface px-4 py-3">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                  <span className="size-2 rounded-full" style={{ background: s.dot }} />
                  {a.name} tracked this week
                </span>
                <span className="text-xl font-semibold tabular-nums">{formatDuration(weekByArea.get(a.id) ?? 0)}</span>
              </div>
            );
          })}
        </section>
      ) : null}

      {types.length === 0 ? (
        <p className="rounded-[14px] border border-line bg-surface px-4 py-6 text-[15px] text-ink-soft">
          No task types yet. Open a task, give it a <span className="font-semibold">Type</span> such as &ldquo;gallery edit&rdquo;, then time it with the{" "}
          <Link href="/timer" className="font-semibold text-link">timer</Link>. After {MIN_SAMPLES} finished tasks of a type, new ones get their
          estimate filled in from your average.
        </p>
      ) : (
        areaList.map((a) => {
          const own = types.filter((t) => t.area_id === a.id);
          if (!own.length) return null;
          const ready = own.filter((t) => (t.stats?.count ?? 0) >= MIN_SAMPLES);
          const learning = own.filter((t) => (t.stats?.count ?? 0) < MIN_SAMPLES);
          const s = areaStyle(a.name, a.colour);
          return (
            <section key={a.id} aria-labelledby={`area-${a.id}`} className="flex flex-col gap-3">
              <h2 id={`area-${a.id}`} className="flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">
                <span className="size-2 rounded-full" style={{ background: s.dot }} />
                {a.name}
              </h2>
              {ready.length ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {ready.map((t) => (
                    <TypeCard key={t.id} type={t} colour={s.dot} />
                  ))}
                </ul>
              ) : null}
              {learning.length ? (
                <p className="text-sm text-muted">
                  Still learning:{" "}
                  {learning
                    .map((t) => `${t.name} (${t.stats?.count ?? 0} of ${MIN_SAMPLES})`)
                    .join(", ")}
                  {a.track_time ? "" : ". This area doesn't log time; turn on time tracking for it to learn."}
                </p>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}

function TypeCard({ type, colour }: { type: TaskTypeOption; colour: string }) {
  const st = type.stats!;
  const max = Math.max(st.avgActualMinutes, st.avgEstimateMinutes ?? 0, 1);
  return (
    <li className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-base font-bold">{type.name}</span>
        <span className="text-[13px] text-muted">{st.count} tasks</span>
      </div>
      <dl className="flex flex-col gap-2 text-sm">
        <Bar label="Actual" value={formatDuration(st.avgActualMinutes * 60)} fraction={st.avgActualMinutes / max} colour={colour} />
        {st.avgEstimateMinutes ? (
          <Bar label="Estimate" value={formatEstimate(Math.round(st.avgEstimateMinutes))} fraction={st.avgEstimateMinutes / max} colour="var(--line-strong)" />
        ) : null}
      </dl>
      <p className="text-[13px] text-ink-soft">{ratioLabel(st.ratio)}</p>
    </li>
  );
}

function Bar({ label, value, fraction, colour }: { label: string; value: string; fraction: number; colour: string }) {
  return (
    <div className="grid grid-cols-[64px_1fr_auto] items-center gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="h-2 overflow-hidden rounded-full bg-track">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(4, fraction * 100)}%`, background: colour }} />
      </dd>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
