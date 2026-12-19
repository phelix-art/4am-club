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
  cart: ls.get('4am-cart', []), aTab: 'members', devoSel: null, recovering: false,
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
  if (S.myApp?.status === 'approved' || S.admin) { const r = await sb.rpc('get_private_link'); S.privateLink = r.data || ''; }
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
async function reload() { await loadPublic(); await loadMine(); await loadAdmin(); S.ready = true; renderAll(); }

/* ---------- routing ---------- */
const views = ['home', 'shop', 'membership', 'devotion', 'admin'];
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
const approved = () => S.myApp?.status === 'approved';
function stage() { if (!S.me) return 0; if (approved()) return 4; if (S.myApp && S.myApp.status !== 'rejected') return 3; if (liveOrders().length) return 2; return 1; }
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

function renderSteps() {
  const st = stage();
  const L = [['Create account', 'Your details'], ['Join community', 'WhatsApp link'], ['Buy merch', 'At least one item'], ['Private membership', 'Fee and approval']];
  $('#steps').innerHTML = L.map((l, i) => `<div class="${i < st ? 'done' : i === st ? 'now' : ''}"><b>${l[0]}</b>${i < st ? 'Done' : l[1]}</div>`).join('');
  const c = $('#h-cta');
  if (!S.session) c.innerHTML = '<button class="red" data-go="signup">Create account</button><a class="btn ghost" href="#devotion">Read today\'s devotion</a>';
  else c.innerHTML = `<a class="btn red" href="#${st < 2 ? 'shop' : 'membership'}">${st < 2 ? 'Shop merch' : st < 4 ? 'Private membership' : 'Open private group'}</a><a class="btn ghost" href="#devotion">Today's devotion</a>`;
  $('#h-title').textContent = S.me ? 'Welcome back, ' + ((S.me.full_name || 'friend').split(' ')[0]) : 'Rise with the 4 AM club';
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
    <p class="small mute" style="margin-top:14px">${approved() ? 'You are a private member.' : liveOrders().length ? 'Next: apply for private membership.' : 'Next: pick a piece of merch to unlock private membership.'}</p>
    <button class="ghost sm" id="edit-acct">Edit details</button></div>`;
}

function myAlerts() {
  const a = [];
  if (!S.me) return a;
  if (approved()) a.push('Your private membership is approved. Your group link is on the membership page.');
  else if (S.myApp?.status === 'rejected') a.push('Your membership application needs attention: ' + (S.myApp.note || 'please contact an admin.'));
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
    return `<div class="card">${art(x.kind, x.color || '#111')}<div class="b">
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
  const acc = !!S.me, merch = liveOrders().length > 0, app = S.myApp;
  const reqs = [[acc, 'A 4 AM account', '<a href="#home">Create one</a>'], [merch, 'At least one merch order', '<a href="#shop">Shop merch</a>'], [app && app.status !== 'rejected', 'Application fee of ' + money(fee()), 'Paid when you apply below']];
  $('#req').innerHTML = reqs.map(r => `<div class="${r[0] ? 'y' : ''}"><i>${r[0] ? '✓' : ''}</i><span><b>${r[1]}</b><br><span class="small mute">${r[0] ? 'Done' : r[2]}</span></span></div>`).join('');
  const a = $('#m-action');
  if (approved()) a.innerHTML = '';
  else if (!acc) a.innerHTML = '<a class="btn red" href="#home">Create account first</a>';
  else if (!merch) a.innerHTML = '<a class="btn red" href="#shop">Buy merch first</a>';
  else if (app && app.status !== 'rejected') a.innerHTML = '<p class="mute">Application sent. An admin will confirm your payment and approve you.</p>';
  else a.innerHTML = `<button class="red" id="apply">Pay ${money(fee())} and apply</button>`;
  const s = $('#m-status'), link = safeUrl(S.privateLink);
  s.innerHTML = approved() ? `<h3>You're a private member</h3><p>Approved ${when(app.decided_at)}.</p>${link ? `<a class="btn red" href="${esc(link)}" target="_blank" rel="noopener">Join the private WhatsApp group</a>` : '<p class="mute">Your admin will add the group link here shortly.</p>'}`
    : app ? `<h3>Application</h3><p>Sent ${when(app.created_at)} with payment reference <b>${esc(app.ref)}</b>.</p><p>${statusTag(app.status)}</p>${app.note ? `<p class="mute">${esc(app.note)}</p>` : ''}`
      : `<h3>How it works</h3><p>1. Order at least one piece of merch.</p><p>2. Send the ${money(fee())} application fee by Mobile Money and enter the reference.</p><p>3. An admin confirms both payments, then your private group link appears here.</p>`;
}

function renderDevo() {
  const d = S.devos, t = today();
  const pick = d.find(x => x.day === S.devoSel) || d.find(x => x.day === t) || d.find(x => x.day < t) || d[d.length - 1];
  const el = $('#devo');
  if (!pick) el.innerHTML = '<h2>Daily devotion</h2><div class="empty">Today\'s devotion hasn\'t been posted yet.</div>';
  else el.innerHTML = `<p class="mute">${esc(niceDate(pick.day))}${pick.day === t ? ' · Today' : ''}</p><h1>${esc(pick.title)}</h1>
    ${pick.verse || pick.ref ? `<blockquote>${esc(pick.verse)}<cite>${esc(pick.ref)}</cite></blockquote>` : ''}
    <div class="body">${esc(pick.body)}</div>${pick.prayer ? `<h3 style="margin-top:24px">Prayer</h3><p class="body">${esc(pick.prayer)}</p>` : ''}`;
  $('#arch').innerHTML = d.filter(x => x.day <= t).slice(0, 14).map(x => `<a href="#devotion" data-devo="${esc(x.day)}">${esc(x.title)}<span>${esc(niceDate(x.day))}</span></a>`).join('') || '<p class="mute">Nothing yet.</p>';
}

function renderAdmin() {
  if (!S.admin) return;
  const appOf = id => S.apps.find(a => a.user_id === id);
  $('#t-members').innerHTML = `<thead><tr><th>Name</th><th>Phone</th><th>Joined</th><th>Orders</th><th>Application</th><th></th></tr></thead><tbody>${S.members.length ? S.members.map(m => {
    const os = S.allOrders.filter(o => o.user_id === m.id && o.status !== 'cancelled'), paid = os.filter(o => o.status === 'confirmed'), ap = appOf(m.id);
    return `<tr><td><b>${esc(m.full_name)}</b>${m.is_admin ? ' <span class="tag">Admin</span>' : ''}<br><span class="small mute">${esc(m.email || '')}</span></td><td>${esc(m.phone)}</td><td>${when(m.created_at)}</td><td>${os.length} (${paid.length} paid)</td>
    <td>${ap ? statusTag(ap.status) + '<br><span class="small">Ref ' + esc(ap.ref) + ' · ' + money(ap.fee) + '</span>' : '<span class="mute">None</span>'}</td>
    <td>${ap && ap.status === 'pending' ? `<div class="row"><button class="red sm" data-approve="${esc(m.id)}">Approve</button><button class="ghost sm" data-reject="${esc(m.id)}">Decline</button></div>` : ''}</td></tr>`;
  }).join('') : '<tr><td colspan="6" class="mute">No members yet.</td></tr>'}</tbody>`;
  const who = id => S.members.find(m => m.id === id) || {};
  $('#t-orders').innerHTML = `<thead><tr><th>Date</th><th>Member</th><th>Items</th><th>Total</th><th>Reference</th><th>Status</th><th></th></tr></thead><tbody>${S.allOrders.length ? S.allOrders.map(o => `<tr><td>${when(o.created_at)}</td><td>${esc(who(o.user_id).full_name)}<br><span class="small mute">${esc(who(o.user_id).phone)}</span></td><td>${itemsText(o.items)}</td><td>${money(o.total)}</td><td>${esc(o.ref)}</td><td>${statusTag(o.status)}</td>
    <td>${o.status === 'pending' ? `<div class="row"><button class="red sm" data-oconf="${esc(o.id)}">Mark paid</button><button class="ghost sm" data-ocan="${esc(o.id)}">Cancel</button></div>` : ''}</td></tr>`).join('') : '<tr><td colspan="7" class="mute">No orders yet.</td></tr>'}</tbody>`;
  $('#l-merch').innerHTML = S.merch.map(x => `<div class="row panel" style="margin-bottom:8px;justify-content:space-between"><span><b>${esc(x.name)}</b> ${money(x.price)} ${x.sold_out ? '<span class="tag">Sold out</span>' : ''}</span><span class="row"><button class="ghost sm" data-medit="${esc(x.id)}">Edit</button><button class="ghost sm" data-mdel="${esc(x.id)}">Delete</button></span></div>`).join('') || '<div class="empty">No items yet.</div>';
  $('#l-devos').innerHTML = S.devos.map(x => `<div class="row panel" style="margin-bottom:8px;justify-content:space-between"><span><b>${esc(x.title)}</b><br><span class="small mute">${esc(niceDate(x.day))}</span></span><span class="row"><button class="ghost sm" data-dedit="${esc(x.day)}">Edit</button><button class="ghost sm" data-ddel="${esc(x.day)}">Delete</button></span></div>`).join('') || '<div class="empty">No devotions yet.</div>';
  $('#l-notes').innerHTML = S.notes.map(x => `<div class="notice"><b>${esc(x.title)}</b><br>${esc(x.body)}<br><small>${when(x.created_at)}</small> <button class="ghost sm" data-ndel="${esc(x.id)}">Delete</button></div>`).join('') || '<div class="empty">No notices yet.</div>';
}
function fillSettings() {
  const c = S.cfg, set = (id, v) => { const e = $(id); if (document.activeElement !== e) e.value = v ?? ''; };
  set('#fs-comm', c.community_link); set('#fs-fee', c.fee ?? 10); set('#fs-momo', c.momo); set('#fs-momoname', c.momo_name); set('#fs-paynote', c.pay_note); set('#fs-priv', S.privSettings.private_link);
}
function renderAll() { renderWho(); renderSteps(); renderAcct(); renderNotes(); renderShop(); renderMembership(); renderDevo(); renderAdmin(); if (S.aTab === 'settings') fillSettings(); route(); }

function payBox(total, what) {
  const c = S.cfg;
  return `<div class="panel" style="background:#0b0b0b;margin:12px 0"><p style="margin:0">Send <b>${money(total)}</b> ${what} by Mobile Money to<br><b>${esc(c.momo || 'number coming soon')}</b>${c.momo_name ? ' (' + esc(c.momo_name) + ')' : ''}</p>${c.pay_note ? `<p class="small mute" style="margin:8px 0 0">${esc(c.pay_note)}</p>` : ''}</div>`;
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
    if (await run(btn, () => sb.rpc('place_order', { p_items: items, p_ref: $('#pay-ref').value.trim() }), 'Order placed. An admin will confirm your payment.')) {
      S.cart = []; ls.set('4am-cart', []); closeOv(); await reload();
    }
  }
  if (f.id === 'f-app') {
    if (await run(btn, () => sb.rpc('apply_membership', { p_ref: $('#app-ref').value.trim() }), 'Application sent')) { closeOv(); await reload(); }
  }
  if (f.id === 'f-merch') {
    const id = $('#fm-id').value;
    const row = { name: $('#fm-name').value.trim(), price: Number($('#fm-price').value) || 0, kind: $('#fm-kind').value, color: $('#fm-color').value, sizes: $('#fm-sizes').value.split(',').map(s => s.trim()).filter(Boolean), description: $('#fm-desc').value.trim(), sold_out: $('#fm-out').checked, sort: Number($('#fm-sort').value) || 0 };
    if (await run(btn, () => id ? sb.from('merch').update(row).eq('id', id) : sb.from('merch').insert(row), 'Item saved')) { f.reset(); $('#fm-id').value = ''; $('#fm-h').textContent = 'Add an item'; await reload(); }
  }
  if (f.id === 'f-devo') {
    const row = { day: $('#fd-date').value, title: $('#fd-title').value.trim(), ref: $('#fd-ref').value.trim(), verse: $('#fd-verse').value.trim(), body: $('#fd-body').value.trim(), prayer: $('#fd-prayer').value.trim() };
    if (await run(btn, () => sb.from('devotions').upsert(row), 'Devotion published')) { f.reset(); $('#fd-date').value = today(); await reload(); }
  }
  if (f.id === 'f-note') {
    if (await run(btn, () => sb.from('notices').insert({ title: $('#fn-title').value.trim(), body: $('#fn-body').value.trim() }), 'Notice posted')) { f.reset(); await reload(); }
  }
  if (f.id === 'f-set') {
    const ok = await run(btn, async () => {
      const a = await sb.from('settings').update({ community_link: $('#fs-comm').value.trim(), fee: Number($('#fs-fee').value) || 0, momo: $('#fs-momo').value.trim(), momo_name: $('#fs-momoname').value.trim(), pay_note: $('#fs-paynote').value.trim() }).eq('id', 1);
      if (a.error) return a;
      return sb.from('private_settings').update({ private_link: $('#fs-priv').value.trim() }).eq('id', 1);
    }, 'Settings saved');
    if (ok) await reload();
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
  if (t.id === 'apply') overlay(`<h3>Apply for private membership</h3>${payBox(fee(), 'as your application fee')}<form id="f-app"><label>Mobile Money transaction ID<input id="app-ref" required></label><div class="row"><button class="red" type="submit">Send application</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
  if (d.devo) { S.devoSel = d.devo; renderDevo(); scrollTo(0, 0); }
  if (t.closest('#asub') && d.a) { S.aTab = d.a; $$('#asub button').forEach(b => b.classList.toggle('on', b === t)); $$('.apane').forEach(p => p.classList.toggle('on', p.id === 'a-' + d.a)); if (d.a === 'settings') fillSettings(); }
  if (d.approve) {
    const ok = await run(t, async () => {
      const a = await sb.from('applications').update({ status: 'approved', note: '', decided_at: new Date().toISOString() }).eq('user_id', d.approve);
      if (a.error) return a;
      return sb.from('orders').update({ status: 'confirmed' }).eq('user_id', d.approve).eq('status', 'pending');
    }, S.privSettings.private_link ? 'Approved. Their private group link is now showing.' : 'Approved. Add the private link in Settings so they can see it.');
    if (ok) await reload();
  }
  if (d.reject && await run(t, () => sb.from('applications').update({ status: 'rejected', note: 'Payment could not be confirmed. Please check your reference and apply again.', decided_at: new Date().toISOString() }).eq('user_id', d.reject), 'Application declined')) await reload();
  if ((d.oconf || d.ocan) && await run(t, () => sb.from('orders').update({ status: d.oconf ? 'confirmed' : 'cancelled' }).eq('id', d.oconf || d.ocan))) await reload();
  if (d.medit) {
    const x = S.merch.find(m => m.id === d.medit); if (!x) return;
    $('#fm-id').value = x.id; $('#fm-name').value = x.name; $('#fm-price').value = x.price; $('#fm-kind').value = x.kind; $('#fm-color').value = x.color; $('#fm-sizes').value = (x.sizes || []).join(', '); $('#fm-desc').value = x.description || ''; $('#fm-out').checked = !!x.sold_out; $('#fm-sort').value = x.sort || 0; $('#fm-h').textContent = 'Edit item'; $('#fm-name').focus();
  }
  if (t.id === 'fm-reset') { $('#f-merch').reset(); $('#fm-id').value = ''; $('#fm-h').textContent = 'Add an item'; }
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

/* ---------- boot ---------- */
$('#fd-date').value = today();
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
