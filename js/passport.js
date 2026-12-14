// Finishing the trip, the passport chop and the page you keep (13 Dec 2026).
// - Finishing is shared: one row (FIN) in the pin sync holds a copy of the trip as it was (days, places ticked off,
//   distance), so later edits don't change the memory. It has no names and no money, because pin rows can be read
//   through a view-only link. Names and spending are read live from the encrypted bills and the private log.
// - Stamping is personal: each of the two people presses their own chop (rows '__f0' / '__f1', by person as in
//   js/bills.js), so a person's other devices know, and the other phone can say "Sam has stamped theirs".
//   A stamp belongs to one finish (`for` = its time): reopening and finishing again means a new stamp.
// - The chop, and the picture to send, are painted on a canvas once. No live SVG filters (slow on iPhone).
import { esc } from './util.js?v=202612142104';

const KEY = 'cm-trip-map-passport';   // { rows: [fin, stamps…], mine: { for, at, i } }
const FIN = '__fin', STAMP = ['__f0', '__f1'];
export const CITY = 'Chiang Mai', COUNTRY = 'Thailand';
const INK = '#17605F', DATE = '#BC3422', PAGE = '#F7F1E1', TEXT = '#2E2A24', SOFT = '#5F5749', RULE = '#D8CCAE';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const posInt = (v, max) => Math.max(0, Math.min(max, Math.round(+v) || 0));

let rowsNow = [], mine = null, hooks = { changed() {}, markDeleted() {}, forgetDeleted() {}, pressed() {}, lanterns() {}, calm: () => false, lite: () => false };
export function init(h) { hooks = { ...hooks, ...h }; }
export const isRow = r => r?.id === FIN || STAMP.includes(r?.id);

function clean(r) {
  if (!r || !(+r.updatedAt > 0)) return null;
  if (r.id === FIN) {
    if (!DATE_RE.test(r.start) || !(+r.at > 0)) return null;
    return { id: FIN, at: +r.at, by: r.by === 0 || r.by === 1 ? r.by : null, start: r.start, days: Math.max(1, posInt(r.days, 30)),
      seen: posInt(r.seen, 999), of: posInt(r.of, 999), favs: posInt(r.favs, 999), favOf: posInt(r.favOf, 999), km: Math.max(0, Math.min(99999, +r.km || 0)),
      list: (Array.isArray(r.list) ? r.list : []).slice(0, 30).map(d => ({ d: Math.max(1, posInt(d?.d, 30)), title: str(d?.title, 40),
        stops: (Array.isArray(d?.stops) ? d.stops : []).slice(0, 60).map(s => ({ id: str(s?.id, 64), n: str(s?.n, 60), a: +s?.a, o: +s?.o })).filter(s => s.n && isFinite(s.a) && isFinite(s.o)) })),
      updatedAt: +r.updatedAt };
  }
  return STAMP.includes(r.id) && +r.for > 0 ? { id: r.id, for: +r.for, at: +r.at || +r.updatedAt, updatedAt: +r.updatedAt } : null;
}
export function load() {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
  rowsNow = (Array.isArray(d?.rows) ? d.rows : []).map(clean).filter(Boolean);
  mine = d?.mine && +d.mine.for > 0 ? { for: +d.mine.for, at: +d.mine.at || 0, i: d.mine.i === 0 || d.mine.i === 1 ? d.mine.i : null } : null;
}
function store() { try { localStorage.setItem(KEY, JSON.stringify({ rows: rowsNow, mine })); return true; } catch { return false; } }
export const rows = () => rowsNow;
export function applyRemote(list) { rowsNow = list.filter(isRow).map(clean).filter(Boolean); store(); }

const rowOf = id => rowsNow.find(r => r.id === id);
export const fin = () => rowOf(FIN) || null;
const putRow = r => { hooks.forgetDeleted(r.id); rowsNow = [...rowsNow.filter(x => x.id !== r.id), r]; const ok = store(); hooks.changed(); return ok; };
// Has person i pressed their chop for this finish?
const pressed = i => { const f = fin(); return !!f && rowOf(STAMP[i])?.for === f.at; };
// me = 0 | 1 (who uses this device, from shared bills) or null when the names aren't set up.
export function stamped(me) {
  const f = fin(); if (!f) return false;
  if (me != null && pressed(me)) return true;
  return mine?.for === f.at && (mine.i == null || mine.i === me);
}
export function stamp(me) {
  const f = fin(); if (!f) return;
  mine = { for: f.at, at: Date.now(), i: me };
  store();
  if (me != null) putRow({ id: STAMP[me], for: f.at, at: mine.at, updatedAt: Date.now() });
}
export function finish(snap, me) {
  const at = Date.now();
  let r = clean({ ...snap, id: FIN, at, by: me, updatedAt: at });
  if (!r) return false;
  // The server takes up to 20,000 bytes per row: very long trips keep shorter names.
  for (const n of [40, 24, 12]) { if (new TextEncoder().encode(JSON.stringify(r)).length < 18000) break; r = { ...r, list: r.list.map(d => ({ ...d, stops: d.stops.map(s => ({ ...s, n: s.n.slice(0, n) })) })) }; }
  return putRow(r);
}
// Reopen for everyone; returns a function that puts the finished trip (and so the stamps) back.
export function reopen() {
  const f = fin(); if (!f) return null;
  rowsNow = rowsNow.filter(r => r !== f); store(); hooks.markDeleted(FIN); hooks.changed();
  return () => putRow({ ...f, updatedAt: Date.now() });
}

/* ---------- words ---------- */
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = n => WORDS[n] || String(n);
const cap = s => s[0].toUpperCase() + s.slice(1);
const plural = (n, one, many = one + 's') => `${n === 1 ? one : many}`;
const dayOf = (start, d) => { const t = new Date(start + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d - 1); return t; };
const fmt = (t, o) => t.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
// "8–13 Dec 2026", "28 Dec – 3 Jan 2027"
export function dates(f) {
  const a = dayOf(f.start, 1), b = dayOf(f.start, f.days), end = fmt(b, { day: 'numeric', month: 'short', year: 'numeric' });
  if (f.days === 1) return end;
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${end}` : `${fmt(a, { day: 'numeric', month: 'short' })} – ${end}`;
}
const kmText = v => (v < 1 ? '' : v < 10 ? String(Math.round(v)) : String(Math.round(v / 5) * 5));
export function sentence(f, names) {
  const who = names ? `${names[0]} and ${names[1]} spent ` : '', days = `${word(f.days)} ${plural(f.days, 'day')}`;
  const bits = [`saw ${word(f.seen)} ${plural(f.seen, 'place')}${f.favOf ? (f.favs === f.favOf ? (f.favOf === 1 ? ', must‑go included' : ` and all ${word(f.favOf)} must‑gos`) : f.favs ? ` and ${word(f.favs)} of ${word(f.favOf)} must‑gos` : '') : ''}`];
  if (kmText(f.km)) bits.push(`covered about ${kmText(f.km)} km`);
  return who ? `${who}${days} here, ${bits.join(', and ')}.` : `${cap(days)} here. You ${bits.join(', and ')}.`;
}

// For the passport page: "Six days, 17 places, all five must-gos"
export const inShort = f => `${cap(word(f.days))} ${plural(f.days, 'day')}, ${f.seen} ${plural(f.seen, 'place')}${f.favOf && f.favs === f.favOf && f.favOf > 1 ? `, all ${word(f.favOf)} must‑gos` : ''}`;

/* ---------- the chop ---------- */
// Outline = a sky lantern, in a 260 × 300 box.
export const LANTERN = 'M130 8C194 8 240 44 241 98c1 56-13 112-29 164-3 9-8 13-17 13H65c-9 0-14-4-17-13C32 210 18 154 19 98 20 44 66 8 130 8z';
const LANTERN_IN = 'M130 17c58 0 101 32 102 82 1 53-12 107-27 157-2 7-6 10-13 10H68c-7 0-11-3-13-10C40 206 27 152 28 99c1-50 44-82 102-82z';
const ARC = [[64, 124, 66, 79, 94, 61, 130, 61], [130, 61, 166, 61, 194, 79, 196, 124]];
const hand = n => `${n}px "Patrick Hand", cursive`, title = n => `700 ${n}px "Amatic SC", cursive`, body = (n, w = 400) => `${w} ${n}px Nunito, sans-serif`;
function fit(g, font, size, text, max) { do { g.font = font(size); if (g.measureText(text).width <= max) break; size -= .5; } while (size > 8); }
// Safari can't draw text along a curve on a canvas, so each letter is set by hand.
function arcText(g, text, size) {
  const pts = []; let len = 0;
  for (const [a, b, c, d, e, f, h, i] of ARC) for (let k = pts.length ? 1 : 0; k <= 60; k++) {
    const t = k / 60, u = 1 - t, x = u * u * u * a + 3 * u * u * t * c + 3 * u * t * t * e + t * t * t * h, y = u * u * u * b + 3 * u * u * t * d + 3 * u * t * t * f + t * t * t * i, p = pts[pts.length - 1];
    if (p) len += Math.hypot(x - p.x, y - p.y);
    pts.push({ x, y, at: len });
  }
  const gap = 3, wide = () => [...text].reduce((s, ch) => s + g.measureText(ch).width + gap, -gap);
  do { g.font = title(size); size -= 1; } while (wide() > len && size > 14);
  let at = (len - wide()) / 2;
  g.textAlign = 'center'; g.lineWidth = 1.3;
  for (const ch of text) {
    const w = g.measureText(ch).width, m = at + w / 2, j = Math.max(1, pts.findIndex(p => p.at >= m)), p = pts[j - 1], q = pts[j], k = (m - p.at) / (q.at - p.at || 1);
    g.save(); g.translate(p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k); g.rotate(Math.atan2(q.y - p.y, q.x - p.x)); g.fillText(ch, 0, 0); g.strokeText(ch, 0, 0); g.restore();
    at += w + gap;
  }
}
function drawChop(g, { date, foot }) {
  const P = d => new Path2D(d);
  g.strokeStyle = g.fillStyle = INK; g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 5; g.stroke(P(LANTERN)); g.lineWidth = 1.6; g.stroke(P(LANTERN_IN));
  arcText(g, CITY.toUpperCase(), 39);
  g.lineWidth = 2.4; g.stroke(P('M45 184c16-22 28-34 39-34 8 0 13 8 20 13M215 184c-14-26-27-40-38-40-8 0-14 10-21 18'));
  g.save(); g.translate(13, 18.4); g.scale(.9, .9);   // the chedi
  g.fill(P('M130 69l2.4 15h-4.8zM130 85c2.5 13 7 21 14 28h-28c7-7 11.5-15 14-28zM113 117h34l5 13h-44zM104 134h52l5 15H99zM95 153h70l4 13H91zM84 170h92v14H84z'));
  g.globalCompositeOperation = 'destination-out'; g.fill(P('M123 185v-9a7 7 0 0 1 14 0v9z')); g.restore();
  g.fill(P('M68 116c6 0 10 4 10 9 0 6-2 10-3 14H61c-1-4-3-8-3-14 0-5 4-9 10-9zM192 104c5 0 8.5 3.5 8.5 8 0 5-2 8.5-2.5 12h-12c-.5-3.5-2.5-7-2.500-12 0-4.500 3.500-8 8.500-8z')); g.stroke(P('M64 142h8M188 127h8'));
  g.lineWidth = 1.8; g.stroke(P('M42 193h176M51 229h158'));
  g.textAlign = 'center'; g.fillStyle = DATE; fit(g, n => body(n, 700), 22, date.toUpperCase(), 166); g.fillText(date.toUpperCase(), 130, 219);
  g.fillStyle = INK; fit(g, hand, 20, foot, 138); g.fillText(foot, 130, 252);
}
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const svgImg = svg => loadImg('data:image/svg+xml,' + encodeURIComponent(svg));
const fonts = () => Promise.race([Promise.all(['700 39px "Amatic SC"', '20px "Patrick Hand"', '700 20px Nunito', '400 14px Nunito'].map(f => document.fonts.load(f, 'Chiang Mai 8–13'))), new Promise(r => setTimeout(r, 4000))]).catch(() => {});
// Where the rubber pressed lightly: soft patches plus fine paper grain, cut out of the drawing.
const WORN = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 260 300"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".018 .026" numOctaves="3" seed="11"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1.9 0 0 0 2" result="p"/><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="6"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -3.6 0 0 0 3"/><feComposite in2="p" operator="in"/></filter><rect width="260" height="300" filter="url(#n)"/></svg>`;
const chops = new Map();   // info -> { url, canvas, job }
const chopInfo = (f, names) => ({ date: dates(f), foot: `${f.days} ${plural(f.days, 'day')}${names ? `, ${names[0]} + ${names[1]}` : ''}` });
function chop(f, names) {
  const info = chopInfo(f, names), key = JSON.stringify(info);
  let rec = chops.get(key);
  if (!rec) {
    rec = { key, url: '', canvas: null }; chops.set(key, rec);
    rec.job = (async () => {
      await fonts();
      const S = 3, c = document.createElement('canvas'); c.width = 260 * S; c.height = 300 * S;
      const g = c.getContext('2d'); g.save(); g.scale(S, S); drawChop(g, info); g.restore();
      try { const m = await svgImg(WORN(c.width, c.height)); g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0, c.width, c.height); } catch { /* a clean print, then */ }
      rec.canvas = c;
      const b = await new Promise(r => c.toBlob(r, 'image/png'));
      rec.url = b ? URL.createObjectURL(b) : c.toDataURL();
      document.querySelectorAll('img[data-chop]').forEach(el => { if (el.dataset.chop === key) { el.src = rec.url; el.style.visibility = ''; } });
    })().catch(() => { chops.delete(key); });
  }
  return rec;
}
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
export const chopImg = (f, names, cls = '') => { const r = chop(f, names); return `<img class="chop ${cls}" width="260" height="300" data-chop="${esc(r.key)}" src="${r.url || BLANK}"${r.url ? '' : ' style="visibility:hidden"'} alt="${esc(`${CITY} passport chop, ${dates(f)}`)}">`; };

/* ---------- the little trip map ----------
   Real directions, squeezed distances (a place 60 km away shouldn't shrink the old city to a dot). */
const MW = 335, MH = 176, OLD = [18.7884, 98.9858];
const MOAT = [[18.7953, 98.9787], [18.7955, 98.9937], [18.7812, 98.9932], [18.7816, 98.978]];
const RIVER = [[19.1, 98.95], [18.9, 98.985], [18.83, 98.998], [18.8, 99.003], [18.788, 99.004], [18.775, 99.004], [18.75, 98.999], [18.68, 98.975], [18.5, 98.9]];
function squeeze(lat, lng) {
  const x = (lng - OLD[1]) * 111.32 * Math.cos(OLD[0] * Math.PI / 180), y = -(lat - OLD[0]) * 110.57, r = Math.hypot(x, y), k = r < .01 ? 1 / 1.2 : Math.log1p(r / 1.2) / r;
  return [x * k, y * k, r];
}
function tripMap(f, color) {
  const all = f.list.flatMap(d => d.stops.map(s => ({ ...s, day: d.d, p: squeeze(s.a, s.o) })));
  if (all.length < 2) return null;
  const pts = [...all.map(s => s.p), ...MOAT.map(m => squeeze(...m))], xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((MW - 64) / (x1 - x0), (MH - 58) / (y1 - y0), 60), ox = MW / 2 - k * (x0 + x1) / 2, oy = MH / 2 - 4 - k * (y0 + y1) / 2;
  const at = p => [+(ox + p[0] * k).toFixed(1), +(oy + p[1] * k).toFixed(1)], geo = ll => at(squeeze(...ll));
  const path = list => 'M' + list.map(p => p.join(' ')).join('L');
  const hx = geo([18.79, 98.945])[0], hills = hx > 14 ? `<path d="M-6-6H${hx}c14 34-12 50-6 84s-18 44-12 104H-6z" fill="#8DB07A"/>${[[.32, 34], [.66, 74], [.3, 118]].map(([q, y]) => `<path d="M${(hx * q - 16).toFixed(1)} ${y}l14-17 12 14 8-8 10 13" fill="none" stroke="#5E8457" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}` : '';
  const river = []; for (let i = 0; i < RIVER.length - 1; i++) for (let t = 0; t < 1; t += .25) river.push(geo([RIVER[i][0] + (RIVER[i + 1][0] - RIVER[i][0]) * t, RIVER[i][1] + (RIVER[i + 1][1] - RIVER[i][1]) * t]));
  const moat = MOAT.map(geo), byDay = f.list.map(d => ({ c: color(d.d), p: all.filter(s => s.day === d.d).map(s => at(s.p)) }));
  const svg = `<rect x="-6" y="-6" width="${MW + 12}" height="${MH + 12}" fill="#E8DDB2"/>${hills}<path d="${path(river)}" fill="none" stroke="#6DB7D3" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/><path d="${path(moat)}z" fill="#E9C9A2" stroke="#6DB7D3" stroke-width="4" stroke-linejoin="round"/>`
    + byDay.filter(d => d.p.length > 1).map(d => `<path class="mr" d="${path(d.p)}" fill="none" stroke="${d.c}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 5.5"/>`).join('')
    + byDay.map(d => d.p.map(([x, y]) => `<circle class="ms" cx="${x}" cy="${y}" r="4.3" fill="${d.c}" stroke="#FFFCF3" stroke-width="1.5"/>`).join('')).join('');
  const labels = [{ t: 'Old City', x: (moat[2][0] + moat[3][0]) / 2, y: Math.max(moat[2][1], moat[3][1]) + 15, a: 'middle' }];
  const far = all.reduce((m, s) => (s.p[2] > m.p[2] ? s : m));
  if (far.p[2] > 8) { const [x, y] = at(far.p), a = x < 90 ? 'start' : x > MW - 90 ? 'end' : 'middle', n = far.n.length > 24 ? far.n.slice(0, 22).trim() + '…' : far.n; labels.push({ t: n, x: a === 'start' ? Math.max(8, x - 10) : a === 'end' ? Math.min(MW - 8, x + 10) : x, y: y > MH - 26 ? y - 10 : y + 18, a }); }
  return { svg, labels };
}

/* ---------- panel ---------- */
const dayLine = (f, d) => ({ title: d.title || fmt(dayOf(f.start, d.d), { weekday: 'short', day: 'numeric', month: 'short' }), names: d.stops.map(s => s.n).join(', ') || 'No stops ticked off', count: d.stops.length ? `${d.stops.length} ${plural(d.stops.length, 'place')}` : '' });
const whoDid = (f, c) => (c.names && f.by != null && f.by !== c.me ? c.names[f.by] : '');
// Today and the Trip tab. c = { me, names, full, seen, of, days, loose:[{id,name,day}], owes } (owes: text or '')
let showLoose = false;
export function cardHTML(c) {
  const f = fin();
  if (f && stamped(c.me)) return `<button type="button" class="tcard fincard" data-fin="open">${chopImg(f, c.names)}<span><b>${CITY}</b><small>${dates(f)}</small><small>Open your trip page</small></span></button>`;
  if (f) { const by = whoDid(f, c); return `<div class="finish"><h3>${by ? `${esc(by)} finished the trip` : 'The trip is finished'}</h3><p>Your passport page is waiting for its chop.</p><button type="button" class="btn primary" data-fin="open">Stamp your passport</button></div>`; }
  const buddy = c.names && c.me != null ? c.names[1 - c.me] : '';
  if (!c.full) return `<button type="button" class="btn finbtn" data-fin="open">Finish the trip</button>`;
  const n = c.loose.length;
  return `<div class="finish"><h3>That was ${CITY}</h3><p>${cap(word(c.days))} ${plural(c.days, 'day')}, ${c.seen} of your ${c.of} ${plural(c.of, 'place')}.</p>
    ${n || c.owes ? `<div class="loose">
      ${n ? `<div class="lrow"><span><b>${n} ${plural(n, 'stop')} not ticked off</b><small>Did you make it there?</small></span><button type="button" class="linkbtn" data-fin="check" aria-expanded="${showLoose}">${showLoose ? 'Hide' : 'Check'}</button></div>
        ${showLoose ? `<ul>${c.loose.map(p => `<li><span>${esc(p.name)} <small>Day ${p.day}</small></span><button type="button" class="btn" data-fintick="${esc(p.id)}" aria-label="We went to ${esc(p.name)}">✓ Went</button></li>`).join('')}${n > 1 ? `<li class="all"><button type="button" class="linkbtn" data-fintick="*">We went to all of them</button></li>` : ''}</ul>` : ''}` : ''}
      ${c.owes ? `<div class="lrow"><span><b>${esc(c.owes)}</b><small>You can settle up later too</small></span><button type="button" class="linkbtn" data-fin="money">Settle up</button></div>` : ''}</div>` : ''}
    <button type="button" class="btn primary" data-fin="go">Finish the trip</button>
    <p class="fine">${buddy ? `${esc(buddy)} will be asked to stamp their passport too. ` : ''}You can still add late bills, or reopen the trip.</p></div>`;
}
// c also has: color(day), photos:[{id,name,url}], together, own (texts or '')
export function render(head, el, c) {
  if (!document.documentElement.style.getPropertyValue('--pagelines')) document.documentElement.style.setProperty('--pagelines', pageLines());
  const f = fin();
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>`;
  if (!f) { el.innerHTML = cardHTML({ ...c, full: true }); return; }   // what's still loose, then the button
  const who = c.names ? `${esc(c.names[0])} and ${esc(c.names[1])}, ` : '';
  if (again || !stamped(c.me)) {
    if (busy && el.querySelector('.pstamp')) return;   // a sync arriving mid-press must not redraw the stamp under the finger
    const by = again ? '' : whoDid(f, c);
    el.innerHTML = `<div class="ppage pstamp"><h2>${again ? 'Once more' : 'Your page is ready'}</h2><p>${by ? `${esc(by)} finished the trip. ` : ''}${who}${dates(f)}.</p>
      <div class="pspot"><svg class="pline" viewBox="0 0 260 300" aria-hidden="true"><path d="${LANTERN}"/></svg>${chopImg(f, c.names)}${STAMPER}</div>
      <p class="fine phint">Press the stamp down, or use the button.</p>
      <button type="button" class="btn primary" data-fin="stamp">Stamp it</button></div>`;
    ready(el.querySelector('.pspot'), `${f.at}${again}`);
    return;
  }
  const m = tripMap(f, c.color), other = c.names && c.me != null ? 1 - c.me : null;
  el.innerHTML = `<div class="ppage pkeep">${chopImg(f, c.names)}
    ${other != null ? `<p class="palso">${esc(c.names[other])} ${pressed(other) ? 'has stamped theirs too' : 'hasn’t stamped theirs yet'}</p>` : ''}
    <p class="psum">${esc(sentence(f, c.names))}</p>
    ${m ? `<svg class="pmap" viewBox="0 0 ${MW} ${MH}" role="img" aria-label="Map of the trip with each day’s stops">${m.svg}${m.labels.map(l => `<text x="${l.x}" y="${l.y}" text-anchor="${l.a}">${esc(l.t)}</text>`).join('')}</svg>` : ''}
    <ol class="pdays">${f.list.map(d => { const x = dayLine(f, d); return `<li style="--dc:${c.color(d.d)}"><i>${d.d}</i><b>${esc(x.title)}</b><em>${x.count}</em><small>${esc(x.names)}</small></li>`; }).join('')}</ol>
    ${c.photos.length ? `<div class="pshots">${c.photos.map(p => `<button type="button" data-phview="${esc(p.id)}" aria-label="Show the photo of ${esc(p.name)} bigger"><img src="${p.url}" alt=""><span>${esc(p.name)}</span></button>`).join('')}</div>` : ''}
    ${c.together || c.own ? `<dl class="pmoney">${c.together ? `<dt>Spent together</dt><dd>${c.together}</dd>` : ''}${c.own ? `<dt>Your whole trip<small>Only you can see this</small></dt><dd>${c.own}</dd>` : ''}</dl>` : ''}
    <button type="button" class="btn primary" data-fin="picture">Save as picture</button>
    ${c.together || c.own ? '<p class="fine">The picture leaves out the spending.</p>' : ''}
    <div class="pmore"><button type="button" class="linkbtn" data-fin="again">Stamp it again</button><button type="button" class="linkbtn" data-fin="reopen">Reopen the trip</button></div></div>`;
  (window.requestIdleCallback || (fn => setTimeout(fn, 600)))(() => picture(c));   // ready before it's asked for: iPhone only shares right after a tap
}
export const toggleLoose = () => { showLoose = !showLoose; };
/* ---------- pressing the stamp ----------
   A painted hand stamp hovers over the page, drawn as seen from above and in front: its foot is the chop's outline
   and height is simply "further up the screen". Put a finger on it and it goes down under that finger, stays down
   (rocking a little) while held, and peels off when let go; the button does the same by itself. Then the ink dries,
   a lantern the shape of the chop rises from it, and the page writes itself (unfold).
   Only transform and opacity move. Light look: just the stamp. Reduced motion: the print simply appears. */
const STAMPER = (() => {
  const up = y => `transform="translate(0 ${-y})"`, side = (y0, y1, c) => `<path d="${LANTERN}" ${up(y0)} fill="${c}"/><path d="M19 ${98 - y1}V${98 - y0}H241V${98 - y1}z" fill="${c}"/>`;
  const ball = 'M130-8c27 0 46 19 46 43 0 20-13 34-25 42-6 4-8 10-7 18 2 15 8 28 22 37H94c14-9 20-22 22-37 1-8-1-14-7-18C97 69 84 55 84 35c0-24 19-43 46-43z';
  return `<i class="pshade" aria-hidden="true"></i><svg class="pstamper" viewBox="0 0 260 300" aria-hidden="true">
    ${side(0, 9, '#123F40')}${side(9, 34, '#A9713A')}<path d="M19 89V64M241 89V64" stroke="#5A3D22" stroke-width="3" stroke-linecap="round"/>
    <path d="${LANTERN}" fill="none" stroke="#2E2A24" stroke-width="3"/><path d="M196 259c16-50 30-104 31-160l14-2c0 54-13 110-29 164-2 7-6 11-12 12z" fill="#3A2412" opacity=".2" ${up(6)}/>
    <g ${up(34)}><path d="${LANTERN}" fill="#E0B072" stroke="#5A3D22" stroke-width="3"/><path d="${LANTERN_IN}" fill="#EDC48A"/>
      <path d="M66 58c-16 22-20 60-13 98M84 46c-18 34-19 92-6 150 3 14 5 28 5 44M101 196c-4 20-1 42 1 66M130 190c3 14 2 24 0 34s-1 22 1 38M158 198c6 18 1 40 2 64M180 50c17 36 17 88 6 138-4 18-6 34-6 52M198 66c10 24 12 52 8 80" fill="none" stroke="#C08A4E" stroke-width="2" stroke-linecap="round" opacity=".6"/></g>
    <ellipse cx="138" cy="141" rx="62" ry="25" fill="#5A3516" opacity=".28"/>
    <g stroke="#4A1710" stroke-width="3" stroke-linejoin="round"><path d="M76 128v10c0 12 24 21 54 21s54-9 54-21v-10z" fill="#9C2C1C"/><ellipse cx="130" cy="128" rx="54" ry="20" fill="#C9452F"/>
      <path d="${ball}" fill="#C13B26"/></g>
    <path d="M78 137c4 10 25 17 52 17s48-7 52-17" fill="none" stroke="#E9B949" stroke-width="4.5" stroke-linecap="round"/><path d="M117 85c8 4 18 4 26 0" fill="none" stroke="#E9B949" stroke-width="6" stroke-linecap="round"/>
    <path d="M150-1c15 7 23 20 23 36 0 19-12 31-24 39-6 4-8 12-6 21 1 12 6 24 15 33h-22c6-34 2-40 10-52 9-13 18-28 4-77z" fill="#4A1710" opacity=".26"/>
    <path d="M99 34c0-15 10-26 24-29" fill="none" stroke="#FFE9D2" stroke-width="8" stroke-linecap="round" opacity=".75"/></svg>`;
})();
let again = false, busy = false, shown = '', live = null;
// The trip page offers the stamp once more, just for the fun of it: nothing is saved or sent.
export const replay = on => { again = !!on && !!fin(); shown = ''; };
const HOVER = 46, TILT = -7;
const pose = (h, r = TILT, x = 0, sx = 1, sy = 1) => `translate(${x}px, ${-h}px) rotate(${r}deg) scale(${sx}, ${sy})`;
const shadePose = h => ({ transform: `translate(${(h * .22).toFixed(1)}px, ${(h * .2).toFixed(1)}px) rotate(${TILT}deg) scale(${(.9 + h * .0042).toFixed(3)})`, opacity: Math.max(0, 1 - h / 105) });
const wait = ms => new Promise(r => setTimeout(r, ms));
// The stamp waits above the spot, swaying a little.
function ready(spot, key) {
  const st = spot.querySelector('.pstamper'), sh = spot.querySelector('.pshade');
  const me = live = { spot, st, sh, h: HOVER, anims: [], state: 'up' };
  if (hooks.calm()) { st.remove(); sh.remove(); spot.parentNode.querySelector('.phint').remove(); return; }
  st.style.transform = pose(HOVER, -3); Object.assign(sh.style, shadePose(HOVER));
  if (!hooks.lite()) {
    if (shown !== key) {   // the first time it comes in from above
      const o = { duration: 620, delay: 180, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'backwards' };
      st.animate([{ transform: pose(190, 8, 46), opacity: 0 }, { opacity: 1, offset: .35 }, { transform: pose(HOVER, -3), opacity: 1 }], o);
      sh.animate([{ ...shadePose(190) }, { ...shadePose(HOVER) }], o);
    }
    const o = { duration: 1700, delay: 800, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' };
    me.anims = [st.animate([{ transform: pose(HOVER, -3) }, { transform: pose(HOVER + 9, -4.2) }], o), sh.animate([shadePose(HOVER), shadePose(HOVER + 9)], o)];
  }
  shown = key; spot.classList.add('live');
  // Finger on the stamp: the sheet's own drag and the page's scroll stay out of it.
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(t => spot.addEventListener(t, e => { e.stopPropagation(); if (e.cancelable && t !== 'touchend') e.preventDefault(); }, { passive: false }));
  spot.addEventListener('pointerdown', e => {
    if (e.button > 0 || busy) return;
    try { spot.setPointerCapture(e.pointerId); } catch {}
    const held = new Promise(r => ['pointerup', 'pointercancel', 'blur'].forEach(t => addEventListener(t, r, { once: true, capture: true })));   // on the window: letting go counts even if the screen changed meanwhile
    press(me, held);
  });
}
export const pressNow = () => { if (live && !busy) press(live, null); };
async function press(me, held) {
  const { spot, st, sh } = me, page = spot.closest('.ppage'), chopEl = spot.querySelector('.chop'), lite = hooks.lite();
  busy = true; page.classList.add('going'); page.querySelector('[data-fin=stamp]').disabled = true;
  try {
    if (hooks.calm()) { thud(); spot.classList.add('down'); await wait(700); finishPress(chopEl, true); return; }
    // down: from wherever the sway had got to
    const from = { transform: getComputedStyle(st).transform, opacity: 1 }, fromS = { transform: getComputedStyle(sh).transform, opacity: getComputedStyle(sh).opacity };
    [...st.getAnimations(), ...sh.getAnimations()].forEach(a => a.cancel());
    const lift = held ? 0 : 170, T = lift + 120, frames = (a, hi, lo) => (lift ? [{ ...a, easing: 'ease-out' }, { ...hi, offset: lift / T, easing: 'cubic-bezier(.6,0,1,.7)' }, lo] : [{ ...a, easing: 'cubic-bezier(.5,0,1,.7)' }, lo]);
    st.animate(frames(from, { transform: pose(HOVER + 26, -1) }, { transform: pose(0) }), { duration: T, fill: 'forwards' });
    sh.animate(frames(fromS, shadePose(HOVER + 26), shadePose(0)), { duration: T, fill: 'forwards' });
    await wait(T);
    // it lands
    thud(); spot.classList.add('down');
    st.animate([{ transform: pose(0) }, { transform: pose(-3, TILT, 0, 1.025, .965), offset: .3 }, { transform: pose(-1) }], { duration: 190, easing: 'ease-out', fill: 'forwards' });
    page.animate([{ transform: 'none' }, { transform: 'translateY(6px) rotate(.35deg)', offset: .22 }, { transform: 'translateY(-2.5px) rotate(-.12deg)', offset: .58 }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
    if (!lite) splash(spot);
    await wait(held ? 230 : 400);
    if (held) {   // rocked from side to side for as long as it's held
      const rock = lite ? null : st.animate([{ transform: pose(-1, TILT) }, { transform: pose(-1, TILT - 1.1, -1.5) }, { transform: pose(-1, TILT) }, { transform: pose(-1, TILT + 1.1, 1.5) }, { transform: pose(-1, TILT) }], { duration: 900, iterations: Infinity, easing: 'ease-in-out' });
      await held; rock?.cancel();
    }
    // it peels off: one edge first, the ink holding on for a moment
    const off = { duration: 640, fill: 'forwards' };
    st.animate([{ transform: pose(-1), opacity: 1, easing: 'ease-in' }, { transform: pose(5, TILT + 2.2, 1), opacity: 1, offset: .2, easing: 'cubic-bezier(.3,0,.5,1)' }, { transform: pose(95, 5, 24), opacity: 1, offset: .68, easing: 'ease-in' }, { transform: pose(185, 13, 62), opacity: 0 }], off);
    sh.animate([shadePose(0), { ...shadePose(5), offset: .2 }, { ...shadePose(95), offset: .68 }, { ...shadePose(185), opacity: 0 }], off);
    if (!lite) wetInk(spot, chopEl);
    await wait(120); peel();
    if (lite) { await wait(900); finishPress(chopEl, true); return; }
    await wait(620); flyLantern(chopEl); hooks.lanterns();
    await wait(1050); finishPress(chopEl, false);
  } finally { busy = false; }
}
function finishPress(chopEl, quiet) {
  const from = chopEl.isConnected ? chopEl.getBoundingClientRect() : null, real = !again;
  busy = again = false; live = null;
  try { ac?.suspend().catch(() => {}); } catch {}   // asleep until the next tap that may lead to a stamp (wake)
  hooks.pressed(real);
  const page = document.querySelector('#pbody .pkeep');
  if (page && from && !quiet) unfold(page, from);
}
// A soft ring on the paper and a few specks of ink thrown out round the edge.
function splash(spot) {
  const box = document.createElement('div'); box.className = 'psplash'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<svg viewBox="0 0 260 300"><path d="${LANTERN}"/></svg>` + '<i></i>'.repeat(12);
  spot.prepend(box);
  box.firstChild.animate([{ transform: 'rotate(-7deg) scale(.98)', opacity: .55 }, { transform: 'rotate(-7deg) scale(1.2)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
  const w = spot.clientWidth / 2, h = w * 1.15;
  box.querySelectorAll('i').forEach((el, i) => {
    const a = (i + Math.random() * .7) / 12 * Math.PI * 2, d = 16 + Math.random() * 24, s = .5 + Math.random() * .9, x = Math.cos(a), y = Math.sin(a);
    el.animate([{ transform: `translate(${x * w * .86}px, ${y * h * .86}px) scale(${s})`, opacity: 1 }, { transform: `translate(${x * (w * .92 + d)}px, ${y * (h * .92 + d)}px) scale(${s})`, opacity: .85, offset: .3, easing: 'linear' }, { transform: `translate(${x * (w * .92 + d)}px, ${y * (h * .92 + d)}px) scale(${s * .9})`, opacity: 0 }], { duration: 1500, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'both' });
  });
}
// Fresh ink is darker and catches the light once, then dries to the worn print underneath.
function wetInk(spot, chopEl) {
  const wet = chopEl.cloneNode(); wet.className = 'chop pwet'; wet.alt = ''; wet.removeAttribute('data-chop'); chopEl.after(wet);
  wet.animate([{ opacity: .95 }, { opacity: .9, offset: .35 }, { opacity: 0 }], { duration: 1900, easing: 'ease-in-out', fill: 'forwards' });
  const g = document.createElement('i'); g.className = 'pglint'; g.innerHTML = '<b></b>';
  g.style.webkitMaskImage = g.style.maskImage = `url("${chopEl.src}")`; wet.after(g);
  g.firstChild.animate([{ transform: 'translateX(-130%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], { duration: 950, delay: 420, easing: 'ease-in-out', fill: 'both' });
}
// The chop is a sky lantern, so one floats up out of the print.
function flyLantern(chopEl) {
  const r = chopEl.getBoundingClientRect(), el = document.createElement('div'); if (!r.width) return;
  el.className = 'plantern'; el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { left: `${r.left + r.width / 2 - 115}px`, top: `${r.top + r.height / 2 - 133}px` });
  el.innerHTML = `<svg viewBox="-60 -60 380 420"><defs><radialGradient id="plg" cx=".5" cy=".86" r=".85"><stop offset="0" stop-color="#FFF3C4"/><stop offset=".35" stop-color="#FFD27A"/><stop offset="1" stop-color="#E88A3C"/></radialGradient><radialGradient id="plh"><stop offset=".45" stop-color="#FFC665" stop-opacity=".55"/><stop offset="1" stop-color="#FFC665" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="130" cy="150" rx="186" ry="206" fill="url(#plh)"/><path d="${LANTERN}" fill="url(#plg)" stroke="#B4622A" stroke-width="3"/><path d="M96 12C74 80 76 190 92 272M164 12c22 68 20 178 4 260M130 9v264" fill="none" stroke="#B4622A" stroke-width="2" opacity=".4"/><path d="M60 262h140" stroke="#8A4A1E" stroke-width="7" stroke-linecap="round"/></svg>`;
  document.body.appendChild(el);
  const go = Math.max(340, r.top + r.height);
  el.animate([{ transform: 'rotate(-7deg) scale(1)', opacity: 0 }, { transform: 'translateY(-6px) rotate(-6deg) scale(.97)', opacity: .92, offset: .13, easing: 'ease-in-out' }, { transform: `translate(26px, ${-go * .42}px) rotate(4deg) scale(.62)`, opacity: .96, offset: .5, easing: 'ease-in-out' }, { transform: `translate(-10px, ${-go * .78}px) rotate(-3deg) scale(.4)`, opacity: .9, offset: .8, easing: 'linear' }, { transform: `translate(6px, ${-go * 1.12}px) rotate(2deg) scale(.28)`, opacity: 0 }], { duration: 3600, easing: 'ease-out', fill: 'both' });
  setTimeout(() => el.remove(), 3700);
}
// The stamped page fills itself in: the chop settles in its place, the sentence is written, the stops are put on the map day by day.
function unfold(page, from) {
  const EASE = 'cubic-bezier(.2,.8,.2,1)', c = page.querySelector('.chop'), to = c.getBoundingClientRect(), bottom = page.parentNode.getBoundingClientRect().bottom;
  const dx = from.left + from.width / 2 - to.left - to.width / 2, dy = from.top + from.height / 2 - to.top - to.height / 2;
  c.animate([{ transform: `translate(${dx}px, ${dy}px) rotate(-7deg) scale(${from.width / to.width})` }, { transform: 'rotate(-7deg)' }], { duration: 620, easing: 'cubic-bezier(.45,0,.15,1)' });
  const seen = el => el.getBoundingClientRect().top < bottom, rise = (el, delay) => el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay, easing: EASE, fill: 'backwards' });
  const sum = page.querySelector('.psum'), words = sum.textContent.split(' '), also = page.querySelector('.palso');
  let t = 420;
  if (also) rise(also, t);
  t += 80;
  sum.innerHTML = words.map(w => `<span>${esc(w)}</span>`).join(' ');
  [...sum.children].forEach((w, i) => w.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: t + i * 42, fill: 'backwards' }));
  t += words.length * 42;
  setTimeout(() => { if (sum.isConnected) sum.textContent = words.join(' '); }, t + 400);
  const map = page.querySelector('.pmap');
  if (map && seen(map)) {
    rise(map, t - 200);
    const dots = [...map.querySelectorAll('.ms')], gap = Math.min(70, 1300 / dots.length);
    dots.forEach((d, i) => d.animate([{ opacity: 0, transform: 'scale(2.4)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: t + 100 + i * gap, easing: 'cubic-bezier(.3,1.4,.5,1)', fill: 'backwards' }));
    map.querySelectorAll('.mr').forEach((p, i, all) => p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: t + 160 + (i + 1) / all.length * dots.length * gap, fill: 'backwards' }));
    t += 250;
  }
  page.querySelectorAll('.pdays li').forEach((li, i) => { if (seen(li)) rise(li, t + i * 80); });
}

/* ---------- the sound and the bump ----------
   A short wooden thump, made here (no file). "ambient" follows the iPhone's silent switch and doesn't stop music.
   iPhones only let sound start from a tap, so it is prepared on the tap that opens this page (wake). */
let ac = null, hushT = 0;
export function wake() {
  clearTimeout(hushT);
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
  } catch { ac = null; }
}
function noise(at, len, type, freq, vol) {
  const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * len), ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = b; f.type = type; f.frequency.value = freq; g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start(at);
}
// Paper moving: a soft breath of noise that swells and fades (js/passbook.js turns its pages with it).
export function paper(len, f0, f1, vol, peak = .35) {
  if (ac?.state !== 'running') return;
  const n = Math.ceil(ac.sampleRate * len), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let lvl = 1;
  for (let i = 0; i < n; i++) { const t = i / n; if (i % 300 === 0) lvl = .55 + Math.random() * .45; d[i] = (Math.random() * 2 - 1) * lvl * (t < peak ? (t / peak) ** 1.6 : (1 - (t - peak) / (1 - peak)) ** 2.2); }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), at = ac.currentTime;
  s.buffer = b; f.type = 'bandpass'; f.Q.value = .7; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + len); g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start();
}
export const hush = () => { clearTimeout(hushT); hushT = setTimeout(() => { try { ac?.suspend().catch(() => {}); } catch {} }, 400); };   // asleep until the next tap that needs it (wake)
function thud() {
  bump();
  wake(); if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(52, t + .11);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.55, t + .006); g.gain.exponentialRampToValueAtTime(.0001, t + .24);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .26);
  noise(t, .06, 'lowpass', 1100, .5);
}
const peel = () => { if (ac?.state === 'running') noise(ac.currentTime, .05, 'bandpass', 2300, .12); };
// Android vibrates. iPhone Safari has no vibration; flipping its native switch gives a tick on the versions that allow it, and nothing on the others.
function bump() {
  try {
    if (navigator.vibrate) { navigator.vibrate(28); return; }
    const l = document.createElement('label'), i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); l.style.display = 'none'; l.append(i); l.addEventListener('click', e => e.stopPropagation());
    document.body.append(l); l.click(); l.remove();
  } catch {}
}

/* ---------- the picture to keep or send (no money on it) ---------- */
const GUILLOCHE = (() => { const W = 240, H = 120; let p = ''; for (let k = 0; k < 9; k++) { let d = ''; for (let x = 0; x <= W; x += 4) { const t = x / W * Math.PI * 2; d += (x ? 'L' : 'M') + x + ' ' + (H / 2 + Math.sin(t) * 34 * Math.cos(k * .36) + Math.sin(t * 3 + k * .5) * 7).toFixed(1); } p += `<path d="${d}"/>`; }
  return s => `<svg xmlns="http://www.w3.org/2000/svg" width="${W * s}" height="${H * s}" viewBox="0 0 ${W} ${H}"><g fill="none" stroke="#9DB08A" stroke-opacity=".2" stroke-width=".7">${p}</g></svg>`; })();
const pageLines = () => `url("data:image/svg+xml,${encodeURIComponent(GUILLOCHE(1))}")`;
function wrap(g, text, max) {
  const out = []; let line = '';
  for (const w of text.split(' ')) { const t = line ? line + ' ' + w : w; if (line && g.measureText(t).width > max) { out.push(line); line = w; } else line = t; }
  return line ? [...out, line] : out;
}
let pic = { key: '', blob: null, job: null };
function picture(c) {
  const f = fin(); if (!f) return Promise.resolve(null);
  const key = JSON.stringify([f, c.names, c.photos.map(p => p.url)]);
  if (pic.key === key) return pic.job;
  const rec = pic = { key, blob: null, job: null };
  rec.job = (async () => {
    const ch = chop(f, c.names); await ch.job;
    const S = 3, W = 375, M = 22, IN = W - 2 * M;
    const lines = await svgImg(GUILLOCHE(S)), m = tripMap(f, c.color), map = m && await svgImg(`<svg xmlns="http://www.w3.org/2000/svg" width="${IN * S}" height="${IN * MH / MW * S}" viewBox="0 0 ${MW} ${MH}">${m.svg}</svg>`);
    const shots = (await Promise.all(c.photos.map(p => loadImg(p.url).then(img => ({ ...p, img }), () => null)))).filter(Boolean);
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    // Drawn twice: first only to measure the height, then for real.
    const draw = real => {
      let y = 20; const text = (t, x, yy, font, color, align = 'left') => { if (!real) return; g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(t, x, yy); };
      if (real && ch.canvas) { g.save(); g.translate(W / 2, y + 143); g.rotate(-7 * Math.PI / 180); g.drawImage(ch.canvas, -124, -143, 248, 286); g.restore(); }
      y += 314; g.font = hand(25);
      for (const l of wrap(g, sentence(f, c.names), IN)) { text(l, M, y, hand(25), TEXT); y += 32; g.font = hand(25); }
      if (map) {
        const h = IN * MH / MW, k = IN / MW;
        if (real) { g.save(); g.beginPath(); g.roundRect ? g.roundRect(M, y - 8, IN, h, 13) : g.rect(M, y - 8, IN, h); g.clip(); g.drawImage(map, M, y - 8, IN, h); g.restore();
          for (const l of m.labels) { g.font = hand(14); g.textAlign = l.a === 'middle' ? 'center' : l.a === 'end' ? 'right' : 'left'; g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = '#F3EBCB'; g.strokeText(l.t, M + l.x * k, y - 8 + l.y * k); g.fillStyle = TEXT; g.fillText(l.t, M + l.x * k, y - 8 + l.y * k); } }
        y += h + 14;
      }
      for (const d of f.list) {
        const x = dayLine(f, d); g.font = body(13.5); const rowsT = wrap(g, x.names, IN - 44);
        if (real) { g.beginPath(); g.strokeStyle = c.color(d.d); g.lineWidth = 1.6; g.arc(M + 15, y + 15, 14, 0, 7); g.stroke(); }
        text(String(d.d), M + 15, y + 21, hand(18), TEXT, 'center');
        if (real) { g.font = hand(20); let t = x.title; while (t.length > 4 && g.measureText(t).width > IN - 110) t = t.slice(0, -2).trimEnd() + '…'; text(t, M + 44, y + 21, hand(20), TEXT); }
        text(x.count, W - M, y + 20, body(13), SOFT, 'right');
        rowsT.forEach((l, i) => text(l, M + 44, y + 40 + i * 18, body(13.5), SOFT));
        y += 34 + rowsT.length * 18 + 6;
        if (real) { g.save(); g.strokeStyle = RULE; g.lineWidth = 1.3; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke(); g.restore(); }
        y += 9;
      }
      if (shots.length) {
        y += 12; const w = (IN - 20) / 3;
        shots.forEach((s, i) => {
          if (!real) return;
          const x = M + (i % 3) * (w + 10), yy = y + Math.floor(i / 3) * (w + 34), k = Math.max((w - 12) / s.img.width, (w - 12) / s.img.height), sw = (w - 12) / k;
          g.save(); g.shadowColor = 'rgba(60,48,30,.25)'; g.shadowBlur = 4 * S; g.shadowOffsetY = S; g.fillStyle = '#FFFDF7'; g.fillRect(x, yy, w, w + 18); g.restore();
          g.drawImage(s.img, (s.img.width - sw) / 2, (s.img.height - sw) / 2, sw, sw, x + 6, yy + 6, w - 12, w - 12);
          g.font = hand(14); let t = s.name; while (t.length > 4 && g.measureText(t).width > w - 10) t = t.slice(0, -2).trimEnd() + '…';
          text(t, x + w / 2, yy + w + 10, hand(14), TEXT, 'center');
        });
        y += Math.ceil(shots.length / 3) * (w + 34);
      }
      return y + 18;
    };
    const H = Math.ceil(draw(false));
    cv.width = W * S; cv.height = H * S;
    g.fillStyle = PAGE; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = g.createPattern(lines, 'repeat'); g.fillRect(0, 0, cv.width, cv.height);
    g.scale(S, S); draw(true);
    return (rec.blob = await new Promise(r => cv.toBlob(r, 'image/png')));
  })().catch(() => { if (pic === rec) pic = { key: '', blob: null, job: null }; return null; });
  return rec.job;
}
// Phones get the share sheet (Save Image, WhatsApp…), computers a download.
export async function savePicture(c, phone, toast) {
  const waited = !(pic.blob); if (waited) toast('Making the picture…');
  const blob = await picture(c);
  if (!blob) { toast('Couldn’t make the picture. Try again.'); return; }
  const name = `${CITY.toLowerCase().replace(/\s+/g, '-')}-${fin().start}.png`, file = new File([blob], name, { type: 'image/png' });
  if (phone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e?.name === 'AbortError') return; if (e?.name === 'NotAllowedError') { toast('The picture is ready. Tap Save as picture again.'); return; } }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Picture saved');
}
