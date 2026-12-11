// Days (Plan tab → Days; was "Timetable" + "All days" until 30 Nov 2026): each day by the clock. It shows three things together:
//   - the day's stops (places with p.day), at the time set on the place (p.time / p.end), or under "Any time";
//   - your own entries that aren't places ("Grab to the hotel", "Cooking class"), kept here;
//   - flights and check-in/out from Trip essentials (ess.timeline()), dashed, never on view-only links.
// Entries sync with the pins as rows whose id starts with PREFIX (same trip code, same newest-wins merge),
// so both travellers see them and view-only links do too. app.js passes everything else in through ctx.
const KEY = 'cm-trip-map-timetable';
export const PREFIX = '__e';
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// 'home' = back at the hotel: an entry, not the stay pin, so it can go on any day as often as you like.
export const TYPES = { home: 'Hotel', move: 'Getting there', eat: 'Food', do: 'Activity', rest: 'Rest', other: 'Other' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
const dur = m => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
export const isEntry = r => typeof r?.id === 'string' && r.id.startsWith(PREFIX);

let entries = [], hooks = {};
function clean(e) {
  if (!e || !isEntry(e)) return null;
  const day = Math.floor(+e.day), time = HHMM.test(e.time) ? e.time : '', what = str(e.what, 60);
  if (!(day >= 1 && day <= 30) || !time || !what) return null;
  return { id: e.id, day, time, end: HHMM.test(e.end) ? e.end : '', what, note: str(e.note, 300), type: TYPES[e.type] ? e.type : 'other',
    createdAt: +e.createdAt || Date.now(), updatedAt: +e.updatedAt || +e.createdAt || Date.now() };
}
export function init(h) { hooks = h; }
export function load() { try { entries = (JSON.parse(localStorage.getItem(KEY) || '[]') || []).map(clean).filter(Boolean); } catch { entries = []; } }
function store() { try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch {} }
function persist() { store(); hooks.changed?.(); }
export const rows = () => entries;
// From the pin sync (or a view-only load): the entry rows of the merged list.
export function applyRemote(list, keep = true) { entries = list.filter(isEntry).map(clean).filter(Boolean); if (keep) store(); }
// A day was removed: its entries go, later days move up one.
export function removeDay(d) {
  const now = Date.now();
  for (const e of entries.filter(x => x.day === d)) hooks.markDeleted?.(e.id);
  entries = entries.filter(x => x.day !== d).map(x => (x.day > d ? { ...x, day: x.day - 1, updatedAt: now } : x));
  persist();
}

// Two days trade places: their entries swap days.
export function swapDays(a, b) {
  const now = Date.now();
  entries = entries.map(x => (x.day === a ? { ...x, day: b, updatedAt: now } : x.day === b ? { ...x, day: a, updatedAt: now } : x));
  persist();
}
// Undo: put the entries back as they were in `list` (changed ones get a new timestamp so the undo syncs).
export function restore(list) {
  const now = Date.now(), was = new Map(list.map(x => [x.id, x]));
  for (const x of entries) if (!was.has(x.id)) hooks.markDeleted?.(x.id);
  const cur = new Map(entries.map(x => [x.id, x]));
  entries = list.map(x => { const c = cur.get(x.id); if (c && JSON.stringify(c) === JSON.stringify(x)) return c; hooks.forgetDeleted?.(x.id); return { ...x, updatedAt: now }; });
  persist();
}

// A warning when the planned time doesn't fit the place's opening hours (wd = weekday of that day, or null).
function hoursWarn(p, wd, time, end) {
  const h = p.hours; if (!h) return '';
  if (wd != null && h.closed.includes(wd)) return `Closed on ${DAYNAMES[wd]}days`;
  if (!h.open || !h.close) return '';
  const o = mins(h.open), c = mins(h.close), t = mins(time);
  if (c <= o) return '';   // open past midnight: too fiddly to judge
  if (t < o) return `Opens ${h.open}`;
  if (t >= c) return `Closed by then · ${h.open}–${h.close}`;
  if (end && mins(end) > c) return `Closes ${h.close}`;
  return '';
}

// Everything on day d, timed ones in clock order, the rest under "Any time".
function dayItems(d, ctx) {
  const all = ctx.stopsOf(d), wd = ctx.weekday(d), items = [];
  all.forEach((p, i) => items.push({ k: 'stop', p, i, time: p.time || '', end: p.end || '', rank: 2 + i / 100,
    warn: p.time ? hoursWarn(p, wd, p.time, p.end) : '' }));
  for (const e of entries) if (e.day === d) items.push({ k: 'entry', e, time: e.time, end: e.end, rank: 1 });
  for (const x of ctx.essItems) if (ctx.dayOfIso(x.date) === d) items.push({ k: 'ess', x, time: x.time, end: '', rank: 0 });
  const timed = items.filter(x => x.time).sort((a, b) => a.time.localeCompare(b.time) || a.rank - b.rank);
  return { all, timed, loose: items.filter(x => !x.time) };
}

function cardHTML(it, ctx) {
  const ro = ctx.viewOnly;
  if (it.k === 'stop') {
    const p = it.p, sub = [it.warn ? `<span class="ttwarn">${esc(it.warn)}</span>` : '', p.visited ? '✓ visited' : '', p.dnote ? esc(p.dnote) : p.note ? esc(p.note) : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="ttcard stop${p.visited ? ' visited' : ''}" data-open="${esc(p.id)}">${ctx.dotFor(p)}<span class="tttx"><b>${esc(p.name)}${p.fav ? ' <span class="heart" aria-label="Must-go">♥</span>' : ''}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
  }
  if (it.k === 'entry') {
    const e = it.e;
    return `<button type="button" class="ttcard entry t-${e.type}" ${ro ? 'disabled' : `data-ttent="${esc(e.id)}"`}>${e.type === 'home' && ctx.stayFor(e.day).pin ? ctx.dotFor(ctx.stayFor(e.day).pin) : ''}<span class="tttx"><span class="tttype">${esc(TYPES[e.type])}</span><b>${esc(e.what)}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span></button>`;
  }
  const x = it.x;
  return `<button type="button" class="ttcard essi" data-ttess><span class="tttx"><span class="tttype">${x.key === 'arrive' || x.key === 'depart' ? 'Flight' : 'Stay'}</span><b>${esc(x.what)}</b><small>${[x.sub ? esc(x.sub) : '', x.time ? '' : 'add the time in Trip essentials'].filter(Boolean).join(' · ') || 'from Trip essentials'}</small></span></button>`;
}
// Stops: the time column is a button that sets the time ("+ time" when there is none).
function timeCell(it, ctx) {
  const t = it.time ? `${it.time}${it.end ? `<small>${it.end}</small>` : ''}` : '';
  if (it.k !== 'stop' || ctx.viewOnly) return `<span class="tttime">${t}</span>`;
  return `<button type="button" class="tttime set${t ? '' : ' none'}" data-ttstop="${esc(it.p.id)}" aria-label="${t ? 'Change the time' : 'Set a time'} for ${esc(it.p.name)}">${t || '+ time'}</button>`;
}
const rowHTML = (it, ctx, extra = '') => `<div class="ttrow k-${it.k}${extra ? ' hasmv' : ''}">${timeCell(it, ctx)}<span class="ttrail"><i></i></span>${cardHTML(it, ctx)}${extra}</div>`;
const noteRow = (txt, cls = '') => `<div class="ttrow ttnote ${cls}"><span class="tttime"></span><span class="ttrail"></span><span class="ttmid">${txt}</span></div>`;

function dayHTML(d, ctx) {
  const { all, timed, loose } = dayItems(d, ctx), dd = ctx.dayDate(d), title = ctx.dayTitle(d), ro = ctx.viewOnly;
  const r = all.length > 1 ? ctx.route(all) : null;
  let rows = '';
  timed.forEach((it, j) => {
    const prev = timed[j - 1];
    if (prev) {
      // Travel between two stops that follow each other in the day's order.
      if (it.k === 'stop' && prev.k === 'stop' && prev.i === it.i - 1) rows += noteRow(r ? ctx.legText(r.legs[it.i - 1]) : '', 'ttleg');
      const pe = prev.end && mins(prev.end) > mins(prev.time) ? prev.end : '';   // an end past midnight isn't compared
      if (pe) {
        const gap = mins(it.time) - mins(pe);
        if (gap >= 45) rows += noteRow(`Free · ${dur(gap)}`, 'ttfree');
        else if (gap < 0) rows += noteRow('Starts before the one above ends', 'ttclash');
      }
    }
    rows += rowHTML(it, ctx);
  });
  // Untimed stops keep their place in the day's order; ↑/↓ move them among each other (timed ones follow the clock).
  const looseStops = loose.filter(x => x.k === 'stop');
  const mv = it => {
    if (ro || it.k !== 'stop' || looseStops.length < 2) return '';
    const j = looseStops.indexOf(it), nm = esc(it.p.name);
    return `<span class="mv"><button type="button" data-move="${esc(it.p.id)}" data-dir="-1" aria-label="Move ${nm} earlier" ${j ? '' : 'disabled'}>↑</button><button type="button" data-move="${esc(it.p.id)}" data-dir="1" aria-label="Move ${nm} later" ${j < looseStops.length - 1 ? '' : 'disabled'}>↓</button></span>`;
  };
  const anytime = loose.length ? `<div class="ttany"><span class="eyebrow">${timed.length ? 'Any time' : 'No times yet'}${looseStops.length && !ro ? ' · tap + time to put it on the clock' : ''}</span>${loose.map(it => rowHTML(it, ctx, mv(it))).join('')}</div>` : '';
  const span = timed.length ? [...new Set([timed[0].time, timed[timed.length - 1].end || timed[timed.length - 1].time])].join('–') : '';
  const count = all.length ? `${all.length} ${all.length === 1 ? 'stop' : 'stops'}` : 'empty';
  const total = all.length > 1 ? ctx.total(d) : '', n = ctx.n;
  return `<section class="ttday${dd.today ? ' today' : ''}" data-day="${d}" style="--dc:${ctx.dayColor(d)};--dt:${ctx.dayInk(d)}">
    <div class="dayhead"><span class="dnum" aria-label="Day ${d}">${d}</span><i class="ddot" aria-hidden="true"></i>${ro ? `<div class="dtitle ro${title ? '' : ' empty'}">${title ? esc(title) : `Day ${d}`}</div>` : `<button type="button" class="dtitle${title ? '' : ' empty'}" data-daytitle="${d}">${title ? esc(title) : 'Name this day…'}</button>`}${ctx.hasStart && all.length ? `<button type="button" class="btn recapbtn${all.every(p => p.visited) ? ' primary' : ''}" data-recap="${d}" aria-label="Recap of Day ${d}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9.5L19 7v13.5H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12h7M9 16h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Recap</button>` : ''}</div>
    <div class="dmeta">${dd.text ? `<span class="ddate">${esc(dd.text)}${dd.today ? ' · <b>Today</b>' : ''}</span>` : ''}<span class="dcount">${span ? `${span} · ` : ''}${count}</span></div>
    ${rows ? `<div class="ttlist">${rows}</div>` : ''}
    ${anytime}
    ${!rows && !loose.length ? `<div class="dayempty"><b>Nothing planned yet</b><span>${ro ? 'This day is still free.' : 'Pick from your places, or leave it free'}</span>${ro ? '' : `<button type="button" class="btn" data-dayadd="${d}">+ Add places</button>`}</div>` : ''}
    ${total ? `<p class="daytotal">${all.length} stops · ${total}</p>` : ''}
    ${ro ? '' : `<div class="dayact" id="dayact-${d}">
      ${rows || loose.length ? `<button type="button" class="tchip" data-dayadd="${d}">+ Add places</button>` : ''}<button type="button" class="tchip" data-tthome="${d}">+ Hotel</button><button type="button" class="tchip" data-ttadd="${d}">+ Add something else</button>
      ${all.length > 1 ? `<button type="button" class="tchip" data-dayfocus="${ctx.dayFocus === d ? '' : d}" data-fit>${ctx.dayFocus === d ? 'Show all days' : 'Show route'}</button>` : ''}
      ${d > 1 ? `<button type="button" class="tchip" data-swapday="${d}" data-with="${d - 1}" aria-label="Swap Day ${d} with Day ${d - 1}">↑ Swap with Day ${d - 1}</button>` : ''}
      ${d < n ? `<button type="button" class="tchip" data-swapday="${d}" data-with="${d + 1}" aria-label="Swap Day ${d} with Day ${d + 1}">↓ Swap with Day ${d + 1}</button>` : ''}
      <button type="button" class="tclear" data-delday="${d}">Remove day</button></div>`}

  </section>`;
}

export function body(ctx) {
  const n = ctx.n, ro = ctx.viewOnly;
  let out = ctx.top;
  if (!n) return out + `<div class="empty"><p>No days yet.</p>${ro ? '' : `<p>Tap <b>+ Add day</b>, then fill each day with <b>+ Add places</b>. Or open any place and choose <b>Plan for → Day 1</b>.</p>`}</div>`;
  out += `<div class="daychips" role="group" aria-label="Show a day">
    <button type="button" class="dchipbtn" data-dayfocus="" aria-pressed="${!ctx.dayFocus}">All days</button>
    ${Array.from({ length: n }, (_, k) => k + 1).map(d => `<button type="button" class="dchipbtn" data-dayfocus="${d}" aria-pressed="${ctx.dayFocus === d}" style="--dc:${ctx.dayColor(d)};--dt:${ctx.dayInk(d)}"><i></i>Day ${d}</button>`).join('')}</div>`;
  if (ctx.dragHint) out += `<p class="lnote draghint">Tip: hold a stop, then drag it to another time or day.</p>`;
  const off = ctx.essItems.filter(x => { const d = ctx.dayOfIso(x.date); return !d || d > n; });
  if (ctx.essItems.length && !ctx.hasStart) out += `<p class="lnote">Set when the trip starts (above) to put your flights and check-in on the right day.</p>`;
  const days = ctx.dayFocus ? [ctx.dayFocus] : Array.from({ length: n }, (_, k) => k + 1);
  out += `<div class="tt${ctx.columns && days.length > 1 ? ' ttcols' : ''}">${days.map(d => dayHTML(d, ctx)).join('')}</div>`;
  if (ctx.hasStart && off.length && !ctx.dayFocus) out += `<p class="lnote">Not on a trip day: ${off.map(x => `${esc(x.what)} (${esc(ctx.fmtIso(x.date))})`).join(', ')}.</p>`;
  out += ctx.bottom;
  if (!ro) out += `<p class="lnote">Flights and check-in come from Trip essentials. Times are Chiang Mai time.</p>`;
  return out + sheetHTML(ctx);
}

/* ---------- the add/edit sheet (lifted over the panel by app.js, like Money's) ---------- */
function sheetHTML(ctx) {
  const s = ctx.view.tt; if (!s || ctx.viewOnly) return '';
  const btns = (save, extra = '') => `<div class="row qbtns"><button type="button" class="btn ghost" data-tcancel>Cancel</button><button type="submit" class="btn primary">${save}</button></div>${extra}`;
  const times = (a, b) => `<div class="qtimes"><label class="qdate"><span>From</span><input class="xin" id="t-time" type="time" value="${a}"></label><label class="qdate"><span>to</span><input class="xin" id="t-end" type="time" value="${b}"></label></div>`;
  if (s.kind === 'stop') {
    const p = ctx.place(s.id); if (!p) return '';
    const h = p.hours;
    return `<div class="qsheet-wrap form spend"><form class="qsheet" data-tform novalidate role="dialog" aria-modal="true" aria-labelledby="t-sheet-t">
      <div class="qhead"><span class="qt" id="t-sheet-t">${esc(p.name)}</span><button type="button" class="qx" data-tcancel aria-label="Close">×</button></div>
      <p class="fine">Day ${p.day}${h?.open && h?.close ? ` · open ${h.open}–${h.close}` : ''}${h?.closed?.length ? ` · closed ${h.closed.map(x => DAYNAMES[x]).join(', ')}` : ''}</p>
      ${times(p.time || '', p.end || '')}
      ${btns('Save time', `<p class="fine"><button type="button" class="linkbtn sm" data-open="${esc(p.id)}">Open the place</button>${p.time ? ` · <button type="button" class="linkbtn sm" data-tclear>Clear the time</button>` : ''}</p>`)}
    </form></div>`;
  }
  const e = s.id ? entries.find(x => x.id === s.id) : null;
  const f = e || { what: s.home ? `Back to ${ctx.stayFor(s.day || 1).name}` : '', type: s.home ? 'home' : 'move', day: s.day || 1, time: '', end: '', note: '' };
  return `<div class="qsheet-wrap form spend"><form class="qsheet" data-tform novalidate role="dialog" aria-modal="true" aria-labelledby="t-sheet-t">
    <div class="qhead"><span class="qt" id="t-sheet-t">${e ? 'Edit entry' : 'Add to the day'}</span><button type="button" class="qx" data-tcancel aria-label="Close">×</button></div>
    <input class="xin" id="t-what" type="text" maxlength="60" placeholder="What? (e.g. Grab to the hotel)" value="${esc(f.what)}" aria-label="What">
    <div class="qchips wrap" role="radiogroup" aria-label="Kind">${Object.entries(TYPES).map(([k, t]) => `<label><input type="radio" name="t-type" value="${k}"${f.type === k ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <div class="qchips wrap" role="radiogroup" aria-label="Day">${Array.from({ length: Math.max(1, ctx.n) }, (_, k) => k + 1).map(d => `<label><input type="radio" name="t-day" value="${d}"${f.day === d ? ' checked' : ''}><span>Day ${d}</span></label>`).join('')}</div>
    ${times(f.time, f.end)}
    <input class="xin" id="t-note" type="text" maxlength="300" placeholder="Note (optional): booking ref, meeting point" value="${esc(f.note)}" aria-label="Note">
    ${btns(e ? 'Save changes' : 'Add', e ? `<p class="fine"><button type="button" class="linkbtn sm" data-tdel>Delete this entry</button></p>` : '')}
  </form></div>`;
}

// Returns true when it handled the submit.
export function onSubmit(form, ctx) {
  const s = ctx.view.tt; if (!s) return false;
  const q = id => form.querySelector(id), time = q('#t-time').value, end = q('#t-end').value;
  if (s.kind === 'stop') {
    if (!HHMM.test(time) && end) { ctx.toast('Add a start time first'); q('#t-time').focus(); return true; }
    ctx.view.tt = null;
    ctx.setStopTime(s.id, HHMM.test(time) ? time : '', HHMM.test(time) && HHMM.test(end) ? end : '');
    return true;
  }
  const pick0 = n => form.querySelector(`[name="${n}"]:checked`)?.value;
  const what = q('#t-what').value.trim() || (pick0('t-type') === 'home' ? `Back to ${ctx.stayFor(+(pick0('t-day') || s.day || 1)).name}` : '');
  if (!what) { ctx.toast('Say what it is first'); q('#t-what').focus(); return true; }
  if (!HHMM.test(time)) { ctx.toast('Give it a start time'); q('#t-time').focus(); return true; }
  const pick = n => form.querySelector(`[name="${n}"]:checked`)?.value;
  const prev = s.id ? entries.find(x => x.id === s.id) : null, now = Date.now();
  const e = clean({ id: prev?.id || PREFIX + now.toString(36) + Math.random().toString(36).slice(2, 6), createdAt: prev?.createdAt || now, updatedAt: now,
    what, type: pick('t-type'), day: +(pick('t-day') || s.day || 1), time, end: HHMM.test(end) ? end : '', note: q('#t-note').value });
  if (!e) return true;
  entries = prev ? entries.map(x => (x.id === e.id ? e : x)) : [...entries, e];
  hooks.forgetDeleted?.(e.id);
  persist();
  ctx.view.tt = null; ctx.toast(prev ? 'Saved' : `Added to Day ${e.day}`); ctx.rerender();
  return true;
}

// Returns true when the click was for the timetable.
export function onClick(t, ctx) {
  const add = t.closest('[data-ttadd]');
  if (add) { ctx.view.tt = { kind: 'entry', day: +add.dataset.ttadd }; ctx.rerender(); ctx.full(); setTimeout(() => document.querySelector('#t-what')?.focus({ preventScroll: true }), 30); return true; }
  const home = t.closest('[data-tthome]');
  if (home) { ctx.view.tt = { kind: 'entry', day: +home.dataset.tthome, home: true }; ctx.rerender(); ctx.full(); setTimeout(() => document.querySelector('#t-time')?.focus({ preventScroll: true }), 30); return true; }
  const st = t.closest('[data-ttstop]');
  if (st) { ctx.view.tt = { kind: 'stop', id: st.dataset.ttstop }; ctx.rerender(); ctx.full(); return true; }
  const en = t.closest('[data-ttent]');
  if (en) { ctx.view.tt = { kind: 'entry', id: en.dataset.ttent }; ctx.rerender(); ctx.full(); return true; }
  if (t.closest('[data-ttess]')) { ctx.openEss(); return true; }
  if (t.closest('[data-tcancel]')) { ctx.view.tt = null; ctx.rerender(); return true; }
  if (t.closest('[data-tclear]')) { const id = ctx.view.tt?.id; ctx.view.tt = null; ctx.setStopTime(id, '', ''); return true; }
  if (t.closest('[data-tdel]')) {
    const e = entries.find(x => x.id === ctx.view.tt?.id); ctx.view.tt = null;
    if (e) { entries = entries.filter(x => x !== e); hooks.markDeleted?.(e.id); persist(); ctx.toast('Entry deleted'); }
    ctx.rerender(); return true;
  }
  return false;
}
