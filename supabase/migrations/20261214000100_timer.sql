-- Phase 2: the focus timer.
--
-- The running timer lives in the database (timer_sessions), not only in the browser,
-- so a refresh or a second tab never loses it. One row per user means only one timer
-- runs at a time. Each stretch of focused, running time on a tracked area is one
-- time_entries row: pausing, a break, Done or Switch closes it; resuming opens a new one.
--
-- Every change goes through a function below so each step happens in one transaction.
-- The functions run as the caller (security invoker), so RLS still applies.

create table public.timer_sessions (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null,
  mode public.timer_mode not null,
  -- 'focus' is work time; 'break' is a Pomodoro break or a "Take 5" from a nudge.
  phase text not null default 'focus' check (phase in ('focus', 'break')),
  -- Seconds already run in the current phase before running_since (earlier stretches, before a pause).
  phase_banked_seconds integer not null default 0 check (phase_banked_seconds >= 0),
  -- When the current stretch started; null while paused.
  running_since timestamptz,
  -- Focus seconds from earlier focus phases in this session (before a break).
  focus_banked_seconds integer not null default 0 check (focus_banked_seconds >= 0),
  -- Flow nudge: the focus seconds at which "Keep going" was last pressed.
  nudge_from_seconds integer not null default 0 check (nudge_from_seconds >= 0),
  -- Length of the current break, in minutes.
  break_minutes smallint check (break_minutes between 1 and 60),
  -- Whether this task's area tracks time (decided when the timer starts).
  tracked boolean not null,
  -- The open time entry, while focus time is running on a tracked area.
  entry_id uuid references public.time_entries (id) on delete set null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  check (phase = 'focus' or break_minutes is not null),
  check (entry_id is null or (tracked and phase = 'focus' and running_since is not null))
);

create trigger timer_sessions_updated_at before update on public.timer_sessions
  for each row execute function public.set_updated_at();

alter table public.timer_sessions enable row level security;
alter table public.timer_sessions force row level security;
revoke all on public.timer_sessions from anon;
grant select, insert, update, delete on public.timer_sessions to authenticated;
create policy timer_sessions_owner on public.timer_sessions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Helpers ------------------------------------------------------------------------

-- Clamp a moment the browser asked for to the current stretch: never before it began,
-- never in the future.
create function public.timer_clamp(s public.timer_sessions, at timestamptz) returns timestamptz
language sql stable as $$
  select greatest(coalesce(s.running_since, now()), least(coalesce(at, now()), now()))
$$;

-- Seconds run in the current phase up to `at`.
create function public.timer_phase_seconds(s public.timer_sessions, at timestamptz) returns integer
language sql stable as $$
  select s.phase_banked_seconds
    + case when s.running_since is null then 0
           else greatest(0, floor(extract(epoch from (at - s.running_since))))::integer end
$$;

-- Close the open entry, if any, at `at`.
create function public.timer_close_entry(s public.timer_sessions, at timestamptz) returns void
language sql as $$
  update public.time_entries
     set ended_at = greatest(started_at, at)
   where id = s.entry_id and ended_at is null
$$;

-- Open a time entry if this is running focus time on a tracked area. Returns its id.
create function public.timer_open_entry(s public.timer_sessions, at timestamptz) returns uuid
language plpgsql as $$
declare
  new_id uuid;
begin
  if not s.tracked or s.phase <> 'focus' or s.running_since is null then
    return null;
  end if;
  -- Only one open entry per user: close any stray one first.
  update public.time_entries set ended_at = greatest(started_at, at)
   where user_id = s.user_id and ended_at is null;
  insert into public.time_entries (task_id, started_at, mode)
  values (s.task_id, at, s.mode)
  returning id into new_id;
  return new_id;
end;
$$;

-- Actions ------------------------------------------------------------------------

-- Start the timer on a task. Any timer already running is closed first (like Switch).
create function public.timer_start(p_task_id uuid, p_mode public.timer_mode)
returns public.timer_sessions
language plpgsql as $$
declare
  t record;
  s public.timer_sessions;
begin
  select tk.status, a.track_time into t
    from public.tasks tk join public.areas a on a.id = tk.area_id
   where tk.id = p_task_id;
  if not found then
    raise exception 'That task no longer exists.' using errcode = 'no_data_found';
  end if;
  if t.status in ('done', 'blocked') then
    raise exception 'That task is %.', t.status using errcode = 'check_violation';
  end if;

  perform public.timer_finish(false);

  insert into public.timer_sessions (task_id, mode, running_since, tracked)
  values (p_task_id, p_mode, now(), t.track_time)
  returning * into s;

  update public.timer_sessions set entry_id = public.timer_open_entry(s, now())
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

create function public.timer_pause() returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.running_since is null then
    return s;
  end if;
  perform public.timer_close_entry(s, now());
  update public.timer_sessions
     set phase_banked_seconds = public.timer_phase_seconds(s, now()),
         running_since = null,
         entry_id = null
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

create function public.timer_resume() returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.running_since is not null then
    return s;
  end if;
  s.running_since := now();
  update public.timer_sessions
     set running_since = s.running_since,
         entry_id = public.timer_open_entry(s, s.running_since)
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

-- Focus to break: a Pomodoro work block ended, or "Take 5" from a Flow nudge.
-- p_at lets the browser end the block at its exact boundary rather than when the
-- request arrives; it is clamped to the current stretch.
create function public.timer_start_break(p_minutes integer, p_at timestamptz default null)
returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
  at timestamptz;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.phase <> 'focus' then
    return s;
  end if;
  at := public.timer_clamp(s, p_at);
  perform public.timer_close_entry(s, at);
  update public.timer_sessions
     set focus_banked_seconds = focus_banked_seconds + public.timer_phase_seconds(s, at),
         phase = 'break',
         break_minutes = greatest(1, least(60, p_minutes)),
         phase_banked_seconds = 0,
         running_since = at,
         entry_id = null
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

-- Break to focus. p_run true: carry straight on (Skip break). False: the break ran
-- out, so wait, paused, until the user is ready.
create function public.timer_end_break(p_run boolean, p_at timestamptz default null)
returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
  at timestamptz;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.phase <> 'break' then
    return s;
  end if;
  at := public.timer_clamp(s, p_at);
  s.phase := 'focus';
  s.running_since := case when p_run then at end;
  update public.timer_sessions
     set phase = 'focus',
         break_minutes = null,
         phase_banked_seconds = 0,
         running_since = s.running_since,
         nudge_from_seconds = focus_banked_seconds,
         entry_id = public.timer_open_entry(s, at)
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

-- "Keep going" on a Flow nudge: the next nudge counts from now.
create function public.timer_keep_going() returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.phase <> 'focus' then
    return s;
  end if;
  update public.timer_sessions
     set nudge_from_seconds = focus_banked_seconds + public.timer_phase_seconds(s, now())
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

-- Change mode mid-session. Time so far stays; a break ends (paused) and a new
-- time entry starts so each entry records the mode it ran in.
create function public.timer_set_mode(p_mode public.timer_mode) returns public.timer_sessions
language plpgsql as $$
declare
  s public.timer_sessions;
begin
  select * into s from public.timer_sessions for update;
  if not found or s.mode = p_mode then
    return s;
  end if;
  if s.phase = 'break' then
    update public.timer_sessions
       set mode = p_mode, phase = 'focus', break_minutes = null, phase_banked_seconds = 0,
           running_since = null, nudge_from_seconds = focus_banked_seconds
     where user_id = s.user_id
    returning * into s;
    return s;
  end if;
  perform public.timer_close_entry(s, now());
  s.mode := p_mode;
  update public.timer_sessions
     set mode = p_mode,
         entry_id = public.timer_open_entry(s, now())
   where user_id = s.user_id
  returning * into s;
  return s;
end;
$$;

-- Done (p_done true) or Switch/Stop (false): close the entry and end the session.
-- Done also marks the task complete. Returns the task the timer was on.
create function public.timer_finish(p_done boolean) returns uuid
language plpgsql as $$
declare
  s public.timer_sessions;
begin
  select * into s from public.timer_sessions for update;
  if not found then
    return null;
  end if;
  perform public.timer_close_entry(s, now());
  delete from public.timer_sessions where user_id = s.user_id;
  if p_done then
    update public.tasks
       set status = 'done', completed_at = now()
     where id = s.task_id and status in ('planned', 'backlog');
  end if;
  return s.task_id;
end;
$$;

-- If a task is ticked done or blocked elsewhere (Today, Backlog), the timer on it stops.
create function public.tasks_stop_timer() returns trigger
language plpgsql as $$
begin
  if new.status in ('done', 'blocked') and old.status is distinct from new.status then
    update public.time_entries set ended_at = greatest(started_at, now())
     where task_id = new.id and ended_at is null;
    delete from public.timer_sessions where task_id = new.id;
  end if;
  return new;
end;
$$;

create trigger tasks_stop_timer
  after update of status on public.tasks
  for each row execute function public.tasks_stop_timer();

-- Only signed-in users call the timer functions.
do $$
declare
  f text;
begin
  foreach f in array array[
    'timer_start(uuid, public.timer_mode)', 'timer_pause()', 'timer_resume()',
    'timer_start_break(integer, timestamptz)', 'timer_end_break(boolean, timestamptz)',
    'timer_keep_going()', 'timer_set_mode(public.timer_mode)', 'timer_finish(boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
