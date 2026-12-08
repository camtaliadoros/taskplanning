-- Rules from the brief that need more than a column check.

-- At most 3 top picks per day.
create function public.tasks_limit_top_picks() returns trigger
language plpgsql as $$
begin
  if new.top_pick_date is not null
     and (tg_op = 'INSERT' or new.top_pick_date is distinct from old.top_pick_date) then
    if (
      select count(*) from public.tasks
      where user_id = new.user_id
        and top_pick_date = new.top_pick_date
        and id <> new.id
    ) >= 3 then
      raise exception 'Only 3 top picks per day (%).', new.top_pick_date
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_limit_top_picks
  before insert or update of top_pick_date on public.tasks
  for each row execute function public.tasks_limit_top_picks();

-- A fixed task sits on the London calendar day of its start time.
create function public.tasks_fixed_sets_planned_date() returns trigger
language plpgsql as $$
begin
  if new.fixed_start is not null then
    new.planned_date := (new.fixed_start at time zone 'Europe/London')::date;
    if new.status = 'backlog' then
      new.status := 'planned';
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_fixed_sets_planned_date
  before insert or update of fixed_start, planned_date, status on public.tasks
  for each row execute function public.tasks_fixed_sets_planned_date();

-- Client-work reserve only exists for the Work area.
create function public.capacity_weeks_reserve_work_only() returns trigger
language plpgsql as $$
begin
  if new.client_reserve_hours > 0 and not exists (
    select 1 from public.areas where id = new.area_id and name = 'Work'
  ) then
    raise exception 'Client-work reserve is only for the Work area.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger capacity_weeks_reserve_work_only
  before insert or update of client_reserve_hours, area_id on public.capacity_weeks
  for each row execute function public.capacity_weeks_reserve_work_only();
