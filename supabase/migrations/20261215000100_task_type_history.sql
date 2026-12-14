-- Phase 2: task types and insights.
--
-- task_type_recent: for each task type, its 10 most recently completed tasks that have
-- tracked time, with the actual time (sum of closed time entries). Used to pre-fill
-- estimates (once a type has 3 or more) and for the Insights screen. Averages are
-- worked out from this in the app; nothing is stored.
--
-- security_invoker: the view runs with the caller's rights, so RLS on tasks and
-- time_entries still applies.

create view public.task_type_recent
with (security_invoker = true) as
select user_id, task_id, task_type_id, area_id, title, estimate_minutes, completed_at, actual_seconds, recency
from (
  select
    t.user_id,
    t.id as task_id,
    t.task_type_id,
    t.area_id,
    t.title,
    t.estimate_minutes,
    t.completed_at,
    a.actual_seconds,
    row_number() over (partition by t.task_type_id order by t.completed_at desc, t.id) as recency
  from public.tasks t
  join (
    select task_id, sum(duration_seconds)::integer as actual_seconds
    from public.time_entries
    where ended_at is not null
    group by task_id
  ) a on a.task_id = t.id
  where t.status = 'done'
    and t.task_type_id is not null
    and a.actual_seconds > 0
) ranked
where recency <= 10;

revoke all on public.task_type_recent from anon;
grant select on public.task_type_recent to authenticated;
