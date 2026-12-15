-- Routines: set weekdays, "every few days", and a skipped status for missed copies.
--
-- A routine is a rule; each day it falls on becomes an ordinary task row with
-- routine_id + occurrence_key (unique together, so a copy is never made twice).
-- The pure planning function routineOccurrences() in lib/planning/routines.ts
-- decides which days those are.
--
-- Note: the new enum values below are only added here, never used in this file,
-- because Postgres can't use a new enum value inside the transaction that adds it.

-- "Every 3 days", counted from the last time it was done (or skipped).
alter type public.routine_rule add value if not exists 'every_n_days';

-- A missed routine copy is marked skipped: kept for the record, never shown,
-- never counted as overdue or pushed.
alter type public.task_status add value if not exists 'skipped';

-- Several set weekdays per routine (ISO: Monday = 1 ... Sunday = 7), so
-- "every day except Wednesday" is one routine. Replaces the single day_of_week.
alter table public.routines
  add column days_of_week smallint[] not null default '{}',
  -- The date the routine starts; "every 2 weeks" and "every 3 days" count from here.
  add column starts_on date not null default current_date;

update public.routines
   set days_of_week = array[day_of_week]
 where day_of_week is not null;

alter table public.routines drop constraint routines_check;
alter table public.routines drop column day_of_week;

alter table public.routines
  add constraint routines_days_of_week_valid
    check (days_of_week <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  add constraint routines_set_day_has_days
    check (day_mode = 'any_day' or cardinality(days_of_week) > 0);

-- A routine copy that was moved once (missed policy "move it once") is marked,
-- so it is never moved a second time.
alter table public.tasks
  add column routine_moved boolean not null default false,
  add constraint tasks_routine_moved_needs_routine check (not routine_moved or routine_id is not null);

create index tasks_user_routine_idx on public.tasks (user_id, routine_id) where routine_id is not null;
