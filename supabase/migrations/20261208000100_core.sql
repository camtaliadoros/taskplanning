-- Core schema: the nine tables from the developer brief, plus user_settings.
-- Every row belongs to one user (user_id) and is protected by RLS (next migration).
--
-- Conventions
-- - Hours are numeric(5,2); minutes and seconds are integers.
-- - Dates that are days (planned_date, deadline, week_start) are `date`;
--   moments (fixed_start, started_at) are `timestamptz`. "Today" is Europe/London.
-- - Child rows reference parents by (id, user_id), so a row can never point at
--   another user's area, project or task.
-- - There is no overdue column, view or function anywhere. planned_date is soft.

create extension if not exists pgcrypto;

-- Enums ----------------------------------------------------------------------

create type public.task_status as enum ('backlog', 'planned', 'done', 'blocked');
create type public.task_impact as enum ('high', 'medium', 'low');
create type public.timer_mode as enum ('pomodoro', 'flow', 'countdown');
create type public.routine_rule as enum ('workday', 'weekly', 'monthly', 'cycle', 'custom');
create type public.routine_day_mode as enum ('set_day', 'any_day');
create type public.missed_policy as enum ('skip', 'move_once');
create type public.cycle_status as enum ('draft', 'active', 'done');

-- Shared trigger: keep updated_at current ------------------------------------

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- areas ----------------------------------------------------------------------

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  colour text not null check (colour ~ '^#[0-9A-Fa-f]{6}$'),
  -- Hours per ISO weekday: {"mon": 0, "tue": 6, ...}
  usual_week jsonb not null default '{"mon":0,"tue":0,"wed":0,"thu":0,"fri":0,"sat":0,"sun":0}',
  -- When this area's time usually happens: {"label": "9:30-15:30", "ranges": [{"start":"09:30","end":"15:30"}]}
  default_windows jsonb not null default '{"label":"Any time","ranges":[]}',
  track_time boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id),
  check (jsonb_typeof(usual_week) = 'object'),
  check (jsonb_typeof(default_windows) = 'object')
);

-- cycles (Work only; Phase 4) -------------------------------------------------

create table public.cycles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  start_date date not null check (extract(isodow from start_date) = 1),
  weeks smallint not null default 8 check (weeks between 1 and 12),
  fill_target numeric(3,2) not null default 0.70 check (fill_target > 0 and fill_target <= 1),
  goal_sentence text,
  income_goal numeric(12,2) check (income_goal is null or income_goal >= 0),
  status public.cycle_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

-- projects --------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  area_id uuid not null,
  priority smallint not null default 2 check (priority between 1 and 3),
  cycle_id uuid,
  cycle_slot smallint check (cycle_slot between 1 and 3),
  done_when text,
  deadline date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade,
  foreign key (cycle_id, user_id) references public.cycles (id, user_id) on delete set null (cycle_id),
  check (cycle_slot is null or cycle_id is not null)
);

-- Up to 3 work mini-projects per cycle, one per slot.
create unique index projects_cycle_slot_unique
  on public.projects (cycle_id, cycle_slot)
  where cycle_id is not null and cycle_slot is not null;

-- task_types ------------------------------------------------------------------

create table public.task_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  area_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, area_id, name),
  unique (id, user_id),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade
);

-- routines (Phase 3) ------------------------------------------------------------

create table public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  area_id uuid not null,
  duration_minutes integer not null check (duration_minutes > 0),
  rule public.routine_rule not null,
  times_per_period smallint not null default 1 check (times_per_period >= 1),
  "interval" smallint not null default 1 check ("interval" >= 1),
  day_mode public.routine_day_mode not null default 'any_day',
  day_of_week smallint check (day_of_week between 1 and 7),
  missed_policy public.missed_policy not null default 'skip',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade,
  check (day_mode = 'any_day' or day_of_week is not null)
);

-- tasks -----------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text,
  area_id uuid not null,
  project_id uuid,
  task_type_id uuid,
  estimate_minutes integer check (estimate_minutes is null or estimate_minutes > 0),
  priority smallint not null default 2 check (priority between 1 and 3),
  impact public.task_impact,
  status public.task_status not null default 'backlog',
  planned_date date,
  sort_order double precision not null default 0,
  deadline date,
  fixed_start timestamptz,
  fixed_end timestamptz,
  cycle_id uuid,
  cycle_week smallint check (cycle_week between 1 and 12),
  blocked_note text,
  blocked_check_back date,
  skip_count integer not null default 0 check (skip_count >= 0),
  top_pick_date date,
  completed_at timestamptz,
  routine_id uuid,
  occurrence_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade,
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete set null (project_id),
  foreign key (task_type_id, user_id) references public.task_types (id, user_id) on delete set null (task_type_id),
  foreign key (cycle_id, user_id) references public.cycles (id, user_id) on delete set null (cycle_id),
  foreign key (routine_id, user_id) references public.routines (id, user_id) on delete set null (routine_id),
  -- A task is fixed exactly when fixed_start is set.
  constraint tasks_fixed_end_needs_start check (fixed_end is null or fixed_start is not null),
  constraint tasks_fixed_end_after_start check (fixed_end is null or fixed_end > fixed_start),
  constraint tasks_planned_has_date check (status <> 'planned' or planned_date is not null),
  constraint tasks_blocked_has_note check (status <> 'blocked' or length(trim(coalesce(blocked_note, ''))) > 0),
  constraint tasks_done_has_completed_at check ((status = 'done') = (completed_at is not null)),
  constraint tasks_cycle_week_needs_cycle check (cycle_week is null or cycle_id is not null),
  constraint tasks_occurrence_key_with_routine check (occurrence_key is null or routine_id is not null)
);

-- A routine occurrence can never be created twice.
create unique index tasks_routine_occurrence_unique
  on public.tasks (routine_id, occurrence_key)
  where routine_id is not null and occurrence_key is not null;

create index tasks_user_status_idx on public.tasks (user_id, status);
create index tasks_user_planned_date_idx on public.tasks (user_id, planned_date) where planned_date is not null;
create index tasks_user_top_pick_idx on public.tasks (user_id, top_pick_date) where top_pick_date is not null;

-- capacity_weeks ----------------------------------------------------------------

create table public.capacity_weeks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  area_id uuid not null,
  hours numeric(5,2) not null check (hours >= 0 and hours <= 168),
  client_reserve_hours numeric(5,2) not null default 0 check (client_reserve_hours >= 0),
  windows jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, area_id, week_start),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade,
  check (client_reserve_hours <= hours)
);

-- capacity_days -----------------------------------------------------------------

create table public.capacity_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  area_id uuid not null,
  hours numeric(5,2) not null check (hours >= 0 and hours <= 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, area_id, date),
  foreign key (area_id, user_id) references public.areas (id, user_id) on delete cascade
);

-- time_entries (Phase 2) ------------------------------------------------------------

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer generated always as (
    case when ended_at is null then null
         else floor(extract(epoch from (ended_at - started_at)))::integer end
  ) stored,
  mode public.timer_mode not null,
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  check (ended_at is null or ended_at >= started_at)
);

-- Only one timer runs at a time: at most one open entry per user.
create unique index time_entries_one_running
  on public.time_entries (user_id)
  where ended_at is null;

create index time_entries_task_idx on public.time_entries (task_id);

-- user_settings (one row per user) -----------------------------------------------------

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  fill_target numeric(3,2) not null default 0.70 check (fill_target > 0 and fill_target <= 1),
  client_reserve_hours numeric(5,2) not null default 3 check (client_reserve_hours >= 0),
  timer_default_mode public.timer_mode not null default 'flow',
  pomodoro_work_minutes smallint not null default 25 check (pomodoro_work_minutes between 1 and 180),
  pomodoro_break_minutes smallint not null default 5 check (pomodoro_break_minutes between 1 and 60),
  flow_nudge_minutes smallint not null default 60 check (flow_nudge_minutes between 15 and 240),
  timer_sound boolean not null default false,
  morning_checkin_time time not null default '08:30',
  evening_review_time time not null default '20:30',
  weekly_plan_day smallint not null default 7 check (weekly_plan_day between 1 and 7),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- updated_at triggers ---------------------------------------------------------------

create trigger areas_updated_at before update on public.areas for each row execute function public.set_updated_at();
create trigger cycles_updated_at before update on public.cycles for each row execute function public.set_updated_at();
create trigger projects_updated_at before update on public.projects for each row execute function public.set_updated_at();
create trigger routines_updated_at before update on public.routines for each row execute function public.set_updated_at();
create trigger tasks_updated_at before update on public.tasks for each row execute function public.set_updated_at();
create trigger capacity_weeks_updated_at before update on public.capacity_weeks for each row execute function public.set_updated_at();
create trigger capacity_days_updated_at before update on public.capacity_days for each row execute function public.set_updated_at();
create trigger user_settings_updated_at before update on public.user_settings for each row execute function public.set_updated_at();
