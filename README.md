# 4 AM club

The club's web app: members create an account, get the WhatsApp community link, order merch, apply for private membership (application fee plus at least one merch order) and read the daily devotion. Admins confirm payments, approve members, and manage merch, devotions, notices and links.

- Frontend: plain JavaScript built with Vite, hosted on Vercel.
- Backend: Supabase (login, database and security rules). All rules live in `supabase/schema.sql`.
- Payments: members pay by Mobile Money and enter the transaction ID; an admin confirms it in the Admin tab.

## Setup (about 15 minutes)

### 1. Supabase
1. Sign up at https://supabase.com and create a new project. Pick the region closest to your members, and save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql`, and press **Run**. (It includes the table grants that newer Supabase projects need; they are also in `supabase/grants.sql`.) It creates the tables, the security rules and 4 sample merch items.
3. Open **Project Settings → API** (or **Connect**). Keep this tab open: you need the **Project URL** and the **anon public** key in step 2.
   Never put the **service_role** key anywhere in this app, in Vercel, or in a chat.

### 2. Vercel
1. Sign up at https://vercel.com with your GitHub account.
2. **Add New → Project**, choose this repository and press **Import**.
3. Before deploying, open **Environment Variables** and add:
   - `VITE_SUPABASE_URL` = the Project URL
   - `VITE_SUPABASE_ANON_KEY` = the anon public key
4. Press **Deploy**. Vercel gives you a link like `https://4am-club.vercel.app`.

### 3. Connect the two
In Supabase, open **Authentication → URL Configuration**:
- **Site URL**: your Vercel link.
- **Redirect URLs**: add your Vercel link too.

This makes the confirmation and password-reset emails open your site.

### 4. Make yourself admin
1. Create an account on your live site and confirm your email.
2. In Supabase **SQL Editor**, paste `supabase/make-admin.sql`, put your email on the marked line, and press **Run**. The table it shows should list your email with `is_admin` = true.
3. Refresh the site. **Admin** appears in the menu (top right).

### Morning check-in
If your database was set up before the check-in feature, run `supabase/checkins.sql` once in the SQL Editor. Edit the daily routine in **Admin → Routine**, and see logs and stats in **Admin → Check-ins**.

### No application fee
Private membership needs only one paid merch order: when an admin marks an order paid, that member becomes a private member. If your database was set up before this change, run `supabase/membership.sql` once.

### Photos
Merch photos and the home page picture are stored in Supabase Storage. If your database was set up before photos were added, run `supabase/media.sql` once. Upload photos in **Admin → Merch** and **Admin → Settings → Home page picture**. Pictures are shrunk in the browser before upload.

### Routine times and reminders
Each routine activity can have a start and end time (run `supabase/routine-end-time.sql` once for end times). Private members who turn reminders on get a phone or browser notification at that time, unless they've already ticked the activity. Setup, once:
1. Run `supabase/reminders.sql` in the SQL Editor.
2. On the site, open **Admin → Settings → Reminders** and press **Make notification keys**. Copy the private key it shows.
3. In Supabase, open **Edge Functions → Secrets** and add a secret named `VAPID_PRIVATE_KEY` with that key as its value.
4. In Supabase, open **Edge Functions → Deploy a new function → Via editor**. Name it `send-reminders`, paste in `supabase/functions/send-reminders/index.ts`, and deploy. Then open the function's **Details** and turn off **Verify JWT** (it needs no login, and it never sends a reminder twice).
5. Open `supabase/reminders-schedule.sql`, put your project ref where it says, and run it in the SQL Editor. It calls the function every minute.
6. Set times in **Admin → Routine**. Members turn reminders on from the **Morning check-in** page. On iPhone they first add the site to their Home Screen (Share → Add to Home Screen) and open it from there, because that's the only way iPhones allow web notifications.

### 5. Fill in the club's details
In **Admin → Settings**, add the WhatsApp community link, the private group link, and your Mobile Money number and name. Then replace the sample merch and post devotions.

## Good to know
- **Confirmation emails:** Supabase's built-in email service only sends a few emails an hour. Before launch, either add your own SMTP (Authentication → Emails → SMTP settings, for example with Resend or Brevo) or turn off "Confirm email" under Authentication → Sign In / Providers.
- **Security:** members can't change prices, mark their own orders paid, or read the private group link before an admin confirms their payment. The database enforces all of this, not just the page.
- **Free plans:** Supabase pauses free projects after a week with no activity. Opening the dashboard wakes it.

## Local development
```bash
cp .env.example .env.local   # then fill in the two values
npm install
npm run dev
```
