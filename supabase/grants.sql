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
