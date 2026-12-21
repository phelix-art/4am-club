-- 4 AM club: morning check-in and daily routine checklist.
-- Paste into Supabase > SQL Editor and press Run. Safe to run more than once.

create table if not exists public.routine_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  checked_in_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.checkin_items (
  user_id uuid not null,
  day date not null,
  item_id uuid not null, -- no link to routine_items, so deleting an activity keeps old logs
  title text not null,
  done_at timestamptz not null default now(),
  primary key (user_id, day, item_id),
  foreign key (user_id, day) references public.checkins(user_id, day) on delete cascade
);
create index if not exists checkins_day_idx on public.checkins(day);
create index if not exists checkin_items_day_idx on public.checkin_items(day);

-- The day is the member's own calendar date. It may differ from the server's by a day
-- because of time zones, but never by more, so nobody can check in for another day.
create or replace function public._check_day(p_day date) returns void
language plpgsql as $$
begin
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'You can only check in for today';
  end if;
end $$;

-- Private members: anyone with a paid (admin-confirmed) merch order, plus admins.
create or replace function public.is_private_member() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.orders where user_id = auth.uid() and status = 'confirmed')
    or exists (select 1 from public.applications where user_id = auth.uid() and status = 'approved')
$$;

-- Times always come from the server clock, so they can't be faked.
create or replace function public.check_in(p_day date) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_private_member() then raise exception 'Morning check-in is for private members'; end if;
  perform public._check_day(p_day);
  insert into public.checkins (user_id, day) values (auth.uid(), p_day) on conflict do nothing;
  select checked_in_at into t from public.checkins where user_id = auth.uid() and day = p_day;
  return t;
end $$;

create or replace function public.tick_item(p_day date, p_item uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare ttl text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_private_member() then raise exception 'Morning check-in is for private members'; end if;
  perform public._check_day(p_day);
  if not exists (select 1 from public.checkins where user_id = auth.uid() and day = p_day) then
    raise exception 'Check in first';
  end if;
  if p_done then
    select title into ttl from public.routine_items where id = p_item and active;
    if not found then raise exception 'That activity is no longer on the routine'; end if;
    insert into public.checkin_items (user_id, day, item_id, title) values (auth.uid(), p_day, p_item, ttl)
    on conflict do nothing;
  else
    delete from public.checkin_items where user_id = auth.uid() and day = p_day and item_id = p_item;
  end if;
end $$;

alter table public.routine_items enable row level security;
alter table public.checkins enable row level security;
alter table public.checkin_items enable row level security;

drop policy if exists "routine read" on public.routine_items;
create policy "routine read" on public.routine_items for select using (true);
drop policy if exists "routine admin" on public.routine_items;
create policy "routine admin" on public.routine_items for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "checkins read" on public.checkins;
create policy "checkins read" on public.checkins for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "checkin items read" on public.checkin_items;
create policy "checkin items read" on public.checkin_items for select using (user_id = auth.uid() or public.is_admin());

grant select on public.routine_items to anon, authenticated;
grant insert, update, delete on public.routine_items to authenticated;
grant select on public.checkins, public.checkin_items to authenticated;
grant all on public.routine_items, public.checkins, public.checkin_items to service_role;
revoke execute on function public._check_day(date) from public, anon, authenticated;
grant execute on function public.is_private_member() to authenticated;
grant execute on function public.check_in(date) to authenticated;
grant execute on function public.tick_item(date, uuid, boolean) to authenticated;

-- Starter routine (edit it in Admin > Routine).
insert into public.routine_items (title, sort)
select * from (values
  ('Wake up at 4 AM', 1),
  ('Prayer', 2),
  ('Bible reading and today''s devotion', 3),
  ('Exercise', 4),
  ('Journal and plan the day', 5)
) v(title, sort)
where not exists (select 1 from public.routine_items);
