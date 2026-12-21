-- 4 AM club: a time for each routine activity, and push reminders at that time.
-- Paste into Supabase > SQL Editor and press Run. Safe to run more than once.
-- Reminders also need the send-reminders function and the schedule in reminders-schedule.sql (see README).

alter table public.routine_items add column if not exists at_time time;
alter table public.settings add column if not exists timezone text not null default 'Africa/Accra';
alter table public.settings add column if not exists vapid_public_key text not null default '';

-- One row per phone or browser that turned reminders on.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push own read" on public.push_subscriptions;
create policy "push own read" on public.push_subscriptions for select using (user_id = auth.uid());
drop policy if exists "push own insert" on public.push_subscriptions;
create policy "push own insert" on public.push_subscriptions for insert with check (user_id = auth.uid());
drop policy if exists "push own update" on public.push_subscriptions;
create policy "push own update" on public.push_subscriptions for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "push own delete" on public.push_subscriptions;
create policy "push own delete" on public.push_subscriptions for delete using (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Which reminders went out, so nobody gets the same one twice. Only the server reads it.
create table if not exists public.reminder_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  item_id uuid not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, day, item_id)
);
alter table public.reminder_log enable row level security;

grant all on public.push_subscriptions, public.reminder_log to service_role;
