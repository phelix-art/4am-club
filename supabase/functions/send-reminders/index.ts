// 4 AM club: sends a push reminder to each private member when a routine activity's time comes.
// Runs every minute (see supabase/reminders-schedule.sql). Safe to call more often: each reminder
// is logged and never sent twice. Needs the VAPID_PRIVATE_KEY secret (made in Admin > Settings).
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildPushHTTPRequest } from "npm:@pushforge/builder@2";

const WINDOW_MIN = 15; // still send if a run was missed, up to this many minutes late

function clubNow(tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const label = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

Deno.serve(async () => {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  const vapid = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!key || !vapid) return Response.json({ error: "Missing service key or VAPID_PRIVATE_KEY secret" }, { status: 500 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } });

  const { data: cfg } = await db.from("settings").select("timezone").eq("id", 1).maybeSingle();
  const now = clubNow(cfg?.timezone || "Africa/Accra");

  const { data: items } = await db.from("routine_items").select("id,title,at_time,end_time").eq("active", true).not("at_time", "is", null);
  const due = (items ?? []).filter((i) => { const d = now.minutes - toMin(i.at_time); return d >= 0 && d < WINDOW_MIN; });
  if (!due.length) return Response.json({ sent: 0, due: 0 });

  // Private members: admins, anyone with a paid order, or an approved (older) application.
  const [admins, paid, apps] = await Promise.all([
    db.from("profiles").select("id").eq("is_admin", true),
    db.from("orders").select("user_id").eq("status", "confirmed"),
    db.from("applications").select("user_id").eq("status", "approved"),
  ]);
  const members = new Set([...(admins.data ?? []).map((r) => r.id), ...(paid.data ?? []).map((r) => r.user_id), ...(apps.data ?? []).map((r) => r.user_id)]);
  const { data: subs } = await db.from("push_subscriptions").select("endpoint,user_id,subscription");
  const live = (subs ?? []).filter((s) => members.has(s.user_id));
  if (!live.length) return Response.json({ sent: 0, due: due.length });

  const { data: done } = await db.from("checkin_items").select("user_id,item_id").eq("day", now.day).in("item_id", due.map((i) => i.id));
  const doneSet = new Set((done ?? []).map((d) => d.user_id + "|" + d.item_id));
  const users = [...new Set(live.map((s) => s.user_id))];

  let sent = 0;
  for (const item of due) {
    const wanted = users.filter((u) => !doneSet.has(u + "|" + item.id)).map((u) => ({ user_id: u, day: now.day, item_id: item.id }));
    if (!wanted.length) continue;
    // Claim the reminders first, so two runs at once can't both send them.
    const { data: claimed } = await db.from("reminder_log").upsert(wanted, { onConflict: "user_id,day,item_id", ignoreDuplicates: true }).select("user_id");
    const to = new Set((claimed ?? []).map((c) => c.user_id));
    for (const s of live.filter((s) => to.has(s.user_id))) {
      try {
        const req = await buildPushHTTPRequest({
          privateJWK: vapid,
          subscription: s.subscription,
          message: {
            payload: { title: item.title, body: item.end_time ? `${label(item.at_time)} – ${label(item.end_time)}. Time for ${item.title.toLowerCase()}.` : `It's ${label(item.at_time)}. Time for ${item.title.toLowerCase()}.`, url: "/#checkin", tag: "4am-" + item.id },
            adminContact: Deno.env.get("PUSH_CONTACT") ?? "https://github.com/phelix-art/4am-club",
            options: { ttl: 60 * WINDOW_MIN, urgency: "high" },
          },
        });
        const res = await fetch(req.endpoint, { method: "POST", headers: req.headers, body: req.body });
        if (res.status === 404 || res.status === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        else if (res.ok) sent++;
      } catch (e) {
        console.error("push failed", s.endpoint.slice(0, 40), e);
      }
    }
  }
  return Response.json({ sent, due: due.length });
});
