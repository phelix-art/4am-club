-- 4 AM club: an end time for each routine activity (for example Prayer 4:00 to 4:30).
-- Paste into Supabase > SQL Editor and press Run. Safe to run more than once.
alter table public.routine_items add column if not exists end_time time;
