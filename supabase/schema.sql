-- 4 AM club: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run again: it only creates what is missing.

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  email text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  community_link text not null default '',
  fee numeric(10,2) not null default 10,
  momo text not null default '',
  momo_name text not null default '',
  pay_note text not null default 'Use your full name as the payment reference.'
);
insert into public.settings (id) values (1) on conflict do nothing;

create table if not exists public.private_settings (
  id int primary key default 1 check (id = 1),
  private_link text not null default ''
);
insert into public.private_settings (id) values (1) on conflict do nothing;

create table if not exists public.merch (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price numeric(10,2) not null check (price >= 0),
  kind text not null default 'tee' check (kind in ('tee','hoodie','cap','tote')),
  color text not null default '#111',
  sizes text[] not null default '{}',
  description text not null default '',
  sold_out boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  items jsonb not null,
  total numeric(10,2) not null,
  ref text not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  ref text not null,
  fee numeric(10,2) not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text not null default '',
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table if not exists public.devotions (
  day date primary key,
  title text not null,
  ref text not null default '',
  verse text not null default '',
  body text not null,
  prayer text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

-- ---------- helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- New sign-ups get a profile from the details they typed.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, phone, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), coalesce(new.raw_user_meta_data->>'phone',''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Members place orders through this function, so the total always comes from the real prices.
create or replace function public.place_order(p_items jsonb, p_ref text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  it jsonb; m public.merch; q int; lines jsonb := '[]'::jsonb; tot numeric := 0; oid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_ref),'') = '' then raise exception 'Enter your payment reference'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into m from public.merch where id = (it->>'id')::uuid and not sold_out;
    if not found then raise exception 'An item in your cart is no longer available'; end if;
    q := greatest(1, least(20, coalesce((it->>'qty')::int, 1)));
    lines := lines || jsonb_build_object('id', m.id, 'name', m.name, 'size', coalesce(it->>'size',''), 'qty', q, 'price', m.price);
    tot := tot + q * m.price;
  end loop;
  if jsonb_array_length(lines) = 0 then raise exception 'Your cart is empty'; end if;
  insert into public.orders (user_id, items, total, ref) values (auth.uid(), lines, tot, trim(p_ref)) returning id into oid;
  return oid;
end $$;

-- Apply for private membership: needs at least one merch order that isn't cancelled.
create or replace function public.apply_membership(p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare f numeric;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_ref),'') = '' then raise exception 'Enter your payment reference'; end if;
  if not exists (select 1 from public.orders where user_id = auth.uid() and status <> 'cancelled') then
    raise exception 'Order at least one piece of merch first';
  end if;
  if exists (select 1 from public.applications where user_id = auth.uid() and status <> 'rejected') then
    raise exception 'You have already applied';
  end if;
  select fee into f from public.settings where id = 1;
  insert into public.applications (user_id, ref, fee, status, note, created_at)
  values (auth.uid(), trim(p_ref), f, 'pending', '', now())
  on conflict (user_id) do update set ref = excluded.ref, fee = excluded.fee, status = 'pending', note = '', created_at = now(), decided_at = null;
end $$;

-- Approved members (and admins) get the private group link; nobody else can read it.
create or replace function public.get_private_link() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() or exists (select 1 from public.applications where user_id = auth.uid() and status = 'approved')
    then (select private_link from public.private_settings where id = 1) end
$$;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.private_settings enable row level security;
alter table public.merch enable row level security;
alter table public.orders enable row level security;
alter table public.applications enable row level security;
alter table public.devotions enable row level security;
alter table public.notices enable row level security;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
-- members may only change their name and phone, never is_admin
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone) on public.profiles to authenticated;

drop policy if exists "settings read" on public.settings;
create policy "settings read" on public.settings for select using (true);
drop policy if exists "settings admin" on public.settings;
create policy "settings admin" on public.settings for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "private admin" on public.private_settings;
create policy "private admin" on public.private_settings for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "merch read" on public.merch;
create policy "merch read" on public.merch for select using (true);
drop policy if exists "merch admin" on public.merch;
create policy "merch admin" on public.merch for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "orders read" on public.orders;
create policy "orders read" on public.orders for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "orders admin" on public.orders;
create policy "orders admin" on public.orders for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "apps read" on public.applications;
create policy "apps read" on public.applications for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "apps admin" on public.applications;
create policy "apps admin" on public.applications for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "devotions read" on public.devotions;
create policy "devotions read" on public.devotions for select using (true);
drop policy if exists "devotions admin" on public.devotions;
create policy "devotions admin" on public.devotions for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "notices read" on public.notices;
create policy "notices read" on public.notices for select using (true);
drop policy if exists "notices admin" on public.notices;
create policy "notices admin" on public.notices for all using (public.is_admin()) with check (public.is_admin());

-- ---------- data API access ----------
-- Data API access. Supabase projects made since mid-2026 no longer open new tables to the
-- website automatically, so each table is granted here. Row level security still decides
-- which rows each person sees or changes. Safe to run more than once.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.settings, public.merch, public.devotions, public.notices to anon, authenticated;
grant select on public.profiles, public.orders, public.applications, public.private_settings to authenticated;
grant insert, update, delete on public.settings, public.private_settings, public.merch, public.devotions, public.notices to authenticated;
grant update on public.orders, public.applications to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant all on all tables in schema public to service_role;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.get_private_link() to anon, authenticated;
grant execute on function public.place_order(jsonb, text) to authenticated;
grant execute on function public.apply_membership(text) to authenticated;

-- Give a profile to anyone who signed up before this script ran.
insert into public.profiles (id, full_name, phone, email)
select id, coalesce(raw_user_meta_data->>'full_name',''), coalesce(raw_user_meta_data->>'phone',''), email from auth.users
on conflict (id) do nothing;

-- Admins are set only from the SQL Editor, never from the site.
-- Make yourself admin after you sign up on the site: see supabase/make-admin.sql

-- ---------- sample content (delete or edit in the Admin tab) ----------
insert into public.merch (name, price, kind, color, sizes, description, sort)
select * from (values
  ('4 AM classic tee', 20, 'tee', '#111', array['S','M','L','XL'], 'Heavy cotton, logo on the chest.', 1),
  ('Early riser hoodie', 45, 'hoodie', '#111', array['S','M','L','XL'], 'Fleece-lined for those cold 4 AM starts.', 2),
  ('4 AM cap', 15, 'cap', '#c8101c', array[]::text[], 'Adjustable strap, one size.', 3),
  ('Club tote bag', 12, 'tote', '#f2f2f2', array[]::text[], 'Canvas tote for your Bible and journal.', 4)
) v(name, price, kind, color, sizes, description, sort)
where not exists (select 1 from public.merch);

insert into public.devotions (day, title, ref, verse, body, prayer) values
  (current_date, 'Morning belongs to God', 'Psalm 5:3',
   'In the morning, Lord, you hear my voice; in the morning I lay my requests before you and wait expectantly.',
   E'David made a habit of meeting God before the day met him. Before the noise, the messages and the to-do list, he brought his requests and then did something harder: he waited, expecting an answer.\n\nRising early is not about earning favour. It is about giving God the first and clearest part of the day, while the mind is still quiet. Today, before you check your phone, bring one honest request to Him, and watch for how He answers through the day.',
   'Lord, You hear me in the morning. I give You the first hour of this day. Help me to wait on You with expectation and not with worry. Amen.')
on conflict (day) do nothing;
