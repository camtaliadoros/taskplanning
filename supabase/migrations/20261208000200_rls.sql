-- Row-level security: every table is private to its owner.
-- Single-user app, but RLS is on everywhere so a leaked anon key exposes nothing.

do $$
declare
  t text;
begin
  foreach t in array array[
    'areas', 'cycles', 'projects', 'task_types', 'routines', 'tasks',
    'capacity_weeks', 'capacity_days', 'time_entries', 'user_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (user_id = (select auth.uid()))
         with check (user_id = (select auth.uid()))',
      t || '_owner', t
    );
  end loop;
end;
$$;
