// Personal spending log. PRIVATE to one person on purpose: it is never sent with the
// shared trip code, never included in the pins Export file and never visible through
// view-only share links.
// Optional sync between ONE person's own devices uses a separate secret "spending code".
// Entries are encrypted on the device (AES-GCM, key derived from the code) before upload,
// and stored under a namespace also derived from the code, so the server holds only
// scrambled text and never sees the code. Same trip_get/trip_put functions as the pins.
import { rpc, isConfigured, syncRows, onSyncTick } from './sync.js?v=202612092244';

const KEY = 'cm-trip-map-expenses';
const SET_KEY = 'cm-trip-map-expenses-set';
const CODE_KEY = 'cm-trip-map-expenses-code';
const TOMB_KEY = 'cm-trip-map-expenses-deleted';   // { id: deletedAtMs }
const KNOWN_KEY = 'cm-trip-map-expenses-known';    // { id: updatedAtMs the server has }
const RATE_ID = '__rate';                          // the baht rate syncs as one extra row
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DEFAULT_RATE = 7.8;   // Thai baht per 1 Malaysian ringgit; an estimate, editable in the panel

export const XCATS = {
  food: { label: 'Food', c: 'eat' },
  drinks: { label: 'Cafés & drinks', c: 'cafe' },
  transport: { label: 'Getting around', c: 'other' },
  stay: { label: 'Accommodation', c: 'stay' },
  fun: { label: 'Sights & activities', c: 'see' },
  shop: { label: 'Shopping', c: 'shop' },
  flights: { label: 'Flights', c: 'night' },
  misc: { label: 'Everything else', c: 'nature' },
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let items = [];
let rate = DEFAULT_RATE;
let rateAt = 0;       // when the rate was last changed by hand (0 = still the default)
let budget = 0;       // whole-trip budget in MYR (0 = not set); syncs with the rate
let lastCur = 'THB';
// My part of each shared bill (js/bills.js), handed in by app.js. They count as spending here
// but live in the shared ledger, so they are shown read-only and never stored in this log.
let sharesFn = () => [];
export const setShares = fn => { sharesFn = fn; };
const billRows = () => sharesFn().map(s => ({ id: 'bill:' + s.id, amount: s.amount, cur: s.cur, what: s.what, cat: XCATS[s.cat] ? s.cat : 'misc', date: s.date, shared: false, plan: false, createdAt: s.createdAt, bill: s }));

function clean(x) {
  const amount = Math.round(+x?.amount * 100) / 100;
  if (!x || !isFinite(amount) || amount <= 0) return null;
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId(),
    amount, cur: x.cur === 'MYR' ? 'MYR' : 'THB',
    what: typeof x.what === 'string' ? x.what.trim().slice(0, 80) : '',
    cat: XCATS[x.cat] ? x.cat : 'misc',
    date: DATE_RE.test(x.date) ? x.date : today(),
    shared: !!x.shared,   // a bill split in two: the full amount is typed, half counts as mine
    plan: !!x.plan,       // an estimate made before the trip, not money spent yet
    createdAt: +x.createdAt || Date.now(),
    updatedAt: +x.updatedAt || +x.createdAt || Date.now(),
  };
}
export function load() {
  try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { items = []; }
  items = (Array.isArray(items) ? items : []).map(clean).filter(Boolean);
  try {
    const s = JSON.parse(localStorage.getItem(SET_KEY) || '{}');
    if (+s.rate > 0) rate = +s.rate;
    rateAt = +s.rateAt || 0;
    if (+s.budget > 0) budget = +s.budget;
    if (s.cur === 'MYR' || s.cur === 'THB') lastCur = s.cur;
  } catch {}
}
function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    localStorage.setItem(SET_KEY, JSON.stringify({ rate, rateAt, budget, cur: lastCur }));
    return true;
  } catch { return false; }
}
function persist() { const ok = store(); schedule(); return ok; }
export const count = () => items.length;
export const toMYR = x => (x.cur === 'MYR' ? x.amount : x.amount / rate);
export const mine = x => toMYR(x) * (x.shared ? 0.5 : 1);   // my share, in ringgit
export const sum = list => list.reduce((t, x) => t + mine(x), 0);
const num = (n, dp) => n.toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const rm = n => 'RM ' + num(n, 2);
const money = x => (x.cur === 'MYR' ? rm(x.amount) : '฿' + num(x.amount, x.amount % 1 ? 2 : 0));
function dayLabel(iso) {
  const d = new Date(iso + 'T12:00:00');
  return iso === today() ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/* ---------- used by the Money screen (js/money.js) ---------- */
export const entries = () => items;
export const myBillRows = () => billRows();
export const getRate = () => rate;
export const rateChangedAt = () => rateAt;
export const getBudget = () => budget;
export function setRate(r) { if (Math.abs(r - rate) < 1e-9) return; rate = r; rateAt = Date.now(); persist(); }
export function setBudget(b) { budget = Math.round(b); rateAt = Date.now(); persist(); }
export const lastCurrency = () => lastCur;
// Add or replace a private entry (fields as in clean()); returns it or null.
export function saveEntry(x, prevId) {
  const prev = prevId ? items.find(y => y.id === prevId) : null;
  const e = clean({ ...x, id: prev?.id, createdAt: prev?.createdAt, updatedAt: Date.now() });
  if (!e) return null;
  items = prev ? items.map(y => (y.id === prev.id ? e : y)) : [...items, e];
  lastCur = e.cur; persist();
  return e;
}
// Delete a private entry; returns a function that undoes it.
export function deleteEntry(id) {
  const x = items.find(y => y.id === id); if (!x) return null;
  items = items.filter(y => y !== x); const tb = read(TOMB_KEY, {}); tb[x.id] = Date.now(); write(TOMB_KEY, tb); persist();
  return () => { const t2 = read(TOMB_KEY, {}); delete t2[x.id]; write(TOMB_KEY, t2); items = [...items, { ...x, updatedAt: Date.now() }]; persist(); };
}

/* ---------- panel ---------- */
// What this device's person spent on one day, for the end-of-day recap ('' when nothing).
export function spentOn(iso) {
  const list = [...items.filter(x => !x.plan), ...billRows()].filter(x => x.date === iso);
  return list.length ? rm(sum(list)) : '';
}

// The same entries as a list for the recap: [{ what, text, total }] (nothing planned; total = my share in RM).
export function spentList(iso) {
  return [...items.filter(x => !x.plan), ...billRows()].filter(x => x.date === iso)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(x => ({ what: x.what || XCATS[x.cat]?.label || 'Spending', text: money(x) + (x.shared ? ' (half counts)' : ''), total: mine(x) }));
}

const parseNum = s => +String(s).replace(/[,\s]/g, '').replace(/^(rm|฿)/i, '');

// Returns true when it handled the form submit.
export function onSubmit(form, ctx) {
  const $ = id => form.querySelector(id) || document.querySelector(id);
  const amount = parseNum($('#x-amount').value);
  if (!isFinite(amount) || amount <= 0) { ctx.toast('Type an amount first'); $('#x-amount').focus(); return true; }
  const prev = ctx.view.edit ? items.find(x => x.id === ctx.view.edit) : null;
  const pick = n => form.querySelector(`[name="${n}"]:checked`)?.value;
  const x = clean({ id: prev?.id, createdAt: prev?.createdAt, amount, cur: pick('x-cur') || lastCur, what: $('#x-what').value, cat: pick('x-cat') || 'misc', date: $('#x-date').value, shared: $('#x-shared').checked, plan: $('#x-plan').checked, updatedAt: Date.now() });
  if (!x) return true;
  items = prev ? items.map(y => (y.id === prev.id ? x : y)) : [...items, x];
  lastCur = x.cur;
  ctx.view.edit = null; ctx.view.adding = false; ctx.view.again = null;
  ctx.toast(persist() ? (prev ? 'Saved' : x.plan ? `Planned ${money(x)}` : `Added ${money(x)}`) : 'Couldn’t save in this browser');
  ctx.rerender();
  return true;
}

// Returns true when the click was for the spending panel.
export function onClick(t, ctx) {
  if (t.closest('[data-xbills]')) { ctx.view.adding = false; ctx.openBills(); return true; }
  const ag = t.closest('[data-xagain]');
  if (ag) { ctx.view.again = ag.dataset.xagain; ctx.view.adding = true; ctx.view.edit = null; ctx.rerender(); return true; }
  if (t.closest('[data-xadd]')) { ctx.view.adding = true; ctx.view.edit = null; ctx.view.again = null; ctx.rerender(); document.querySelector('#x-amount')?.focus(); return true; }
  if (t.closest('[data-xmove]')) {
    const old = items.filter(x => x.shared && !x.plan);
    if (!old.length || !ctx.moveSplit(old)) return true;   // moveSplit explains itself when it can't
    const tb = read(TOMB_KEY, {}); for (const x of old) tb[x.id] = Date.now(); write(TOMB_KEY, tb);
    items = items.filter(x => !old.includes(x)); persist(); ctx.rerender();
    ctx.toast(`Moved ${old.length} to Shared bills`);
    return true;
  }
  const ed = t.closest('[data-xedit]');
  if (ed) { ctx.view.edit = ed.dataset.xedit; ctx.view.adding = false; ctx.rerender(); document.querySelector('#x-amount')?.focus(); return true; }
  if (t.closest('[data-xcancel]')) { ctx.view.edit = null; ctx.view.adding = false; ctx.view.again = null; ctx.rerender(); return true; }
  const del = t.closest('[data-xdel]');
  if (del) {
    const x = items.find(y => y.id === del.dataset.xdel); if (!x) return true;
    items = items.filter(y => y !== x); const tb = read(TOMB_KEY, {}); tb[x.id] = Date.now(); write(TOMB_KEY, tb); persist();
    if (ctx.view.edit === x.id) ctx.view.edit = null;
    ctx.rerender();
    ctx.toastAction(`Deleted ${money(x)}`, 'Undo', () => { const t2 = read(TOMB_KEY, {}); delete t2[x.id]; write(TOMB_KEY, t2); items = [...items, { ...x, updatedAt: Date.now() }]; persist(); ctx.rerender(); });
    return true;
  }
  if (t.closest('[data-xnewcode]')) { setCode(newCode()); ctx.rerender(); ctx.toast('Spending sync is on. Now link your other device.'); return true; }
  if (t.closest('[data-xjoin]')) {
    const inp = document.querySelector('#x-code');
    const pre = prefillFrom(inp.value);
    if (pre) {
      const n = addPrefill(pre);
      if (!n) { ctx.toast('That pre-fill code didn’t work, or it’s already added.'); return true; }
      schedule(); ctx.rerender(); ctx.toast('Added to your private spending'); return true;
    }
    if (!setCode(codeFrom(inp.value))) { ctx.toast('That code looks too short. It has 24 letters and numbers.'); inp.focus(); return true; }
    ctx.rerender(); ctx.toast('Linked. Fetching your spending…'); return true;
  }
  const cp = t.closest('[data-xcopy]');
  if (cp) { cp.dataset.xcopy === 'link' ? ctx.copyText(joinLink(), 'Private link') : ctx.copyText(fmtCode(getCode()), 'Spending code'); return true; }
  if (t.closest('[data-xsyncnow]')) { syncNow(); return true; }
  if (t.closest('[data-xunlink]')) {
    t.closest('.row').innerHTML = `<span style="font-weight:700;align-self:center">Stop syncing spending on this device? Entries stay here.</span><button type="button" class="btn danger" data-xunlinkyes>Stop syncing</button><button type="button" class="btn ghost" data-xcancel>Keep</button>`;
    return true;
  }
  if (t.closest('[data-xunlinkyes]')) { clearCode(); ctx.rerender(); ctx.toast('Spending sync stopped on this device'); return true; }
  if (t.closest('[data-xcsv]')) { downloadCSV(); ctx.toast('Spending saved as a CSV file'); return true; }
  return false;
}

export function onChange(t, ctx) {
  if (t.id === 'x-budget') {
    const b = t.value.trim() ? parseNum(t.value) : 0;
    if (isFinite(b) && b >= 0 && b < 1e7) { budget = Math.round(b); rateAt = Date.now(); persist(); ctx.toast(budget ? `Trip budget set to ${rm(budget)}` : 'Trip budget removed'); }
    else ctx.toast('That budget doesn’t look right');
    keepForm(ctx.rerender);
    return true;
  }
  if (t.id !== 'x-rate') return false;
  const r = parseNum(t.value);
  if (isFinite(r) && r > 0.01 && r < 1000) { rate = Math.round(r * 1000) / 1000; rateAt = Date.now(); persist(); ctx.toast(`Baht now converts at ${num(rate, 2)} per RM`); }
  else ctx.toast('That rate doesn’t look right');
  keepForm(ctx.rerender);
  return true;
}

export function downloadCSV() {
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [...items, ...billRows()].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map(x => [x.date, q(x.what), q(XCATS[x.cat].label), x.plan ? 'Planned' : x.bill ? 'Shared bill (my part)' : 'Spent', x.amount.toFixed(2), x.cur, x.shared ? 'yes' : 'no', mine(x).toFixed(2)].join(','));
  const csv = ['Date,What,Category,Type,Amount,Currency,Split in two,My share in MYR', ...rows].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `chiang-mai-spending-${today()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- private sync between one person's own devices ---------- */
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const fmtCode = c => normCode(c).replace(/(.{4})(?=.)/g, '$1-');
const codeFrom = raw => { const m = String(raw).match(/#spend=([A-Za-z0-9-]+)/); return m ? m[1] : raw; };
const canSync = () => isConfigured() && !!globalThis.crypto?.subtle;
export function getCode() { const c = read(CODE_KEY, ''); return typeof c === 'string' ? c : ''; }
function newCode() { return [...crypto.getRandomValues(new Uint8Array(24))].map(b => ALPHABET[b % ALPHABET.length]).join(''); }
const joinLink = () => `${location.origin}${location.pathname}#spend=${fmtCode(getCode())}`;

let hooks = null, timer = null, running = false, again = false;
let status = { state: 'off', at: 0, msg: '' };
function setStatus(state, msg = '') {
  status = { state, at: state === 'ok' ? Date.now() : status.at, msg };
  const el = document.querySelector('#x-syncst'); if (el) el.innerHTML = statusHTML();
}
function statusHTML() {
  const t = status.state === 'ok' ? 'Up to date on your devices' : status.state === 'syncing' ? 'Syncing…' : status.state === 'error' ? esc(status.msg) : 'Waiting to sync';
  return `<b class="xst ${status.state}"></b>${t}`;
}
export const linkCode = c => setCode(c);
function setCode(c) {
  const n = normCode(c);
  if (n.length < 20 || !canSync()) return false;
  write(CODE_KEY, n); write(KNOWN_KEY, {});
  syncNow();
  return true;
}
function clearCode() {
  try { localStorage.removeItem(CODE_KEY); localStorage.removeItem(KNOWN_KEY); } catch {}
  status = { state: 'off', at: 0, msg: '' };
}
function schedule(ms = 800) { if (!canSync() || !getCode() || !hooks) return; clearTimeout(timer); timer = setTimeout(syncNow, ms); }

// Both the storage namespace and the encryption key come from the code, so the server gets neither the code nor readable data.
const te = new TextEncoder(), td = new TextDecoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let keyCache = null;
async function keysFor(code) {
  if (keyCache?.code === code) return keyCache;
  const raw = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = te.encode('cm-trip-map-spend-v1');
  const nsBits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('namespace') }, raw, 128);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('aes-gcm') }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const ns = 'S' + [...new Uint8Array(nsBits)].map(b => b.toString(16).padStart(2, '0')).join('');
  return (keyCache = { code, ns, key });
}
async function seal(key, id, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(id) }, key, te.encode(JSON.stringify(obj)));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}
async function unseal(key, id, d) {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv), additionalData: te.encode(id) }, key, unb64(d.ct));
    return JSON.parse(td.decode(pt));
  } catch { return null; }   // not ours or damaged: ignore the row
}

export async function syncNow() {
  const code = getCode();
  if (!canSync() || !code) return;
  if (running) { again = true; return; }
  running = true; setStatus('syncing');
  try {
    const { ns, key } = await keysFor(code);
    await syncRows({ ns, tombKey: TOMB_KEY, known: read(KNOWN_KEY, {}), saveKnown: k => write(KNOWN_KEY, k),
      get: () => (rateAt ? [...items, { id: RATE_ID, rate, budget, updatedAt: rateAt }] : items),
      put: rows => {
        if (getCode() !== code) return;   // unlinked while this was running
        const rr = rows.find(x => x.id === RATE_ID);
        if (rr && +rr.rate > 0) { rate = +rr.rate; rateAt = rr.updatedAt; budget = +rr.budget > 0 ? +rr.budget : 0; }
        items = rows.filter(x => x.id !== RATE_ID).map(clean).filter(Boolean);
        store(); hooks?.onChange?.();
      },
      open: (id, d) => (d.ct ? unseal(key, id, d) : null),
      seal: (id, x) => seal(key, id, x) });
    setStatus('ok');
  } catch (e) {
    const offline = e.name === 'AbortError' || e instanceof TypeError || !navigator.onLine;
    setStatus('error', offline ? 'Offline. Saved on this device; it will sync when you’re back online.'
      : e.status === 404 ? 'Sync server is missing its setup.' : `Sync failed: ${e.message}`);
  } finally {
    running = false;
    if (again) { again = false; schedule(300); }
  }
}

// h.onChange: another device changed the log. h.onJoined: this device was just linked by a #spend= link.
export function startSync(h) {
  hooks = h;
  onSyncTick(syncNow);
  if (addFromLink()) { h.onPrefill?.(); schedule(1500); }
  const m = location.hash.match(/^#spend=([A-Za-z0-9-]+)$/);
  if (m) {
    history.replaceState(null, '', location.pathname + location.search);   // keep the secret out of the address bar
    if (normCode(m[1]) !== getCode() && setCode(m[1])) { h.onJoined?.(); return; }
  }
  if (canSync() && getCode()) syncNow();
}

// Re-render without losing what is being typed in the add form.
export function keepForm(rerender) {
  const ids = ['x-amount', 'x-cur', 'x-what', 'x-cat', 'x-date', 'x-code'], boxes = ['x-shared', 'x-plan'];
  const vals = ids.map(id => document.getElementById(id)?.value), on = boxes.map(id => document.getElementById(id)?.checked), focus = document.activeElement?.id;
  rerender();
  ids.forEach((id, i) => { const el = document.getElementById(id); if (el && vals[i] != null) el.value = vals[i]; });
  boxes.forEach((id, i) => { const el = document.getElementById(id); if (el && on[i] != null) el.checked = on[i]; });
  if (ids.includes(focus)) document.getElementById(focus)?.focus();
}

// A private "pre-fill" link:  …/#addspend=<base64url JSON {budget?, items:[…]}>.
// Lets entries be handed to a device without ever putting amounts in this public code.
// Entries carry fixed ids, so opening the same link twice does not duplicate them.
function addFromLink() {
  const m = location.hash.match(/^#addspend=([A-Za-z0-9_-]+)$/);
  if (!m) return 0;
  history.replaceState(null, '', location.pathname + location.search);
  return addPrefill(m[1]);
}
// The same pre-fill, pasted as a bare code (handy in the iPhone home-screen app, which links can't open).
const prefillFrom = raw => (String(raw).match(/(?:#addspend=)?(eyJ[A-Za-z0-9_-]{20,})/) || [])[1] || '';
function addPrefill(code) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    const have = new Set(items.map(x => x.id)), tombs = read(TOMB_KEY, {});
    const fresh = (Array.isArray(data.items) ? data.items : []).slice(0, 50)
      .map(x => clean({ ...x, createdAt: Date.now(), updatedAt: Date.now() })).filter(x => x && !have.has(x.id) && !(x.id in tombs));
    const setBudget = +data.budget > 0 && !budget;
    if (setBudget) { budget = Math.round(+data.budget); rateAt = Date.now(); }
    items = [...items, ...fresh];
    store();
    return fresh.length + (setBudget ? 1 : 0);
  } catch { return 0; }
}

export function syncHTML() {
  if (!canSync()) return '';
  if (!getCode()) return `<div class="xsync">
    <span class="l golabel">My spending on my devices</span>
    <p class="fine">See your private spending on your phone and laptop. It uses its own secret code, separate from the trip code, and entries are encrypted before they leave this device.</p>
    <div class="row"><button type="button" class="btn" data-xnewcode>Turn on private sync</button></div>
    <div class="xline xjoin"><input class="xin" id="x-code" type="text" placeholder="Or paste a spending code, link or pre-fill code" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Spending code, link or pre-fill code"><button type="button" class="btn ghost" data-xjoin>Link</button></div>
  </div>`;
  return `<div class="xsync">
    <span class="l golabel">My spending on my devices</span>
    <p class="xstline" id="x-syncst">${statusHTML()}</p>
    <p class="fine">Linked by its own secret code (not the trip code), and encrypted before it leaves this device. “Copy link for my device” above already includes it.</p>
    <div class="row"><button type="button" class="btn ghost" data-xcopy="code">Copy spending code</button><button type="button" class="btn ghost" data-xsyncnow>Sync now</button></div>
    <div class="row"><button type="button" class="btn ghost" data-xunlink>Stop syncing on this device</button></div>
  </div>`;
}
