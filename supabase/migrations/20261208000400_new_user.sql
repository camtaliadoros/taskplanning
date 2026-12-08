-- On first sign-in: seed the three areas and a settings row.
-- Defaults follow the Design Brief's Settings screen ("My usual week").

create function public.seed_new_user(target uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.areas (user_id, name, colour, usual_week, default_windows, track_time, sort_order)
  values
    (target, 'Work', '#3F5F9E',
     '{"mon":0,"tue":6,"wed":0,"thu":6,"fri":0,"sat":0,"sun":0}',
     '{"label":"9:30–15:30","ranges":[{"start":"09:30","end":"15:30"}]}',
     true, 1),
    (target, 'Home', '#B7791F',
     '{"mon":0.5,"tue":0.25,"wed":0.5,"thu":0.25,"fri":0.25,"sat":0.5,"sun":0.75}',
     '{"label":"Any time","ranges":[]}',
     false, 2),
    (target, 'Personal', '#4F7F62',
     '{"mon":1,"tue":1,"wed":1,"thu":1,"fri":0,"sat":1,"sun":1}',
     '{"label":"After 19:30 · weekends flexible","ranges":[{"start":"19:30","end":"23:59"}]}',
     false, 3)
  on conflict (user_id, name) do nothing;

  insert into public.user_settings (user_id) values (target)
  on conflict (user_id) do nothing;
end;
$$;

revoke all on function public.seed_new_user(uuid) from public, anon, authenticated;

create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_new_user(new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
