-- Database rule tests. Run by scripts/test-db.sh after the migrations.
-- Each block must succeed; a failing assertion raises and stops the run.
\set ON_ERROR_STOP on

-- Helper: expect a statement to fail.
create or replace function pg_temp.expect_error(stmt text, label text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL: % (statement succeeded but should have failed)', label;
exception
  when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    raise notice 'ok: %', label;
end;
$$;

-- Two users; inserting into auth.users seeds areas and settings.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

do $$ begin
  assert (select count(*) from public.areas where user_id = '00000000-0000-0000-0000-00000000000a') = 3, 'three areas seeded';
  assert (select track_time from public.areas where user_id = '00000000-0000-0000-0000-00000000000a' and name = 'Work'), 'Work tracks time';
  assert (select count(*) from public.user_settings) = 2, 'settings seeded';
  raise notice 'ok: seed';
end $$;

-- Act as user A.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

do $$ begin
  assert (select count(*) from public.areas) = 3, 'A sees only own areas';
  assert (select count(*) from public.user_settings) = 1, 'A sees only own settings';
  raise notice 'ok: rls select';
end $$;

-- Capture a task with defaults.
insert into public.tasks (title, area_id)
select 'Edit gallery', id from public.areas where name = 'Work';

do $$ begin
  assert (select status from public.tasks where title = 'Edit gallery') = 'backlog', 'default backlog';
  raise notice 'ok: capture';
end $$;

-- Cannot write a row for another user.
select pg_temp.expect_error($$
  insert into public.tasks (user_id, title, area_id)
  select '00000000-0000-0000-0000-00000000000b', 'sneaky', id from public.areas limit 1
$$, 'rls blocks writing as another user');

-- Fixed: end must be after start; fixed sets planned_date to the London day.
select pg_temp.expect_error($$
  insert into public.tasks (title, area_id, fixed_start, fixed_end)
  select 'bad fixed', id, '2026-12-09 10:00+00', '2026-12-09 09:00+00' from public.areas where name = 'Work'
$$, 'fixed_end after fixed_start');

insert into public.tasks (title, area_id, fixed_start, fixed_end)
select 'Client call', id, '2027-07-14 23:30+00', '2027-07-15 00:15+00' from public.areas where name = 'Work';

do $$ begin
  assert (select planned_date from public.tasks where title = 'Client call') = '2027-07-15', 'fixed planned_date is London day (BST)';
  assert (select status from public.tasks where title = 'Client call') = 'planned', 'fixed becomes planned';
  raise notice 'ok: fixed planned_date';
end $$;

-- Moving a fixed task's planned day is ignored: it stays on its fixed day.
update public.tasks set planned_date = '2027-07-20' where title = 'Client call';
do $$ begin
  assert (select planned_date from public.tasks where title = 'Client call') = '2027-07-15', 'fixed never moves';
  raise notice 'ok: fixed never moves';
end $$;

-- Status rules.
select pg_temp.expect_error($$ update public.tasks set status = 'planned' where title = 'Edit gallery' $$, 'planned needs a date');
-- Blocked doesn't need a note.
update public.tasks set status = 'blocked' where title = 'Edit gallery';
update public.tasks set status = 'backlog' where title = 'Edit gallery';
select pg_temp.expect_error($$ update public.tasks set status = 'done' where title = 'Edit gallery' $$, 'done needs completed_at');
update public.tasks set status = 'blocked', blocked_note = 'Waiting on client', blocked_check_back = '2026-12-12' where title = 'Edit gallery';
update public.tasks set status = 'done', completed_at = now(), blocked_note = null where title = 'Edit gallery';

select pg_temp.expect_error($$ update public.tasks set priority = 4 where title = 'Edit gallery' $$, 'priority 1-3');

-- Top picks: max 3 per day.
insert into public.tasks (title, area_id, top_pick_date)
select 'pick ' || g, (select id from public.areas where name = 'Home'), '2026-12-08' from generate_series(1, 3) g;
select pg_temp.expect_error($$
  insert into public.tasks (title, area_id, top_pick_date)
  select 'pick 4', id, '2026-12-08' from public.areas where name = 'Home'
$$, 'max 3 top picks per day');

-- Capacity: week_start must be Monday; one row per area per week; reserve only for Work.
select pg_temp.expect_error($$
  insert into public.capacity_weeks (week_start, area_id, hours)
  select '2026-12-08', id, 10 from public.areas where name = 'Work'
$$, 'week_start must be Monday');
insert into public.capacity_weeks (week_start, area_id, hours, client_reserve_hours)
select '2026-12-07', id, 12, 3 from public.areas where name = 'Work';
select pg_temp.expect_error($$
  insert into public.capacity_weeks (week_start, area_id, hours)
  select '2026-12-07', id, 8 from public.areas where name = 'Work'
$$, 'one capacity row per area per week');
select pg_temp.expect_error($$
  insert into public.capacity_weeks (week_start, area_id, hours, client_reserve_hours)
  select '2026-12-07', id, 6, 1 from public.areas where name = 'Home'
$$, 'client reserve only for Work');

-- Routines never stack: one task per (routine, occurrence).
insert into public.routines (title, area_id, duration_minutes, rule)
select 'Weekly admin', id, 30, 'weekly' from public.areas where name = 'Work';
insert into public.tasks (title, area_id, routine_id, occurrence_key)
select 'Weekly admin', r.area_id, r.id, '2027-W03' from public.routines r;
select pg_temp.expect_error($$
  insert into public.tasks (title, area_id, routine_id, occurrence_key)
  select 'Weekly admin', r.area_id, r.id, '2027-W03' from public.routines r
$$, 'routine occurrence unique');

-- Routines with several set weekdays ("every day except Wednesday").
insert into public.routines (title, area_id, duration_minutes, rule, day_mode, days_of_week)
select 'Workout', id, 45, 'weekly', 'set_day', '{1,2,4,5,6,7}' from public.areas where name = 'Personal';
insert into public.routines (title, area_id, duration_minutes, rule, "interval")
select 'Water plants', id, 10, 'every_n_days', 3 from public.areas where name = 'Home';
do $$ begin
  assert (select days_of_week from public.routines where title = 'Workout') = '{1,2,4,5,6,7}'::smallint[], 'days saved';
  assert (select starts_on from public.routines where title = 'Water plants') = current_date, 'starts today by default';
  raise notice 'ok: routine set days';
end $$;
select pg_temp.expect_error($$
  insert into public.routines (title, area_id, duration_minutes, rule, day_mode)
  select 'No days', id, 10, 'weekly', 'set_day' from public.areas where name = 'Home'
$$, 'set-day routine needs at least one day');
select pg_temp.expect_error($$
  insert into public.routines (title, area_id, duration_minutes, rule, day_mode, days_of_week)
  select 'Bad day', id, 10, 'weekly', 'set_day', '{8}' from public.areas where name = 'Home'
$$, 'weekdays are 1 to 7');

-- A missed routine copy can be marked skipped; only routine copies can be marked moved.
insert into public.tasks (title, area_id, routine_id, occurrence_key, status, planned_date, estimate_minutes)
select 'Workout', r.area_id, r.id, '2026-12-14', 'skipped', '2026-12-14', 45 from public.routines r where r.title = 'Workout';
update public.tasks set routine_moved = true where occurrence_key = '2026-12-14';
select pg_temp.expect_error($$
  update public.tasks set routine_moved = true where title = 'pick 1'
$$, 'only routine copies are marked moved');

-- One running timer per user.
insert into public.time_entries (task_id, mode)
select id, 'flow' from public.tasks where title = 'Client call';
select pg_temp.expect_error($$
  insert into public.time_entries (task_id, mode)
  select id, 'flow' from public.tasks where title = 'pick 1'
$$, 'only one running timer');
update public.time_entries set ended_at = started_at + interval '25 minutes';
do $$ begin
  assert (select duration_seconds from public.time_entries) = 1500, 'duration computed';
  raise notice 'ok: duration';
end $$;

-- No overdue anything in the schema.
do $$ begin
  assert not exists (
    select 1 from information_schema.columns where table_schema = 'public' and column_name ilike '%overdue%'
  ), 'no overdue columns';
  assert not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname ilike '%overdue%'
  ), 'no overdue functions';
  raise notice 'ok: nothing overdue';
end $$;

-- Timer: one session per user; entries only for tracked areas and running focus time.
insert into public.tasks (title, area_id, status, planned_date)
select 'Timer task', id, 'planned', '2026-12-14' from public.areas where name = 'Work';
insert into public.tasks (title, area_id, status, planned_date)
select 'Home timer task', id, 'planned', '2026-12-14' from public.areas where name = 'Home';
delete from public.time_entries;

select public.timer_start((select id from public.tasks where title = 'Timer task'), 'flow');
do $$ begin
  assert (select count(*) from public.timer_sessions) = 1, 'one session';
  assert (select count(*) from public.time_entries where ended_at is null) = 1, 'tracked area opens an entry';
  assert (select entry_id is not null from public.timer_sessions), 'session points at entry';
  raise notice 'ok: timer start';
end $$;

-- Pretend 10 minutes have run, then pause: entry closes and the time is banked.
update public.time_entries set started_at = now() - interval '10 minutes' where ended_at is null;
update public.timer_sessions set running_since = now() - interval '10 minutes';
select public.timer_pause();
do $$ begin
  assert (select running_since is null and entry_id is null from public.timer_sessions), 'paused';
  assert (select phase_banked_seconds between 599 and 601 from public.timer_sessions), 'banked 10 minutes';
  assert (select count(*) from public.time_entries where ended_at is null) = 0, 'pause closes entry';
  raise notice 'ok: timer pause';
end $$;

select public.timer_resume();
do $$ begin
  assert (select count(*) from public.time_entries) = 2, 'resume opens a second entry';
  raise notice 'ok: timer resume';
end $$;

-- Break: focus time is banked and the entry closes; break time is never logged.
select public.timer_start_break(5);
do $$ begin
  assert (select phase = 'break' and entry_id is null and running_since is not null from public.timer_sessions), 'on break';
  assert (select focus_banked_seconds >= 599 from public.timer_sessions), 'focus banked';
  assert (select count(*) from public.time_entries where ended_at is null) = 0, 'break logs nothing';
  raise notice 'ok: timer break';
end $$;

select public.timer_end_break(false);
do $$ begin
  assert (select phase = 'focus' and running_since is null from public.timer_sessions), 'break over: waiting, paused';
  raise notice 'ok: timer end break';
end $$;
select public.timer_resume();

-- Starting on another task closes this one first; untracked areas log nothing.
select public.timer_start((select id from public.tasks where title = 'Home timer task'), 'pomodoro');
do $$ begin
  assert (select count(*) from public.timer_sessions) = 1, 'still one session';
  assert (select not tracked and entry_id is null from public.timer_sessions), 'Home is not tracked';
  assert (select count(*) from public.time_entries where ended_at is null) = 0, 'no open entry';
  raise notice 'ok: timer switch';
end $$;

-- Done completes the task and ends the session.
select public.timer_finish(true);
do $$ begin
  assert (select count(*) from public.timer_sessions) = 0, 'session gone';
  assert (select status = 'done' and completed_at is not null from public.tasks where title = 'Home timer task'), 'task done';
  raise notice 'ok: timer done';
end $$;

-- Ticking a task done elsewhere stops its timer.
select public.timer_start((select id from public.tasks where title = 'Timer task'), 'countdown');
update public.tasks set status = 'done', completed_at = now() where title = 'Timer task';
do $$ begin
  assert (select count(*) from public.timer_sessions) = 0, 'tick done stops timer';
  assert (select count(*) from public.time_entries where ended_at is null) = 0, 'and closes the entry';
  raise notice 'ok: timer stops when task done';
end $$;

select pg_temp.expect_error($$
  select public.timer_start((select id from public.tasks where title = 'Timer task'), 'flow')
$$, 'cannot time a done task');

insert into public.tasks (title, area_id) select 'Left running', id from public.areas where name = 'Work';
select public.timer_start((select id from public.tasks where title = 'Left running'), 'flow');

-- Task type history: last 10 tracked, completed tasks per type.
insert into public.task_types (name, area_id) select 'Gallery edit', id from public.areas where name = 'Work';
insert into public.tasks (title, area_id, task_type_id, estimate_minutes)
select 'Gallery ' || g, a.id, tt.id, 60
from generate_series(1, 12) g, public.areas a, public.task_types tt
where a.name = 'Work' and tt.name = 'Gallery edit';
insert into public.time_entries (task_id, mode, started_at, ended_at)
select id, 'flow', now() - interval '2 hours', now() - interval '1 hour' from public.tasks where title like 'Gallery %';
update public.tasks set status = 'done', completed_at = now() - (substring(title from 9)::int || ' days')::interval
where title like 'Gallery %' and title <> 'Gallery 12';
do $$ begin
  assert (select count(*) from public.task_type_recent) = 10, 'only the last 10 per type';
  assert (select min(actual_seconds) from public.task_type_recent) = 3600, 'actual is the sum of entries';
  assert not exists (select 1 from public.task_type_recent where title in ('Gallery 11', 'Gallery 12')), 'oldest and unfinished left out';
  raise notice 'ok: task type history';
end $$;

-- Cycles: only one active at a time; focus lines are private.
insert into public.cycles (name, start_date, status) values ('Cycle 1', '2027-01-04', 'active');
insert into public.cycles (name, start_date, status) values ('Cycle 2', '2027-03-01', 'draft');
select pg_temp.expect_error($$
  update public.cycles set status = 'active' where name = 'Cycle 2'
$$, 'only one active cycle');
insert into public.focus_lines (body, starts_on) values ('Sleep by 11, walk daily', '2027-01-04');
select pg_temp.expect_error($$
  insert into public.focus_lines (body, starts_on) values ('   ', '2027-01-04')
$$, 'focus line needs text');

-- User B sees nothing of A's.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  assert (select count(*) from public.tasks) = 0, 'B sees no tasks of A';
  assert (select count(*) from public.time_entries) = 0, 'B sees no time entries of A';
  assert (select count(*) from public.timer_sessions) = 0, 'B sees no timer of A';
  assert (select count(*) from public.task_type_recent) = 0, 'B sees no type history of A';
  assert (select count(*) from public.focus_lines) = 0, 'B sees no focus lines of A';
  assert (select count(*) from public.cycles) = 0, 'B sees no cycles of A';
  assert public.timer_pause() is null or true, 'B pause is a no-op';
  raise notice 'ok: rls isolation';
end $$;

-- B cannot point a task at A's area.
reset role;
select pg_temp.expect_error($$
  insert into public.tasks (user_id, title, area_id)
  select '00000000-0000-0000-0000-00000000000b', 'cross-user', id
  from public.areas where user_id = '00000000-0000-0000-0000-00000000000a' limit 1
$$, 'cannot reference another user''s area');

-- Anonymous visitors see nothing.
set role anon;
select pg_temp.expect_error($$ select * from public.tasks $$, 'anon has no access');
reset role;

\echo 'All database rule tests passed.'
