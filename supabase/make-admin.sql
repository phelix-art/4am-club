-- Make someone an admin. Change the email on the line marked below, then press Run.
-- It works even if their profile is missing, and ignores capital letters in the email.
insert into public.profiles (id, full_name, phone, email, is_admin)
select id, coalesce(raw_user_meta_data->>'full_name',''), coalesce(raw_user_meta_data->>'phone',''), email, true
from auth.users
where lower(email) = lower('you@example.com')   -- <-- your email here
on conflict (id) do update set is_admin = true;

-- Check: this should list your email with is_admin = true.
select u.email, p.is_admin, u.email_confirmed_at is not null as email_confirmed
from auth.users u left join public.profiles p on p.id = u.id
order by u.created_at;
