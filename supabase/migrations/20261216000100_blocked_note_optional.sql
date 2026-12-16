-- A blocked task no longer needs a note saying what it's waiting on.
alter table public.tasks drop constraint if exists tasks_blocked_has_note;
