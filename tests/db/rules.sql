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
select pg_temp.expect_error($$ update public.tasks set status = 'blocked' where title = 'Edit gallery' $$, 'blocked needs a note');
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

-- User B sees nothing of A's.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  assert (select count(*) from public.tasks) = 0, 'B sees no tasks of A';
  assert (select count(*) from public.time_entries) = 0, 'B sees no time entries of A';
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
