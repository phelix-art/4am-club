-- 4 AM club: run the send-reminders function every minute.
-- Before you press Run, replace YOUR-PROJECT-REF below. It's the part before .supabase.co in your
-- Project URL (Project Settings > API). No keys are needed: the function only sends reminders that are
-- due and never sends the same one twice, so it's safe for it to run without a login.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('4am-reminders') where exists (select 1 from cron.job where jobname = '4am-reminders');

select cron.schedule(
  '4am-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
  $$
);
