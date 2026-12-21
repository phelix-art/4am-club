-- 4 AM club: private membership no longer has an application fee.
-- A member becomes a private member as soon as an admin confirms payment for one of their merch orders.
-- Paste into Supabase > SQL Editor and press Run. Safe to run more than once.

-- Private members: anyone with a paid (admin-confirmed) merch order, plus admins.
create or replace function public.is_private_member() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.orders where user_id = auth.uid() and status = 'confirmed')
    or exists (select 1 from public.applications where user_id = auth.uid() and status = 'approved')
$$;

-- Private members (and admins) get the private group link; nobody else can read it.
create or replace function public.get_private_link() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_private_member() then (select private_link from public.private_settings where id = 1) end
$$;

grant execute on function public.is_private_member() to anon, authenticated;
grant execute on function public.get_private_link() to anon, authenticated;
