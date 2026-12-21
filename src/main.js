import './style.css';
import { createClient } from '@supabase/supabase-js';
import { art } from './art.js';

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const sb = URL_ && KEY ? createClient(URL_, KEY) : null;

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (Number(n) || 0).toFixed(2);
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const niceDate = s => { if (!s) return ''; const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
const when = t => t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const safeUrl = u => /^https:\/\//i.test(u || '') ? u : '';
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

const S = {
  ready: false, session: null, me: null, admin: false,
  cfg: {}, privateLink: null, merch: [], devos: [], notes: [], myOrders: [], myApp: null,
  members: [], allOrders: [], apps: [], privSettings: {},
  routine: [], routineAll: [], myCheckins: [], myTicks: [], dash: null,
  cart: ls.get('4am-cart', []), aTab: 'checkins', devoSel: null, recovering: false,
};

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 3200); }
function overlay(html) { $('#ov-body').innerHTML = html; $('#ov').classList.add('on'); const f = $('#ov-body input,#ov-body button'); f && f.focus(); }
function closeOv() { $('#ov').classList.remove('on'); }
const errMsg = e => (e?.message || 'Something went wrong').replace(/^.*?exception:\s*/i, '');

/* ---------- data loading ---------- */
async function loadPublic() {
  const [c, m, d, n] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('merch').select('*').order('sort').order('created_at'),
    sb.from('devotions').select('*').order('day', { ascending: false }).limit(60),
    sb.from('notices').select('*').order('created_at', { ascending: false }).limit(20),
  ]);
  S.cfg = c.data || {}; S.merch = m.data || []; S.devos = d.data || []; S.notes = n.data || [];
}
async function loadMine() {
  const uid = S.session?.user?.id;
  if (!uid) { S.me = null; S.admin = false; S.myOrders = []; S.myApp = null; S.privateLink = null; return; }
  const [p, o, a] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
    sb.from('orders').select('*').eq('user_id', uid).order('created_at', { ascending: false }),
    sb.from('applications').select('*').eq('user_id', uid).maybeSingle(),
  ]);
  S.me = p.data; S.admin = !!p.data?.is_admin; S.myOrders = o.data || []; S.myApp = a.data;
  S.privateLink = null;
  if (member()) { const r = await sb.rpc('get_private_link'); S.privateLink = r.data || ''; }
}
async function loadAdmin() {
  if (!S.admin) return;
  const [p, o, a, ps] = await Promise.all([
    sb.from('profiles').select('*').order('created_at', { ascending: false }),
    sb.from('orders').select('*').order('created_at', { ascending: false }),
    sb.from('applications').select('*').order('created_at', { ascending: false }),
    sb.from('private_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  S.members = p.data || []; S.allOrders = o.data || []; S.apps = a.data || []; S.privSettings = ps.data || {};
}
async function reload() {
  try { await Promise.all([loadPublic(), loadRoutine()]); await loadMine(); await loadMyCheckins(); await loadAdmin(); }
  catch (e) { toast('Could not reach the server. Check your connection and refresh.'); }
  S.ready = true; renderAll(); if (S.admin) loadDash();
}

/* ---------- morning check-in ---------- */
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); const x = new Date(y, m - 1, d + n); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
const hhmm = t => { if (!t) return ''; const [h, m] = String(t).split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
const span = x => x.at_time ? hhmm(x.at_time) + (x.end_time ? ' – ' + hhmm(x.end_time) : '') : '';
const clock = t => t ? new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
const tickSvg = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function streak(days, from) {
  const set = new Set(days); let d = set.has(from) ? from : addDays(from, -1), n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
async function fetchAll(q) {
  const out = [];
  for (let i = 0; ; i += 1000) { const r = await q().range(i, i + 999); if (r.error) throw r.error; out.push(...r.data); if (r.data.length < 1000) return out; }
}
async function loadRoutine() {
  const r = await sb.from('routine_items').select('*').order('at_time', { nullsFirst: false }).order('sort').order('created_at');
  S.routineAll = r.data || []; S.routine = S.routineAll.filter(x => x.active);
}
async function loadMyCheckins() {
  const uid = S.session?.user?.id; S.myCheckins = []; S.myTicks = [];
  if (!uid) return;
  const t = today();
  const [c, i] = await Promise.all([
    sb.from('checkins').select('*').eq('user_id', uid).gte('day', addDays(t, -60)).order('day', { ascending: false }),
    sb.from('checkin_items').select('*').eq('user_id', uid).eq('day', t),
  ]);
  S.myCheckins = c.data || []; S.myTicks = i.data || [];
}
async function loadDash() {
  if (!S.admin) return;
  const day = $('#dash-day').value || today();
  try {
    const [c, i] = await Promise.all([
      fetchAll(() => sb.from('checkins').select('*').gte('day', addDays(day, -60)).lte('day', day).order('day')),
      fetchAll(() => sb.from('checkin_items').select('*').eq('day', day).order('done_at')),
    ]);
    S.dash = { day, checkins: c, ticks: i };
  } catch (e) { S.dash = { day, checkins: [], ticks: [], error: errMsg(e) }; }
  renderDash();
}

function renderCheckin() {
  const t = today(), main = $('#ci-main'), side = $('#ci-side');
  $('#ci-date').textContent = niceDate(t);
  if (!S.session) { $('#ci-title').textContent = 'Morning check-in'; main.innerHTML = '<p>Members check in every morning, then tick off the daily routine.</p><a class="btn red" href="#home">Create an account or sign in</a>'; side.innerHTML = ''; return; }
  if (!approved() && !S.admin) { $('#ci-title').textContent = 'Morning check-in'; main.innerHTML = '<p class="lede">The morning check-in and daily routine are for private members.</p><a class="btn red" href="#membership">Join private membership</a>'; side.innerHTML = ''; return; }
  const mine = S.myCheckins.find(c => c.day === t), name = (S.me?.full_name || '').split(' ')[0];
  const done = new Map(S.myTicks.map(x => [x.item_id, x])), items = S.routine;
  const n = items.filter(x => done.has(x.id)).length;
  if (!mine) {
    $('#ci-title').textContent = 'Good morning' + (name ? ', ' + name : '');
    main.innerHTML = `<p class="lede">Check in to start today's routine. The time is recorded when you tap.</p><button class="red bigbtn" id="ci-go">Check in now</button>`;
  } else {
    $('#ci-title').textContent = n === items.length && items.length ? 'Routine complete' : 'Checked in at ' + clock(mine.checked_in_at);
    main.innerHTML = `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${items.length}" aria-valuenow="${n}"><i style="width:${items.length ? n / items.length * 100 : 0}%"></i></div>
      <p class="small mute">${n} of ${items.length} done · checked in at ${clock(mine.checked_in_at)}</p>
      <div class="tasks">${items.map(x => { const d = done.get(x.id); return `<button class="task${d ? ' done' : ''}" data-tick="${esc(x.id)}" aria-pressed="${!!d}"><span class="box">${tickSvg}</span><span class="t"><span class="nm">${esc(x.title)}</span>${x.at_time ? `<small class="at">${span(x)}</small>` : ''}</span><time>${d ? 'Done ' + clock(d.done_at) : ''}</time></button>`; }).join('') || '<div class="empty">No routine set yet.</div>'}</div>`;
  }
  const days = S.myCheckins.map(c => c.day), st = streak(days, t), set = new Set(days);
  const last = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const avg = S.myCheckins.slice(0, 14).map(c => { const d = new Date(c.checked_in_at); return d.getHours() * 60 + d.getMinutes(); });
  const am = avg.length ? Math.round(avg.reduce((a, b) => a + b, 0) / avg.length) : null;
  side.innerHTML = `<h3>Your streak</h3><div class="big">${st} day${st === 1 ? '' : 's'}</div>
    <div class="dots" aria-label="Last 14 days">${last.map(d => `<span class="${set.has(d) ? 'y' : d === t ? 'p' : ''}" title="${esc(niceDate(d))}${set.has(d) ? ': checked in' : ''}"></span>`).join('')}</div>
    <p class="small mute">Last 14 days. Red means checked in.</p>
    ${am !== null ? `<p>Usual check-in time: <b>${clock(new Date(2000, 0, 1, Math.floor(am / 60), am % 60))}</b></p>` : ''}
    <div class="remind" id="remind"></div>`;
  renderRemind();
}

function renderDash() {
  if (!S.admin || !S.dash) return;
  const { day, checkins, ticks, error } = S.dash, items = S.routine;
  const pm = new Set([...S.apps.filter(a => a.status === 'approved').map(a => a.user_id), ...S.allOrders.filter(o => o.status === 'confirmed').map(o => o.user_id)]), members = S.members.filter(m => pm.has(m.id));
  const todays = checkins.filter(c => c.day === day), ids = new Set(todays.map(c => c.user_id));
  const byUser = new Map(); for (const c of checkins) { if (!byUser.has(c.user_id)) byUser.set(c.user_id, []); byUser.get(c.user_id).push(c.day); }
  const tickBy = new Map(); for (const x of ticks) { if (!tickBy.has(x.user_id)) tickBy.set(x.user_id, []); tickBy.get(x.user_id).push(x); }
  const mins = todays.map(c => { const d = new Date(c.checked_in_at); return d.getHours() * 60 + d.getMinutes(); });
  const avg = mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null;
  const full = todays.filter(c => items.length && (tickBy.get(c.user_id) || []).length >= items.length).length;
  const comp = todays.length && items.length ? Math.round(ticks.length / (todays.length * items.length) * 100) : 0;
  const pct = members.length ? Math.round(todays.length / members.length * 100) : 0;
  $('#dash-stats').innerHTML = (error ? `<div><b>!</b><span>${esc(error)}</span></div>` : '') + [
    [todays.length + ' / ' + members.length, `private members checked in (${pct}%)`],
    [avg === null ? '–' : clock(new Date(2000, 0, 1, Math.floor(avg / 60), avg % 60)), 'average check-in time'],
    [comp + '%', 'of routine activities done'],
    [full, 'finished the whole routine'],
  ].map(s => `<div><b>${esc(s[0])}</b><span>${s[1]}</span></div>`).join('');
  const last = Array.from({ length: 14 }, (_, i) => addDays(day, i - 13)), counts = last.map(d => checkins.filter(c => c.day === d).length), max = Math.max(1, ...counts);
  $('#dash-bars').innerHTML = last.map((d, i) => { const [y, m, dd] = d.split('-').map(Number); return `<div class="${d === day ? 'sel' : ''}"><span>${new Date(y, m - 1, dd).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span><i style="width:${counts[i] / max * 100}%"></i><b>${counts[i]}</b></div>`; }).join('');
  $('#dash-log-h').textContent = 'Log for ' + niceDate(day);
  const who = id => S.members.find(m => m.id === id) || {};
  $('#t-log').innerHTML = `<thead><tr><th>Member</th><th>Checked in</th><th>Done</th><th>Activities</th><th>Streak</th></tr></thead><tbody>${todays.length ? todays.sort((a, b) => a.checked_in_at < b.checked_in_at ? -1 : 1).map(c => {
    const tk = tickBy.get(c.user_id) || [];
    return `<tr><td><b>${esc(who(c.user_id).full_name || 'Member')}</b><br><span class="small mute">${esc(who(c.user_id).phone || '')}</span></td><td>${clock(c.checked_in_at)}</td><td>${tk.length} / ${items.length}</td>
      <td>${tk.map(x => esc(x.title) + ' <span class="mute">' + clock(x.done_at) + '</span>').join('<br>') || '<span class="mute">None yet</span>'}</td><td>${streak(byUser.get(c.user_id) || [], day)}</td></tr>`;
  }).join('') : '<tr><td colspan="5" class="mute">Nobody has checked in on this day.</td></tr>'}</tbody>`;
  const miss = members.filter(m => !ids.has(m.id));
  $('#dash-missing').textContent = miss.length ? miss.map(m => m.full_name || m.email || 'Member').join(', ') : members.length ? 'Every private member checked in.' : 'No private members yet.';
  $('#l-routine').innerHTML = (S.routineAll || []).map(x => `<div class="row panel" style="margin-bottom:8px;justify-content:space-between"><span><b>${esc(x.title)}</b> ${x.active ? '' : '<span class="tag">Off</span>'}<br><span class="small mute">${x.at_time ? span(x) : 'No time set'}</span></span><span class="row"><button class="ghost sm" data-redit="${esc(x.id)}">Edit</button><button class="ghost sm" data-rdel="${esc(x.id)}">Delete</button></span></div>`).join('') || '<div class="empty">No activities yet.</div>';
}

/* ---------- routing ---------- */
const views = ['home', 'checkin', 'shop', 'membership', 'devotion', 'admin'];
function route() {
  let v = (location.hash || '#home').slice(1);
  if (!views.includes(v) || (v === 'admin' && !S.admin)) v = 'home';
  $$('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (v === 'home') ls.set('4am-seen', Date.now());
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

/* ---------- derived ---------- */
const liveOrders = () => S.myOrders.filter(o => o.status !== 'cancelled');
const fee = () => Number(S.cfg.fee ?? 10);
const member = () => S.admin || S.myOrders.some(o => o.status === 'confirmed') || S.myApp?.status === 'approved';
const approved = member;
function stage() { if (!S.me) return 0; if (member()) return 4; if (liveOrders().length) return 3; return 1; }
const statusTag = s => s === 'confirmed' ? '<span class="tag ok">Paid</span>' : s === 'cancelled' ? '<span class="tag">Cancelled</span>' : s === 'approved' ? '<span class="tag ok">Approved</span>' : s === 'rejected' ? '<span class="tag">Declined</span>' : '<span class="tag red">Awaiting confirmation</span>';
const itemsText = items => (items || []).map(i => esc(i.qty + ' × ' + i.name + (i.size ? ' (' + i.size + ')' : ''))).join('<br>');

/* ---------- render ---------- */
function renderWho() {
  const w = $('#who'), b = $('#auth-btn');
  if (!sb) { w.textContent = 'Setup needed'; b.hidden = true; }
  else if (!S.ready) w.textContent = 'Loading…';
  else { w.textContent = S.me ? (S.me.full_name || 'Member') + (S.admin ? ' · admin' : '') : ''; b.hidden = false; b.textContent = S.session ? 'Sign out' : 'Sign in'; }
  $('#nav a[data-v=admin]').hidden = !S.admin;
}

function renderHero() { const u = safeUrl(S.cfg.hero_image_url) || '/sunrise.jpg', i = $('#hero-img'); if (i.getAttribute('src') !== u) { i.hidden = false; i.src = u; } }
function renderSteps() {
  const st = stage();
  const L = [['Create account', 'Your details'], ['Join community', 'WhatsApp link'], ['Buy merch', 'At least one item'], ['Private membership', 'Once payment is confirmed']];
  $('#steps').innerHTML = L.map((l, i) => `<div class="${i < st ? 'done' : i === st ? 'now' : ''}"><b>${l[0]}</b>${i < st ? 'Done' : l[1]}</div>`).join('');
  const c = $('#h-cta');
  if (!S.session) c.innerHTML = '<button class="red" data-go="signup">Create account</button><a class="btn ghost" href="#devotion">Read today\'s devotion</a>';
  else c.innerHTML = `<a class="btn red" href="#${st < 2 ? 'shop' : 'membership'}">${st < 2 ? 'Shop merch' : st < 4 ? 'Private membership' : 'Open private group'}</a><a class="btn ghost" href="#devotion">Today's devotion</a>`;
  $('#h-lede').textContent = !S.me ? 'Create your account to join the WhatsApp community, wear the club\'s merch, and start each day with the devotional.' : stage() === 4 ? 'Check in, work through your routine and read today\'s devotion.' : stage() === 3 ? 'Your order is in. Once your payment is confirmed you\'ll be a private member.' : 'Pick a piece of merch. Your first paid order makes you a private member.';
  $('#h-title').textContent = S.me ? 'Welcome back, ' + ((S.me.full_name || 'friend').split(' ')[0]) : 'Rise with the 4\u00a0AM club';
}

function signupForm() {
  return `<form id="f-signup" class="panel">
    <label>Full name<input id="su-name" required maxlength="60" autocomplete="name"></label>
    <div class="grid2"><label>Phone (WhatsApp)<input id="su-phone" required type="tel" autocomplete="tel" placeholder="+233 …"></label>
    <label>Email<input id="su-email" required type="email" autocomplete="email"></label></div>
    <label>Password<input id="su-pass" required type="password" minlength="8" autocomplete="new-password"></label>
    <div class="row"><button class="red" type="submit">Create account</button><button type="button" class="ghost" data-go="signin">I already have an account</button></div></form>`;
}
function signinForm() {
  return `<h3>Sign in</h3><form id="f-signin">
    <label>Email<input id="si-email" required type="email" autocomplete="email"></label>
    <label>Password<input id="si-pass" required type="password" autocomplete="current-password"></label>
    <div class="row"><button class="red" type="submit">Sign in</button><button type="button" class="ghost" data-go="forgot">Forgot password</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`;
}

function renderAcct() {
  const b = $('#acct-box');
  if (!sb) { b.innerHTML = '<h2>Setup needed</h2><p class="mute">Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the hosting settings, then redeploy. See the README.</p>'; return; }
  if (!S.ready) { b.innerHTML = '<h2>Your account</h2><p class="mute">Loading…</p>'; return; }
  if (!S.session) { b.innerHTML = '<h2>Create your account</h2>' + signupForm(); return; }
  if (!S.me) { b.innerHTML = '<h2>Your account</h2><p class="mute">Finishing your account… refresh in a moment.</p>'; return; }
  const comm = safeUrl(S.cfg.community_link);
  b.innerHTML = `<h2>Your account</h2><div class="panel">
    <p><b>${esc(S.me.full_name)}</b><br><span class="mute">${esc(S.me.phone)}${S.me.email ? ' · ' + esc(S.me.email) : ''}</span></p>
    <h3>WhatsApp community</h3>
    ${comm ? `<p>You're in. Tap below to join the 4 AM community on WhatsApp.</p><a class="btn red" href="${esc(comm)}" target="_blank" rel="noopener">Join the WhatsApp community</a>` : '<p class="mute">The community link will appear here as soon as an admin adds it.</p>'}
    <p class="small mute" style="margin-top:14px">${approved() ? 'You are a private member.' : liveOrders().length ? 'Your order is waiting for payment confirmation. Once it is confirmed, you become a private member.' : 'Next: pick a piece of merch to unlock private membership.'}</p>
    <button class="ghost sm" id="edit-acct">Edit details</button></div>`;
}

function myAlerts() {
  const a = [];
  if (!S.me) return a;
  if (member() && !S.admin) a.push('You are a private member. Your private group link is on the membership page.');
  const seen = ls.get('4am-seen-orders', 0);
  if (S.myOrders.some(o => o.status === 'confirmed' && new Date(o.created_at).getTime() > seen)) a.push('An admin confirmed payment for your order.');
  return a;
}
function renderNotes() {
  const seen = ls.get('4am-seen', 0);
  $('#notices').innerHTML = myAlerts().map(m => `<div class="notice"><b>${esc(m)}</b></div>`).join('') +
    (S.notes.length ? S.notes.map(x => `<div class="notice"><b>${esc(x.title)}</b> ${new Date(x.created_at).getTime() > seen ? '<span class="tag red">New</span>' : ''}<br>${esc(x.body)}<br><small>${when(x.created_at)}</small></div>`).join('') : '<p class="mute">No notices yet.</p>');
}

function renderShop() {
  const m = S.merch;
  $('#shop').innerHTML = m.length ? m.map(x => {
    const sizes = (x.sizes || []).filter(Boolean);
    const img = safeUrl(x.image_url);
    return `<div class="card">${img ? `<img class="ph" src="${esc(img)}" alt="${esc(x.name)}" loading="lazy">` : art(x.kind, x.color || '#111')}<div class="b">
    <div><b>${esc(x.name)}</b><div class="small mute">${esc(x.description || '')}</div></div>
    <div class="price">${money(x.price)}</div>
    <div class="row">${sizes.length ? `<select id="sz-${esc(x.id)}" aria-label="Size">${sizes.map(s => `<option>${esc(s)}</option>`).join('')}</select>` : ''}
    <button class="${x.sold_out ? 'ghost' : 'red'} sm" data-add="${esc(x.id)}" ${x.sold_out ? 'disabled' : ''}>${x.sold_out ? 'Sold out' : 'Add to cart'}</button></div></div></div>`;
  }).join('') : '<div class="empty">No merch on display yet.</div>';
  renderCart();
  const os = S.myOrders;
  $('#myorders').innerHTML = !S.session ? '<p class="mute">Create an account to order.</p>' : os.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Items</th><th>Total</th><th>Status</th></tr></thead><tbody>${os.map(o => `<tr><td>${when(o.created_at)}</td><td>${itemsText(o.items)}</td><td>${money(o.total)}</td><td>${statusTag(o.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mute">No orders yet.</p>';
}
function cartLines() { return S.cart.map(c => ({ ...c, item: S.merch.find(m => m.id === c.mid) })).filter(c => c.item && !c.item.sold_out); }
function renderCart() {
  const l = cartLines(), n = l.reduce((a, c) => a + c.qty, 0), t = l.reduce((a, c) => a + c.qty * c.item.price, 0);
  $('#cartsum').innerHTML = n ? `<b>${n} item${n > 1 ? 's' : ''}</b> · ${money(t)}` : 'Cart is empty';
  $('#checkout').disabled = !n;
}

function renderMembership() {
  const acc = !!S.me, ordered = liveOrders().length > 0, paid = member();
  const reqs = [[acc, 'Create a 4 AM account', '<a href="#home">Create one</a>'], [ordered, 'Order at least one piece of merch', '<a href="#shop">Shop merch</a>'], [paid, 'Payment confirmed by an admin', ordered ? 'Usually within a day' : 'Happens after you order']];
  $('#req').innerHTML = reqs.map(r => `<div class="${r[0] ? 'y' : ''}"><i>${r[0] ? tickSvg : ''}</i><span><b>${r[1]}</b><span class="small mute">${r[0] ? 'Done' : r[2]}</span></span></div>`).join('');
  const a = $('#m-action');
  if (paid) a.innerHTML = '';
  else if (!acc) a.innerHTML = '<a class="btn red" href="#home">Create your account</a>';
  else if (!ordered) a.innerHTML = '<a class="btn red" href="#shop">Shop merch</a>';
  else a.innerHTML = '<p class="mute">Your order is in. As soon as an admin confirms your payment, the private group link appears here.</p>';
  const s = $('#m-status'), link = safeUrl(S.privateLink);
  s.innerHTML = paid ? `<span class="tag ok">Private member</span><h3>Welcome to the inner circle</h3><p>Your private WhatsApp group is waiting.</p>${link ? `<a class="btn red" href="${esc(link)}" target="_blank" rel="noopener">Join the private group</a>` : '<p class="mute">The group link will appear here shortly.</p>'}`
    : `<h3>How it works</h3><ol class="how"><li>Pick any piece of merch and place your order.</li><li>Pay by Mobile Money and enter the transaction ID.</li><li>Once an admin confirms the payment, you're in. No extra fee.</li></ol>`;
}

function renderDevo() {
  const d = S.devos, t = today();
  const pick = d.find(x => x.day === S.devoSel) || d.find(x => x.day === t);
  const el = $('#devo');
  if (!pick) el.innerHTML = '<p class="mute">' + esc(niceDate(t)) + '</p><h2>Daily devotion</h2><div class="empty">Today\'s devotion hasn\'t been posted yet. Check back soon.</div>';
  else el.innerHTML = `<p class="mute">${esc(niceDate(pick.day))}${pick.day === t ? ' · Today' : ''}</p><h1>${esc(pick.title)}</h1>
    ${pick.verse || pick.ref ? `<blockquote>${esc(pick.verse)}<cite>${esc(pick.ref)}</cite></blockquote>` : ''}
    <div class="body">${esc(pick.body)}</div>${pick.prayer ? `<h3 style="margin-top:24px">Prayer</h3><p class="body">${esc(pick.prayer)}</p>` : ''}`;
  $('#arch').innerHTML = d.filter(x => x.day <= t).slice(0, 14).map(x => `<a href="#devotion" data-devo="${esc(x.day)}">${esc(x.title)}<span>${esc(niceDate(x.day))}</span></a>`).join('') || '<p class="mute">Nothing yet.</p>';
}

function renderAdmin() {
  if (!S.admin) return;
  const appOf = id => S.apps.find(a => a.user_id === id);
  $('#t-members').innerHTML = `<thead><tr><th>Name</th><th>Phone</th><th>Joined</th><th>Orders</th><th>Membership</th></tr></thead><tbody>${S.members.length ? S.members.map(m => {
    const os = S.allOrders.filter(o => o.user_id === m.id && o.status !== 'cancelled'), paid = os.filter(o => o.status === 'confirmed');
    const st = m.is_admin ? '<span class="tag">Admin</span>' : paid.length || appOf(m.id)?.status === 'approved' ? '<span class="tag ok">Private member</span>' : os.length ? '<span class="tag red">Awaiting payment check</span>' : '<span class="mute">Not yet</span>';
    return `<tr><td><b>${esc(m.full_name)}</b><br><span class="small mute">${esc(m.email || '')}</span></td><td>${esc(m.phone)}</td><td>${when(m.created_at)}</td><td>${os.length} (${paid.length} paid)</td><td>${st}</td></tr>`;
  }).join('') : '<tr><td colspan="5" class="mute">No members yet.</td></tr>'}</tbody>`;
  const who = id => S.members.find(m => m.id === id) || {};
  $('#t-orders').innerHTML = `<thead><tr><th>Date</th><th>Member</th><th>Items</th><th>Total</th><th>Reference</th><th>Status</th><th></th></tr></thead><tbody>${S.allOrders.length ? S.allOrders.map(o => `<tr><td>${when(o.created_at)}</td><td>${esc(who(o.user_id).full_name)}<br><span class="small mute">${esc(who(o.user_id).phone)}</span></td><td>${itemsText(o.items)}</td><td>${money(o.total)}</td><td>${esc(o.ref)}</td><td>${statusTag(o.status)}</td>
    <td>${o.status === 'pending' ? `<div class="row"><button class="red sm" data-oconf="${esc(o.id)}">Mark paid</button><button class="ghost sm" data-ocan="${esc(o.id)}">Cancel</button></div>` : ''}</td></tr>`).join('') : '<tr><td colspan="7" class="mute">No orders yet.</td></tr>'}</tbody>`;
  $('#l-merch').innerHTML = S.merch.map(x => `<div class="row panel" style="margin-bottom:8px;justify-content:space-between"><span class="row">${safeUrl(x.image_url) ? `<img class="mini" src="${esc(safeUrl(x.image_url))}" alt="">` : ''}<span><b>${esc(x.name)}</b> ${money(x.price)} ${x.sold_out ? '<span class="tag">Sold out</span>' : ''}</span></span><span class="row"><button class="ghost sm" data-medit="${esc(x.id)}">Edit</button><button class="ghost sm" data-mdel="${esc(x.id)}">Delete</button></span></div>`).join('') || '<div class="empty">No items yet.</div>';
  $('#l-devos').innerHTML = S.devos.map(x => `<div class="row panel" style="margin-bottom:8px;justify-content:space-between"><span><b>${esc(x.title)}</b><br><span class="small mute">${esc(niceDate(x.day))}</span></span><span class="row"><button class="ghost sm" data-dedit="${esc(x.day)}">Edit</button><button class="ghost sm" data-ddel="${esc(x.day)}">Delete</button></span></div>`).join('') || '<div class="empty">No devotions yet.</div>';
  $('#l-notes').innerHTML = S.notes.map(x => `<div class="notice"><b>${esc(x.title)}</b><br>${esc(x.body)}<br><small>${when(x.created_at)}</small> <button class="ghost sm" data-ndel="${esc(x.id)}">Delete</button></div>`).join('') || '<div class="empty">No notices yet.</div>';
}
function fillSettings() {
  const c = S.cfg, set = (id, v) => { const e = $(id); if (document.activeElement !== e) e.value = v ?? ''; };
  set('#fs-comm', c.community_link); set('#fs-momo', c.momo); set('#fs-momoname', c.momo_name); set('#fs-paynote', c.pay_note); set('#fs-priv', S.privSettings.private_link); fillTz(c.timezone); renderKeys(); $('#fs-img').value = c.hero_image_url || ''; if (!$('#fs-file').files.length) setThumb('#fs-thumb', c.hero_image_url, 'Default sunrise');
}
function renderAll() { renderHero(); renderWho(); renderSteps(); renderAcct(); renderNotes(); renderShop(); renderMembership(); renderDevo(); renderCheckin(); renderAdmin(); renderDash(); if (S.aTab === 'settings') fillSettings(); route(); }

function payBox(total, what) {
  const c = S.cfg;
  return `<div class="panel" style="background:#0b0b0b;margin:12px 0"><p style="margin:0">Send <b>${money(total)}</b> ${what} by Mobile Money to<br><b>${esc(c.momo || 'number coming soon')}</b>${c.momo_name ? ' (' + esc(c.momo_name) + ')' : ''}</p>${c.pay_note ? `<p class="small mute" style="margin:8px 0 0">${esc(c.pay_note)}</p>` : ''}</div>`;
}

/* ---------- photos ---------- */
async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const webp = await new Promise(r => c.toBlob(r, 'image/webp', 0.85));
  return webp && webp.type === 'image/webp' ? { blob: webp, ext: 'webp', type: 'image/webp' } : { blob: await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85)), ext: 'jpg', type: 'image/jpeg' };
}
async function uploadImage(file, folder) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPG, PNG or WebP picture');
  const { blob, ext, type } = await shrink(file);
  const path = folder + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + ext;
  const up = await sb.storage.from('media').upload(path, blob, { contentType: type, cacheControl: '31536000' });
  if (up.error) throw up.error;
  return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
}
function setThumb(id, url, empty) {
  const t = $(id); const ok = safeUrl(url);
  t.style.backgroundImage = ok ? `url("${ok.replace(/"/g, '%22')}")` : ''; t.classList.toggle('has', !!ok);
  t.querySelector('span').textContent = empty;
}
for (const [inp, thumb] of [['#fm-file', '#fm-thumb'], ['#fs-file', '#fs-thumb']]) {
  $(inp).addEventListener('change', e => { const f = e.target.files[0]; if (f) { const t = $(thumb); t.style.backgroundImage = `url("${URL.createObjectURL(f)}")`; t.classList.add('has'); } });
}

/* ---------- reminders ---------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
let swReg = null;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then(r => { swReg = r; renderRemind(); }).catch(() => { });
async function currentSub() { try { return swReg ? await swReg.pushManager.getSubscription() : null; } catch { return null; } }
async function renderRemind() {
  const el = $('#remind'); if (!el) return;
  const timed = S.routine.filter(x => x.at_time).length;
  let html = '<h3>Reminders</h3>';
  if (!timed) html += '<p class="small mute">No activity has a time yet, so there is nothing to remind you about.</p>';
  else if (!S.cfg.vapid_public_key) html += '<p class="small mute">Reminders aren\'t switched on for the club yet.</p>';
  else if (isIOS && !standalone) html += '<p class="small">On iPhone, first tap <b>Share</b>, then <b>Add to Home Screen</b>, and open 4 AM from your home screen. Then you can turn reminders on here.</p>';
  else if (!pushOk()) html += '<p class="small mute">This browser can\'t show reminders. Try Chrome, Edge, Firefox or Safari.</p>';
  else if (Notification.permission === 'denied') html += '<p class="small mute">Notifications are blocked for this site. Allow them in your browser settings, then refresh.</p>';
  else {
    const sub = await currentSub();
    html += sub ? `<p class="small">You'll get a notification at the time of each activity you haven't ticked yet.</p><button class="ghost sm" id="remind-off">Turn off reminders</button>`
      : `<p class="small">Get a notification on this device when it's time for each activity.</p><button class="red sm" id="remind-on">Turn on reminders</button>`;
  }
  el.innerHTML = html;
}
async function remindOn(btn) {
  btn.disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications weren\'t allowed');
    const reg = swReg || await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(S.cfg.vapid_public_key) });
    const r = await sb.from('push_subscriptions').upsert({ endpoint: sub.endpoint, user_id: S.session.user.id, subscription: sub.toJSON() });
    if (r.error) throw r.error;
    toast('Reminders are on for this device');
  } catch (e) { toast(errMsg(e)); }
  renderRemind();
}
async function remindOff(btn) {
  btn.disabled = true;
  const sub = await currentSub();
  if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe().catch(() => { }); }
  toast('Reminders are off for this device'); renderRemind();
}
const ZONES = ['Africa/Accra', 'Africa/Lagos', 'Africa/Nairobi', 'Africa/Johannesburg', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Toronto', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney', 'UTC'];
function fillTz(tz) { const sel = $('#fs-tz'), z = tz || 'Africa/Accra'; const list = ZONES.includes(z) ? ZONES : [z, ...ZONES]; if (document.activeElement !== sel) { sel.innerHTML = list.map(x => `<option${x === z ? ' selected' : ''}>${esc(x)}</option>`).join(''); } }
function renderKeys(priv) {
  const el = $('#fs-keys'); const has = !!S.cfg.vapid_public_key;
  el.innerHTML = priv ? `<div class="panel keybox"><p><b>Copy this private key now.</b> It's shown only once. In Supabase, open <b>Edge Functions → Secrets</b>, add a secret named <code>VAPID_PRIVATE_KEY</code>, and paste this as its value. Don't share it anywhere else.</p><textarea id="fs-priv-key" readonly rows="4">${esc(priv)}</textarea><button type="button" class="ghost sm" id="fs-copy-key">Copy key</button></div>`
    : has ? '<p class="small mute">Notification keys are set up. Making new keys switches off reminders on every device until members turn them on again.</p><button type="button" class="ghost sm" id="fs-make-keys">Make new notification keys</button>'
    : '<p class="small mute">To send reminders, the club needs notification keys. This makes them in your browser.</p><button type="button" class="ghost sm" id="fs-make-keys">Make notification keys</button>';
}
async function makeKeys(btn) {
  if (S.cfg.vapid_public_key && btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Tap again to replace the keys'; return; }
  btn.disabled = true;
  try {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const priv = JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });
    const r = await sb.from('settings').update({ vapid_public_key: pub }).eq('id', 1);
    if (r.error) throw r.error;
    S.cfg = { ...S.cfg, vapid_public_key: pub };
    renderKeys(priv); toast('Keys made. Copy the private key into Supabase.');
  } catch (e) { toast(errMsg(e)); btn.disabled = false; }
}

/* ---------- actions ---------- */
async function run(btn, fn, ok) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (r?.error) throw r.error; if (ok) toast(ok); return true; }
  catch (e) { toast(errMsg(e)); return false; }
  finally { if (btn) btn.disabled = false; }
}

document.addEventListener('submit', async e => {
  const f = e.target, btn = f.querySelector('[type=submit]');
  e.preventDefault();
  if (!sb) return;
  if (f.id === 'f-signup') {
    const full_name = $('#su-name').value.trim(), phone = $('#su-phone').value.trim(), email = $('#su-email').value.trim(), password = $('#su-pass').value;
    let needsConfirm = false;
    const ok = await run(btn, async () => { const r = await sb.auth.signUp({ email, password, options: { data: { full_name, phone }, emailRedirectTo: location.origin } }); if (!r.error && !r.data.session) needsConfirm = true; return r; });
    if (ok) { f.reset(); toast(needsConfirm ? 'Check your email to confirm your account, then sign in.' : 'Account created. Welcome to 4 AM!'); }
  }
  if (f.id === 'f-signin') {
    if (await run(btn, () => sb.auth.signInWithPassword({ email: $('#si-email').value.trim(), password: $('#si-pass').value }), 'Signed in')) closeOv();
  }
  if (f.id === 'f-forgot') {
    if (await run(btn, () => sb.auth.resetPasswordForEmail($('#fp-email').value.trim(), { redirectTo: location.origin }), 'If that email has an account, a reset link is on its way.')) closeOv();
  }
  if (f.id === 'f-newpass') {
    if (await run(btn, () => sb.auth.updateUser({ password: $('#np-pass').value }), 'Password updated')) { S.recovering = false; closeOv(); }
  }
  if (f.id === 'f-edit') {
    if (await run(btn, () => sb.from('profiles').update({ full_name: $('#ed-name').value.trim(), phone: $('#ed-phone').value.trim() }).eq('id', S.session.user.id), 'Details saved')) { closeOv(); await reload(); }
  }
  if (f.id === 'f-pay') {
    const items = cartLines().map(c => ({ id: c.mid, size: c.size || '', qty: c.qty }));
    if (await run(btn, () => sb.rpc('place_order', { p_items: items, p_ref: $('#pay-ref').value.trim() }), 'Order placed. Once an admin confirms your payment, you become a private member.')) {
      S.cart = []; ls.set('4am-cart', []); closeOv(); await reload();
    }
  }
  if (f.id === 'f-merch') {
    const id = $('#fm-id').value;
    let image_url = $('#fm-img').value;
    const row = { name: $('#fm-name').value.trim(), price: Number($('#fm-price').value) || 0, kind: $('#fm-kind').value, color: $('#fm-color').value, sizes: $('#fm-sizes').value.split(',').map(s => s.trim()).filter(Boolean), description: $('#fm-desc').value.trim(), sold_out: $('#fm-out').checked, sort: Number($('#fm-sort').value) || 0 };
    const file = $('#fm-file').files[0];
    if (await run(btn, async () => { if (file) image_url = await uploadImage(file, 'merch'); row.image_url = image_url; return id ? sb.from('merch').update(row).eq('id', id) : sb.from('merch').insert(row); }, 'Item saved')) { f.reset(); $('#fm-id').value = ''; $('#fm-img').value = ''; setThumb('#fm-thumb', '', 'No photo'); $('#fm-h').textContent = 'Add an item'; await reload(); }
  }
  if (f.id === 'f-devo') {
    const row = { day: $('#fd-date').value, title: $('#fd-title').value.trim(), ref: $('#fd-ref').value.trim(), verse: $('#fd-verse').value.trim(), body: $('#fd-body').value.trim(), prayer: $('#fd-prayer').value.trim() };
    if (await run(btn, () => sb.from('devotions').upsert(row), 'Devotion published')) { f.reset(); $('#fd-date').value = today(); await reload(); }
  }
  if (f.id === 'f-note') {
    if (await run(btn, () => sb.from('notices').insert({ title: $('#fn-title').value.trim(), body: $('#fn-body').value.trim() }), 'Notice posted')) { f.reset(); await reload(); }
  }
  if (f.id === 'f-routine') {
    if ($('#fr-end').value && (!$('#fr-time').value || $('#fr-end').value <= $('#fr-time').value)) { toast('The end time must be after the start time'); return; }
    const id = $('#fr-id').value, row = { title: $('#fr-title').value.trim(), at_time: $('#fr-time').value || null, end_time: $('#fr-end').value || null, sort: Number($('#fr-sort').value) || 0, active: $('#fr-active').checked };
    if (await run(btn, () => id ? sb.from('routine_items').update(row).eq('id', id) : sb.from('routine_items').insert(row), 'Activity saved')) { f.reset(); $('#fr-id').value = ''; $('#fr-h').textContent = 'Add an activity'; await reload(); }
  }
  if (f.id === 'f-set') {
    const ok = await run(btn, async () => {
      const hf = $('#fs-file').files[0]; let hero = $('#fs-img').value; if (hf) hero = await uploadImage(hf, 'home');
      const a = await sb.from('settings').update({ timezone: $('#fs-tz').value || 'Africa/Accra', hero_image_url: hero, community_link: $('#fs-comm').value.trim(), momo: $('#fs-momo').value.trim(), momo_name: $('#fs-momoname').value.trim(), pay_note: $('#fs-paynote').value.trim() }).eq('id', 1);
      if (a.error) return a;
      return sb.from('private_settings').update({ private_link: $('#fs-priv').value.trim() }).eq('id', 1);
    }, 'Settings saved');
    if (ok) { $('#fs-file').value = ''; await reload(); }
  }
});

document.addEventListener('click', async e => {
  const t = e.target.closest('button,a');
  if (e.target.id === 'ov' || (t && t.dataset.close !== undefined)) { if (!S.recovering) closeOv(); return; }
  if (!t) return;
  const d = t.dataset;
  if (t.id === 'auth-btn') { if (S.session) { await sb.auth.signOut(); toast('Signed out'); } else overlay(signinForm()); return; }
  if (d.go === 'signup') { if (S.session) return; location.hash = '#home'; setTimeout(() => $('#su-name')?.focus(), 50); }
  if (d.go === 'signin') overlay(signinForm());
  if (d.go === 'forgot') overlay(`<h3>Reset your password</h3><form id="f-forgot"><label>Email<input id="fp-email" required type="email" autocomplete="email"></label><div class="row"><button class="red" type="submit">Send reset link</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
  if (t.id === 'edit-acct') overlay(`<h3>Your details</h3><form id="f-edit"><label>Full name<input id="ed-name" required value="${esc(S.me?.full_name)}"></label><label>Phone (WhatsApp)<input id="ed-phone" required type="tel" value="${esc(S.me?.phone)}"></label><div class="row"><button class="red" type="submit">Save</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
  if (d.add) {
    if (!S.session) { toast('Create an account first'); location.hash = '#home'; return; }
    const sz = $('#sz-' + CSS.escape(d.add))?.value || '';
    const ex = S.cart.find(c => c.mid === d.add && c.size === sz);
    ex ? ex.qty++ : S.cart.push({ mid: d.add, size: sz, qty: 1 });
    ls.set('4am-cart', S.cart); renderCart(); toast('Added to cart');
  }
  if (t.id === 'cart-clear') { S.cart = []; ls.set('4am-cart', []); renderCart(); }
  if (t.id === 'checkout') openCheckout();
  if (d.q) {
    const [i, dq] = d.q.split('|').map(Number), l = cartLines()[i];
    if (l) { const c = S.cart.find(x => x.mid === l.mid && x.size === l.size); c.qty += dq; if (c.qty < 1) S.cart = S.cart.filter(x => x !== c); ls.set('4am-cart', S.cart); renderCart(); S.cart.length ? openCheckout() : closeOv(); }
  }
  if (d.devo) { S.devoSel = d.devo; renderDevo(); scrollTo(0, 0); }
  if (t.id === 'ci-go' && await run(t, () => sb.rpc('check_in', { p_day: today() }), 'Checked in. Have a great morning!')) { await loadMyCheckins(); renderCheckin(); }
  if (d.tick) {
    const on = t.getAttribute('aria-pressed') !== 'true';
    if (await run(t, () => sb.rpc('tick_item', { p_day: today(), p_item: d.tick, p_done: on }))) { await loadMyCheckins(); renderCheckin(); $('[data-tick="' + CSS.escape(d.tick) + '"]')?.focus(); }
  }
  if (t.id === 'dash-refresh') loadDash();
  if (t.id === 'remind-on') remindOn(t);
  if (t.id === 'remind-off') remindOff(t);
  if (t.id === 'fs-make-keys') makeKeys(t);
  if (t.id === 'fs-copy-key') { try { await navigator.clipboard.writeText($('#fs-priv-key').value); toast('Copied'); } catch { $('#fs-priv-key').select(); toast('Select the key and copy it'); } }
  if (d.redit) { const x = (S.routineAll || []).find(r => r.id === d.redit); if (!x) return; $('#fr-id').value = x.id; $('#fr-title').value = x.title; $('#fr-time').value = x.at_time ? String(x.at_time).slice(0, 5) : ''; $('#fr-end').value = x.end_time ? String(x.end_time).slice(0, 5) : ''; $('#fr-sort').value = x.sort; $('#fr-active').checked = x.active; $('#fr-h').textContent = 'Edit activity'; $('#fr-title').focus(); }
  if (t.id === 'fr-reset') { $('#f-routine').reset(); $('#fr-time').value = ''; $('#fr-end').value = ''; $('#fr-id').value = ''; $('#fr-h').textContent = 'Add an activity'; }
  if (d.rdel && await run(t, () => sb.from('routine_items').delete().eq('id', d.rdel), 'Activity deleted')) await reload();
  if (t.closest('#asub') && d.a) { S.aTab = d.a; $$('#asub button').forEach(b => b.classList.toggle('on', b === t)); $$('.apane').forEach(p => p.classList.toggle('on', p.id === 'a-' + d.a)); if (d.a === 'settings') fillSettings(); }
  if ((d.oconf || d.ocan) && await run(t, () => sb.from('orders').update({ status: d.oconf ? 'confirmed' : 'cancelled' }).eq('id', d.oconf || d.ocan))) await reload();
  if (d.medit) {
    const x = S.merch.find(m => m.id === d.medit); if (!x) return;
    $('#fm-id').value = x.id; $('#fm-name').value = x.name; $('#fm-price').value = x.price; $('#fm-kind').value = x.kind; $('#fm-color').value = x.color; $('#fm-sizes').value = (x.sizes || []).join(', '); $('#fm-desc').value = x.description || ''; $('#fm-out').checked = !!x.sold_out; $('#fm-sort').value = x.sort || 0; $('#fm-img').value = x.image_url || ''; $('#fm-file').value = ''; setThumb('#fm-thumb', x.image_url, 'No photo'); $('#fm-h').textContent = 'Edit item'; $('#fm-name').focus();
  }
  if (t.id === 'fm-noimg') { $('#fm-img').value = ''; $('#fm-file').value = ''; setThumb('#fm-thumb', '', 'No photo'); }
  if (t.id === 'fs-noimg') { $('#fs-img').value = ''; $('#fs-file').value = ''; setThumb('#fs-thumb', '', 'Default sunrise'); }
  if (t.id === 'fm-reset') { $('#f-merch').reset(); $('#fm-id').value = ''; $('#fm-img').value = ''; setThumb('#fm-thumb', '', 'No photo'); $('#fm-h').textContent = 'Add an item'; }
  if (d.mdel && await run(t, () => sb.from('merch').delete().eq('id', d.mdel), 'Item deleted')) await reload();
  if (d.dedit) {
    const x = S.devos.find(m => m.day === d.dedit); if (!x) return;
    $('#fd-date').value = x.day; $('#fd-title').value = x.title || ''; $('#fd-ref').value = x.ref || ''; $('#fd-verse').value = x.verse || ''; $('#fd-body').value = x.body || ''; $('#fd-prayer').value = x.prayer || ''; $('#fd-title').focus();
  }
  if (d.ddel && await run(t, () => sb.from('devotions').delete().eq('day', d.ddel), 'Devotion deleted')) await reload();
  if (d.ndel && await run(t, () => sb.from('notices').delete().eq('id', d.ndel), 'Notice deleted')) await reload();
});
addEventListener('keydown', e => { if (e.key === 'Escape') { setMenu(false); if (!S.recovering) closeOv(); } });
function setMenu(open) { $('#nav').hidden = !open; $('#menu-btn').setAttribute('aria-expanded', String(open)); }
$('#menu-btn').addEventListener('click', e => { e.stopPropagation(); setMenu($('#nav').hidden); });
document.addEventListener('click', e => { if (!e.target.closest('#nav,#menu-btn')) setMenu(false); else if (e.target.closest('#nav a,#nav button')) setMenu(false); });

function openCheckout() {
  const l = cartLines(), tot = l.reduce((a, c) => a + c.qty * c.item.price, 0);
  overlay(`<h3>Check out</h3>${l.map((c, i) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0"><span>${esc(c.item.name)}${c.size ? ' (' + esc(c.size) + ')' : ''}</span><span class="row"><button type="button" class="ghost sm" data-q="${i}|-1" aria-label="One fewer">−</button>${c.qty}<button type="button" class="ghost sm" data-q="${i}|1" aria-label="One more">+</button> ${money(c.qty * c.item.price)}</span></div>`).join('')}
    <p style="margin-top:12px"><b>Total ${money(tot)}</b></p>${payBox(tot, 'for your order')}<form id="f-pay"><label>Mobile Money transaction ID<input id="pay-ref" required placeholder="From your payment SMS"></label><div class="row"><button class="red" type="submit">Place order</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
}

/* ---------- theme ---------- */
const mq = matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  let pref = 'system'; try { pref = localStorage.getItem('4am-theme') || 'system'; } catch { }
  const t = pref === 'system' ? (mq.matches ? 'light' : 'dark') : pref;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f6f4f0' : '#0a0a0b');
  $$('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === pref)));
}
mq.addEventListener?.('change', applyTheme);
document.addEventListener('click', e => { const b = e.target.closest('[data-theme-set]'); if (!b) return; e.stopPropagation(); try { localStorage.setItem('4am-theme', b.dataset.themeSet); } catch { } applyTheme(); }, true);
applyTheme();

/* ---------- boot ---------- */
$('#fd-date').value = today();
$('#dash-day').value = today();
$('#dash-day').addEventListener('change', loadDash);
$('#nav').addEventListener('click', () => ls.set('4am-seen-orders', Date.now()));
$('#nav').hidden = true;
renderAll();
if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    S.session = session;
    if (event === 'PASSWORD_RECOVERY') {
      S.recovering = true;
      overlay(`<h3>Choose a new password</h3><form id="f-newpass"><label>New password<input id="np-pass" required type="password" minlength="8" autocomplete="new-password"></label><button class="red" type="submit">Save password</button></form>`);
    }
    if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) setTimeout(reload, 0);
  });
}
