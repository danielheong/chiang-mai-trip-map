// Trip essentials: where you're staying (with the address in Thai to show a driver), flights,
// booking references and emergency numbers. Saved on the device, so it works offline.
//
// Sync: if the trip is synced, the card is encrypted in the browser with a key derived from
// the trip code and stored under a separate, derived namespace. So every device with the trip
// code gets it, the server can't read it, and view-only links (which read the pin rows of the
// real trip code) never include it.
import { rpc, isConfigured, getCode, onSyncTick } from './sync.js?v=202612092348';

const KEY = 'cm-trip-map-essentials';
const ROW = '__ess';
// Bumped when fields are added. An older app version drops fields it doesn't know when it pulls the synced
// copy, and afterwards the copy looks up to date, so the full one would never come back. A device below this
// schema takes the server's copy once even when the timestamps are equal. (2 = flight and check-in times, 29 Nov 2026;
// 3 = a list of stays, each linked to its pin, 30 Nov 2026.)
const SCHEMA_KEY = 'cm-trip-map-essentials-schema', SCHEMA = 3;
const stale = () => { try { return +(localStorage.getItem(SCHEMA_KEY) || 0) < SCHEMA; } catch { return false; } };
const fresh = () => { try { localStorage.setItem(SCHEMA_KEY, String(SCHEMA)); } catch {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const date = v => (DATE_RE.test(v) ? v : ''), time = v => (TIME_RE.test(v) ? v : '');

// One stay: a hotel for some nights, linked to its pin on the map (pin = place id, '' = not linked yet).
const STAY_KEYS = ['name', 'addr', 'thai', 'phone', 'checkIn', 'checkOut', 'checkInTime', 'checkOutTime', 'ref'];
function cleanStay(x) {
  x = x && typeof x === 'object' ? x : {};
  const st = { pin: str(x.pin, 64), name: str(x.name, 80), addr: str(x.addr, 240), thai: str(x.thai, 240), phone: str(x.phone, 40),
    checkIn: date(x.checkIn), checkOut: date(x.checkOut), checkInTime: time(x.checkInTime), checkOutTime: time(x.checkOutTime), ref: str(x.ref, 60) };
  return st.pin || st.name || st.addr || st.thai || st.phone || st.checkIn || st.ref ? st : null;
}
function clean(d) {
  d = d && typeof d === 'object' ? d : {};
  // Up to schema 2 there was one stay in flat fields; they become the first stay.
  const legacy = { name: d.stayName, addr: d.stayAddr, thai: d.stayThai, phone: d.stayPhone, checkIn: d.checkIn, checkOut: d.checkOut, checkInTime: d.checkInTime, checkOutTime: d.checkOutTime, ref: d.stayRef };
  const stays = (Array.isArray(d.stays) ? d.stays : [legacy]).map(cleanStay).filter(Boolean).slice(0, 8)
    .sort((a, b) => (a.checkIn || '9') .localeCompare(b.checkIn || '9'));
  const s0 = stays[0] || {};
  const extra = (Array.isArray(d.extra) ? d.extra : []).map(x => ({ label: str(x?.label, 40), value: str(x?.value, 160) })).filter(x => x.label || x.value).slice(0, 10);
  return {
    stays,
    // The first stay also in the old flat fields, so an older app version on another device still shows it.
    stayName: s0.name || '', stayAddr: s0.addr || '', stayThai: s0.thai || '', stayPhone: s0.phone || '',
    checkIn: s0.checkIn || '', checkOut: s0.checkOut || '', stayRef: s0.ref || '', checkInTime: s0.checkInTime || '', checkOutTime: s0.checkOutTime || '',
    arrive: str(d.arrive, 120), depart: str(d.depart, 120),
    arriveDate: date(d.arriveDate), arriveTime: time(d.arriveTime), departDate: date(d.departDate), departTime: time(d.departTime),
    insurer: str(d.insurer, 160), embassy: str(d.embassy, 80), notes: str(d.notes, 1500),
    extra, updatedAt: +d.updatedAt || 0,
  };
}
let data = clean(null);
export function load() { try { data = clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { data = clean(null); } }
function save(next) {
  data = clean({ ...next, updatedAt: Date.now() });
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
  fresh(); schedule();
}
// Flights and the stay as timetable items ({ key, date, time, what, sub }); only the ones with a date.
export function timeline() {
  const d = data, out = [];
  if (d.arriveDate) out.push({ key: 'arrive', date: d.arriveDate, time: d.arriveTime, what: 'Flight lands', sub: d.arrive });
  for (const st of d.stays) {
    if (st.checkIn) out.push({ key: 'checkin', date: st.checkIn, time: st.checkInTime, what: 'Check in', sub: st.name });
    if (st.checkOut) out.push({ key: 'checkout', date: st.checkOut, time: st.checkOutTime, what: 'Check out', sub: st.name });
  }
  if (d.departDate) out.push({ key: 'depart', date: d.departDate, time: d.departTime, what: 'Flight leaves', sub: d.depart });
  return out;
}
const isEmpty = () => !(data.stays.length || data.arrive || data.depart || data.extra.length || data.insurer || data.embassy || data.notes);
export const summary = () => ({ stayName: data.stays[0]?.name || '', empty: isEmpty() });

/* ---------- stays and their pins (used by the place card, the map and Days) ---------- */
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F]+/g, ' ').trim();
export const stays = () => data.stays;
// The stay a pin belongs to: linked by id, or (not linked yet) by the same name.
export function stayOfPin(p) {
  if (!p) return -1;
  const i = data.stays.findIndex(st => st.pin === p.id);
  if (i >= 0) return i;
  return data.stays.findIndex(st => !st.pin && st.name && norm(st.name) === norm(p.name));
}
// Which stay a night belongs to (iso date of that day): checked in on or before, checking out after.
export function stayOn(iso) {
  if (!DATE_RE.test(iso || '')) return -1;
  return data.stays.findIndex(st => st.checkIn && st.checkIn <= iso && (!st.checkOut || st.checkOut > iso));
}
// "This is where we stay": link the pin to a stay (the first stay without a pin, or a new one).
export function linkPin(p) {
  if (stayOfPin(p) >= 0 && data.stays[stayOfPin(p)].pin === p.id) return;
  const list = data.stays.map(st => ({ ...st }));
  const i = stayOfPin(p) >= 0 ? stayOfPin(p) : list.findIndex(st => !st.pin);
  if (i >= 0) { list[i].pin = p.id; if (!list[i].name) list[i].name = p.name; }
  else list.push({ pin: p.id, name: p.name });
  save({ ...data, stays: list });
}
export function unlinkPin(id) {
  const list = data.stays.map(st => (st.pin === id ? { ...st, pin: '' } : st));
  save({ ...data, stays: list });
}
const nights = st => (st.checkIn && st.checkOut ? Math.round((Date.parse(st.checkOut) - Date.parse(st.checkIn)) / 864e5) : 0);
const range = st => {
  const f = (iso, o) => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', ...o });
  if (!st.checkIn) return '';
  if (!st.checkOut) return `from ${f(st.checkIn, { day: 'numeric', month: 'short' })}`;
  const sameMonth = st.checkIn.slice(0, 7) === st.checkOut.slice(0, 7);
  return `${f(st.checkIn, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}–${f(st.checkOut, { day: 'numeric', month: 'short' })}`;
};
// The "Where we stay" block on a stay's place card ('' when the pin isn't a stay).
export function cardHTML(p) {
  const i = stayOfPin(p); if (i < 0) return '';
  const st = data.stays[i], n = nights(st);
  return `<div class="staycard"><span class="badge">Where we stay${range(st) ? ` · ${esc(range(st))}` : ''}${n ? ` · ${n} ${n === 1 ? 'night' : 'nights'}` : ''}</span>
    ${st.checkInTime || st.checkOutTime ? `<p class="fine">${[st.checkInTime ? `Check-in ${st.checkInTime}` : '', st.checkOutTime ? `Check-out ${st.checkOutTime}` : ''].filter(Boolean).join(' · ')}</p>` : ''}
    ${st.thai || st.addr ? `<p class="eaddr${st.thai ? ' thai' : ''}"${st.thai ? ' lang="th"' : ''}>${esc(st.thai || st.addr)}</p>` : ''}
    <div class="row"><button type="button" class="btn primary" data-edriver="${i}">Show to driver</button>${st.phone ? `<a class="btn" href="${tel(st.phone)}">Call</a>` : ''}<button type="button" class="linkbtn sm" data-openess>Booking details</button></div></div>`;
}
const when = (dt, tm) => [fmtDate(dt), tm].filter(Boolean).join(' '), fmtDate = d => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const tel = n => `tel:${String(n).replace(/[^0-9+]/g, '')}`;

// Thailand-wide numbers.
const EMERGENCY = [['Tourist police', '1155', 'English spoken'], ['Ambulance', '1669', 'Medical emergency'], ['Police', '191', ''], ['Fire', '199', '']];

/* ---------- view ---------- */
export function render(head, body, view, ctx) {
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>
    <div class="ptitle" style="margin-top:6px"><h2>Trip essentials</h2><span class="pcount">works offline</span></div>`;
  if (view.edit) { body.innerHTML = formHTML(ctx); return; }
  const d = data, row = (label, value, copy = true) => value ? `<div class="erow"><span class="eyebrow">${label}</span><p>${esc(value)}</p>${copy ? `<button type="button" class="linkbtn sm" data-ecopy="${esc(value)}" data-ewhat="${esc(label)}">Copy</button>` : ''}</div>` : '';
  let out = '';
  if (isEmpty()) {
    out += `<div class="tnote"><b>Keep the important bits in one place</b>
      <p>Your hotel address (in Thai too, to show a driver), flight times, booking references and who to call. It stays on this device, so it opens without signal.</p>
      <div class="row"><button type="button" class="btn primary" data-eedit>Fill it in</button></div></div>`;
  } else {
    d.stays.forEach((st, k) => {
      const pin = ctx.pin(st.pin) || ctx.pinByName(st.name);
      out += `<section class="esec"><h3 class="ehead">Where I’m staying${d.stays.length > 1 && range(st) ? ` · ${esc(range(st))}` : ''}</h3>
      ${st.name ? `<p class="ename">${esc(st.name)}</p>` : ''}
      ${st.addr ? `<p class="eaddr">${esc(st.addr)}</p>` : ''}
      ${st.thai ? `<p class="eaddr thai" lang="th">${esc(st.thai)}</p>` : ''}
      ${st.name || st.addr || st.thai ? `<div class="row"><button type="button" class="btn primary" data-edriver="${k}">Show to driver</button>${st.phone ? `<a class="btn" href="${tel(st.phone)}">Call ${esc(st.phone)}</a>` : ''}</div>` : ''}
      ${pin ? `${ctx.goButtons(pin)}<p class="fine"><button type="button" class="linkbtn sm" data-open="${esc(pin.id)}">Open on the map</button></p>` : `<p class="fine">Not on the map yet. Add the hotel as a place, then choose <b>This is where we stay</b> on its card.</p>`}
      <div class="egrid">${row('Check-in', [fmtDate(st.checkIn), st.checkInTime].filter(Boolean).join(' · '), false)}${row('Check-out', [fmtDate(st.checkOut), st.checkOutTime].filter(Boolean).join(' · '), false)}${row('Booking ref', st.ref)}</div></section>`;
    });
    if (d.arrive || d.depart || d.arriveDate || d.departDate) out += `<section class="esec"><h3 class="ehead">Flights</h3><div class="egrid">${row('Arriving', [d.arrive, when(d.arriveDate, d.arriveTime)].filter(Boolean).join(' · '))}${row('Leaving', [d.depart, when(d.departDate, d.departTime)].filter(Boolean).join(' · '))}</div></section>`;
    if (d.extra.length) out += `<section class="esec"><h3 class="ehead">Bookings</h3><div class="egrid">${d.extra.map(x => row(esc(x.label || 'Booking'), x.value)).join('')}</div></section>`;
  }
  out += `<section class="esec"><h3 class="ehead">If something goes wrong</h3>
    <div class="ecalls">${EMERGENCY.map(([n, num, sub]) => `<a class="ecall" href="${tel(num)}"><b>${num}</b><span>${n}${sub ? `<small>${sub}</small>` : ''}</span></a>`).join('')}</div>
    <div class="egrid">${row('Travel insurance', d.insurer)}${d.embassy ? `<div class="erow"><span class="eyebrow">Embassy</span><p>${esc(d.embassy)}</p><a class="linkbtn sm" href="${tel(d.embassy)}">Call</a></div>` : ''}</div></section>`;
  if (d.notes) out += `<section class="esec"><h3 class="ehead">Notes</h3><p class="dnote">${esc(d.notes)}</p></section>`;
  if (!isEmpty()) out += `<div class="cardfoot"><button type="button" class="linkbtn" data-eedit>Edit essentials</button><span class="fine">${syncNote()}</span></div>`;
  else out += `<p class="fine">${syncNote()}</p>`;
  body.innerHTML = `<div class="ess">${out}</div>`;
}
function syncNote() {
  if (!isConfigured() || !getCode()) return 'Saved on this device only.';
  if (!crypto?.subtle) return 'Saved on this device only (this browser can’t encrypt it for syncing).';
  return 'Encrypted and synced to devices with your trip code. Never on view-only links.';
}
function formHTML(ctx) {
  const d = data, f = (id, label, value, ph = '', attrs = '') => `<div><label class="l" for="e-${id}">${label}</label><input type="text" id="e-${id}" name="${id}" value="${esc(value)}" placeholder="${esc(ph)}" ${attrs}></div>`;
  const extra = [...d.extra, { label: '', value: '' }];
  return `<form class="form ess" data-eform autocomplete="off">
    ${[...d.stays, null].map((st0, k) => {
      const st = st0 || { pin: '', name: !d.stays.length && ctx.stay ? ctx.stay.name : '' }, p = k + '_';
      const fields = `${f(p + 'name', 'Name', st.name, 'e.g. Himku Hotel')}
      <div><label class="l" for="e-${p}addr">Address</label><textarea id="e-${p}addr" name="${p}addr" rows="2" placeholder="Street, district, Chiang Mai">${esc(st.addr)}</textarea></div>
      <div><label class="l" for="e-${p}thai">Address in Thai <small class="opt">to show a driver</small></label><textarea id="e-${p}thai" name="${p}thai" rows="2" lang="th" placeholder="Copy it from your booking email or the hotel’s Google Maps page">${esc(st.thai)}</textarea></div>
      ${f(p + 'phone', 'Phone', st.phone, '+66 …', 'inputmode="tel"')}
      <div class="two"><div><label class="l" for="e-${p}checkIn">Check-in</label><input type="date" id="e-${p}checkIn" name="${p}checkIn" value="${st.checkIn || ''}"></div>
        <div><label class="l" for="e-${p}checkOut">Check-out</label><input type="date" id="e-${p}checkOut" name="${p}checkOut" value="${st.checkOut || ''}"></div></div>
      <div class="two"><div><label class="l" for="e-${p}checkInTime">Check-in time</label><input type="time" id="e-${p}checkInTime" name="${p}checkInTime" value="${st.checkInTime || ''}"></div>
        <div><label class="l" for="e-${p}checkOutTime">Check-out time</label><input type="time" id="e-${p}checkOutTime" name="${p}checkOutTime" value="${st.checkOutTime || ''}"></div></div>
      ${f(p + 'ref', 'Booking reference', st.ref)}<input type="hidden" name="${p}pin" value="${esc(st.pin)}">`;
      if (st0 || !d.stays.length) return `<h3 class="ehead">Where I’m staying${d.stays.length > 1 ? ` (${k + 1})` : ''}</h3>${fields}${st0 && d.stays.length > 1 ? `<label class="xchk"><input type="checkbox" name="${p}drop"><span>Remove this stay</span></label>` : ''}`;
      return `<details class="more"><summary>Another stay <small class="opt">changing hotels during the trip?</small></summary><div class="form">${fields}</div></details>`;
    }).join('')}
    <h3 class="ehead">Flights</h3>
    ${f('arrive', 'Arriving', d.arrive, 'e.g. AK852 from KUL')}
    <div class="two"><div><label class="l" for="e-arriveDate">Lands on</label><input type="date" id="e-arriveDate" name="arriveDate" value="${d.arriveDate}"></div>
      <div><label class="l" for="e-arriveTime">at <small class="opt">local time</small></label><input type="time" id="e-arriveTime" name="arriveTime" value="${d.arriveTime}"></div></div>
    ${f('depart', 'Leaving', d.depart, 'e.g. AK853 to KUL')}
    <div class="two"><div><label class="l" for="e-departDate">Takes off on</label><input type="date" id="e-departDate" name="departDate" value="${d.departDate}"></div>
      <div><label class="l" for="e-departTime">at <small class="opt">local time</small></label><input type="time" id="e-departTime" name="departTime" value="${d.departTime}"></div></div>
    <p class="fine" style="margin:-6px 0 0">With a date and time, flights and check-in show up on the Plan tab’s Timetable.</p>
    <h3 class="ehead">Other bookings</h3>
    <div class="extras">${extra.map((x, i) => `<div class="xrow"><input type="text" name="xl${i}" value="${esc(x.label)}" placeholder="What (e.g. Cooking class)" aria-label="Booking ${i + 1}: what"><input type="text" name="xv${i}" value="${esc(x.value)}" placeholder="Reference, time, phone" aria-label="Booking ${i + 1}: details"></div>`).join('')}</div>
    <p class="fine" style="margin:-6px 0 0">Save to get another empty row.</p>
    <h3 class="ehead">If something goes wrong</h3>
    ${f('insurer', 'Travel insurance', d.insurer, 'Insurer · policy number · 24h phone')}
    ${f('embassy', 'Embassy phone', d.embassy, '+66 …', 'inputmode="tel"')}
    <div><label class="l" for="e-notes">Notes</label><textarea id="e-notes" name="notes" rows="3" placeholder="Anything else: Wi-Fi password, door code, SIM plan…">${esc(d.notes)}</textarea></div>
    <p class="fine">Leave out card numbers and passwords. ${syncNote()}</p>
    <div class="row"><button type="submit" class="btn primary">Save</button><button type="button" class="btn ghost" data-ecancel>Cancel</button></div>
  </form>`;
}

/* ---------- events ---------- */
export function onSubmit(form, ctx) {
  const fd = new FormData(form), g = k => String(fd.get(k) || '');
  const extra = [];
  for (let i = 0; i < 12; i++) if (fd.has('xl' + i)) extra.push({ label: g('xl' + i), value: g('xv' + i) });
  const stays = [];
  for (let k = 0; k < 10; k++) {
    const p = k + '_'; if (!fd.has(p + 'name')) continue;
    if (fd.get(p + 'drop')) continue;
    stays.push(Object.fromEntries(['pin', ...STAY_KEYS].map(x => [x, g(p + x)])));
  }
  save({ stays, arriveDate: g('arriveDate'), arriveTime: g('arriveTime'), departDate: g('departDate'), departTime: g('departTime'),
    arrive: g('arrive'), depart: g('depart'), insurer: g('insurer'), embassy: g('embassy'), notes: g('notes'), extra });
  ctx.view.edit = false; ctx.rerender(); ctx.toast('Essentials saved');
}
// Returns true when the click belonged to this panel.
export function onClick(t, ctx) {
  if (t.closest('[data-eedit]')) { ctx.view.edit = true; ctx.rerender(); return true; }
  if (t.closest('[data-ecancel]')) { ctx.view.edit = false; ctx.rerender(); return true; }
  const c = t.closest('[data-ecopy]');
  if (c) { ctx.copyText(c.dataset.ecopy, c.dataset.ewhat || 'Text'); return true; }
  const dr = t.closest('[data-edriver]');
  if (dr) { showDriver(+dr.dataset.edriver || 0); return true; }
  return false;
}
// Full-screen card with big text, to hold up to a songthaew or taxi driver.
export function showDriver(i = 0) {
  const st = data.stays[i] || {}, d = { stayName: st.name, stayThai: st.thai, stayAddr: st.addr, stayPhone: st.phone }, el = document.createElement('div');
  el.className = 'driver'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Address to show a driver');
  el.innerHTML = `<div class="dcard"><span class="dlead" lang="th">กรุณาไปส่งที่</span><span class="dsub">Please take me to</span>
    ${d.stayName ? `<p class="dname">${esc(d.stayName)}</p>` : ''}
    ${d.stayThai ? `<p class="dthai" lang="th">${esc(d.stayThai)}</p>` : ''}
    ${d.stayAddr ? `<p class="${d.stayThai ? 'den' : 'dthai'}">${esc(d.stayAddr)}</p>` : ''}
    ${d.stayPhone ? `<p class="dphone">${esc(d.stayPhone)}</p>` : ''}
    <button type="button" class="btn">Close</button></div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('button')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(el);
  el.querySelector('button').focus();
}

/* ---------- encrypted sync across devices that share the trip code ---------- */
let hooks = null, timer = null, busy = false, again = false;
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keysFor(code) {
  const te = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('cm-trip-map-essentials-v1'), info: te.encode('namespace+key') }, base, 8 * 52));
  const ns = 'e' + [...bits.slice(0, 20)].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', bits.slice(20), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { ns, key };
}
export async function syncNow() {
  const code = getCode();
  if (!isConfigured() || !code || !crypto?.subtle) return;
  if (busy) { again = true; return; }   // a save during a sync goes up right after it
  busy = true;
  try {
    const { ns, key } = await keysFor(code);
    const rows = await rpc('trip_get', { p_trip: ns });
    const row = (Array.isArray(rows) ? rows : []).find(r => r.id === ROW && !r.deleted && r.data?.ct);
    const behind = () => row && (row.updated_at > data.updatedAt || (row.updated_at === data.updatedAt && stale()));
    if (behind()) {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.data.iv) }, key, unb64(row.data.ct));
      if (!behind()) return;   // edited on this device while decrypting: keep that
      data = clean({ ...JSON.parse(new TextDecoder().decode(plain)), updatedAt: row.updated_at });
      try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
      fresh(); hooks?.onChange?.();
    } else if (data.updatedAt > (row?.updated_at || 0)) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
      await rpc('trip_put', { p_trip: ns, p_rows: [{ id: ROW, data: { v: 1, iv: b64(iv), ct: b64(ct) }, deleted: false, updated_at: data.updatedAt }] });
      fresh();
    } else fresh();   // same as the server (or nothing there): up to date
  } catch { /* offline or not set up: the local copy is still there */ } finally { busy = false; if (again) { again = false; schedule(); } }
}
function schedule() { clearTimeout(timer); timer = setTimeout(syncNow, 900); }
export function startSync(h) {
  hooks = h; syncNow();
  onSyncTick(syncNow);
}
