-- Phase 4: Work cycles.
--
-- The cycles and projects tables already exist (core migration). This adds:
-- 1. At most one active cycle at a time.
-- 2. focus_lines: the short personal focus line shown under the work goal in
--    the Week view. Free text, saved with the date it starts; the newest line
--    that has started is the one shown. Old lines are kept as a history.

create unique index cycles_one_active
  on public.cycles (user_id)
  where status = 'active';

create table public.focus_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (length(trim(body)) > 0 and length(body) <= 200),
  starts_on date not null,
  created_at timestamptz not null default now()
);

create index focus_lines_user_start on public.focus_lines (user_id, starts_on desc, created_at desc);

alter table public.focus_lines enable row level security;
alter table public.focus_lines force row level security;
revoke all on public.focus_lines from anon;
grant select, insert, update, delete on public.focus_lines to authenticated;
create policy focus_lines_owner on public.focus_lines for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
