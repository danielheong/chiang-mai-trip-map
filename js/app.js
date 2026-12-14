// Chiang Mai Trip Map — main app.
// Map: Leaflet + CARTO basemap tiles (OpenStreetMap data).
// Search: built-in list (instant) + Photon geocoder (OpenStreetMap) + pasted Google Maps links/coordinates.
// Storage: localStorage, with export/import to a JSON file.
import { CATS, CAT_KEYS, IDEAS, DIR, AREAS, DECOR, LANDMARKS, EXTRA_ICONS } from './data.js?v=202612142104';
import { watercolorStyle, nightStyle } from './mapstyle.js?v=202612142104';
import * as sync from './sync.js?v=202612142104';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612142104';
import * as spend from './expenses.js?v=202612142104';
import * as ess from './essentials.js?v=202612142104';
import * as bills from './bills.js?v=202612142104';
import * as tt from './timetable.js?v=202612142104';
import * as money from './money.js?v=202612142104';
import * as photos from './photos.js?v=202612142104';
import { routeFor, legText, totalText, WALK_MAX_M } from './routing.js?v=202612142104';
import { $, esc, PRICE, DAYNAMES, openStatus, newId, isMobile, km, fmtDist, norm } from './util.js?v=202612142104';
import { artSVG, dotHTML, ICONS, artOf, svgArt, dotFor, prepaint, pinArt, flattenTextures } from './art.js?v=202612142104';
import { PLACE_ID, parseLoc, isShortLink, isListLink, looksLikeLink, SHORT_HELP, urlIn, textBeforeUrl, linkName, linkHelperReady, unfurlError, resolvePasted } from './links.js?v=202612142104';
import * as tidy from './maptidy.js?v=202612142104';
import { shortName, clusterPins, clusterIcon, declutterLabels } from './maptidy.js?v=202612142104';
import * as tr from './transit.js?v=202612142104';
import * as off from './offline.js?v=202612142104';
import { offlineHTML, saveOffline } from './offline.js?v=202612142104';
import { guessCat, listPinId, existingFor as existingIn } from './listimport.js?v=202612142104';
import * as fx from './motion.js?v=202612142104';
import * as reorder from './reorder.js?v=202612142104';
import * as usage from './usage.js?v=202612142104';
import * as passport from './passport.js?v=202612142104';
import * as passbook from './passbook.js?v=202612142104';

const L = window.L;
const CENTER = [18.7883, 98.9853];
const STORAGE_KEY = 'cm-trip-map-places';
const SEEDED_KEY = 'cm-trip-map-seeded';

/* ---------- small helpers ---------- */
// Day / night look. 'auto' follows the phone or computer setting. Applied first in index.html (no flash).
const THEME_KEY = 'cm-trip-map-theme';
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
let themePref = (() => { try { const t = JSON.parse(localStorage.getItem(THEME_KEY)); return ['day', 'night', 'auto'].includes(t) ? t : 'day'; } catch { return 'day'; } })();
const isNight = () => themePref === 'night' || (themePref === 'auto' && darkMQ.matches);
let mapNight = isNight();
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
// A toast with an action button (e.g. Undo). Stays a little longer.
function toastAction(msg, label, fn) {
  const t = $('#toast'); t.textContent = msg + ' ';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'toastbtn'; b.textContent = label;
  b.addEventListener('click', () => { t.hidden = true; clearTimeout(toastT); fn(); });
  t.appendChild(b); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 6000);
}

/* ---------- state ---------- */
let places = [];
let localChangeAt = 0;   // when this device last changed its pins (for the phone's brief "Synced" note)
// View-only mode: opened from a share link (#view=CODE). Pins come from the trip, nothing is saved.
const VIEW_CODE = (location.hash.match(/^#view=([A-Za-z0-9-]{16,40})$/) || [])[1]?.replace(/-/g, '') || '';
const viewOnly = !!VIEW_CODE;
usage.setup({ viewOnly });   // private usage log; does nothing unless turned on under Trip
// Trip settings: number of days, optional start date and day names. Synced as one extra row.
const META_KEY = 'cm-trip-map-trip', META_ID = '__trip';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function cleanTrip(t) {
  t = t && typeof t === 'object' ? t : {};
  const titles = {};
  for (const [k, v] of Object.entries(t.titles || {})) if (+k >= 1 && +k <= 30 && typeof v === 'string' && v.trim()) titles[+k] = v.trim().slice(0, 40);
  return { days: Math.max(0, Math.min(30, Math.floor(+t.days) || 0)), start: DATE_RE.test(t.start) ? t.start : '', titles, updatedAt: +t.updatedAt || 0 };
}
let trip = cleanTrip(null);
function loadTrip() { try { trip = cleanTrip(JSON.parse(localStorage.getItem(META_KEY) || 'null')); } catch { trip = cleanTrip(null); } }
function saveTrip(patch) {
  trip = cleanTrip({ ...trip, ...patch, updatedAt: Date.now() });
  if (viewOnly) return;
  try { localStorage.setItem(META_KEY, JSON.stringify(trip)); } catch {}
  sync.schedule();
}
if (viewOnly) document.documentElement.classList.add('viewonly');
tt.init({ changed: () => { if (!viewOnly) { localChangeAt = Date.now(); sync.schedule(); } }, markDeleted: id => sync.markDeleted(id), forgetDeleted: id => sync.forgetDeleted(id) });
passport.init({ changed: () => { if (!viewOnly) { localChangeAt = Date.now(); sync.schedule(); } }, markDeleted: id => sync.markDeleted(id), forgetDeleted: id => sync.forgetDeleted(id),
  calm: () => matchMedia('(prefers-reduced-motion: reduce)').matches, lite: () => LITE, lanterns: () => releaseLanterns(),
  pressed: real => { if (real) passport.stamp(finMe()); if (view.kind === 'passport') { renderPanel(); $('#pbody').scrollTop = 0; } } });
passbook.init({ ctx: () => finCtx(), trip: () => (trip.start && ['on', 'after'].includes(todayInfo().state) ? todayInfo().state : ''),
  openTrip: () => showWholeTrip(), openPage: () => { openPassport('book'); endSlide(); }, home: () => { draft = null; setPassBack(false); view = { kind: useTabs() ? 'trip' : 'list' }; renderPanel(); endSlide(); setSheet('full', 0); },
  calm: () => matchMedia('(prefers-reduced-motion: reduce)').matches, lite: () => LITE });
photos.init({ wanted: () => roots().map(p => ({ id: p.id, at: p.photoAt })), onChange: () => { renderPanel(); } });
const syncPhotos = () => { if (!viewOnly) photos.syncNow(roots().map(p => ({ id: p.id, at: p.photoAt }))); };
const PLAN_MODES = ['today', 'days'];
const isPlanMode = m => PLAN_MODES.includes(m);
let mode = 'browse';            // browse | adding
let view = { kind: 'list' };    // list | edit | preview {item}
let draft = null;
let filters = new Set(CAT_KEYS);
let tagFilter = new Set();      // lower-cased tags; empty = show all
let listMode = 'type';          // today | type | near | days (each day by the clock, js/timetable.js)
let filtersOpen = false;
let hideVisited = false;
let favOnly = false;            // Filter → Must-go only
let recapDay = null;            // a day number: Today shows that day's recap (opened from the Recap buttons)
let dayFocus = null;            // a day number to show only that day's stops (and its route)
let me = null;                  // { lat, lng, acc } from the phone's location
let showIdeas = false;   // built-in suggestions are opt-in (Ideas button), to keep the map calm
const hasTagMatch = p => !tagFilter.size || (p.tags || []).some(t => tagFilter.has(t.toLowerCase()));
const visible = p => filters.has(p.cat) && hasTagMatch(p) && !(hideVisited && p.visited) && (!favOnly || p.fav) && (dayFocus == null ? !p.copyOf : p.day === dayFocus);
let bounceId = null;
let fxPin = null;      // { id, kind: 'visit' | 'fav' }: a one-off flourish on that pin at the next map render

/* ---------- storage ---------- */
function load() {
  try { places = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { places = []; }
  if (!Array.isArray(places)) places = [];
  places = places.map(cleanPlace).filter(Boolean);   // fills in fields added later (tags, updatedAt)
}
function persist() {
  if (viewOnly) return;
  localChangeAt = Date.now();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(places)); }
  catch { toast('Couldn’t save in this browser. Use Export to keep a copy.'); }
  sync.schedule();
}
async function seedOnFirstVisit() {
  let seeded = false;
  try { seeded = localStorage.getItem(SEEDED_KEY) === '1'; } catch {}
  if (seeded || places.length) return;
  // A device joining an existing trip gets its pins from the trip instead of the starter pin.
  if (/^#join=/.test(location.hash)) { try { localStorage.setItem(SEEDED_KEY, '1'); } catch {} return; }
  try {
    const res = await fetch('data/seed-pins.json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.places;
      if (Array.isArray(list)) { places = list.map(cleanPlace).filter(Boolean); persist(); }
    }
  } catch {}
  try { localStorage.setItem(SEEDED_KEY, '1'); } catch {}
}
function cleanPlace(p) {
  if (!p || typeof p.name !== 'string' || !isFinite(+p.lat) || !isFinite(+p.lng)) return null;
  return {
    id: typeof p.id === 'string' && p.id ? p.id : newId(),
    name: p.name.slice(0, 80), cat: CATS[p.cat] ? p.cat : 'other', note: typeof p.note === 'string' ? p.note.slice(0, 2000) : '',
    fav: !!p.fav, exact: !!p.exact, lat: +(+p.lat).toFixed(6), lng: +(+p.lng).toFixed(6),
    ideaId: typeof p.ideaId === 'string' ? p.ideaId : null, createdAt: +p.createdAt || Date.now(),
    tags: cleanTags(p.tags),
    updatedAt: +p.updatedAt || +p.createdAt || Date.now(),
    visited: !!p.visited,
    day: Number.isInteger(+p.day) && +p.day >= 1 && +p.day <= 30 && p.day !== null && p.day !== '' ? +p.day : null,
    order: isFinite(+p.order) ? +p.order : 0,
    icon: typeof p.icon === 'string' && p.icon ? p.icon.slice(0, 20) : null,
    hours: cleanHours(p.hours),
    price: Number.isInteger(+p.price) && +p.price >= 0 && +p.price <= 4 ? +p.price : 0,
    sorted: !!p.sorted,   // false = came in as "Other" and hasn't been given a type yet
    photoAt: Number.isSafeInteger(+p.photoAt) && +p.photoAt > 0 ? +p.photoAt : 0,   // when its photo last changed (js/photos.js)
    time: HHMM.test(p.time) ? p.time : '', end: HHMM.test(p.time) && HHMM.test(p.end) ? p.end : '',   // planned time on its day (Timetable)
    dnote: typeof p.dnote === 'string' ? p.dnote.trim().slice(0, 200) : '',   // a note for this day only (places on several days)
    gid: PLACE_ID.test(p.gid) ? p.gid : '',   // Google's place ID, from a pasted link: the Google Maps buttons open the real place (js/links.js)
    keep: p.keep === true ? true : p.keep === false ? false : null,   // always on the map, whatever day is shown (null = automatic: stays)
    copyOf: typeof p.copyOf === 'string' && p.copyOf && p.copyOf !== p.id ? p.copyOf : null,   // another visit of that place (see SHARED)
  };
}
/* A place on more than one day: each extra day is its own pin row ("visit") with copyOf = the first pin's id.
   A visit keeps its own day, order, time and visited tick; everything in SHARED is kept the same across the
   family (savePlace), and its photo is the first pin's. Visits stay out of the Places lists, search and the
   all-days map (one pin per spot); a day's lists, route, Today and Timetable treat them as ordinary stops. */
const SHARED = ['name', 'cat', 'note', 'fav', 'exact', 'lat', 'lng', 'tags', 'icon', 'hours', 'price', 'sorted', 'photoAt', 'ideaId', 'keep', 'gid'];
const rootId = p => p.copyOf || p.id;
// Key places (where you stay, the airport…) stay on the map whichever day is shown. Stays and airports are on unless switched off.
const isKept = p => p.keep ?? (p.cat === 'stay' || p.cat === 'airport' || ess.stays().some(st => st.pin === rootId(p)));
const keptExtra = p => dayFocus != null && !p.copyOf && isKept(p) && !places.some(x => rootId(x) === p.id && x.day === dayFocus)
  && filters.has(p.cat) && hasTagMatch(p) && !(hideVisited && p.visited) && (!favOnly || p.fav);
const family = id => places.filter(x => rootId(x) === id);
const visitDays = p => [...new Set(family(rootId(p)).map(x => x.day).filter(Boolean))].sort((a, b) => a - b);
const roots = () => places.filter(p => !p.copyOf);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanHours(h) {
  if (!h || typeof h !== 'object') return null;
  const open = HHMM.test(h.open) ? h.open : '', close = HHMM.test(h.close) ? h.close : '';
  const closed = Array.isArray(h.closed) ? [...new Set(h.closed.map(Number).filter(d => d >= 0 && d <= 6))] : [];
  return open || close || closed.length ? { open, close, closed } : null;
}
function cleanTags(t) {
  if (!Array.isArray(t)) return [];
  const out = [];
  for (const x of t) {
    const v = String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (v && !out.some(o => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.slice(0, 12);
}
const PRESET_TAGS = ['Booked', 'Want to try', 'Rainy day', 'Sunset', 'Cheap eats', 'Date night', 'With friends'];
function allTags() {
  const seen = new Map();
  for (const p of roots()) for (const t of p.tags || []) { const k = t.toLowerCase(); if (!seen.has(k)) seen.set(k, t); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
function savePlace(p) {
  const clean = cleanPlace({ ...p, updatedAt: Date.now(), ...(p.day ? {} : { time: '', end: '' }) });   // a time only means something on a day
  if (clean.copyOf && (!clean.day || !places.some(x => x.id === clean.copyOf))) {   // a visit taken off its day (or orphaned) just goes
    if (places.some(x => x.id === clean.id)) deletePlace(clean.id);
    return places.find(x => x.id === clean.copyOf) || clean;
  }
  // Moved onto a day where another visit of it already is: keep one (the first pin wins over a visit).
  const twin = clean.day && family(rootId(clean)).find(x => x.id !== clean.id && x.day === clean.day);
  if (twin && clean.copyOf) { if (places.some(x => x.id === clean.id)) deletePlace(clean.id); return twin; }
  if (twin) deletePlace(twin.id);
  const i = places.findIndex(x => x.id === clean.id);
  if (i >= 0) places[i] = clean; else places.push(clean);
  for (const x of family(rootId(clean))) {
    if (x === clean || SHARED.every(k => JSON.stringify(x[k]) === JSON.stringify(clean[k]))) continue;
    for (const k of SHARED) x[k] = clean[k];
    x.updatedAt = clean.updatedAt;
  }
  if (clean.day && clean.time) resortDay(clean.day);
  sync.forgetDeleted(clean.id);
  persist();
  return clean;
}
function deletePlace(id) {
  const gone = places.filter(p => p.id === id || p.copyOf === id);
  places = places.filter(p => !gone.includes(p)); for (const p of gone) sync.markDeleted(p.id); persist();
}
/* Undo for plan changes (day picker, removing / swapping days, moving a stop, Plan for, Done): a snapshot of the
   pins, timetable entries and trip settings taken just before, put back on Undo. Rows that differ get a new
   updatedAt so the undo syncs to the other devices like any edit. */
const planSnap = () => ({ places: JSON.parse(JSON.stringify(places)), entries: JSON.parse(JSON.stringify(tt.rows())), trip: { days: trip.days, start: trip.start, titles: { ...trip.titles } }, focus: dayFocus });
function planRestore(snap) {
  const now = Date.now(), was = new Map(snap.places.map(x => [x.id, x])), cur = new Map(places.map(x => [x.id, x]));
  for (const x of places) if (!was.has(x.id)) sync.markDeleted(x.id);
  places = snap.places.map(x => { const c = cur.get(x.id); if (c && JSON.stringify(c) === JSON.stringify(x)) return c; sync.forgetDeleted(x.id); return { ...x, updatedAt: now }; });
  tt.restore(snap.entries);
  if (JSON.stringify(snap.trip) !== JSON.stringify({ days: trip.days, start: trip.start, titles: trip.titles })) saveTrip(snap.trip);
  dayFocus = snap.focus;
  persist();
}
// Run a plan change, then offer Undo in the toast.
function withUndo(fn, msg) {
  const snap = planSnap();
  armFlip();
  const r = fn();
  if (r === false) return;
  toastAction(typeof msg === 'function' ? msg(r) : msg, 'Undo', () => {
    planRestore(snap);
    if (view.kind === 'detail' && !places.some(x => x.id === view.id)) view = { kind: 'list' };
    armFlip(); renderMap(); renderPanel(); toast('Undone');
  });
}
// Another visit of place `id` on day d (the place itself if it has no day yet).
function addVisit(id, d) {
  const r = places.find(x => x.id === rootId(places.find(y => y.id === id) || { id })); if (!r || !d) return null;
  const on = family(r.id).find(x => x.day === d); if (on) return on;
  if (!r.day) return savePlace({ ...r, day: d, order: nextOrder(d), time: '', end: '' });
  return savePlace({ ...r, id: newId(), copyOf: r.id, day: d, order: nextOrder(d), time: '', end: '', dnote: '', visited: false, createdAt: Date.now() });
}
// Another device changed pins: take the merged list, keep any open edit untouched.
function applyRemote(list) {
  const m = list.find(x => x.id === META_ID);
  if (m) { trip = cleanTrip(m); try { localStorage.setItem(META_KEY, JSON.stringify(trip)); } catch {} }
  tt.applyRemote(list);
  const wasFin = passport.fin()?.at; passport.applyRemote(list);
  places = list.filter(x => x.id !== META_ID && !tt.isEntry(x) && !passport.isRow(x)).map(cleanPlace).filter(Boolean);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(places)); } catch {}
  setTimeout(syncPhotos, 0);   // a new or changed photo elsewhere: fetch it
  const f = passport.fin();
  if (f && f.at !== wasFin && !passport.stamped(finMe())) toastAction(f.by != null && bills.hasNames() ? `${bills.names()[f.by]} finished the trip` : 'The trip is finished', 'Stamp your passport', openPassport);
  if (view.kind === 'edit') { renderMap(); return; }
  renderMap(); renderPanel();
}

/* ---------- map ---------- */
const LITE = document.documentElement.classList.contains('lite');   // Light look: see index.html and the end of style.css
const map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 6, maxZoom: 19, tap: true, ...(LITE ? { fadeAnimation: false, markerZoomAnimation: false } : {}) })
  .setView(CENTER, 14);
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
// Basemap: our own watercolor style (js/mapstyle.js) on OpenFreeMap's free vector tiles,
// drawn by MapLibre GL inside Leaflet. A paper texture is laid over it in CSS (.paper).
const ATTR = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
// Light look draws the map at lower resolution (a phone's 3x screen is 9x the pixels of 1x) and without tile fades.
// Light look leaves out the finest detail (buildings, footpaths, street names): less to draw on every frame of a drag.
const LITE_DROP = new Set(['building', 'path', 'road-name']);
function styleFor(night) { const s = night ? nightStyle : watercolorStyle; return LITE ? { ...s, layers: s.layers.filter(l => !LITE_DROP.has(l.id)) } : s; }
const base = L.maplibreGL({ style: styleFor(mapNight), attribution: ATTR, fadeDuration: 0, ...(LITE ? { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5) } : {}) }).addTo(map);
// Coming back from the background iOS may have dropped the map's graphics memory: redraw it straight away.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { const m = base.getMaplibreMap(); if (m) { m.resize(); m.triggerRepaint(); } } });
base.getMaplibreMap().on('error', e => console.warn('Basemap:', e.error?.message || e));

const decorLayer = L.layerGroup().addTo(map);
const ideaLayer = L.layerGroup().addTo(map);
const pinLayer = L.layerGroup().addTo(map);
const mapEl = $('#map');
tidy.setup(map, mapEl, () => view.kind === 'detail' ? view.id : null);
fx.setupPress();
reorder.setup($('#pbody'), {
  enabled: () => !viewOnly && mode === 'browse' && view.kind === 'list' && listMode === 'days' && !view.tt,
  drop: dropStop,
});
tr.setup(map, mapEl, {
  canOpen: () => mode === 'browse',
  open: item => openPreview(item, false),
  picked: () => view.kind === 'preview' && view.item.source === 'transit' ? view.item : null,
  onToggle: () => syncLayersBtn(),
  toast: m => toast(m),
});
const updateIdeaNames = () => {
  const z = map.getZoom();
  mapEl.classList.toggle('hide-idea-names', z < 14);
  // Icons are smaller when zoomed out and reach full size at street level.
  mapEl.style.setProperty('--ps', z <= 12.5 ? .6 : z <= 13.5 ? .72 : z <= 14.5 ? .86 : 1);
};
if (new URLSearchParams(location.search).has('debug')) window.__map = map;
map.on('zoomend', updateIdeaNames); updateIdeaNames();

// Hand-lettered area names + little paintings, shown only at zooms where they help.
const DECOR_ART = {
  lotus: `<ellipse cx="24" cy="34" rx="15" ry="4.5" fill="#9FBF8A" stroke="#4A4036" stroke-width="1.2"/>
    <path d="M24 33c-5-3-7-9-6-15 3 2 5 6 6 9 1-3 3-7 6-9 1 6-1 12-6 15z" fill="#EBB4C4" stroke="#4A4036" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M24 33c-2-4-2-11 0-17 2 6 2 13 0 17z" fill="#F4CCD7" stroke="#4A4036" stroke-width="1.2" stroke-linejoin="round"/>`,
  tree: `<path d="M24 42v-9" stroke="#8C6A55" stroke-width="2" stroke-linecap="round"/>
    <path d="M24 8c6 5 11 12 11 18a11 8 0 0 1-22 0c0-6 5-13 11-18z" fill="#8FAA72" stroke="#4A4036" stroke-width="1.2" stroke-linejoin="round"/>`,
  hill: `<path d="M4 40c5-10 9-15 13-15 3 0 5 3 7 3 3-7 6-13 9-13 5 0 9 12 11 25z" fill="#93AC74" stroke="#4A4036" stroke-width="1.2" stroke-linejoin="round"/>`,
};
const LK = 'stroke="#4A4036" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const LANDMARK_ART = {
  chedi: `<path d="M24 3v6" fill="none" ${LK}/><path d="M24 8c1.5 6 3 9 6 12H18c3-3 4.500-6 6-12z" fill="#F0C13C" ${LK}/>
    <path d="M15 20h18l3 8H12z" fill="#E6AA2B" ${LK}/><path d="M9 28h30l2 8H7z" fill="#F0C13C" ${LK}/><path d="M5 36h38v5H5z" fill="#F6ECDA" ${LK}/>`,
  gate: `<path d="M5 18h38v23H5z" fill="#C8674B" ${LK}/><path d="M5 18l2-5h5l1 5h5l1-5h10l1 5h5l1-5h5l2 5z" fill="#D97F60" ${LK}/>
    <path d="M18 41V30a6 6 0 0 1 12 0v11z" fill="#F6ECDA" ${LK}/><path d="M9 25h6M33 25h6M9 32h5M34 32h5" fill="none" stroke="#4A4036" stroke-width=".9" opacity=".5" stroke-linecap="round"/>`,
  wat: CATS.see.art,
  lanterns: EXTRA_ICONS.lanterns.art,
  elephant: EXTRA_ICONS.elephant.art,
  hill: DECOR_ART.hill,
  tree: DECOR_ART.tree,
};
function renderDecor() {
  decorLayer.clearLayers();
  const z = map.getZoom();
  for (const a of AREAS) {
    if (z < a.min || z > 17) continue;
    L.marker([a.lat, a.lng], { interactive: false, keyboard: false, zIndexOffset: -1000,
      icon: L.divIcon({ className: `arealbl ${a.size}${a.water ? ' water' : ''}`, iconSize: [0, 0], html: `<span>${esc(a.name)}</span>` }) }).addTo(decorLayer);
  }
  // Landmarks: painted drawings while zoomed out; skipped where one of your pins would cover them.
  const taken = places.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map(p => map.latLngToLayerPoint([p.lat, p.lng]));
  for (const m of LANDMARKS) {
    if (z < m.min || z > m.max) continue;
    const pt = map.latLngToLayerPoint([m.lat, m.lng]);
    if (taken.some(t => Math.abs(t.x - pt.x) < 56 && Math.abs(t.y - pt.y) < 56)) continue;
    L.marker([m.lat, m.lng], { interactive: false, keyboard: false, zIndexOffset: -950,
      icon: L.divIcon({ className: 'decor landmark', iconSize: [42, 42], iconAnchor: [21, 34],
        html: svgArt(LANDMARK_ART[m.kind]) }) }).addTo(decorLayer);
  }
  if (z >= 15 && z <= 17) for (const d of DECOR) {
    L.marker([d.lat, d.lng], { interactive: false, keyboard: false, zIndexOffset: -900,
      icon: L.divIcon({ className: 'decor', iconSize: [30, 30], iconAnchor: [15, 26],
        html: svgArt(DECOR_ART[d.kind]) }) }).addTo(decorLayer);
  }
}
if (!LITE) flattenTextures();
renderDecor();
// Drawing every icon ahead of time is for smoothness later, not for the first screen: do it once the page is idle.
{ const warm = () => prepaint([...Object.values(ICONS).map(i => i.art), ...Object.values(LANDMARK_ART), ...Object.values(DECOR_ART)]);
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2500 }); else setTimeout(warm, 800); }

function pinIcon(p, extra = '') {
  const sel = (view.kind === 'edit' && draft && draft.id === p.id) || (view.kind === 'detail' && view.id === p.id) ? ' sel' : '';
  const bob = bounceId === p.id ? 'bob' : '';
  const heart = p.fav ? `<svg class="fav" viewBox="0 0 24 24" aria-label="Must-go"><path d="M12 20.5 4.2 13A4.8 4.8 0 0 1 12 6.8a4.8 4.8 0 0 1 7.8 6.2z" fill="#E58C7E" stroke="#4A4036" stroke-width="1.4" stroke-linejoin="round"/></svg>` : '';
  return L.divIcon({
    className: `pinicon${sel}${p.fav ? ' fav' : ''}${p.visited ? ' visited' : ''}${fxPin && fxPin.id === p.id ? ' fx-' + fxPin.kind : ''}${extra}`,
    iconSize: [48, 48], iconAnchor: [24, 44],
    html: `<div class="pin"><div class="${bob}">${pinArt(artOf(p))}${heart}${p.visited ? '<span class="vtick" aria-label="Visited">✓</span>' : ''}${p.day && (listMode === 'days' || dayFocus) && !(dayFocus && p.day !== dayFocus) ? `<span class="dbadge" style="background:${dayColor(p.day)}">${dayFocus && p.day === dayFocus && stopNo.has(p.id) ? stopNo.get(p.id) : p.day}</span>` : ''}<span class="nm" title="${esc(p.name)}">${esc(shortName(p.name) || 'New place')}</span></div></div>`,
  });
}
function ideaIcon(i) {
  return L.divIcon({
    className: 'ideaicon', iconSize: [12, 12], iconAnchor: [6, 6],
    html: `<div class="ring" style="color:#8C6A55"></div><span class="nm">${esc(i.name)}</span>`,
  });
}

// Day buttons by the search box: show one day's pins (or all). The map never moves when the day changes.
let stopNo = new Map(), pinSig = '';
const mapDaysEl = $('#mapDays');
function renderMapDays() {
  const n = tripDays();
  mapDaysEl.hidden = !n || MAP_OVERLAY_VIEWS.includes(view.kind);
  document.querySelector('.mapwrap').classList.toggle('has-mapdays', !mapDaysEl.hidden);
  if (mapDaysEl.hidden) return;
  mapDaysEl.innerHTML = `<button type="button" class="mday all" data-mday="" aria-pressed="${!dayFocus}">All</button>`
    + Array.from({ length: n }, (_, k) => k + 1).map(d => `<button type="button" class="mday" data-mday="${d}" aria-pressed="${dayFocus === d}" style="--dc:${dayColor(d)};--dt:${dayInk(d)}" title="${esc(dayTitle(d) || 'Day ' + d)}"><span>${dayFocus === d ? 'Day ' : ''}${d}</span></button>`).join('');
}
function focusDay(d, fit = false) {
  dayFocus = d || null;
  renderMap(); if (view.kind === 'list') renderPanel();
  if (!fit) return;
  const stops = dayFocus ? places.filter(visible) : places.filter(p => p.day && visible(p));
  if (stops.length) map.flyToBounds(L.latLngBounds(stops.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 16, duration: .7 });
}
mapDaysEl.addEventListener('click', e => { const b = e.target.closest('[data-mday]'); if (b) focusDay(+b.dataset.mday || null); });

function renderMap() {
  clearTimeout(navMapT); mapDrawn = { dayFocus, kind: view.kind };
  stopNo = new Map(dayFocus ? stopsOf(dayFocus).map((p, i) => [p.id, i + 1]) : []);   // a focused day's pins show their place in the day
  renderMapDays();
  renderDecor();
  ideaLayer.clearLayers(); pinLayer.clearLayers();
  if (showIdeas && !tagFilter.size) {
    const saved = new Set(places.map(p => p.ideaId).filter(Boolean));
    for (const i of IDEAS) {
      if (saved.has(i.id) || !filters.has(i.cat)) continue;
      L.marker([i.lat, i.lng], { icon: ideaIcon(i), keyboard: true, title: i.name, riseOnHover: true })
        .on('click', () => openPreview({ ...i, ideaId: i.id, source: 'list' }, false))
        .addTo(ideaLayer);
    }
  }
  const groups = mapGroups();
  pinSig = groupSig(groups);
  for (const g of groups) {
    if (g.length === 1) {
      const p = g[0];
      L.marker([p.lat, p.lng], { icon: pinIcon(p, keptExtra(p) ? ' kept' : ''), title: p.name, riseOnHover: true, zIndexOffset: 100 + (p.fav ? 50 : 0) })
        .on('click', () => { if (mode === 'browse') openDetail(p.id, false); })
        .addTo(pinLayer);
    } else {
      const c = L.latLngBounds(g.map(p => [p.lat, p.lng])).getCenter();
      L.marker(c, { icon: clusterIcon(g), title: g.map(p => p.name).join(', '), riseOnHover: true, zIndexOffset: 120 })
        .on('click', () => {
          if (mode !== 'browse') return;
          const b = L.latLngBounds(g.map(p => [p.lat, p.lng]));
          const z = Math.min(18, Math.max(map.getZoom() + 2, map.getBoundsZoom(b.pad(0.6))));
          flyVis(b.getCenter(), z, { duration: .6 });
        })
        .addTo(pinLayer);
    }
  }
  if (draft && view.kind === 'edit') {
    const m = L.marker([draft.lat, draft.lng], { icon: pinIcon(draft, places.some(p => p.id === draft.id) ? '' : ' temp'), draggable: true, zIndexOffset: 1000, title: 'Drag to move' })
      .addTo(pinLayer);
    m.on('dragend', () => {
      const ll = m.getLatLng(); draft.lat = ll.lat; draft.lng = ll.lng; draft.exact = !!draft.gid;   // from a Google link: you've now put it in place
      updateLocUI(draft.gid ? 'You put the pin here by hand. Save to keep it.' : 'Moved by hand. For a precise spot, paste coordinates from Google Maps.', draft.exact);
    });
  }
  if (view.kind === 'import') {
    view.rows.forEach((r, i) => { if (r.pick) L.marker([r.lat, r.lng], { icon: pinIcon({ ...r, id: '__imp' + i }, ' temp'), zIndexOffset: 900, interactive: false }).addTo(pinLayer); });
  }
  if (view.kind === 'preview') {
    const i = view.item;
    const already = places.some(p => i.ideaId && p.ideaId === i.ideaId);
    if (!already && i.source !== 'transit') L.marker([i.lat, i.lng], { icon: pinIcon({ ...i, id: '__preview' }, ' temp'), zIndexOffset: 1000, interactive: false }).addTo(pinLayer);
  }
  bounceId = null; fxPin = null;
  renderRoute();
  tr.renderTransit();
  setTimeout(declutterLabels, 0);
}


// Switching tab or list mode: the map is only rebuilt when what it shows changes (the day in focus, or
// a view that draws its own pins), and only after the panel's slide, so the slide isn't held up by it.
let mapDrawn = null, navMapT = 0;
const MAP_OVERLAY_VIEWS = ['edit', 'import', 'preview'];
function navMap() {
  const d = mapDrawn;
  if (d && d.dayFocus === dayFocus && !MAP_OVERLAY_VIEWS.includes(d.kind) && !MAP_OVERLAY_VIEWS.includes(view.kind)) return;
  clearTimeout(navMapT);
  navMapT = setTimeout(renderMap, calmMotion() ? 0 : SLIDE_MS + 60);
}


// Zooming only rebuilds the pins when their bundling changes; otherwise the drawn pins are kept
// (their size follows --ps in CSS) and only the zoom-dependent paintings are redrawn.
function mapGroups() {
  const editingId = view.kind === 'edit' && draft ? draft.id : null;
  return clusterPins(places.filter(p => (visible(p) || keptExtra(p)) && p.id !== editingId));
}
function groupSig(gs) { return gs.map(g => g.map(p => p.id).join(',')).join('|'); }
map.on('zoomend', () => { if (groupSig(mapGroups()) === pinSig) renderDecor(); else renderMap(); });
map.on('moveend', () => setTimeout(declutterLabels, LITE ? 250 : 0));

/* ---------- panel ---------- */
// The stay pin: tonight's stay from Trip essentials (linked pin, or a pin of the same name), else the first stay, else any 'stay' place.
const pinByName = name => name ? places.find(p => !p.copyOf && p.name.trim().toLowerCase() === name.trim().toLowerCase()) : null;
const stayPin = st => st ? places.find(p => p.id === st.pin) || pinByName(st.name) : null;
function stayOf(iso = bkToday()) {
  if (!viewOnly) { const all = ess.stays(), i = ess.stayOn(iso), pin = stayPin(all[i >= 0 ? i : 0]); if (pin) return pin; }
  return places.find(p => p.cat === 'stay');
}
function distTxt(p) {
  const s = stayOf(); if (!s || s.id === p.id || p.cat === 'stay') return '';
  const d = km(s, p); return d < 1 ? `${Math.round(d * 1000 / 50) * 50} m` : `${d.toFixed(1)} km`;
}
// With Google's place ID these open the place itself; the words before it are only what Google falls back on.
const gSpot = p => (p.gid && !p.exact ? encodeURIComponent(p.name || llOf(p)) : llOf(p));
function gmapsLink(p) { return `https://www.google.com/maps/search/?api=1&query=${gSpot(p)}${p.gid ? `&query_place_id=${p.gid}` : ''}`; }
// Hand-off to real navigation apps. On phones these open the installed app.
const llOf = p => `${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}`;
function gmapsDirLink(p) { return `https://www.google.com/maps/dir/?api=1&destination=${gSpot(p)}${p.gid ? `&destination_place_id=${p.gid}` : ''}`; }
const ROUGH_ZOOM = 12;   // wide enough that the real spot is usually in view
const isRough = p => !!p.gid && !p.exact;   // only the area is known, see roughLoc in js/links.js
function wazeLink(p) { return `https://waze.com/ul?ll=${llOf(p)}&navigate=yes`; }
function goButtons(p) {
  return `<div class="gorow">
    <a class="btn go" href="${gmapsDirLink(p)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.4-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.6 12 21 12 21z" fill="currentColor"/><circle cx="12" cy="9.8" r="2.4" fill="var(--panel)"/></svg>Google Maps</a>
    <a class="btn go" href="${wazeLink(p)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13a8 7 0 1 1 15.5 2.4c-.6 1.6-2 2.8-3.7 3.1M4 13c0 1.8.6 3.3 2 4.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="8" cy="19" r="1.8" fill="currentColor"/><circle cx="14.5" cy="19" r="1.8" fill="currentColor"/><circle cx="9.5" cy="11" r="1.1" fill="currentColor"/><circle cx="14.5" cy="11" r="1.1" fill="currentColor"/></svg>Waze</a>
  </div>`;
}
const tagChips = (tags, cls = 'tg') => (tags || []).map(t => `<span class="${cls}">${esc(t)}</span>`).join('');

// The next re-render slides list rows to their new places (moves, deletes, undo, Done). `fresh`: ids that come in as new.
let flipNext = null, handingOff = false, lastLines = [];
const armFlip = (fresh = []) => { flipNext = { fresh }; };
function renderPanel() {
  const from = shownScreen, to = screenNow(), move = rendering ? null : slideMove(from, to);
  const flip = !rendering && !move && flipNext ? fx.measure($('#pbody'), flipNext.fresh) : null;
  if (!rendering) flipNext = null;
  const skyMoves = !!(move && from.sky !== to.sky);   // the banner slides only when it comes or goes
  if (move && from) scrollMemory[from.key] = $('#pbody').scrollTop;
  const old = move && move.dir ? snapPanel(skyMoves && from.sky) : null;
  rendering++;
  const hadSheet = !!$('#panel > .qsheet-wrap');
  $('#panel > .qsheet-wrap')?.remove();
  try { renderPanelInner(); $('#panel').dataset.view = view.kind; decoratePanel(); } finally { rendering--; }
  // Desktop Days with all days: the panel widens so the days sit side by side as columns.
  const wide = !isMobile() && view.kind === 'list' && listMode === 'days' && !dayFocus && tripDays() > 1;
  if (document.documentElement.classList.contains('ttwide') !== wide) { document.documentElement.classList.toggle('ttwide', wide); map.invalidateSize(); }
  // Money's add/edit sheet is rendered with the list, then lifted out so it covers the whole panel (and the
  // list can't scroll it away). It only animates in when it newly opens, not on every re-render.
  const qs = $('#pbody .qsheet-wrap');
  if (qs) {
    if (!hadSheet) { qs.classList.add('enter'); if (isMobile() && $('#panel').dataset.sheet !== 'full') setSheet('full'); }
    $('#panel').appendChild(qs); fitSheet();
    qs.addEventListener('animationend', () => refitSheet());   // once risen, check the field is in view (slow phones finish late)
  }
  else if (hadSheet && (scrollX || scrollY)) scrollTo(0, 0);   // iOS may have shifted the page to show the keyboard's field
  if (rendering) return;
  shownScreen = screenNow();
  usage.screen(shownScreen.key);
  if (move) { $('#pbody').scrollTop = move.back ? scrollMemory[shownScreen.key] || 0 : 0; slidePanel(move, old, skyMoves && shownScreen.sky); }
  fx.play($('#pbody'), flip);
  fx.drawLines($('#panel'), lastLines, !from || !!move, !!move?.dir);
  lastLines = fx.lineState($('#panel'));
}

/* ---------- sliding between screens ----------
   A real change of screen (another view, list mode or tab) slides the old panel content out one side and the
   new one in from the other, like pages side by side. Re-renders of the same screen (filters, sync, routes)
   don't move. Direction: tab order on phones, then deeper (forward) / back, then the order of list modes. */
let shownScreen = null, rendering = 0, slideStage = null;
const SLIDE_MS = 340;
const scrollMemory = {};
const SLIDE_TABS = ['map', 'plan', 'money', 'trip'];
const SLIDE_MODES = ['today', 'type', 'near', 'days'];
const SLIDE_SIDE = ['money'];
function slideDepth(kind) {
  if (kind === 'list' || kind === 'trip') return 0;
  if (kind === 'money') return useTabs() ? 0 : 1;
  return kind === 'edit' ? 2 : 1;
}
function screenNow() {
  const mode = view.kind === 'list' ? listMode : '';
  return { kind: view.kind, mode, id: view.id || '', tab: currentTab(), key: view.kind + ':' + mode, sky: view.kind === 'list' || view.kind === 'trip' };
}
function slideMove(a, b) {
  if (!a) return null;
  if (useTabs() && a.tab !== b.tab) return { dir: SLIDE_TABS.indexOf(b.tab) > SLIDE_TABS.indexOf(a.tab) ? 1 : -1 };
  const da = slideDepth(a.kind), db = slideDepth(b.kind);
  if (da !== db) return { dir: db > da ? 1 : -1, back: db < da };
  if (a.kind !== b.kind) return { dir: SLIDE_SIDE.indexOf(b.kind) < SLIDE_SIDE.indexOf(a.kind) ? -1 : 1 };
  if (a.mode !== b.mode) return { dir: SLIDE_MODES.indexOf(b.mode) > SLIDE_MODES.indexOf(a.mode) ? 1 : -1 };
  if (a.id !== b.id) return { dir: 0 };   // another place's card: a soft fade, no slide
  return null;
}
// The old screen, laid over the panel so it can slide away. Its content is moved out of #phead/#pbody into
// look-alike shells (moving is nearly free; copying a long list held up the slide on a phone). Only the small
// sky banner is copied, and only when it is about to come or go.
function snapPanel(withSky) {
  endSlide();
  if (calmMotion()) return null;
  const panel = $('#panel'), pr = panel.getBoundingClientRect();
  if (!pr.width) return null;
  const sky = panel.querySelector('.sky');
  const parts = [withSky && sky.offsetHeight ? sky : null, $('#phead'), $('#pbody')].filter(Boolean);
  const top = parts[0].getBoundingClientRect().top, bottom = $('#pbody').getBoundingClientRect().bottom;
  const stage = document.createElement('div');
  stage.className = 'pslide'; stage.setAttribute('aria-hidden', 'true'); stage.inert = true;
  stage.style.top = (top - pr.top - panel.clientTop) + 'px'; stage.style.height = Math.max(0, bottom - top) + 'px';
  const scrolls = [];
  for (const el of parts) {
    const r = el.getBoundingClientRect();
    let c;
    if (el === sky) c = el.cloneNode(true);
    else {
      c = document.createElement('div'); c.className = el.className;
      const y = el.scrollTop;
      while (el.firstChild) c.appendChild(el.firstChild);
      if (y) scrolls.push([c, y]);
    }
    c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    // Placed where it shows on screen (mid-swipe the real content is shifted, the shell isn't).
    Object.assign(c.style, { display: getComputedStyle(el).display, position: 'absolute', margin: '0', boxSizing: 'border-box', transform: '', left: (r.left - pr.left - panel.clientLeft) + 'px', top: (r.top - top) + 'px', width: r.width + 'px', height: r.height + 'px', opacity: el.style.opacity });
    stage.appendChild(c);
  }
  panel.appendChild(stage);
  scrolls.forEach(([c, y]) => { c.scrollTop = y; });
  return { stage };
}
// Both screens wait, already in their starting places, until the new one has been drawn (two frames), then
// move together. Otherwise a busy phone spends the first part of the slide drawing, and the new screen pops in.
function slidePanel(move, old, withSky) {
  if (calmMotion()) { old?.stage.remove(); return; }
  const panel = $('#panel'), sky = panel.querySelector('.sky');
  const els = [$('#phead'), $('#pbody')];
  if (withSky && sky.offsetHeight) els.unshift(sky);
  const ease = 'cubic-bezier(.25,.8,.25,1)';
  if (!move.dir || !old) {
    els.forEach(el => el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' }));
    old?.stage.remove();
    return;
  }
  const w = panel.clientWidth, d = move.dir, ms = SLIDE_MS;
  slideStage = old.stage;
  const out = old.stage.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-d * w}px)`, opacity: .35 }], { duration: ms, easing: ease });
  out.onfinish = out.oncancel = () => { old.stage.remove(); if (slideStage === old.stage) slideStage = null; };
  const ins = els.map(el => el.animate([{ transform: `translateX(${d * w}px)`, opacity: .35 }, { transform: 'none', opacity: 1 }], { duration: ms, easing: ease }));
  const all = [out, ...ins];
  all.forEach(a => a.pause());
  requestAnimationFrame(() => requestAnimationFrame(() => all.forEach(a => { if (a.playState === 'paused') a.play(); })));
  // Safety net if animation frames stall (hidden tab, busy phone): never leave the old screen up or the new one off to the side.
  setTimeout(() => { if (old.stage.isConnected) { old.stage.remove(); if (slideStage === old.stage) slideStage = null; } ins.forEach(a => { if (a.playState !== 'finished' && a.playState !== 'idle') a.finish(); }); }, ms + 500);
}
/* ---------- phone: swipe the sheet sideways to change tab; on an inner screen, swipe right to go back ----------
   The content follows the finger; on release it either goes (far enough, or flicked) and the normal slide
   carries on from where the finger left it, or springs back. Screens with unsaved typing don't swipe. */
let swipe = null;
function swipeTargets() {
  if (!useTabs() || mode !== 'browse' || view.edit || view.adding || view.tt || ['edit', 'import', 'daypick'].includes(view.kind)) return null;
  if (slideDepth(view.kind) > 0) return $('#phead [data-back], #phead [data-back-days]') ? { prev: 'back', next: null } : null;
  const i = SLIDE_TABS.indexOf(currentTab());
  return i < 0 ? null : { prev: SLIDE_TABS[i - 1] || null, next: SLIDE_TABS[i + 1] || null };
}
// Not on form fields, and not inside a row that scrolls sideways itself (filter chips, icon pickers).
function canSwipe(el) {
  if (el.closest('input,textarea,select,[contenteditable]')) return false;
  for (; el && el !== panelEl; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return false;
  }
  return true;
}
function swipeStart(x, t) {
  const tg = swipeTargets();
  if (!tg) return false;
  endSlide();
  swipe = { x0: x, dx: 0, tg, trail: [[t, x]], w: panelEl.clientWidth, els: [$('#phead'), $('#pbody')] };
  return true;
}
function swipeMove(x, t) {
  const s = swipe; if (!s) return;
  const raw = x - s.x0, to = raw < 0 ? s.tg.next : s.tg.prev;
  s.dx = to ? raw : raw * .2;                     // nothing that way: just a little give
  s.trail.push([t, x]);
  while (s.trail.length > 2 && t - s.trail[0][0] > 90) s.trail.shift();
  const f = Math.min(1, Math.abs(s.dx) / s.w);
  s.els.forEach(el => { el.style.transform = `translate3d(${s.dx}px,0,0)`; el.style.opacity = 1 - f * .6; });
}
function swipeEnd(released) {
  const s = swipe; swipe = null; if (!s) return;
  const [t0, x0] = s.trail[0], [t1, x1] = s.trail[s.trail.length - 1];
  const v = released && t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;   // px per ms
  const to = s.dx < 0 ? s.tg.next : s.tg.prev;
  const go = released && to && (Math.abs(s.dx) > s.w * .3 || (Math.abs(s.dx) > 30 && Math.abs(v) > .35 && Math.sign(v) === Math.sign(s.dx)));
  if (go) {
    // The old screen is copied where the finger left it (snapPanel), then the real content is put straight.
    if (to === 'back') $('#phead [data-back], #phead [data-back-days]').click(); else goTab(to);
    s.els.forEach(el => { el.style.transform = el.style.opacity = ''; });
    return;
  }
  s.els.forEach(el => {
    const from = { transform: el.style.transform, opacity: el.style.opacity };
    el.style.transform = el.style.opacity = '';
    if (!calmMotion()) el.animate([from, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.25,.8,.25,1)' });
  });
}
// A new screen change mid-slide: drop the old copy and let the current content land at once.
function endSlide() {
  if (slideStage) { slideStage.getAnimations().forEach(a => a.cancel()); slideStage.remove(); slideStage = null; }
  const panel = $('#panel');
  [panel.querySelector('.sky'), $('#phead'), $('#pbody')].forEach(el => el.getAnimations().forEach(a => a.finish()));
}
function renderPanelInner() {
  const head = $('#phead'), body = $('#pbody');
  if (view.kind === 'trip') { renderTrip(head, body); return; }
  if (view.kind === 'list') {
    const n = places.length;
    const nv = places.filter(p => p.visited).length;
    const fcount = (filters.size < CAT_KEYS.length ? 1 : 0) + tagFilter.size + (hideVisited ? 1 : 0) + (favOnly ? 1 : 0);
    const ti = todayInfo();
    const sub = listMode === 'today' && ti.state === 'on' ? `Day ${ti.day}${dayDate(ti.day).text ? ' · ' + esc(dayDate(ti.day).text) : ''}`
      : n ? `${n} ${n === 1 ? 'place' : 'places'}${nv ? ` · ${nv} visited` : ''}` : '';
    head.innerHTML = `<div class="ptitle"><h2${isPlanMode(listMode) ? ' class="swash"' : ''}>${{ today: 'Today', days: 'Plan', near: 'Near me' }[listMode] || 'My places'}</h2>${sub ? `<span class="pcount">${sub}</span>` : ''}</div>
      ${n ? `<div class="modebar"><div class="modes" role="tablist" aria-label="Views">
        ${(!useTabs() ? [['today', 'Today'], ['type', 'Places'], ['near', 'Near'], ['days', 'Days']] : isPlanMode(listMode) ? [['today', 'Today'], ['days', 'Days']] : [['type', 'Places'], ['near', 'Near me']]).map(([k, t]) => `<button type="button" role="tab" class="mode" data-listmode="${k}" aria-selected="${listMode === k}">${t}</button>`).join('')}</div>
        ${listMode === 'days' ? '' : `<button type="button" class="filterbtn" data-filtertoggle aria-expanded="${filtersOpen}" aria-label="Filter places${fcount ? `, ${fcount} active` : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16M7 12h10M10 17.5h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Filter</span>${fcount ? `<b>${fcount}</b>` : ''}</button>`}</div>` : ''}
      ${n && filtersOpen && listMode !== 'days' ? `<div class="fdrawer">
        <div class="frow"><span class="flabel">Type</span><div class="filters" role="group" aria-label="Show types">${CAT_KEYS.map(c => `<button type="button" class="fchip" data-f="${c}" aria-pressed="${filters.has(c)}">${dotHTML(c)}${CATS[c].short || CATS[c].label}</button>`).join('')}</div></div>
        ${allTags().length ? `<div class="frow"><span class="flabel">Tags</span><div class="filters" role="group" aria-label="Filter by tag">${allTags().map(t => `<button type="button" class="tchip" data-tf="${esc(t)}" aria-pressed="${tagFilter.has(t.toLowerCase())}">#${esc(t)}</button>`).join('')}</div></div>` : ''}
        <div class="frow"><span class="flabel">Must-go</span><div class="filters"><button type="button" class="tchip" data-favonly aria-pressed="${favOnly}">♥ Must-go only</button></div></div>
        <div class="frow"><span class="flabel">Visited</span><div class="filters"><button type="button" class="tchip" data-hidevisited aria-pressed="${hideVisited}">Hide visited places</button>${fcount ? '<button type="button" class="tclear" data-fclear>Clear all filters</button>' : ''}</div></div>
      </div>` : ''}`;
    if (!n) {
      body.innerHTML = (showJoinHint() ? joinHintHTML() : '') + `<div class="empty">
        ${svgArt(CATS.see.art, 'art')}
        <h3>No places yet</h3>
        <p>Tap <b>Add a place</b> to search by name, paste a Google Maps link, or drop a pin on the map.</p>
        <p class="fine">Tip: paste the link of a Google Maps saved list to bring in every place at once.</p>
        <p><button type="button" class="btn primary" data-addfirst>Add a place</button></p></div>`;
      return;
    }
    body.innerHTML = (showJoinHint() ? joinHintHTML() : '') + listBody();
    return;
  }

  if (view.kind === 'sync') { renderSyncPanel(head, body); return; }
  if (view.kind === 'import') { renderImportPanel(head, body); return; }
  if (view.kind === 'daypick') { renderDayPick(head, body); return; }
  if (view.kind === 'sort') { renderSort(head, body); return; }
  if (view.kind === 'essentials') { ess.render(head, body, view, essCtx()); return; }
  if (view.kind === 'money') { money.render(head, body, view, moneyCtx()); return; }
  if (view.kind === 'passport') { passport.render(head, body, finCtx()); return; }

  if (view.kind === 'detail') {
    const p = places.find(x => x.id === view.id);
    if (!p) { view = { kind: 'list' }; renderPanel(); return; }
    const d = distTxt(p);
    head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>`;
    const st = openStatus(p);
    const where = me ? `${fmtDist(km(me, p))} from you` : d ? `${d} from your stay` : '';
    body.innerHTML = `<div class="idea card">
      <div class="hero">${dotFor(p)}<div><span class="tag">${CATS[p.cat].label}${p.price ? ' · ' + PRICE[p.price] : ''}${p.fav ? ' · <span class="heart">♥</span> must-go' : ''}</span>
      <h3>${esc(p.name)}</h3></div></div>
      ${photos.url(rootId(p), p.photoAt) ? `<button type="button" class="phbig" data-phview="${esc(p.id)}" aria-label="Show the photo of ${esc(p.name)} bigger"><img src="${photos.url(rootId(p), p.photoAt)}" alt="Photo of ${esc(p.name)}"></button>` : p.photoAt ? '<p class="fine">The photo is on its way from your other device.</p>' : ''}
      ${st || where || p.day ? `<p class="metaline">${st ? `<span class="openst ${st.open === true ? 'is-open' : st.open === false ? 'is-closed' : ''}"><b></b>${esc(st.text)}</span>` : ''}${where ? `<span>${where}</span>` : ''}${p.day ? `<span class="dpill" style="--dc:${dayColor(p.day)};--dt:${dayInk(p.day)}">Day ${p.day}${p.time ? ` · ${p.time}${p.end ? '–' + p.end : ''}` : ''}</span>` : ''}${family(rootId(p)).filter(x => x !== p && x.day).sort((a, b) => a.day - b.day).map(x => `<button type="button" class="dpill other" data-open="${esc(x.id)}" style="--dc:${dayColor(x.day)};--dt:${dayInk(x.day)}" aria-label="Open the Day ${x.day} visit">also Day ${x.day}${x.time ? ` · ${x.time}` : ''}</button>`).join('')}${p.visited ? '<span class="vt">✓ visited</span>' : ''}</p>` : ''}
      ${p.dnote ? `<p class="dnoteline"><b>Day ${p.day}:</b> ${esc(p.dnote)}</p>` : ''}
      ${goButtons(p)}
      ${isRough(p) ? `<p class="fine">The pin only shows the area, so go with Google Maps: it opens the real place.${viewOnly ? '' : ` <button type="button" class="linkbtn sm" data-edit="${esc(p.id)}">Put the pin in place</button>`}</p>` : ''}
      ${viewOnly ? '' : ess.cardHTML(places.find(x => x.id === rootId(p)) || p) || (p.cat === 'stay' ? `<p class="fine"><button type="button" class="linkbtn sm" data-setstay="${esc(rootId(p))}">This is where we stay</button> · shows its address for a driver, check-in and check-out here</p>` : '')}
      <div class="planrow">
        <button type="button" class="btn ${p.visited ? 'done' : ''}" data-visit="${esc(p.id)}" aria-pressed="${p.visited}">${p.visited ? '✓ Been here' : 'Mark as visited'}</button>
        <label class="daypick"><span>Plan for</span><select data-setday="${esc(p.id)}" aria-label="Plan for which day">${dayOptions(p.day, p)}</select></label>
      </div>
      ${viewOnly ? '' : `<label class="keeprow"><input type="checkbox" data-keep="${esc(rootId(p))}"${isKept(p) ? ' checked' : ''}><span>Always on the map <small>shows on every day, like where you stay or the airport</small></span></label>`}
      ${p.note ? `<div><span class="eyebrow">Notes</span><p class="dnote">${esc(p.note)}</p></div>` : ''}
      ${p.hours?.open && p.hours?.close ? `<div><span class="eyebrow">Hours</span><p class="plain">${p.hours.open}–${p.hours.close}${p.hours.closed.length ? ` · closed ${p.hours.closed.map(x => DAYNAMES[x]).join(', ')}` : ''}</p></div>` : ''}
      ${p.tags?.length ? `<div><span class="eyebrow">Tags</span><div class="tgs">${tagChips(p.tags)}</div></div>` : ''}
      <div class="cardfoot"><button type="button" class="linkbtn" data-edit="${esc(p.id)}">Edit details</button>${!viewOnly && ess.stays().some(st => st.pin === rootId(p)) ? `<button type="button" class="linkbtn" data-unstay="${esc(rootId(p))}">Not where we stay</button>` : ''}${viewOnly || p.photoAt ? '' : `<button type="button" class="linkbtn" data-phmenu="${esc(p.id)}" aria-haspopup="menu" aria-expanded="false">Add a photo</button><input type="file" accept="image/*" data-phadd="${esc(p.id)}" hidden>`}
        <span class="fine">${p.exact ? 'Exact spot' : 'Approximate spot'}</span></div></div>`;
    return;
  }

  if (view.kind === 'import') {
    view.rows.forEach((r, i) => { if (r.pick) L.marker([r.lat, r.lng], { icon: pinIcon({ ...r, id: '__imp' + i }, ' temp'), zIndexOffset: 900, interactive: false }).addTo(pinLayer); });
  }
  if (view.kind === 'preview') {
    const i = view.item;
    const saved = places.find(p => (i.ideaId && p.ideaId === i.ideaId) || p.name.toLowerCase() === i.name.toLowerCase());
    const src = { list: 'Idea', osm: 'OpenStreetMap', link: 'Google Maps link', transit: 'Getting around' }[i.source] || 'Result';
    const d = distTxt(i);
    head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>`;
    body.innerHTML = `<div class="idea">
      <div class="hero">${i.source === 'transit' ? `<span class="dot trdot k-${i.trKind}">${tr.trGlyph(i.trKind === 'stop' ? 'bus' : i.trKind)}</span>` : dotHTML(i.cat)}<div><span class="tag">${src}${i.source === 'transit' ? '' : ' · ' + CATS[i.cat].label}</span>
      <h3>${esc(i.name)}</h3></div></div>${i.area ? `<p class="fine" style="margin-top:-6px">${esc(i.area)}</p>` : ''}${i.blurb ? `<p>${esc(i.blurb)}</p>` : ''}
      ${d ? `<p class="fine">About ${d} from your stay, as the crow flies.</p>` : ''}
      <div class="row">${saved ? `<button type="button" class="btn" data-open="${esc(saved.id)}">Already on your map · open</button>` : `<button type="button" class="btn primary" data-adopt>Add to my map</button>`}
      <a class="btn ghost" href="${i.source === 'list' ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.name + ' Chiang Mai')}` : gmapsLink(i)}" target="_blank" rel="noopener">View on Google Maps ↗</a></div>
      ${goButtons(i)}
      <p class="fine">${i.source === 'transit' ? 'From OpenStreetMap. Routes and timetables change, so check locally before relying on it.' : i.source === 'osm'
        ? 'Location from OpenStreetMap. Usually spot on, but give it a glance on the map before you rely on it.'
        : 'Built-in spots are approximate. Check opening days before you go.'}</p></div>`;
    return;
  }

  // edit
  const p = draft, isNew = !places.some(x => x.id === p.id);
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>`;
  const d = distTxt(p);
  body.innerHTML = `<form class="form" id="form" autocomplete="off">
    <div class="nameline"><div><label class="l" for="f-name">Name</label><input type="text" id="f-name" value="${esc(p.name)}" placeholder="e.g. Hostel near Tha Phae Gate" maxlength="80" required></div>
      <label class="favheart" for="f-fav" title="Must-go"><input type="checkbox" id="f-fav" ${p.fav ? 'checked' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5 3.9 12.6A5 5 0 0 1 12 6.4a5 5 0 0 1 8.1 6.2z"/></svg><small>Must-go</small></label></div>
    ${isRough(p) ? `<div class="exactbox" id="roughBox"><p class="hint" id="roughHint">This link has no exact spot, so the pin only shows the area. It can be several km off. <b>Drag the pin into place</b>, or paste the coordinates under Exact location below. You can also save it as it is: the Google Maps button opens the real place.</p><a href="${gmapsLink(p)}" target="_blank" rel="noopener">See where it is in Google Maps ↗</a></div>` : ''}
    <div class="photobox" id="photoBox">${photoBoxHTML(p)}</div>
    <div><span class="l">Type</span>
      <div class="cats">${CAT_KEYS.map(c => `<input type="radio" name="cat" id="f-cat-${c}" value="${c}" ${p.cat === c ? 'checked' : ''}><label for="f-cat-${c}">${dotHTML(c)}${CATS[c].short || CATS[c].label}</label>`).join('')}</div></div>
    <div><span class="l">Plan for</span>
      <div class="daychips" role="radiogroup" aria-label="Plan for which day">${['', ...Array.from({ length: Math.max(1, tripDays()) }, (_, i) => i + 1)].map(v => `<input type="radio" name="f-day" id="f-day-${v || 0}" value="${v}" ${(p.day || '') === v ? 'checked' : ''}><label for="f-day-${v || 0}"${v ? ` style="--dc:${dayColor(v)}"` : ''}>${v ? `<i></i>Day ${v}` : 'Not planned'}</label>`).join('')}</div>
      <div class="hours ftime"${p.day ? '' : ' hidden'}><span class="opt">Time</span><input type="time" id="f-time" value="${p.time || ''}" aria-label="Starts at"><span>to</span><input type="time" id="f-end" value="${p.end || ''}" aria-label="Ends at"></div>
      ${visitDays(p).length > 1 && p.day ? `<div class="fdnote"><label class="l" for="f-dnote">Note for Day ${p.day} only <small class="opt">e.g. dinner, or “book ahead”</small></label><input class="xin" id="f-dnote" type="text" maxlength="200" value="${esc(p.dnote || '')}"></div>` : ''}</div>
    <div><label class="l" for="f-note">Notes</label><textarea id="f-note" placeholder="Opening hours, what to order, price, booking ref…" maxlength="2000">${esc(p.note)}</textarea></div>
    <details class="more"${p.exact ? '' : ' open'}><summary>More details <small>${p.exact ? 'icon, price, opening hours, tags, exact spot' : 'the spot is approximate · icon, price, hours, tags'}</small></summary>
    <div><span class="l">Icon</span>
      <div class="icons" role="radiogroup" aria-label="Icon">
        <input type="radio" name="icon" id="f-icon-auto" value="" ${!p.icon ? 'checked' : ''}><label for="f-icon-auto" title="Same as type">${dotFor({ cat: p.cat })}<span>Auto</span></label>
        ${Object.entries(ICONS).filter(([k]) => k !== p.cat && (k !== 'plane' || p.icon === 'plane')).map(([k, v]) => `<input type="radio" name="icon" id="f-icon-${k}" value="${k}" ${p.icon === k ? 'checked' : ''}><label for="f-icon-${k}" title="${esc(v.label)}"><span class="dot" style="background:var(--paper-2)">${svgArt(v.art)}</span></label>`).join('')}
      </div></div>
      <div><span class="l">Price</span><div class="seg" role="radiogroup" aria-label="Price">${PRICE.map((t, i) => `<input type="radio" name="price" id="f-price-${i}" value="${i}" ${(p.price || 0) === i ? 'checked' : ''}><label for="f-price-${i}">${i ? t : '–'}</label>`).join('')}</div></div>
    <div><span class="l">Opening hours <small class="opt">optional, Chiang Mai time</small></span>
      <div class="hours"><input type="time" id="f-open" value="${p.hours?.open || ''}" aria-label="Opens"><span>to</span><input type="time" id="f-close" value="${p.hours?.close || ''}" aria-label="Closes"></div>
      <div class="seg days" role="group" aria-label="Closed on">${[1, 2, 3, 4, 5, 6, 0].map(d => `<input type="checkbox" id="f-closed-${d}" value="${d}" ${p.hours?.closed?.includes(d) ? 'checked' : ''}><label for="f-closed-${d}" title="Closed on ${DAYNAMES[d]}">${DAYNAMES[d].slice(0, 2)}</label>`).join('')}<span class="segnote">closed</span></div></div>
    <div><label class="l" for="f-tag">Tags</label>
      <div class="tagbox" id="tagBox"></div>
      <div class="sugs" id="tagSugs"></div></div>
    <div class="exactbox${p.exact ? ' ok' : ''}" id="exactBox">
      <label class="l" for="f-loc">Exact location</label>
      <p class="hint" id="exactHint">${p.exact ? 'Pinned at an exact spot.' : 'This spot is approximate. Drag the pin on the map, or paste coordinates or a Google Maps link.'}</p>
      <div class="locrow"><input type="text" id="f-loc" placeholder="18.7877, 98.9934 or a Google Maps link"><button type="button" class="btn ghost" data-loc>Apply</button></div>
      <details class="how"><summary>How do I get these?</summary>
        <p><b>Computer:</b> in Google Maps, right-click the exact spot. The first line is the coordinates; click it to copy.</p>
        <p><b>Phone:</b> in Google Maps, long-press the exact spot to drop a pin. The coordinates show in the search bar; tap to copy.</p>
        <p><b>Easiest:</b> in Google Maps tap <b>Share → Copy link</b> and paste it here.</p></details>
    </div>
    <div class="meta"><span id="f-coords">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</span>${d ? `<span>${d} from your stay</span>` : ''}
      <a id="f-gmaps" href="${gmapsLink(p)}" target="_blank" rel="noopener">Open in Google Maps ↗</a></div>
    ${isNew ? '' : `<div class="row" id="delRow"><button type="button" class="btn danger" data-del>Delete pin</button></div>`}
    </details>
    <div class="savebar"><button type="button" class="btn ghost" data-back>Cancel</button><button type="submit" class="btn primary">${isNew ? 'Save pin' : 'Save changes'}</button></div>
  </form>`;
  const f = $('#form'), nm = $('#f-name');
  renderTagEditor();
  nm.addEventListener('input', () => { draft.name = nm.value; });
  nm.addEventListener('change', () => renderMap());
  f.addEventListener('change', e => {
    if (e.target.name === 'cat') { draft.cat = e.target.value; renderMap(); }
    if (e.target.id === 'f-fav') { draft.fav = e.target.checked; renderMap(); }
    if (e.target.name === 'icon') { draft.icon = e.target.value || null; renderMap(); }
    if (e.target.name === 'price') draft.price = +e.target.value;
    if (e.target.name === 'f-day') { draft.day = pickDay(e.target.value); if (draft.day) draft.order = nextOrder(draft.day, draft.id); $('.ftime').hidden = !draft.day; }
    if (e.target.id === 'f-time' || e.target.id === 'f-end') { draft.time = $('#f-time').value; draft.end = $('#f-time').value ? $('#f-end').value : ''; }
    if (/^f-(open|close|closed-)/.test(e.target.id)) draft.hours = cleanHours({ open: $('#f-open').value, close: $('#f-close').value,
      closed: [...document.querySelectorAll('[id^="f-closed-"]:checked')].map(x => +x.value) });
  });
  $('#f-note').addEventListener('input', e => { draft.note = e.target.value; });
  $('#f-dnote')?.addEventListener('input', e => { draft.dnote = e.target.value; });
  // Photo: pick a file (camera roll / screenshot), or paste a copied image anywhere in the form.
  const takePhoto = async blob => {
    const box = $('#photoBox'); box.classList.add('busy');
    try { draft._photo = await photos.shrink(blob); } catch { toast('That picture couldn’t be read. Try another one.'); }
    box.classList.remove('busy'); box.innerHTML = photoBoxHTML(draft);
  };
  f.addEventListener('change', e => { if (e.target.id === 'f-photo' && e.target.files[0]) takePhoto(e.target.files[0]); });
  f.addEventListener('click', e => {
    if (e.target.closest('[data-phremove]')) { draft._photo = ''; $('#photoBox').innerHTML = photoBoxHTML(draft); }
    const pm = e.target.closest('[data-phmenu]'); if (pm) openPhotoMenu(pm, $('#f-photo'), takePhoto);
  });
  f.addEventListener('paste', e => { const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/')); if (it) { e.preventDefault(); takePhoto(it.getAsFile()); } });
  $('#f-loc').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyLoc(); } });
  f.addEventListener('submit', e => {
    e.preventDefault();
    draft.name = nm.value.trim(); draft.sorted = true;
    if (!draft.name) { nm.focus(); toast('Give it a name first.'); return; }
    const pending = $('#f-tag')?.value.trim(); if (pending) addTag(pending);
    if (draft._photo !== undefined) {
      if (draft._photo) { const at = photos.put(rootId(draft), draft._photo); if (at) draft.photoAt = at; else toast('This phone’s storage for the app is full, so the photo wasn’t saved.'); }
      else { photos.remove(rootId(draft)); draft.photoAt = 0; }
    }
    const saved = savePlace(draft);
    editSnap = null;
    toast(isNew ? 'Pinned!' : 'Saved');
    bounceId = isNew ? saved.id : null;
    openDetail(saved.id, false);
  });
  if (isNew && !isRough(p)) setTimeout(() => nm.focus({ preventScroll: true }), 30);
}




/* ---------- quick-action menu (⋯ on list items) ---------- */
let menuFor = null, menuBtn = null;
const menuEl = document.createElement('div');
menuEl.className = 'qmenu'; menuEl.id = 'qmenu'; menuEl.setAttribute('role', 'menu'); menuEl.hidden = true;
document.body.appendChild(menuEl);
function openMenu(btn) {
  const p = places.find(x => x.id === btn.dataset.more); if (!p) return;
  if (menuFor === p.id) { closeMenu(); return; }
  closeMenu(); menuFor = p.id; menuBtn = btn; btn.setAttribute('aria-expanded', 'true');
  const it = (act, label, icon, cls = '') => `<button type="button" role="menuitem" class="qi ${cls}" data-qa="${act}">${icon}<span>${label}</span></button>`;
  const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  menuEl.innerHTML = `<div class="qhead">${esc(shortName(p.name))}</div>
    ${viewOnly ? '' : it('edit', 'Edit', ic('<path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'))}
    ${viewOnly ? '' : it('visit', p.visited ? 'Mark as not visited' : 'Mark as visited', ic('<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'))}
    ${viewOnly ? '' : it('fav', p.fav ? 'Remove must-go' : 'Make must-go', ic('<path d="M12 20.5 4.2 13A4.8 4.8 0 0 1 12 6.8a4.8 4.8 0 0 1 7.8 6.2z" fill="' + (p.fav ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'))}
    ${viewOnly ? '' : `<label class="qi qday">${ic('<rect x="4" y="5.5" width="16" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 10h16M9 3.5v4M15 3.5v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>')}<span>Plan for</span><select data-setday="${esc(p.id)}" aria-label="Plan ${esc(p.name)} for which day">${dayOptions(p.day, p)}</select></label>`}
    ${viewOnly ? '' : it('keep', isKept(p) ? 'Only on its own days' : 'Always on the map', ic('<path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z" fill="' + (isKept(p) ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 13v7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'))}
    ${it('show', 'Show on map', ic('<path d="M12 21s-6.5-6.4-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.6 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="9.8" r="2.3" fill="currentColor"/>'))}
    <a role="menuitem" class="qi" href="${gmapsDirLink(p)}" target="_blank" rel="noopener">${ic('<path d="M4 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>')}<span>Google Maps directions</span></a>
    <a role="menuitem" class="qi" href="${wazeLink(p)}" target="_blank" rel="noopener">${ic('<path d="M4 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>')}<span>Waze directions</span></a>
    ${viewOnly ? '' : `<div class="qsep"></div>` + it('del', p.copyOf ? `Remove from Day ${p.day}…` : 'Delete…', ic('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'), 'danger')}`;
  menuEl.hidden = false;
  placeMenu();
  menuEl.querySelector('.qi')?.focus({ preventScroll: true });
}
function placeMenu() {
  if (!menuBtn || menuEl.hidden) return;
  const r = menuBtn.getBoundingClientRect(), w = menuEl.offsetWidth, h = menuEl.offsetHeight, vw = innerWidth, vh = innerHeight;
  let left = Math.min(vw - w - 8, Math.max(8, r.right - w)), top = r.bottom + 4;
  if (top + h > vh - 8) top = Math.max(8, r.top - h - 4);
  top = Math.max(8, Math.min(top, vh - h - 8));   // never off the screen (e.g. a row scrolled out of view)
  menuEl.style.left = left + 'px'; menuEl.style.top = top + 'px';
}
function closeMenu(focusBack = false) {
  if (menuEl.hidden) return;
  menuEl.hidden = true; menuBtn?.setAttribute('aria-expanded', 'false');
  if (focusBack) menuBtn?.focus({ preventScroll: true });
  menuFor = null; menuBtn = null;
}
async function deleteWithUndo(id) {
  const p = places.find(x => x.id === id); if (!p) return;
  const gone = places.filter(x => x.id === id || x.copyOf === id).map(x => ({ ...x })).sort((a, b) => !!a.copyOf - !!b.copyOf);   // the place before its visits
  if (view.kind === 'list') await fx.leave(fx.rowsFor($('#pbody'), gone.map(x => x.id)));
  if (!places.some(x => x.id === id)) return;   // tapped twice
  deletePlace(id);
  if (view.kind === 'detail' && view.id === id) view = p.copyOf ? { kind: 'detail', id: p.copyOf } : { kind: 'list' };
  armFlip(); renderMap(); renderPanel();
  toastAction(p.copyOf ? `Took “${shortName(p.name)}” off Day ${p.day}.` : `Deleted “${shortName(p.name)}”.`, 'Undo', () => { for (const x of gone) savePlace(x); armFlip(); renderMap(); renderPanel(); toast('Restored'); });
}
menuEl.addEventListener('click', e => {
  const b = e.target.closest('[data-qa]'); if (!b) { if (e.target.closest('a')) closeMenu(); return; }
  const id = menuFor, p = places.find(x => x.id === id); if (!p) { closeMenu(); return; }
  const act = b.dataset.qa;
  if (act === 'del') {
    b.outerHTML = `<div class="qconfirm"><span>${p.copyOf ? `Take it off Day ${p.day}? It stays on its other days.` : `Delete “${esc(shortName(p.name))}”${family(p.id).length > 1 ? ' from every day' : ''}?`}</span><button type="button" class="btn danger" data-qa="delyes">Delete</button></div>`;
    placeMenu(); menuEl.querySelector('[data-qa="delyes"]')?.focus(); return;
  }
  closeMenu();
  if (act === 'edit') { openEditor({ ...p }); flyVis([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: .6 }); }
  else if (act === 'visit') { updatePlace(id, { visited: !p.visited }); toast(p.visited ? 'Marked as not visited' : 'Marked as visited ✓'); renderMap(); renderPanel(); }
  else if (act === 'fav') { updatePlace(id, { fav: !p.fav }); toast(p.fav ? 'Removed from must-go' : 'Added to must-go ♥'); renderMap(); renderPanel(); }
  else if (act === 'keep') { const k = !isKept(p); updatePlace(rootId(p), { keep: k }); toast(k ? 'Always on the map' : 'Only on its own days'); renderMap(); renderPanel(); }
  else if (act === 'show') { openDetail(id, true); }
  else if (act === 'delyes') deleteWithUndo(id);
});
menuEl.addEventListener('change', e => {
  const sd = e.target.closest('[data-setday]'); if (!sd) return;
  setDayFromMenu(sd.dataset.setday, sd.value);
  closeMenu(); renderMap(); renderPanel();
});
menuEl.addEventListener('keydown', e => {
  const items = [...menuEl.querySelectorAll('.qi, .qconfirm .btn')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  else if (e.key === 'Tab') closeMenu();
});
document.addEventListener('pointerdown', e => { if (!menuEl.hidden && !e.target.closest('#qmenu, [data-more]')) closeMenu(); });
addEventListener('resize', () => closeMenu());
$('#pbody').addEventListener('scroll', () => closeMenu(), { passive: true });


/* ---------- popovers: Menu, Add a place, Map layers ---------- */
const popEl = document.createElement('div');
popEl.className = 'qmenu pop'; popEl.id = 'pop'; popEl.setAttribute('role', 'menu'); popEl.hidden = true;
document.body.appendChild(popEl);
let popBtn = null, popHandler = null;
const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICO = {
  card: ico('<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M7 10h5M7 14h8"/>'),
  split: ico('<circle cx="8" cy="8.500" r="3"/><circle cx="16.500" cy="9.500" r="2.500"/><path d="M2.500 19c.5-3 2.700-4.500 5.500-4.500s5 1.500 5.500 4.500M15 14.600c3.200-.5 5.700.9 6.500 4.400"/>'),
  chop: ico('<path d="M9 13.500c.5-2-1.500-3.500-1.500-6a4.500 4.500 0 0 1 9 0c0 2.500-2 4-1.500 6M5 17.500v-2.200c0-1 .8-1.800 1.800-1.800h10.400c1 0 1.800.8 1.800 1.800v2.200zM6.500 20.500h11"/>'),
  coin: ico('<circle cx="12" cy="12" r="8"/><path d="M12 7.5v9M14.5 9.5c-.6-.8-1.5-1.1-2.5-1.1-1.5 0-2.5.8-2.5 1.9 0 2.6 5 1.2 5 3.8 0 1.100-1 2-2.500 2-1.100 0-2-.4-2.700-1.200"/>'),
  sync: ico('<path d="M19 8a7.500 7.500 0 0 0-13.500-1.500M5 16a7.500 7.500 0 0 0 13.500 1.500"/><path d="M5.500 3v3.500H9M18.500 21v-3.500H15"/>'),
  down: ico('<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 19.500h14"/>'),
  share: ico('<circle cx="6.500" cy="12" r="2.500"/><circle cx="17" cy="6" r="2.500"/><circle cx="17" cy="18" r="2.500"/><path d="M8.700 10.800 14.800 7.200M8.700 13.200l6.100 3.600"/>'),
  out: ico('<path d="M12 15V4M8 8l4-4 4 4M5 14v5.500h14V14"/>'),
  inn: ico('<path d="M12 4v11M8 11l4 4 4-4M5 14v5.500h14V14"/>'),
  search: ico('<circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5"/>'),
  link: ico('<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'),
  pin: ico('<path d="M12 21s-6.500-6.400-6.500-11.200a6.500 6.500 0 0 1 13 0C18.500 14.600 12 21 12 21z"/><circle cx="12" cy="9.800" r="2.200"/>'),
  bus: ico('<rect x="4.500" y="4" width="15" height="13" rx="2.500"/><path d="M4.500 11h15M7.500 17v2.500M16.500 17v2.500"/>'),
  idea: ico('<circle cx="12" cy="12" r="7" stroke-dasharray="2.600 2.600"/>'),
  sun: ico('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400"/>'),
  moon: ico('<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>'),
  auto: ico('<circle cx="12" cy="12" r="8"/><path d="M12 4v16M12 7.500l4.500 3M12 12l6.500 2M12 16.500l3.500 1.500"/>'),
  chev: ico('<path d="M9.500 6l6 6-6 6"/>'),
};
const pi = (act, icon, title, sub = '', attrs = '') => `<button type="button" role="menuitem" class="pi" data-pa="${act}" ${attrs}><span class="pic">${icon}</span><span class="ptx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
function openPop(btn, html, handler) {
  if (popBtn === btn) { closePop(); return; }
  closePop(); closeMenu();
  popBtn = btn; popHandler = handler; btn.setAttribute('aria-expanded', 'true');
  popEl.innerHTML = html; popEl.hidden = false; placePop();
  popEl.querySelector('.pi')?.focus({ preventScroll: true });
}
function placePop() {
  if (!popBtn || popEl.hidden) return;
  const r = popBtn.getBoundingClientRect(), w = popEl.offsetWidth, h = popEl.offsetHeight;
  let left = Math.min(innerWidth - w - 8, Math.max(8, popBtn.closest('#tabbar') ? r.left + r.width / 2 - w / 2 : r.right - w)), top = r.bottom + 6;
  if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
  popEl.style.left = left + 'px'; popEl.style.top = top + 'px';
}
function closePop(focusBack = false) {
  if (popEl.hidden) return;
  popEl.hidden = true; popBtn?.setAttribute('aria-expanded', 'false');
  if (focusBack) popBtn?.focus({ preventScroll: true });
  popBtn = null; popHandler = null;
}
popEl.addEventListener('click', e => { const b = e.target.closest('[data-pa]'); if (!b || !popHandler) return; if (!popHandler(b.dataset.pa, b)) closePop(); });
popEl.addEventListener('keydown', e => {
  const items = [...popEl.querySelectorAll('.pi')], i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); closePop(true); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  else if (e.key === 'Tab') closePop();
});
document.addEventListener('pointerdown', e => { if (!popEl.hidden && !e.target.closest('#pop, #menuBtn, #addBtn, #layersBtn, #tabbar .add, [data-addfirst]')) closePop(); });
addEventListener('resize', () => closePop());

function openMainMenu() {
  const sy = syncLine();
  openPop($('#menuBtn'), `<div class="qhead">Menu</div>
    ${pi('essentials', ICO.card, 'Trip essentials', 'Hotel address, bookings, flights, emergency numbers')}
    ${pi('money', ICO.coin, 'Money', 'Your spending, shared bills, who owes who')}
    ${pi('passport', ICO.chop, 'My passport', passport.fin() ? 'Your chop, and a look back at the trip' : 'Finish the trip to get its chop')}
    <div class="qsep"></div>
    ${pi('sync', ICO.sync, 'Devices &amp; sharing', devicesSub(sy))}
    <div class="qsep"></div>
    ${pi('export', ICO.out, 'Back up places', 'Save a file of all your places')}
    ${pi('import', ICO.inn, 'Restore from a file')}
    <div class="qsep"></div>
    ${pi('theme', isNight() ? ICO.sun : ICO.moon, isNight() ? 'Day mode' : 'Night mode', themePref === 'auto' ? 'Now following this device' : 'Switch the look of the whole map')}`,
  act => {
    if (act === 'theme') { setTheme(isNight() ? 'day' : 'night', $('#menuBtn')); return; }
    if (act === 'essentials') openEssentials();
    else if (act === 'money') openMoney();
    else if (act === 'passport') { if (!guardEdit(passbook.open)) passbook.open(); }
    else if (act === 'sync') openSync();
    else if (act === 'export') exportPins();
    else if (act === 'import') $('#importFile').click();
  });
}
/* ---------- phone navigation: one bottom bar (Map, Plan, Add, Money, Trip) ---------- */
const TRIP_VIEWS = ['trip', 'essentials', 'sync', 'passport'];
const useTabs = () => isMobile() && !viewOnly;
function currentTab() {
  const k = view.kind;
  if (k === 'money') return 'money';
  if (TRIP_VIEWS.includes(k)) return 'trip';
  if (k === 'daypick') return 'plan';
  return isPlanMode(listMode) ? 'plan' : 'map';
}
let shownTab = null;
function syncTabs() {
  const cur = currentTab();
  document.querySelectorAll('#tabbar .tab').forEach(b => { if (b.dataset.tab !== 'add') b.setAttribute('aria-current', b.dataset.tab === cur ? 'page' : 'false'); });
  if (shownTab && cur !== shownTab) fx.redraw($(`#tabbar [data-tab="${cur}"] span`));   // the tab's underline draws itself
  shownTab = cur;
  $('#tabbar [data-tab="trip"]').classList.toggle('warn', sync.getStatus().state === 'error' && navigator.onLine);
}
function goTab(tab) {
  if (tab !== 'add' && guardEdit(() => goTab(tab))) return;
  if (tab === 'add') { if (mode === 'adding') setMode('browse'); else openAddMenu(); return; }
  const same = currentTab() === tab && view.kind === 'list';
  closePop(); draft = null; setMode('browse');
  if (tab === 'map') {
    if (same) { setSheet(panelEl.dataset.sheet === 'peek' ? 'half' : 'peek'); return; }
    if (isPlanMode(listMode)) applyListMode('type');
    view = { kind: 'list' }; navMap(); renderPanel(); setSheet('peek');
  } else if (tab === 'plan') {
    if (same) { setSheet(panelEl.dataset.sheet === 'full' ? 'half' : 'full'); return; }
    const ti = todayInfo(); recapDay = null;
    if (!isPlanMode(listMode)) applyListMode((ti.state === 'on' && stopsOf(ti.day).length) || finWaiting() ? 'today' : 'days');
    view = { kind: 'list' }; navMap(); renderPanel(); setSheet('half');
  } else if (tab === 'money') {
    openMoney();
  } else { view = { kind: 'trip' }; navMap(); renderPanel(); setSheet('full'); }
  $('#pbody').scrollTop = 0;
}
$('#tabbar').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) goTab(b.dataset.tab); });
// After every panel render on a phone: mark the tab, and make "back" say where it really goes.
function decoratePanel() {
  syncTabs();
  if (currentTab() !== 'map') setPassBack(false);
  const k = view.kind, back = $('#phead .back[data-back]');
  if (view.from === 'book' && back) { back.textContent = '‹ My passport'; return; }
  if (!useTabs()) return;
  if (k === 'money') back?.remove();
  else if (back) back.textContent = TRIP_VIEWS.includes(k) ? '‹ Trip' : listMode === 'today' ? '‹ Today' : listMode === 'days' ? '‹ Days' : listMode === 'near' ? '‹ Near me' : '‹ Places';
}
// The Trip tab: essentials up top, then the look of the app, then the set-once things.
function renderTrip(head, body) {
  head.innerHTML = `<div class="ptitle"><h2>Trip</h2></div>`;
  const e = ess.summary(), sy = syncLine();
  const row = (act, icon, title, sub = '') => `<button type="button" class="trow" data-trip="${act}"><span class="pic">${icon}</span><span class="ptx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="chev">${ICO.chev}</span></button>`;
  body.innerHTML = `<div class="trip">
    <button type="button" class="tcard" data-trip="essentials"><span class="eyebrow">Trip essentials</span>
      <b>${esc(e.stayName || 'Hotel, flights and bookings')}</b>
      <small>${e.empty ? 'Add your hotel address, flights and booking references. Opens without signal.' : 'Address to show a driver, flights, bookings, emergency numbers'}</small></button>
    ${passbook.cardHTML(finCtx())}
    <h3 class="ehead">Look</h3>
    ${themeHTML()}
    ${liteHTML()}
    <h3 class="ehead">Setup</h3>
    <div class="trows">${row('sync', ICO.sync, 'Devices &amp; sharing', devicesSub(sy))}</div>
    <h3 class="ehead">Backup</h3>
    <div class="trows">${row('export', ICO.out, 'Back up places', 'Save a file of all your places')}
      ${row('import', ICO.inn, 'Restore from a file')}</div>
    ${usage.html()}
  </div>`;
}
const liteSetting = () => { try { const l = localStorage.getItem('cm-trip-map-lite'); return l === 'on' || l === 'off' ? l : 'auto'; } catch { return 'auto'; } };
const liteHTML = () => `<div class="themeseg" role="radiogroup" aria-label="Speed">${[['auto', 'Auto'], ['on', 'Light'], ['off', 'Full']].map(([v, t]) => `<button type="button" role="radio" aria-checked="${liteSetting() === v}" data-lite-set="${v}"><span>${t}</span></button>`).join('')}</div>
  <p class="fine themehint">${LITE ? 'Light look is on: simpler paper, fewer animations, a lighter map. Faster on older phones.' : 'Full look. If the app feels slow or the map stutters, choose Light.'}${liteSetting() === 'auto' ? ' Auto picks Light on older phones.' : ''}</p>`;
const themeHTML = () => `<div class="themeseg" role="radiogroup" aria-label="Look of the app">${[['day', ICO.sun, 'Day'], ['night', ICO.moon, 'Night'], ['auto', ICO.auto, 'Auto']].map(([v, ic, t]) => `<button type="button" role="radio" aria-checked="${themePref === v}" data-theme-set="${v}">${ic}<span>${t}</span></button>`).join('')}</div>
  <p class="fine themehint">${themePref === 'auto' ? 'Auto follows this device’s light or dark setting.' : themePref === 'night' ? 'Night: the city after dusk, easier on the eyes in the evening.' : 'Day: the painted paper map.'}</p>`;

// The sky banner and a light tint on the map follow Chiang Mai time (UTC+7). The night look always
// gets the night sky; the day look never does, so a hand-picked Day or Night setting wins. ?sky=dawn|noon|gold tests one.
const skyForce = new URLSearchParams(location.search).get('sky');
function skyPhase() {
  if (isNight()) return 'night';
  if (['dawn', 'noon', 'gold'].includes(skyForce)) return skyForce;
  const d = new Date(Date.now() + 7 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 330 && m < 480 ? 'dawn' : m >= 480 && m < 990 ? 'noon' : 'gold';
}
const applySky = () => { document.documentElement.dataset.sky = skyPhase(); };
applySky(); setInterval(applySky, 5 * 60e3);
function applyTheme() {
  const night = isNight();
  document.documentElement.dataset.theme = night ? 'night' : 'day';
  $('#themeColor').content = night ? '#232838' : '#FAF4E4';
  if (mapNight !== night) { mapNight = night; base.getMaplibreMap()?.setStyle(styleFor(night)); renderMap(); }
  if (!LITE) flattenTextures();
  applySky();
}
// Switch the look. The new one opens out in a circle from the button that was tapped.
function setTheme(pref, from) {
  if (pref === themePref) return;
  const was = isNight();
  themePref = pref; try { localStorage.setItem(THEME_KEY, JSON.stringify(pref)); } catch {}
  const change = () => { applyTheme(); renderPanel(); };
  if (was === isNight()) { change(); return; }
  const calm = LITE || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) { if (isNight()) releaseLanterns(); else drift('sunrise', 1, 4000); }
  if (calm || !document.startViewTransition || document.visibilityState !== 'visible') { change(); return; }
  const r = from?.getBoundingClientRect?.(), x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + r.height / 2 : innerHeight / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.classList.add('theming');
  const vt = document.startViewTransition(change);
  vt.ready.then(() => root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.3,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  vt.finished.finally(() => root.classList.remove('theming'));
}
// A handful of paper lanterns drift up when night falls (Chiang Mai's Yi Peng).
function releaseLanterns() {
  const box = document.createElement('div');
  box.className = 'lanterns'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: 10 }, () => `<i style="left:${(5 + Math.random() * 88).toFixed(1)}%;--d:${(.3 + Math.random() * 1.8).toFixed(2)}s;--t:${(5 + Math.random() * 3).toFixed(2)}s;--s:${(.55 + Math.random() * .7).toFixed(2)};--x:${Math.round(Math.random() * 70 - 35)}px"></i>`).join('');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 11000);
}
// Small celebrations: lanterns rise at night, frangipani petals fall by day.
const calmMotion = () => LITE || matchMedia('(prefers-reduced-motion: reduce)').matches;
function drift(cls, n, life) {
  const box = document.createElement('div');
  box.className = cls; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: n }, () => `<i style="left:${(5 + Math.random() * 88).toFixed(1)}%;--d:${(Math.random() * 1.4).toFixed(2)}s;--t:${(4 + Math.random() * 2.5).toFixed(2)}s;--s:${(.6 + Math.random() * .6).toFixed(2)};--x:${Math.round(Math.random() * 90 - 45)}px;--r:${Math.round(Math.random() * 360)}deg"></i>`).join('');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), life);
}
function celebrate() { if (calmMotion()) return; if (isNight()) releaseLanterns(); else drift('petals', 12, 9000); }
darkMQ.addEventListener('change', () => { if (themePref === 'auto') { applyTheme(); if (view.kind === 'trip') renderPanel(); } });

function openAddMenu() {
  openPop(useTabs() ? $('#tabbar .add') : $('#addBtn'), `<div class="qhead">Add a place</div>
    ${pi('search', ICO.search, 'Search by name', 'Hotels, cafés, temples, markets')}
    ${pi('paste', ICO.link, 'Paste a Google Maps link', 'In Google Maps: Share → Copy link. Works for a whole saved list too')}
    ${pi('tap', ICO.pin, 'Drop a pin on the map', 'Tap the exact spot yourself')}`,
  act => {
    // A day picked in Plan shows only that day's pins; adding a place needs the whole map (and the new place would vanish).
    if (dayFocus) { dayFocus = null; renderMap(); if (view.kind === 'list') renderPanel(); }
    if (act === 'tap') startAdding();
    else if (act === 'search') focusSearch();
    else pasteIntoSearch();
  });
}
const layersHTML = () => `<div class="qhead">Show on the map</div>
  ${pi('transit', ICO.bus, 'Transport spots', 'Airport, stations, terminals, bus stops', `role="menuitemcheckbox" aria-checked="${tr.isOn()}"`)}
  ${pi('ideas', ICO.idea, 'Ideas', 'Classic Chiang Mai spots to consider', `role="menuitemcheckbox" aria-checked="${showIdeas}"`)}`;
function syncLayersBtn() { $('#layersBtn').setAttribute('aria-pressed', tr.isOn() || showIdeas); }
function openLayersMenu() {
  openPop($('#layersBtn'), layersHTML(), act => {
    const refresh = () => { syncLayersBtn(); if (!popEl.hidden) { popEl.innerHTML = layersHTML(); popEl.querySelector(`[data-pa="${act}"]`)?.focus({ preventScroll: true }); } };
    if (act === 'transit') tr.toggleTransit().then(refresh);
    else { showIdeas = !showIdeas; renderMap(); refresh(); }
    return true;   // stay open so both can be switched
  });
}
function focusSearch() { setSheet('peek'); qEl.focus(); showTips(true); }
async function pasteIntoSearch() {
  focusSearch();
  let txt = '';
  try { txt = await navigator.clipboard.readText(); } catch {}
  if (txt.trim()) { qEl.value = txt.trim().slice(0, 600); qEl.dispatchEvent(new Event('input')); }
  else toast('Paste your link into the search bar');
}
// Tips shown in the search box when it is empty.
const TIPS_OFF = 'cm-trip-map-tips-off';
function showTips(force = false) {
  if (qEl.value.trim()) return;
  let off = false; try { off = localStorage.getItem(TIPS_OFF) === '1'; } catch {}
  if (off && !force) { closeSearch(); return; }
  opts = [];
  const row = (icon, title, sub) => `<div class="tip"><span class="pic">${icon}</span><span class="ptx"><b>${title}</b><small>${sub}</small></span></div>`;
  show(`<h4>Ways to find a place</h4>
    ${row(ICO.search, 'Type a name', 'Your own places come first, then the map')}
    ${row(ICO.link, 'Paste a Google Maps link', 'Share → Copy link in Google Maps. Finds places the search misses')}
    ${row(ICO.card, 'Paste a saved-list link', 'Brings in every place from a Google Maps list')}
    ${allTags().length ? row(ico('<path d="M9 4 7 20M17 4l-2 16M4 9h16M3.500 15h16"/>'), 'Type #tag', 'Shows only the places with that tag') : ''}
    <div class="tiprow"><button type="button" class="btn" data-tippaste>Paste from clipboard</button>${off ? '' : '<button type="button" class="tclear" data-tipsoff>Don’t show tips</button>'}</div>`, -1);
}

/* ---------- day plans ---------- */
const DAY_COLORS = ['#C13B26', '#1F7A7A', '#D9981A', '#4F8A3F', '#8E5BB5', '#D8457F', '#3F6FC9', '#A8683B'];
const dayColor = d => DAY_COLORS[(d - 1) % DAY_COLORS.length];
// Text on a day colour: dark ink on the light ones (gold, green…), white on the deep ones, so labels stay readable.
const dayInk = d => { const h = dayColor(d), [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b > .2 ? '#2E2A24' : '#fff'; };
const tripDays = () => Math.max(trip.days, 0, ...places.map(p => p.day || 0));
const stopsOf = d => places.filter(p => p.day === d).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
function bkToday() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
function dayDate(d) {
  if (!trip.start) return { text: '', today: false };
  const dt = new Date(trip.start + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() + d - 1);
  return { text: dt.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }), today: dt.toISOString().slice(0, 10) === bkToday() };
}
function dayTitle(d) { return trip.titles[d] || ''; }
// Days view: the trip start + add-day bar above the days, and the places not planned yet below them.
function daysTop() {
  const ro = viewOnly;
  return `<div class="tripbar">
    ${ro ? (trip.start ? `<span class="fine">Trip starts ${esc(dayDate(1).text)}</span>` : '') : `<label class="tstart"><span>Trip starts</span><input type="date" id="trip-start" value="${trip.start}"></label>`}
    ${ro ? '' : `<button type="button" class="btn ghost" data-addday>+ Add day</button>`}</div>`;
}
function daysBottom() {
  if (dayFocus) return '';
  const loose = roots().filter(p => !visitDays(p).length).sort((a, b) => (a.visited - b.visited) || a.name.localeCompare(b.name));
  return loose.length ? `<div class="group"><h3>Not planned yet <span>${loose.length}</span></h3>` + loose.map(p => itemHTML(p, distTxt(p))).join('') + `</div>` : '';
}
// With a place p that already has a day, a second group adds it to another day as well (a second visit).
function dayOptions(cur, p) {
  const n = Math.max(1, tripDays()), has = p && cur ? visitDays(p) : [];
  const free = Array.from({ length: n }, (_, i) => i + 1).filter(d => !has.includes(d));
  return `<option value="">${p?.copyOf ? 'Not this day' : 'Not planned'}</option>` +
    Array.from({ length: n }, (_, i) => i + 1).filter(d => d === cur || !has.includes(d)).map(d => `<option value="${d}" ${cur === d ? 'selected' : ''}>Day ${d}${dayTitle(d) ? ' · ' + esc(dayTitle(d)) : ''}</option>`).join('') +
    (n < 30 ? `<option value="new">+ New day (Day ${n + 1})</option>` : '') +
    (has.length ? `<optgroup label="Also go on another day">${free.map(d => `<option value="also:${d}">Also Day ${d}${dayTitle(d) ? ' · ' + esc(dayTitle(d)) : ''}</option>`).join('')}${n < 30 ? `<option value="also:new">Also a new day (Day ${n + 1})</option>` : ''}</optgroup>` : '');
}
// A "Plan for" pick on place id: move this visit, take it off the plan, or ('also:N') add another visit.
function setDayFromMenu(id, v) {
  if (v.startsWith('also:')) {
    withUndo(() => { const d = pickDay(v.slice(5)); return addVisit(id, d) ? d : false; }, d => `Also planned for Day ${d}`);
    return;
  }
  const p = places.find(x => x.id === id);
  if (p?.copyOf && v && v !== 'new' && family(p.copyOf).some(x => x.day === +v && x !== p)) { toast(`Already on Day ${v}`); return; }
  withUndo(() => { const d = pickDay(v); updatePlace(id, { day: d, order: d ? nextOrder(d, id) : 0 }); return d; },
    d => (d ? `Planned for Day ${d}` : p?.copyOf ? `Taken off Day ${p.day}` : 'Removed from the plan'));
}
// A "Plan for" value: '' (none), a day number, or 'new' (adds a day).
function pickDay(v) {
  if (v === 'new') { const d = tripDays() + 1; saveTrip({ days: d }); return d; }
  return v ? +v : null;
}
function addDay() {
  const d = tripDays() + 1;
  if (d > 30) { toast('30 days is the limit.'); return; }
  saveTrip({ days: d }); renderPanel(); toast(`Day ${d} added`);
}
function removeDay(d) {
  const now = Date.now();
  tt.removeDay(d);
  for (const p of places) {
    if (p.day === d && p.copyOf) { p.day = -1; sync.markDeleted(p.id); }
    else if (p.day === d) Object.assign(p, { day: null, order: 0, updatedAt: now });
    else if (p.day > d) Object.assign(p, { day: p.day - 1, updatedAt: now });
  }
  places = places.filter(p => p.day !== -1);
  const titles = {};
  for (const [k, v] of Object.entries(trip.titles)) { const n = +k; if (n < d) titles[n] = v; else if (n > d) titles[n - 1] = v; }
  saveTrip({ days: Math.max(0, tripDays() - 1), titles });
  if (dayFocus === d) dayFocus = null; else if (dayFocus > d) dayFocus--;
  persist(); renderMap(); renderPanel();
}
// Opened from Days (from: 'days'), each ticked place also gets a time box, and Save / Back return there with that day shown.
function openDayPick(d) {
  view = { kind: 'daypick', day: d, picks: new Set(stopsOf(d).map(rootId)), from: listMode, times: {} };
  renderPanel(); setSheet('full');
}
function renderDayPick(head, body) {
  const d = view.day, picks = view.picks;
  const onD = p => family(p.id).find(x => x.day === d);   // its visit on this day, if any
  const rows = roots().sort((a, b) => (!!onD(b) - !!onD(a)) || (!!visitDays(a).length - !!visitDays(b).length) || a.name.localeCompare(b.name));
  const timed = view.from === 'days';
  const timeOf = p => (p.id in view.times ? view.times[p.id] : onD(p)?.time || '');
  const where = p => { const o = visitDays(p).filter(x => x !== d); return onD(p) ? `On Day ${d}${o.length ? ` · also Day ${o.join(', ')}` : ''}` : o.length ? `On Day ${o.join(', ')} · ticking adds Day ${d} too` : 'Not planned'; };
  head.innerHTML = `<button type="button" class="back" data-back-days>‹ ${timed ? 'Days' : 'Today'}</button>
    <h2 style="margin-top:6px">Day ${d}${dayTitle(d) ? ` <small>${esc(dayTitle(d))}</small>` : ''}</h2>`;
  body.innerHTML = `<div class="form imp">
    <p class="fine" style="margin:0">Tick the places for Day ${d}${timed ? ' and give them a time if you like' : ''}. A place on another day stays there and is added here too.</p>
    <div class="improws">${rows.map(p => `
      <div class="improw${picks.has(p.id) ? '' : ' off'}">
        <input type="checkbox" id="dp-${esc(p.id)}" data-dp="${esc(p.id)}" ${picks.has(p.id) ? 'checked' : ''} aria-label="Plan ${esc(p.name)} for Day ${d}">
        <label for="dp-${esc(p.id)}" class="impdot">${dotFor(p)}</label>
        <label for="dp-${esc(p.id)}" class="impname"><b>${esc(p.name)}</b><small>${where(p)}${p.visited ? ' · visited' : ''}</small></label>
        ${timed && picks.has(p.id) ? `<input type="time" class="dptime" data-dptime="${esc(p.id)}" value="${timeOf(p) || ''}" aria-label="Time for ${esc(p.name)} on Day ${d}">` : '<span></span>'}
      </div>`).join('')}</div>
    <div class="row"><button type="button" class="btn primary" data-dpsave>Save Day ${d}</button><button type="button" class="btn ghost" data-back-days>Cancel</button></div></div>`;
}
function saveDayPick() { const n = view.picks.size, d0 = view.day; withUndo(saveDayPick1, `Day ${d0}: ${n} ${n === 1 ? 'place' : 'places'}`); }
function saveDayPick1() {
  const d = view.day, picks = view.picks, now = Date.now();
  let order = Math.max(0, ...stopsOf(d).filter(p => picks.has(rootId(p))).map(p => p.order || 0));
  for (const r of roots()) {
    let v = family(r.id).find(x => x.day === d);
    if (picks.has(r.id) && !v) {
      if (!r.day) { Object.assign(r, { day: d, order: ++order, updatedAt: now, time: '', end: '' }); v = r; }
      else { v = cleanPlace({ ...r, id: newId(), copyOf: r.id, day: d, order: ++order, time: '', end: '', dnote: '', visited: false, createdAt: now, updatedAt: now }); places.push(v); }
    } else if (!picks.has(r.id) && v) {
      if (v.copyOf) { places = places.filter(x => x !== v); sync.markDeleted(v.id); }
      else Object.assign(v, { day: null, order: 0, updatedAt: now, time: '', end: '' });
      v = null;
    }
    if (v && r.id in view.times && view.times[r.id] !== v.time) Object.assign(v, { time: view.times[r.id], end: view.times[r.id] ? v.end : '', updatedAt: now });
  }
  if (d > trip.days) saveTrip({ days: d });
  resortDay(d);
  persist();
  leaveDayPick(d);
}
// Back to where the picker was opened from: Days (that day shown) or Today.
function leaveDayPick(d) {
  const from = view.from;
  view = { kind: 'list' };
  if (from === 'days') { listMode = 'days'; dayFocus = d; } else if (listMode !== 'today') listMode = 'days';
  renderMap(); renderPanel();
}
function editDayTitle(btn) {
  const d = +btn.dataset.daytitle;
  btn.outerHTML = `<input type="text" class="dtitle-in" id="dt-${d}" value="${esc(dayTitle(d))}" placeholder="e.g. Old City temples" maxlength="40">`;
  const inp = $('#dt-' + d); inp.focus();
  let finished = false;
  const store = () => { const titles = { ...trip.titles }; const v = inp.value.trim(); if (v) titles[d] = v; else delete titles[d]; saveTrip({ titles }); };
  const done = save => { if (finished) return; finished = true; if (save) store(); renderPanel(); };
  inp.addEventListener('change', store);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } });
  inp.addEventListener('blur', () => done(true));
}



/* ---------- quick sort: give imported "Other" places a type (and a day) ---------- */
const unsorted = () => roots().filter(p => p.cat === 'other' && !p.sorted && !p.icon);
function sortCardHTML() {
  const n = unsorted().length;
  if (!n || viewOnly) return '';
  return `<div class="tnote sortnote"><b>${n} ${n === 1 ? 'place needs' : 'places need'} a type</b>
    <p>They came in without one, so they show as a flower. It takes a tap each.</p>
    <div class="row"><button type="button" class="btn primary" data-sortstart>Sort ${n === 1 ? 'it' : 'them'} now</button></div></div>`;
}
function startSort() {
  const ids = unsorted().map(p => p.id); if (!ids.length) return;
  draft = null; setMode('browse'); view = { kind: 'sort', ids, i: 0, day: null, total: ids.length };
  renderPanel(); setSheet('half'); sortFly();
}
const sortCur = () => places.find(p => p.id === view.ids[view.i]);
function sortFly() { const p = sortCur(); if (p) flyVis([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: .6 }); renderMap(); }
function renderSort(head, body) {
  const p = sortCur();
  if (!p) { view = { kind: 'list' }; renderMap(); renderPanel(); return; }
  const n = tripDays();
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>
    <div class="ptitle" style="margin-top:6px"><h2>Sort places</h2><span class="pcount">${view.total - view.ids.length + view.i + 1} of ${view.total}</span></div>`;
  body.innerHTML = `<div class="idea card">
    <div class="hero">${dotFor(p)}<div><span class="tag">Needs a type</span><h3>${esc(p.name)}</h3></div></div>
    ${p.note ? `<p class="dnote">${esc(p.note)}</p>` : ''}
    <div><span class="eyebrow">What is it? Tap one</span>
      <div class="cats sortcats">${CAT_KEYS.filter(c => c !== 'other').map(c => `<button type="button" data-sorttype="${c}">${dotHTML(c)}${CATS[c].short || CATS[c].label}</button>`).join('')}</div></div>
    ${n ? `<div><span class="eyebrow">Plan it for a day (optional)</span>
      <div class="daychips"><button type="button" class="dchipbtn" data-sortday="" aria-pressed="${!view.day}">No day</button>${Array.from({ length: n }, (_, k) => k + 1).map(d => `<button type="button" class="dchipbtn" data-sortday="${d}" aria-pressed="${view.day === d}" style="--dc:${dayColor(d)};--dt:${dayInk(d)}"><i></i>Day ${d}</button>`).join('')}</div></div>` : ''}
    <div class="cardfoot"><button type="button" class="linkbtn" data-sorttype="other">Leave as “Other”</button><button type="button" class="linkbtn" data-sortskip>Skip for now</button></div>
    <p class="fine"><a href="${gmapsLink(p)}" target="_blank" rel="noopener">Look it up on Google Maps ↗</a></p></div>`;
}
function sortAdvance(done) {
  if (done) { view.ids.splice(view.i, 1); } else view.i++;
  if (view.i >= view.ids.length) {
    const left = unsorted().length;
    view = { kind: 'list' }; listMode = 'type'; dayFocus = null; renderMap(); renderPanel(); setSheet('half');
    toast(left ? `${left} still to sort. You can finish later.` : 'All sorted');
    return;
  }
  view.day = null; renderPanel(); sortFly();
}
const essCtx = () => ({ view, toast, copyText, rerender: renderPanel, stay: stayOf(), goButtons, pin: id => (id ? places.find(p => p.id === id) : null), pinByName });
/* ---------- timetable (js/timetable.js) ---------- */
const isoOfDay = d => { const t = new Date(trip.start + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d - 1); return t.toISOString().slice(0, 10); };
const ttCtx = () => ({
  view, toast, rerender: renderPanel, viewOnly, n: tripDays(), dayFocus, hasStart: !!trip.start,
  dragHint: !viewOnly && !localStorage.getItem(DRAG_HINT_KEY) && places.filter(p => p.day).length > 1,
  top: daysTop(), bottom: daysBottom(), total: dayTotal,
  // The stay for a given day (hotel entries show its icon and say "Back to …").
  stayFor: d => { const iso = trip.start ? isoOfDay(d) : bkToday(), all = viewOnly ? [] : ess.stays(), i = ess.stayOn(iso), st = all[i >= 0 ? i : 0], pin = stayOf(iso);
    return { pin, name: st?.name || pin?.name || 'the hotel' }; },
  columns: !isMobile() && !dayFocus, stopsOf, dayDate, dayTitle, dayColor, dayInk, dotFor, legText,
  route: all => routeFor(all, onRouteReady), place: id => places.find(p => p.id === id),
  weekday: d => (trip.start ? new Date(isoOfDay(d) + 'T12:00:00Z').getUTCDay() : null),
  dayOfIso: iso => (trip.start && DATE_RE.test(iso) ? Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(trip.start + 'T00:00:00Z')) / 864e5) + 1 : null),
  fmtIso: iso => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
  essItems: viewOnly ? [] : ess.timeline(),
  openEss: openEssentials, full: () => { if (isMobile()) setSheet('full'); },   // the add/edit sheet needs the whole panel on screen
  setStopTime: (id, time, end) => { const p = places.find(x => x.id === id); if (!p) return; savePlace({ ...p, time, end }); renderMap(); renderPanel(); toast(time ? `${shortName(p.name)} at ${time}` : 'Time cleared'); },
});
// Stops with a time keep their clock order inside the day (Today and the route follow it); untimed stops keep their places.
function resortDay(d) {
  const items = stopsOf(d), slots = items.map((p, i) => (p.time ? i : -1)).filter(i => i >= 0);
  const timed = slots.map(i => items[i]).sort((a, b) => a.time.localeCompare(b.time));
  slots.forEach((s, k) => { items[s] = timed[k]; });
  const now = Date.now();
  items.forEach((x, k) => { if (x.order !== k + 1) Object.assign(x, { order: k + 1, updatedAt: now }); });
}
function openEssentials() { if (guardEdit(openEssentials)) return; draft = null; setMode('browse'); view = { kind: 'essentials', edit: false }; renderMap(); renderPanel(); setSheet('full'); ess.syncNow(); }

/* ---------- today ---------- */
// Where "today" falls in the trip, in Chiang Mai time.
function todayInfo() {
  const n = tripDays();
  if (!trip.start) return { state: 'nostart', n };
  const diff = Math.round((Date.parse(bkToday() + 'T00:00:00Z') - Date.parse(trip.start + 'T00:00:00Z')) / 864e5);
  if (diff < 0) return { state: 'before', inDays: -diff, n };
  if (diff >= Math.max(n, 1)) return { state: 'after', n };
  return { state: 'on', day: diff + 1, n };
}
function nextCardHTML(p, idx, total) {
  const st = openStatus(p);
  return `<div class="nextcard">
    <span class="eyebrow">Next stop · ${idx + 1} of ${total}${p.time ? ` · ${p.time}` : ''}</span>
    <button type="button" class="nexthead" data-open="${esc(p.id)}">${dotFor(p)}<span><b>${esc(p.name)}</b>
      <small>${[st ? st.text : '', me ? `${fmtDist(km(me, p))} from you` : '', p.price ? PRICE[p.price] : ''].filter(Boolean).map(esc).join(' · ') || CATS[p.cat].label}</small></span></button>
    ${p.dnote ? `<p class="nextnote"><b>Today:</b> ${esc(p.dnote)}</p>` : ''}${p.note ? `<p class="nextnote">${esc(p.note)}</p>` : ''}
    ${goButtons(p)}
    ${viewOnly ? '' : `<button type="button" class="btn donebtn" data-visit="${esc(p.id)}" data-undo>✓ Done, next stop</button>
    <div class="nextmore">${idx + 1 < total ? `<button type="button" class="linkbtn sm" data-later="${esc(p.id)}">Later today</button>` : ''}<button type="button" class="linkbtn sm" data-tomorrow="${esc(p.id)}">${p.day < tripDays() ? 'Move to tomorrow' : 'Move to a new day'}</button></div>`}</div>`;
}
function dayPreviewHTML(d, label) {
  const items = stopsOf(d);
  return `<div class="group day" style="--dc:${dayColor(d)};--dt:${dayInk(d)}"><div class="dayhead"><span class="dnum">${label}</span><span class="dcount">${items.length ? `${items.length} ${items.length === 1 ? 'stop' : 'stops'}` : 'empty'}</span></div>
    ${dayTitle(d) ? `<div class="dtitle ro">${esc(dayTitle(d))}</div>` : ''}
    ${items.length ? stopsHTML(d, items, (p, i) => itemHTML(p, `${timeTag(p)}<span class="stopn">${i + 1}</span>`)) : `<p class="lnote">Nothing planned yet.</p>`}</div>`;
}
// The end of a day: once its last stop is done, the Today card becomes a small recap (stops, distance from
// the day's route, what this device's person spent that day, must-gos ticked off) with a peek at tomorrow.
function recapHTML(d, all, ti) {
  const r = routeFor(all, onRouteReady);
  const metres = r ? r.legs.reduce((t, l) => t + (l.walkM <= WALK_MAX_M ? l.walkM : l.driveM), 0) : 0;
  const iso = isoOfDay(d);
  const spent = viewOnly ? '' : spend.spentOn(iso), spentRows = viewOnly ? [] : spend.spentList(iso);
  const nDone = all.filter(p => p.visited).length, finished = nDone === all.length;
  const favs = all.filter(p => p.fav && p.visited), favLeft = all.filter(p => p.fav && !p.visited);
  const next = d < ti.n ? stopsOf(d + 1) : [];
  const stat = (v, l) => `<div class="rstat"><b>${v}</b><span>${l}</span></div>`;
  const left = all.filter(p => !p.visited);
  return `<div class="recap"><div class="rtop"><div><span class="eyebrow">Day ${d} ${finished ? 'done' : 'so far'}</span>
      <b class="rtitle">${esc(dayTitle(d) || (finished ? (all.length === 1 ? 'One stop, done' : `All ${all.length} stops`) : `${nDone} of ${all.length} stops`))}</b>${dayDate(d).text ? `<small>${esc(dayDate(d).text)}</small>` : ''}</div>
      ${finished ? '<span class="rstamp" aria-hidden="true">done!</span>' : ''}</div>
    <div class="rstats">${stat(finished ? all.length : `${nDone}/${all.length}`, all.length === 1 ? 'stop' : 'stops')}${metres ? stat(metres < 950 ? `${Math.round(metres / 50) * 50} m` : `${(metres / 1000).toFixed(1)} km`, 'getting around') : ''}${viewOnly ? '' : stat(spent || 'RM 0.00', 'spent')}</div>
    ${left.length ? `<p class="rfav">Still to do: ${left.map(p => esc(p.name)).join(', ')}</p>` : ''}
    ${favs.length ? `<p class="rfav">♥ ${favLeft.length ? 'Must-go visited' : favs.length === 1 ? 'Must-go visited' : `All ${favs.length} must-gos visited`}: ${favs.map(p => esc(p.name)).join(', ')}</p>` : ''}
    ${viewOnly ? '' : `<div class="rspend"><span class="eyebrow">Spending logged for this day</span>
      ${spentRows.length ? spentRows.map(x => `<div class="rrow"><span>${esc(x.what)}</span><small>${esc(x.text)}</small></div>`).join('') : '<small class="rmore">Nothing logged yet.</small>'}
      <button type="button" class="btn" data-recapspend="${d}">+ Add spending for Day ${d}</button></div>`}
    ${next.length ? `<div class="rnext"><span class="eyebrow">Tomorrow${dayTitle(d + 1) ? ' · ' + esc(dayTitle(d + 1)) : ''}</span>
      ${next.slice(0, 3).map(p => `<div class="rrow"><span>${esc(p.name)}</span>${p.hours?.open ? `<small>opens ${p.hours.open}</small>` : ''}</div>`).join('')}${next.length > 3 ? `<small class="rmore">and ${next.length - 3} more</small>` : ''}
      <button type="button" class="btn primary" data-seeday="${d + 1}">See tomorrow</button></div>` : d >= ti.n ? '<p class="rfav">That was the last day of the trip.</p>' : ''}
    ${d > 1 && stopsOf(d - 1).length ? `<button type="button" class="btn ryest" data-recap="${d - 1}">‹ See yesterday</button>` : ''}</div>`;
}
// A stop's time on Today's rows ("10:00–12:00"), nothing when it has none.
const timeTag = p => (p.time ? `<span class="ktime">${p.time}${p.end ? '–' + p.end : ''}</span>` : '');
function todayBody() {
  const ti = todayInfo(), ro = viewOnly;
  if (recapDay && trip.start && recapDay <= Math.max(tripDays(), 1)) {   // opened with a Recap button: any day, finished or not, always read live
    const all = stopsOf(recapDay);
    if (all.length) return `<div class="dayact"><button type="button" class="linkbtn" data-recapback>‹ ${ti.state === 'on' && ti.day === recapDay ? 'Back to today' : 'Back to Days'}</button></div>${recapHTML(recapDay, all, ti)}`;
    recapDay = null;
  }
  const toDays = `<button type="button" class="btn" data-listmode="days">Open day plans</button>`;
  if (ti.state === 'nostart') {
    return `<div class="tnote"><b>When does your trip start?</b>
      <p>Set the first day and this tab will show each day’s stops in order, with directions to the next one.</p>
      ${ro ? '' : `<label class="tstart"><span>Trip starts</span><input type="date" id="trip-start" value=""></label>`}</div>
      ${ti.n ? dayPreviewHTML(1, 'Day 1') : `<div class="empty"><p>No day plans yet.</p><p>${toDays}</p></div>`}`;
  }
  if (ti.state === 'before') {
    return `<div class="tnote"><b>${ti.inDays === 1 ? 'Your trip starts tomorrow' : `Your trip starts in ${ti.inDays} days`}</b>
      <p>${esc(dayDate(1).text)}. Here is your first day.</p></div>${ti.n ? dayPreviewHTML(1, 'Day 1') : `<div class="empty"><p>No day plans yet.</p><p>${toDays}</p></div>`}`;
  }
  if (ti.state === 'after' && !ro) return `${passport.cardHTML({ ...finCtx(), full: true })}<p class="fintoday">${toDays}</p>`;
  if (ti.state === 'after') {
    const nv = places.filter(p => p.visited).length;
    return `<div class="tnote"><b>The trip has ended</b><p>You visited ${nv} of ${places.length} places.</p><p>${toDays}</p></div>`;
  }
  const d = ti.day, all = stopsOf(d), todo = all.filter(p => !p.visited), done = all.filter(p => p.visited);
  // Finished: the trip page (or the chop still to press) leads. Last day, nothing left to do: the way to finish it.
  const finTop = !ro && passport.fin() ? passport.cardHTML(finCtx()) : '', finEnd = !ro && !finTop && d === ti.n ? passport.cardHTML({ ...finCtx(), full: !todo.length }) : '';
  if (!all.length) {
    return `${finTop || finEnd}<div class="tnote"><b>Nothing planned for today</b>
      <p>${dayTitle(d) ? esc(dayTitle(d)) + '. ' : ''}Pick a few places for Day ${d}, or see what is close to you.</p>
      <div class="row">${ro ? '' : `<button type="button" class="btn primary" data-dayadd="${d}">+ Add places to today</button>`}<button type="button" class="btn" data-listmode="near">Near me</button></div></div>`;
  }
  let out = finTop + (dayTitle(d) && todo.length ? `<p class="todaytitle">${esc(dayTitle(d))}</p>` : '');   // the recap shows the title itself
  if (!todo.length) {
    out += recapHTML(d, all, ti) + finEnd;
  } else {
    out += nextCardHTML(todo[0], all.indexOf(todo[0]), all.length);
    if (todo.length > 1) {
      const rest = todo.slice(1), r = routeFor(all, onRouteReady);
      const legBefore = p => { const i = all.indexOf(p); return r && i > 0 ? legText(r.legs[i - 1]) : ''; };
      out += `<div class="group"><h3>After that <span>${rest.length}</span></h3>` +
        rest.map(p => (legBefore(p) ? `<div class="leg"><i></i>${legBefore(p)}</div>` : '') + itemHTML(p, `${timeTag(p)}<span class="stopn" style="background:${dayColor(d)};color:${dayInk(d)}">${all.indexOf(p) + 1}</span>`)).join('') + `</div>`;
    }
    if (dayTotal(d)) out += `<p class="daytotal">${all.length} stops today · ${dayTotal(d)}</p>`;
  }
  if (done.length) out += `<div class="group"><h3>Done today <span>${done.length}</span></h3>` + done.map(p => itemHTML(p, timeTag(p))).join('') + `</div>`;
  out += `<div class="dayact">${ro ? '' : `<button type="button" class="tchip" data-dayadd="${d}">+ Add or change today’s places</button>`}</div>${todo.length ? `<button type="button" class="btn recapbtn wide" data-recap="${d}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9.5L19 7v13.5H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12h7M9 16h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Recap of today so far</button>` : ''}`;
  if (todo.length) out += finEnd;
  return out;
}
// Today shows only today's stops and route on the map; other tabs show everything.
function applyListMode(m) {
  listMode = m; view.tt = null; if (m !== 'today') recapDay = null;
  const ti = todayInfo();
  dayFocus = m === 'today' && ti.state === 'on' ? ti.day : m === 'days' ? dayFocus : null;
  if (m === 'near' && !me) startLocate();
}

/* ---------- My passport (js/passbook.js): the trip behind the chop ---------- */
// The map with the trip's pins on it, made ready while the book still covers the screen.
function showWholeTrip() {
  draft = null; setMode('browse'); if (listMode !== 'type') applyListMode('type');
  dayFocus = null; view = { kind: 'list' }; renderMap(); renderPanel(); endSlide(); setSheet('peek', 0); setPassBack(true);
  let shown = places.filter(visible); if (!shown.length) return null;
  const mid = k => shown.map(p => p[k]).sort((a, b) => a - b)[shown.length >> 1], c = { lat: mid('lat'), lng: mid('lng') };
  if (shown.length > 4) { const near = shown.filter(p => km(c, p) < 15); if (near.length >= shown.length * .6) shown = near; }   // one far day trip shouldn't shrink the town to a dot
  const phone = isMobile();
  map.fitBounds(L.latLngBounds(shown.map(p => [p.lat, p.lng])), { animate: false, maxZoom: 16, paddingTopLeft: phone ? [28, 160] : [50, 90], paddingBottomRight: phone ? [28, sheetPx('peek') + 24] : [70, 80] });
  return new Promise(r => setTimeout(r, 320));   // a moment for the map to draw
}
const passBackEl = $('#passBack');
function setPassBack(on) { passBackEl.hidden = !on; }
passBackEl.addEventListener('click', () => { if (!guardEdit(passbook.back)) passbook.back(); });

/* ---------- finishing the trip (js/passport.js) ---------- */
const finMe = () => (bills.hasNames() ? bills.meIdx() : null);
const finWaiting = () => !viewOnly && (passport.fin() ? !passport.stamped(finMe()) : todayInfo().state === 'after' && places.some(p => p.day));
const seenRoots = () => roots().filter(p => family(p.id).some(x => x.visited));
function finCtx() {
  const me = finMe(), names = bills.hasNames() ? bills.names() : null, rate = bills.getRate();
  const seen = seenRoots(), bal = names && me != null ? (me === 0 ? 1 : -1) * bills.balance() : 0, baht = v => '฿' + Math.round(v).toLocaleString('en-MY');
  const together = names ? bills.rows().filter(b => b.kind === 'bill').reduce((t, b) => t + (b.cur === 'MYR' ? b.amount * rate : b.amount), 0) : 0;
  const own = spend.sum([...spend.entries().filter(x => !x.plan), ...(me != null ? spend.myBillRows() : [])]);
  return { me, names, color: dayColor, days: Math.max(1, tripDays()), seen: seen.length, of: roots().filter(p => family(p.id).some(x => x.day || x.visited)).length,
    loose: places.filter(p => p.day && !p.visited).sort((a, b) => a.day - b.day || a.order - b.order),
    owes: Math.abs(bal) < .5 ? '' : `${bal > 0 ? `${names[1 - me]} owes you` : `You owe ${names[1 - me]}`} ${baht(Math.abs(bal))}`,
    photos: seen.filter(p => photos.url(p.id, p.photoAt)).sort((a, b) => b.fav - a.fav).slice(0, 6).map(p => ({ id: p.id, name: shortName(p.name), url: photos.url(p.id, p.photoAt) })),
    together: together >= 1 ? baht(together) : '', own: own >= .005 ? 'RM ' + own.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '' };
}
function openPassport(from) {
  if (guardEdit(() => openPassport(from))) return;
  passport.replay(false); draft = null; setMode('browse'); view = { kind: 'passport', from: from === 'book' ? 'book' : '' }; navMap(); renderPanel(); setSheet('full'); $('#pbody').scrollTop = 0;
}
// How far you went: each day from where you stayed, round the stops you ticked off and back; by road where the router answers within a few seconds, else a straight-line guess.
async function tripKm(days) {
  const until = Date.now() + 6000; let m = 0;
  for (const [i, stops] of days.entries()) {
    const home = stops.length ? stayOf(isoOfDay(i + 1)) : null;
    const st = (home ? [home, ...stops, home] : stops).filter((p, k, a) => !k || rootId(p) !== rootId(a[k - 1]));
    if (st.length < 2) continue;
    let r; while (!(r = routeFor(st, () => {})) && navigator.onLine && Date.now() < until) await new Promise(ok => setTimeout(ok, 200));
    m += r ? r.legs.reduce((t, l) => t + (l.walkM <= WALK_MAX_M ? l.walkM : l.driveM), 0) : st.slice(1).reduce((t, p, i) => t + km(st[i], p) * 1300, 0);
  }
  return m / 1000;
}
let finishing = false;
async function finishTrip(btn) {
  if (finishing) return;
  finishing = true; btn.disabled = true; btn.textContent = 'Putting your page together…';
  try {
    const n = Math.max(1, tripDays()), byDay = Array.from({ length: n }, (_, i) => stopsOf(i + 1).filter(p => p.visited));
    const dist = await tripKm(byDay), seen = seenRoots(), favs = roots().filter(p => p.fav);
    const ok = passport.finish({ start: trip.start, days: n, seen: seen.length, of: finCtx().of, favs: favs.filter(p => seen.includes(p)).length, favOf: favs.length, km: Math.round(dist * 10) / 10,
      list: byDay.map((st, i) => ({ d: i + 1, title: dayTitle(i + 1), stops: st.map(p => ({ id: p.id, n: p.name, a: +p.lat.toFixed(4), o: +p.lng.toFixed(4) })) })) }, finMe());
    $('#toast').hidden = true;   // an Undo left from before would change places behind the saved page
    if (!ok) toast('Couldn’t save that. Is this browser’s storage full?');
  } finally { finishing = false; }
  openPassport(view.from);
}
// Clicks on the finish card, the stamp screen and the trip page.
function onFinClick(t) {
  const tick = t.closest('[data-fintick]');
  if (tick) {
    const id = tick.dataset.fintick, list = places.filter(p => (id === '*' ? p.day && !p.visited : p.id === id));
    if (list.length) withUndo(() => { const now = Date.now(); for (const p of list) Object.assign(p, { visited: true, updatedAt: now }); persist(); renderMap(); renderPanel(); }, list.length > 1 ? `${list.length} stops ticked off` : `“${shortName(list[0].name)}” ticked off`);
    return true;
  }
  const b = t.closest('[data-fin]'); if (!b) return false;
  const act = b.dataset.fin;
  if (act !== 'picture') passport.wake();   // sound needs a tap to be allowed
  if (act === 'open') openPassport();
  else if (act === 'check') { passport.toggleLoose(); const y = $('#pbody').scrollTop; renderPanel(); $('#pbody').scrollTop = y; }
  else if (act === 'money') openMoney();
  else if (act === 'go') finishTrip(b);
  else if (act === 'stamp') {
    passport.pressNow();
  }
  else if (act === 'again') { passport.replay(true); renderPanel(); $('#pbody').scrollTop = 0; }
  else if (act === 'picture') passport.savePicture(finCtx(), isMobile(), toast);
  else if (act === 'reopen') {
    const undo = passport.reopen(); if (!undo) return true;
    renderPanel(); $('#pbody').scrollTop = 0;
    toastAction('The trip is open again', 'Undo', () => { undo(); renderPanel(); });
  }
  return true;
}

/* ---------- list modes, visited, days, location ---------- */
function itemHTML(p, dist, extra = '') {
  const st = openStatus(p);
  return `<div class="itemrow${p.visited ? ' visited' : ''}"><button type="button" class="item" data-open="${esc(p.id)}">
    ${dotFor(p)}
    <span style="min-width:0"><span class="nm"><span>${esc(p.name)}</span>${p.fav ? '<svg class="heart" width="13" height="13" viewBox="0 0 24 24" aria-label="Must-go"><path d="M12 21 3.5 12.7A5.2 5.2 0 0 1 12 6a5.2 5.2 0 0 1 8.5 6.7z" fill="currentColor"/></svg>' : ''}</span>
    ${p.dnote && (listMode === 'days' || listMode === 'today') ? `<span class="nt"><b>Day ${p.day}:</b> ${esc(p.dnote)}</span>` : p.note ? `<span class="nt">${esc(p.note)}</span>` : ''}${p.tags?.length || st || p.price ? `<span class="tgs">${st ? `<span class="os ${st.open === true ? 'is-open' : st.open === false ? 'is-closed' : ''}">${st.open === true ? 'Open' : st.open === false ? 'Closed' : 'Hours'}</span>` : ''}${p.price ? `<span class="pr">${PRICE[p.price]}</span>` : ''}${tagChips(p.tags)}</span>` : ''}</span>
    <span class="km">${dist ? `<span>${dist}</span>` : ''}${p.day && listMode !== 'days' && listMode !== 'today' ? (vd => `<span class="tk" style="--dc:${dayColor(vd[0])};--dt:${dayInk(vd[0])}">Day ${vd.join(' · ')}</span>`)(p.copyOf ? [p.day] : visitDays(p)) : ''}${p.visited ? '<span class="stampv" aria-label="Visited">Visited</span>' : ''}${p.exact ? '' : '<span class="approx" title="Approximate spot. Open it and paste exact coordinates.">≈ approx</span>'}</span></button>${extra}<button type="button" class="more" data-more="${esc(p.id)}" aria-label="More actions for ${esc(p.name)}" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg></button></div>`;
}
function listBody() {
  const all = places.filter(p => filters.has(p.cat) && hasTagMatch(p) && !(hideVisited && p.visited) && (!favOnly || p.fav));
  const shown = all.filter(p => !p.copyOf);   // one row per place; the day views below get every visit
  if (!shown.length) return `<div class="empty"><p>${hideVisited && places.some(p => p.visited) ? 'Everything here is visited. Tap “Show visited” to see them.' : favOnly && !places.some(p => p.fav) ? 'No must-go places yet. Tap the heart on a place to make it one.' : favOnly ? 'No must-go places match the other filters.' : tagFilter.size ? 'No pins match these tags and categories.' : 'All categories are hidden. Turn some back on above.'}</p></div>`;
  const byVisit = (a, b) => (a.visited - b.visited);
  if (listMode === 'near') {
    if (!me) return `<div class="empty"><p>Turn on your location to see what’s closest.</p><p><button type="button" class="btn primary" data-locate>Find me</button></p><p class="fine">Your location stays on this device.</p></div>`;
    const rows = shown.map(p => [km(me, p), p]).sort((a, b) => byVisit(a[1], b[1]) || a[0] - b[0]);
    return `<p class="lnote">Closest first, from where you are now (straight line).</p>` + rows.map(([d, p]) => itemHTML(p, fmtDist(d))).join('');
  }
  if (listMode === 'days') return tt.body(ttCtx());
  if (listMode === 'today') return todayBody(all);
  const s = stayOf();
  let out = sortCardHTML() + (s ? '' : `<p class="lnote">Pin your stay and each place will show how far it is from your bed.</p>`);
  for (const c of CAT_KEYS) {
    if (!filters.has(c)) continue;
    const items = shown.filter(p => p.cat === c).sort((a, b) => byVisit(a, b) || (b.fav - a.fav) || a.name.localeCompare(b.name));
    if (!items.length) continue;
    out += `<div class="group"><h3>${CATS[c].label} <span>${items.length}</span></h3>` + items.map(p => itemHTML(p, me ? fmtDist(km(me, p)) : distTxt(p))).join('') + `</div>`;
  }
  if (me) out += `<p class="lnote">Distances are straight-line from where you are.</p>`;
  else if (s) out += `<p class="lnote">Distances are straight-line from ${esc(s.name)}.</p>`;
  return out;
}
const nextOrder = (day, exceptId) => Math.max(0, ...places.filter(p => p.day === day && p.id !== exceptId).map(p => p.order || 0)) + 1;
function updatePlace(id, patch) {
  const p = places.find(x => x.id === id); if (!p) return null;
  const saved = savePlace({ ...p, ...patch });
  if (patch.visited && !p.visited) {
    fxPin = { id, kind: 'visit' };
    // The last stop of a planned day: a small send-off.
    const stops = p.day ? places.filter(x => x.day === p.day) : [];
    if (stops.length > 1 && stops.every(x => x.visited)) setTimeout(() => { celebrate(); toast(`Day ${p.day} done. Every stop visited.`); }, 450);
  } else if (patch.fav && !p.fav) fxPin = { id, kind: 'fav' };
  return saved;
}
// Running late: this stop goes to the end of its day, or to the start of the next one (a new day after the last).
function stopLater(p) {
  updatePlace(p.id, { order: nextOrder(p.day, p.id), time: '', end: '' });
}
function stopTomorrow(p) {
  const d = p.day < tripDays() ? p.day + 1 : pickDay('new');
  const first = Math.min(1, ...stopsOf(d).map(x => x.order || 0));
  updatePlace(p.id, { day: d, order: first - 1, time: '', end: '' });
  return d;
}
// Two days trade places: their stops, timetable entries and names.
function swapDays(a, b) {
  const now = Date.now();
  for (const p of places) if (p.day === a || p.day === b) Object.assign(p, { day: p.day === a ? b : a, updatedAt: now });
  tt.swapDays(a, b);
  const titles = { ...trip.titles }, ta = titles[a], tb = titles[b];
  delete titles[a]; delete titles[b]; if (ta) titles[b] = ta; if (tb) titles[a] = tb;
  saveTrip({ titles });
  if (dayFocus === a) dayFocus = b; else if (dayFocus === b) dayFocus = a;
  persist();
}
function moveStop(id, dir) {
  const p = places.find(x => x.id === id); if (!p || !p.day) return;
  const items = places.filter(x => x.day === p.day).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const i = items.findIndex(x => x.id === id);
  let j = i + dir;
  if (!p.time) while (j >= 0 && j < items.length && items[j].time) j += dir;   // untimed stops move among each other; timed ones follow the clock
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  const now = Date.now();
  items.forEach((x, k) => { if (x.order !== k + 1) Object.assign(x, { order: k + 1, updatedAt: now }); });
  persist(); armFlip(); renderMap(); renderPanel();
}
/* Hold-and-drag in Days (js/reorder.js). Timed stops keep the clock: the times stay where they are and the
   places move through them, each keeping its own length. Into "Any time": the time is cleared. An untimed stop
   (or one from another day) dropped between timed ones lands there and the time sheet opens for it. */
const DRAG_HINT_KEY = 'cm-trip-map-draghint';
const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3);
const toHHMM = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function dropStop({ id, day, zone, before }) {
  const p = places.find(x => x.id === id); if (!p || !day) return;
  try { localStorage.setItem(DRAG_HINT_KEY, '1'); } catch {}
  if (before === id) return;
  if (day !== p.day && family(rootId(p)).some(x => x !== p && x.day === day)) { toast(`${shortName(p.name)} is already on Day ${day}`); return; }
  const src = p.day, now = Date.now(), name = shortName(p.name);
  if (day === src && zone === 'timed' && p.time) {
    // swap through the clock slots
    const timed = stopsOf(day).filter(x => x.time);
    const slots = timed.map(x => x.time);
    const list = timed.filter(x => x !== p);
    const at = before ? list.findIndex(x => x.id === before) : list.length;
    list.splice(at < 0 ? list.length : at, 0, p);
    if (list.every((x, i) => x === timed[i])) return;
    withUndo(() => {
      list.forEach((x, i) => {
        if (x.time === slots[i]) return;
        const len = x.end ? toMin(x.end) - toMin(x.time) : 0;
        Object.assign(x, { time: slots[i], end: len > 0 ? toHHMM(toMin(slots[i]) + len) : '', updatedAt: now });
      });
      resortDay(day); persist(); renderMap(); renderPanel();
    }, () => `${name} now at ${p.time}`);
    return;
  }
  const ask = zone === 'timed';
  const list = stopsOf(day).filter(x => x !== p);
  const at = before ? list.findIndex(x => x.id === before) : list.length;
  list.splice(at < 0 ? list.length : at, 0, p);
  const same = day === src && !p.time && list.every((x, i) => x === stopsOf(day)[i]);
  if (same) return;
  withUndo(() => {
    Object.assign(p, { day, time: '', end: '', updatedAt: now });
    list.forEach((x, i) => { if (x.order !== i + 1) Object.assign(x, { order: i + 1, updatedAt: now }); });
    resortDay(day); if (src && src !== day) resortDay(src);
    persist(); renderMap();
    if (ask) { view.tt = { kind: 'stop', id }; renderPanel(); if (isMobile()) setSheet('full'); }
    else renderPanel();
  }, day === src ? (ask ? `Pick a time for ${name}` : `${name} moved`) : `${name} moved to Day ${day}`);
}
// Dotted route through a focused day's stops, in order.
const routeLayer = L.layerGroup().addTo(map);
function renderRoute() {
  routeLayer.clearLayers();
  const days = dayFocus ? [dayFocus] : listMode === 'days' ? Array.from({ length: tripDays() }, (_, k) => k + 1) : [];
  for (const d of days) {
    const stops = stopsOf(d).filter(visible);
    if (stops.length < 2) continue;
    const r = stops.length === stopsOf(d).length ? routeFor(stops, onRouteReady) : null;
    L.polyline(r ? r.line : stops.map(p => [p.lat, p.lng]), { color: dayColor(d), weight: dayFocus ? 4 : 3, opacity: dayFocus ? .9 : .7, dashArray: r ? '1 7' : '2 9', lineCap: 'round', interactive: false }).addTo(routeLayer);
  }
}
let routeTimer = null;
function onRouteReady() {
  clearTimeout(routeTimer);
  routeTimer = setTimeout(() => { renderRoute(); if (view.kind === 'list' && isPlanMode(listMode) && !view.tt) { const pb = $('#pbody'), top = pb.scrollTop; renderPanel(); pb.scrollTop = top; } }, 50);
}
// Stops of a day as rows with the travel time between each pair.
function stopsHTML(d, items, rowFor) {
  const all = stopsOf(d), r = items.length > 1 && items.length === all.length ? routeFor(all, onRouteReady) : null;
  return items.map((p, i) => rowFor(p, i) + (i < items.length - 1 ? `<div class="leg"><i></i>${r ? legText(r.legs[i]) : `${fmtDist(km(p, items[i + 1]))} apart`}</div>` : '')).join('');
}
const dayTotal = d => { const all = stopsOf(d), r = all.length > 1 ? routeFor(all, onRouteReady) : null; return r ? totalText(r.legs) : ''; };
// "You are here": only starts after you tap the locate button (the browser asks first).
let meWatch = null, meMarker = null, meCircle = null, meFirst = false;
function startLocate() {
  if (!('geolocation' in navigator)) { toast('This browser can’t share your location.'); return; }
  if (meWatch != null) { if (me) flyVis([me.lat, me.lng], Math.max(map.getZoom(), 15), { duration: .6 }); return; }
  $('#locBtn')?.classList.add('busy'); meFirst = true;
  meWatch = navigator.geolocation.watchPosition(pos => {
    me = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
    $('#locBtn')?.classList.remove('busy'); $('#locBtn')?.setAttribute('aria-pressed', 'true');
    if (!meMarker) {
      meCircle = L.circle([me.lat, me.lng], { radius: me.acc, color: '#5F8790', weight: 1, fillColor: '#7FAEB5', fillOpacity: .15, interactive: false }).addTo(map);
      meMarker = L.marker([me.lat, me.lng], { interactive: false, keyboard: false, zIndexOffset: 2000,
        icon: L.divIcon({ className: 'medot', iconSize: [22, 22], iconAnchor: [11, 11], html: '<i></i>' }) }).addTo(map);
    } else { meMarker.setLatLng([me.lat, me.lng]); meCircle.setLatLng([me.lat, me.lng]).setRadius(me.acc); }
    if (meFirst) { meFirst = false; if (km(me, { lat: CENTER[0], lng: CENTER[1] }) < 150) flyVis([me.lat, me.lng], Math.max(map.getZoom(), 15), { duration: .7 }); else toast('You’re not in Chiang Mai yet, so the map stays put.'); }
    if (view.kind === 'list' || view.kind === 'detail') renderPanel();
  }, err => {
    $('#locBtn')?.classList.remove('busy');
    navigator.geolocation.clearWatch(meWatch); meWatch = null;
    toast(err.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings.' : 'Couldn’t find your location. Try again outside or with Wi-Fi on.');
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
}


off.setup(m => toast(m), () => { if (['sync', 'trip'].includes(view.kind)) renderPanel(); });
// Once a device is on a trip, save the offline map by itself (once; "Update offline map" redoes it).
function autoOffline() { if (!viewOnly && sync.getCode() && !off.savedAt() && navigator.onLine) setTimeout(() => saveOffline(true), 8000); }
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}


/* ---------- sharing ---------- */
async function copyViewLink() {
  try {
    const code = await sync.rpc('trip_view_code', { p_trip: sync.getCode() });
    const link = `${location.origin}${location.pathname}#view=${sync.fmtCode(code)}`;
    try { await navigator.clipboard.writeText(link); toast('View-only link copied'); }
    catch { prompt('Copy this view-only link:', link); }
  } catch (e) {
    toast(e.status === 404 ? 'View-only links need a one-time setup: run supabase/share.sql in Supabase.' : 'Couldn’t make a view-only link. Check your connection.');
  }
}
async function loadViewOnly() {
  try {
    const rows = await sync.rpc('trip_view_get', { p_view: VIEW_CODE });
    const all = Array.isArray(rows) ? rows : [];
    const m = all.find(r => r.id === META_ID); if (m) trip = cleanTrip(m.data);
    tt.applyRemote(all.map(r => ({ ...r.data, id: r.id })), false);
    places = all.filter(r => r.id !== META_ID && !tt.isEntry(r) && !passport.isRow(r)).map(r => cleanPlace({ ...r.data, id: r.id })).filter(Boolean);
    renderMap(); renderPanel();
    return true;
  } catch (e) {
    toast(e.status === 404 ? 'This share link isn’t set up yet.' : 'Couldn’t load the shared map. Check your connection.');
    return false;
  }
}

/* ---------- import a shared Google Maps list ---------- */
const existingFor = r => existingIn(places, r);
function openImport(list) {
  const rows = list.places.map(r => {
    const ex = existingFor(r);
    return { ...r, cat: ex ? ex.cat : guessCat(r.name, r.note), pick: !ex, existing: ex ? ex.name : '' };
  });
  draft = null; setMode('browse');
  view = { kind: 'import', list, rows, tag: list.name && list.name !== 'Saved list' ? list.name : '' };
  renderMap(); renderPanel(); setSheet('full');
  const b = rows.length ? L.latLngBounds(rows.map(r => [r.lat, r.lng])) : null;
  if (b) map.flyToBounds(b.pad(0.2), { maxZoom: 15, duration: .7 });
}
function renderImportPanel(head, body) {
  const v = view, picked = v.rows.filter(r => r.pick).length, fresh = v.rows.filter(r => !r.existing).length;
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button>
    <h2 style="margin-top:6px">Import list <small>${v.rows.length} ${v.rows.length === 1 ? 'place' : 'places'}</small></h2>`;
  if (!v.rows.length) { body.innerHTML = `<div class="empty"><p>“${esc(v.list.name)}” has no places, or they’re hidden. Check the list is shared with “anyone with the link”.</p></div>`; return; }
  body.innerHTML = `<div class="form imp">
    <p class="fine" style="margin:0">From your Google Maps list <b>“${esc(v.list.name)}”</b>. ${fresh < v.rows.length ? `${v.rows.length - fresh} already on your map ${v.rows.length - fresh === 1 ? 'is' : 'are'} unticked.` : 'Untick anything you don’t want.'} Check the guessed types.</p>
    <div><label class="l" for="imp-tag">Tag them all with</label>
      <input type="text" id="imp-tag" value="${esc(v.tag)}" placeholder="e.g. Google list (optional)" maxlength="30"></div>
    <div class="row" style="gap:6px"><button type="button" class="tclear" data-impall="1">Select all</button><button type="button" class="tclear" data-impall="0">Select none</button></div>
    <div class="improws">${v.rows.map((r, i) => `
      <div class="improw${r.pick ? '' : ' off'}">
        <input type="checkbox" id="imp-${i}" data-imp="${i}" ${r.pick ? 'checked' : ''} aria-label="Add ${esc(r.name)}">
        <label for="imp-${i}" class="impdot">${dotHTML(r.cat)}</label>
        <label for="imp-${i}" class="impname"><b>${esc(r.name)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}${r.existing ? `<small class="impx">Already on your map</small>` : ''}</label>
        <select data-impcat="${i}" aria-label="Type for ${esc(r.name)}">${CAT_KEYS.map(c => `<option value="${c}" ${r.cat === c ? 'selected' : ''}>${CATS[c].short || CATS[c].label}</option>`).join('')}</select>
      </div>`).join('')}</div>
    <div class="row"><button type="button" class="btn primary" data-impgo ${picked ? '' : 'disabled'}>Add ${picked} ${picked === 1 ? 'place' : 'places'}</button>
      <button type="button" class="btn ghost" data-back>Cancel</button></div>
    <p class="fine">Locations come straight from Google, so they’re exact. Re-import the same list later and only new places are added.</p></div>`;
  $('#imp-tag').addEventListener('input', e => { view.tag = e.target.value; });
}
function doImport() {
  const v = view, tag = v.tag.trim(), now = Date.now();
  let n = 0;
  for (const r of v.rows) {
    if (!r.pick) continue;
    const ex = existingFor(r);
    const id = (ex && ex.id) || listPinId(r) || newId();
    const p = cleanPlace({ ...(ex || {}), id, name: ex ? ex.name : r.name, cat: r.cat, note: (ex && ex.note) || r.note || r.address || '',
      fav: ex ? ex.fav : false, exact: true, lat: r.lat, lng: r.lng, ideaId: ex ? ex.ideaId : null,
      tags: [...((ex && ex.tags) || []), ...(tag ? [tag] : [])], createdAt: ex ? ex.createdAt : now, updatedAt: now });
    const i = places.findIndex(x => x.id === p.id);
    if (i >= 0) places[i] = p; else places.push(p);
    sync.forgetDeleted(p.id); n++;
  }
  persist();
  view = { kind: 'list' }; renderMap(); renderPanel(); setSheet('half'); fitAll();
  toast(`Added ${n} ${n === 1 ? 'place' : 'places'} from “${v.list.name}”`);
}

/* ---------- home-screen app on iPhone ---------- */
// A home-screen web app has its own storage, separate from Safari. If it starts with no
// trip code, offer to join the trip (paste the code copied in Safari) so pins come across.
const isHomeApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const JOIN_HINT_KEY = 'cm-trip-map-join-hint-off';
function showJoinHint() {
  if (viewOnly || !sync.isConfigured() || sync.getCode() || !isHomeApp()) return false;
  try { return localStorage.getItem(JOIN_HINT_KEY) !== '1'; } catch { return true; }
}
function joinHintHTML() {
  return `<div class="joinhint">
    <b>Bring your pins from Safari</b>
    <p>On iPhone, the home-screen app keeps its own storage, separate from Safari. To get the same pins here: in Safari open <b>Sync → Copy code</b>, then come back and tap <b>Paste code</b>.</p>
    <div class="row"><button type="button" class="btn primary" data-pastecode>Paste code</button><button type="button" class="tclear" data-joinhintoff>Not now</button></div></div>`;
}
// Reads the code from the clipboard (iPhone shows a small "Paste" bubble to allow it).
async function pasteAndJoin() {
  let txt = '';
  try { txt = await navigator.clipboard.readText(); } catch {}
  const m = String(txt).match(/#join=([A-Za-z0-9-]+)/);
  const code = sync.normCode(m ? m[1] : txt);
  if (code.length < 16) {
    view = { kind: 'sync' }; renderPanel(); setSheet('full');
    toast(txt ? 'That isn’t a trip code. Copy it again in Safari (Sync → Copy code).' : 'Nothing to paste. In Safari open Sync → Copy code first.');
    setTimeout(() => $('#f-code')?.focus(), 50);
    return;
  }
  sync.setCode(code);
  const sm = String(txt).match(/[#&]spend=([A-Za-z0-9-]+)/); if (sm) spend.linkCode(sm[1]);
  autoOffline();
  view = { kind: 'sync' }; renderPanel(); toast(sm ? 'Joined your trip and your spending. Bringing them over…' : 'Joined your trip. Bringing your pins over…');
}

/* ---------- sync panel + status ---------- */
function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  return s < 45 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
}
function syncLine(st = sync.getStatus()) {
  if (st.state === 'unset' || st.state === 'off') return { cls: '', txt: 'Saved on this device only · Set up sync' };
  if (st.state === 'syncing') return { cls: 'busy', txt: 'Syncing…' };
  if (st.state === 'error') return { cls: 'err', txt: navigator.onLine ? 'Sync problem · tap for details' : 'Offline · will sync when back online' };
  return { cls: 'ok', txt: `Synced ${ago(st.at)}` };
}
function renderStatus(st) {
  updateNet(st);
  const f = $('#pfoot'), l = syncLine(st);
  f.className = 'pfoot ' + l.cls; $('#syncTxt').textContent = l.txt;
  if (view.kind === 'sync' || view.kind === 'trip') renderPanel(); else syncTabs();
}
setInterval(() => { if (sync.getStatus().state === 'ok') renderStatus(sync.getStatus()); }, 30000);
/* Phones: a small note over the map answers "did that save?" without opening anything. Offline stays up
   until the signal is back; a sync problem stays up and opens Sync devices when tapped; after a change of
   yours reaches the server, a brief "Synced" shows. (Desktop has the footer line instead.) */
const netEl = $('#netpill');
let netT = 0;
function showNet(kind, text, ms = 0) {
  clearTimeout(netT);
  netEl.dataset.kind = kind; netEl.className = 'ovl netpill ' + kind;
  netEl.innerHTML = `<b aria-hidden="true"></b><span>${text}</span>`;
  netEl.hidden = false;
  if (ms) netT = setTimeout(() => { netEl.hidden = true; }, ms);
}
function updateNet(st = sync.getStatus()) {
  if (viewOnly) return;
  if (!navigator.onLine) { showNet('off', 'Offline · changes are kept on this phone'); return; }
  if (st.state === 'error') { showNet('err', 'Sync problem · tap to see why'); return; }
  if (st.state === 'ok' && localChangeAt && Date.now() - localChangeAt < 60000) { localChangeAt = 0; showNet('ok', 'Synced', 1800); return; }
  if (netEl.dataset.kind !== 'ok') netEl.hidden = true;
}
netEl.addEventListener('click', () => { const k = netEl.dataset.kind; netEl.hidden = true; if (k === 'err') { goTab('trip'); openSync(); } });
addEventListener('online', () => updateNet());   // sync.js itself syncs again when back online
addEventListener('offline', () => updateNet());
function joinLink() { return `${location.origin}${location.pathname}#join=${sync.fmtCode(sync.getCode())}`; }
// One link for your own devices: the trip code plus, if you have one, your private spending code.
function deviceLink() { const sp = spend.getCode(); return joinLink() + (sp ? `&spend=${sync.fmtCode(sp)}` : ''); }
function devicesSub(sy = syncLine()) {
  const t = esc(sy.txt.replace(' · Set up sync', '').replace(' · tap for details', ''));
  return t + (off.savedAt() ? ' · offline map saved' : '');
}
function renderSyncPanel(head, body) {
  head.innerHTML = `<button type="button" class="back" data-back>‹ My places</button><h2 style="margin-top:6px">Devices &amp; sharing</h2>`;
  const st = sync.getStatus(), code = sync.getCode();
  if (!sync.isConfigured()) {
    body.innerHTML = `<div class="idea"><p>Sync isn’t switched on yet. Pins are saved on this device only.</p>
      <p class="fine">To turn it on, the Supabase project address and public key go into <code>js/config.js</code>. See the README for the steps.</p>
      <p class="fine">Until then, use <b>Export</b> and <b>Import</b> to move pins between devices.</p></div>${offlineHTML()}`;
    return;
  }
  if (!code) {
    body.innerHTML = `<div class="idea">
      <p>Keep your pins the same on your laptop and phone. Every device that uses the same <b>trip code</b> shares one set of pins.</p>
      <div><span class="l golabel">First device</span><button type="button" class="btn primary" data-newcode>Create a trip code</button>
        <p class="fine" style="margin-top:6px">Your current ${places.length} ${places.length === 1 ? 'pin' : 'pins'} will be uploaded.</p></div>
      <div><label class="l golabel" for="f-code">Already have a code?</label>
        <div class="locrow"><input type="text" id="f-code" placeholder="ABCD-EFGH-…" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn ghost" data-pastecode title="Paste a code you copied">Paste</button><button type="button" class="btn" data-joincode>Join</button></div>
        <p class="fine" style="margin-top:6px">Pins on this device will be merged in, not replaced.</p></div></div>
      ${offlineHTML()}`;
    $('#f-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); body.querySelector('[data-joincode]').click(); } });
    return;
  }
  const l = syncLine(st), sp = spend.getCode();
  body.innerHTML = `<div class="idea devs">
    <p class="syncstate ${l.cls}"><b></b>${esc(l.txt)}</p>
    ${st.state === 'error' && st.msg ? `<p class="fine">${esc(st.msg)}</p>` : ''}
    <div><span class="l golabel">My other phone or computer</span>
      <p class="fine" style="margin:0 0 8px">Copy this link, send it to yourself (Notes, email, LINE…) and open it there. ${sp ? 'It links your trip <b>and</b> your private spending in one go.' : 'It links the trip; your private spending can be linked below.'} In the home-screen app, use “Paste code” instead.</p>
      <div class="row"><button type="button" class="btn primary" data-copy="link">Copy link for my device</button></div></div>
    <div><span class="l golabel">Travel buddy</span>
      <p class="fine" style="margin:0 0 8px">They get the map, the plan, essentials and shared bills, and can change them. Never your own spending.</p>
      <div class="row"><button type="button" class="btn" data-copy="invite">Copy invite link</button></div></div>
    <div><span class="l golabel">Anyone else</span>
      <p class="fine" style="margin:0 0 8px">A link that shows your places and days, but can’t change anything. No essentials, no money.</p>
      <div class="row"><button type="button" class="btn" data-viewlink>Copy view-only link</button></div></div>
    <div><span class="l golabel">Trip code</span>
      <div class="codebox" id="codeTxt">${esc(sync.fmtCode(code))}</div>
      <p class="fine" style="margin-top:6px">Treat it like a password: anyone with it can see and change your trip.</p>
      <div class="row"><button type="button" class="btn ghost" data-copy="code">Copy code</button><button type="button" class="btn ghost" data-syncnow>Sync now</button><button type="button" class="btn ghost" data-unlink>Stop syncing here</button></div></div>
    <p class="fine">Changes sync by themselves when you make them, when you come back to the app, and every 30 seconds while it’s open.</p></div>
    ${(h => h ? `<div class="idea">${h}</div>` : '')(spend.syncHTML())}
    ${offlineHTML()}`;
}
async function copyText(txt, what) {
  try { await navigator.clipboard.writeText(txt); toast(`${what} copied`); }
  catch { const el = $('#codeTxt'); if (el) { el.textContent = txt; const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } toast('Selected. Copy it with Ctrl/Cmd+C.'); }
}

function renderTagEditor(focus = false) {
  const box = $('#tagBox'), sugs = $('#tagSugs'); if (!box || !draft) return;
  const cur = draft.tags || [];
  box.innerHTML = cur.map((t, i) => `<span class="tg edit">${esc(t)}<button type="button" data-untag="${i}" aria-label="Remove tag ${esc(t)}">×</button></span>`).join('') +
    `<input type="text" id="f-tag" placeholder="${cur.length ? 'Add another…' : 'Type a tag and press Enter'}" maxlength="30" autocomplete="off">`;
  const have = new Set(cur.map(t => t.toLowerCase()));
  const pool = [...allTags(), ...PRESET_TAGS].filter((t, i, a) => !have.has(t.toLowerCase()) && a.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 10);
  sugs.innerHTML = pool.length ? `<span class="flabel">Quick add</span>` + pool.map(t => `<button type="button" class="tchip" data-addtag="${esc(t)}">+ ${esc(t)}</button>`).join('') : '';
  const inp = $('#f-tag');
  inp.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ',') && inp.value.trim()) { e.preventDefault(); addTag(inp.value); renderTagEditor(true); }
    else if (e.key === 'Enter') e.preventDefault();
    else if (e.key === 'Backspace' && !inp.value && cur.length) { draft.tags = cur.slice(0, -1); renderTagEditor(true); }
  });
  inp.addEventListener('blur', () => { if (inp.value.trim()) { addTag(inp.value); renderTagEditor(); } });
  if (focus) inp.focus();
}
function addTag(v) { draft.tags = cleanTags([...(draft.tags || []), v.replace(/^#/, '')]); }
function updateLocUI(msg, ok, bad = false) {
  const box = $('#exactBox'), hint = $('#exactHint');
  if (!box || !draft) return;
  hint.textContent = msg; box.classList.toggle('ok', ok); box.classList.toggle('bad', bad);
  $('#f-coords').textContent = `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`;
  $('#f-gmaps').href = gmapsLink(draft);
  const rb = $('#roughBox'); if (rb && !bad) { $('#roughHint').textContent = msg; rb.classList.toggle('ok', ok); }
}
async function applyLoc() {
  const inp = $('#f-loc'); if (!inp || !draft) return;
  const v = inp.value.trim(); if (!v) { inp.focus(); return; }
  let loc = parseLoc(v);
  if (!loc && (isShortLink(urlIn(v) || v) || looksLikeLink(v))) {
    if (!linkHelperReady && isShortLink(v)) { updateLocUI(SHORT_HELP, false, true); return; }
    const id = draft.id;
    updateLocUI('Opening the Google Maps link…', false);
    try { loc = (await resolvePasted(v)).loc; }
    catch (e) { if (draft?.id === id) updateLocUI(unfurlError(e), false, true); return; }
    if (draft?.id !== id) return;
    if (!loc) { updateLocUI('That link opened, but it has no exact location. Long-press the place in Google Maps and paste the numbers instead.', false, true); return; }
  }
  if (!loc) { updateLocUI('Couldn’t read a location from that. Paste numbers like 18.7877, 98.9934, a Google Maps link, or a Share link.', false, true); return; }
  if (!loc.name) loc.name = textBeforeUrl(v);
  const near = km(draft, loc) < 15;   // a rough area can be 5 km off or more
  if (loc.rough && near && places.some(p => p.id === draft.id)) {   // the pin you already have beats a rough area: only take Google's place
    draft.gid = loc.gid; inp.value = '';
    updateLocUI('That link has no exact spot, so the pin stays here. The Google Maps button now opens the real place.', draft.exact); return;
  }
  // Bare coordinates close by are the same place pinned better; further away they mean somewhere else.
  draft.gid = loc.gid || (near ? draft.gid : '') || '';
  draft.lat = loc.lat; draft.lng = loc.lng; draft.exact = loc.exact;
  if (!$('#f-name').value.trim() && loc.name) { $('#f-name').value = loc.name; draft.name = loc.name; }
  inp.value = '';
  updateLocUI(loc.rough ? 'That link has no exact spot, so the pin only shows the area. Drag it into place.' : loc.exact ? 'Got it. Pinned at the exact spot. Save to keep it.' : 'Moved to that link’s map view centre, which may be slightly off. Coordinates are more precise.', loc.exact);
  bounceId = draft.id; renderMap(); flyVis([draft.lat, draft.lng], loc.rough ? ROUGH_ZOOM : Math.max(map.getZoom(), 16), { duration: .6 });
}


/* ---------- phone bottom sheet ---------- */
const panelEl = $('#panel');
const SHEETS = ['peek', 'half', 'full'];
// How much of the sheet shows in each position.
function sheetPx(state) {
  const h = document.querySelector('.app').clientHeight;
  return state === 'full' ? (isMobile() && panelEl.offsetHeight) || h - 8 : state === 'half' ? Math.round(h * 0.52) : 142;
}
// The sheet is always full height and slides with a transform, which a phone can animate without
// redrawing the list. The part pushed below the screen is handed back as bottom padding once the
// sheet settles, so the list still scrolls to its last row.
let sheetT = 0;
function placeSheet(ms = 420) {
  clearTimeout(sheetT);
  if (!isMobile()) { panelEl.style.transform = panelEl.style.transition = panelEl.style.paddingBottom = ''; return; }
  if (calmMotion()) ms = 0;
  const ty = Math.max(0, panelEl.offsetHeight - sheetPx(panelEl.dataset.sheet));
  const pad = parseFloat(panelEl.style.paddingBottom) || 0;
  panelEl.style.paddingBottom = Math.min(pad, ty) + 'px';
  panelEl.style.transition = ms ? `transform ${Math.round(ms)}ms cubic-bezier(.2,.85,.25,1)` : 'none';
  panelEl.style.transform = `translate3d(0,${ty}px,0)`;
  sheetT = setTimeout(() => { panelEl.style.paddingBottom = ty + 'px'; }, ms + 30);
}
function setSheet(state, ms) {
  if (!isMobile()) return;
  panelEl.dataset.sheet = state;
  usage.sheet(state);
  placeSheet(ms);
  if (state !== 'peek') return;
  panelEl.querySelector('.pbody').scrollTop = 0;
}
// Fly so the point lands in the middle of the map area the sheet leaves visible.
function flyVis(ll, z, opts) {
  if (!isMobile()) return map.flyTo(ll, z, opts);
  const off = Math.min(sheetPx(panelEl.dataset.sheet), sheetPx('half')) / 2;
  map.flyTo(map.unproject(map.project(ll, z).add([0, off]), z), z, opts);
}
// After tapping a pin on a phone, nudge the map if the sheet now covers it.
function keepVisible(ll) {
  if (!isMobile()) return;
  const pt = map.latLngToContainerPoint(ll), limit = map.getSize().y - sheetPx(panelEl.dataset.sheet) - 40;
  if (pt.y > limit) map.panBy([0, pt.y - limit + 40], { duration: .4 });
}
(() => {
  // The whole sheet drags, the way a maps app's does: pull anywhere on it and it follows the finger, and on
  // release it carries on at the finger's speed to the next resting place. The list only scrolls once the
  // sheet is fully open; pulling down from the top of the list brings the sheet down again.
  let y0 = 0, ty0 = 0, ty = 0, maxTy = 0, moved = false, dragging = false, justDragged = false, trail = [];
  const begin = (y, t) => {
    dragging = true; moved = false; y0 = y;
    ty0 = ty = new DOMMatrixReadOnly(getComputedStyle(panelEl).transform).m42;   // also catches it mid-slide
    maxTy = panelEl.offsetHeight - 90; trail = [[t, y]];
    clearTimeout(sheetT);
    panelEl.style.transition = 'none'; panelEl.style.transform = `translate3d(0,${ty}px,0)`; panelEl.style.paddingBottom = '0px';
    panelEl.classList.add('dragging');
  };
  const drag = (y, t) => {
    const dy = y - y0; if (Math.abs(dy) > 6) moved = true;
    ty = Math.max(0, Math.min(maxTy, ty0 + dy));
    panelEl.style.transform = `translate3d(0,${ty}px,0)`;
    trail.push([t, y]);
    while (trail.length > 2 && t - trail[0][0] > 90) trail.shift();
  };
  const finish = flung => {
    dragging = false; panelEl.classList.remove('dragging');
    if (!moved) { placeSheet(0); return; }
    justDragged = true; setTimeout(() => (justDragged = false), 0);
    const [t0, p0] = trail[0], [t1, p1] = trail[trail.length - 1];
    const v = flung && t1 > t0 ? (p1 - p0) / (t1 - t0) : 0;                      // px per ms, down is positive
    const full = panelEl.offsetHeight, vis = full - ty, stops = SHEETS.map(sheetPx);
    let to;
    if (Math.abs(v) > 0.3) to = v < 0 ? stops.find(h => h > vis + 8) ?? stops[2] : [...stops].reverse().find(h => h < vis - 8) ?? stops[0];
    else { const aim = vis - v * 200; to = stops.reduce((a, h) => Math.abs(h - aim) < Math.abs(a - aim) ? h : a); }
    // The ease starts about 4.25x faster than its average speed, so this length makes it leave at the finger's speed.
    const dist = Math.abs(to - vis), ms = Math.abs(v) > 0.05 ? Math.max(180, Math.min(460, 4.25 * dist / Math.abs(v))) : 340;
    setSheet(SHEETS[stops.indexOf(to)], ms);
  };
  // Touch: decided on the first movement, because that is the only moment a phone lets a page take a gesture over.
  const body = panelEl.querySelector('.pbody');
  let tx = 0, tyStart = 0, mode = '';
  panelEl.addEventListener('touchstart', e => {
    mode = '';
    if (!isMobile() || e.touches.length !== 1 || e.target.closest('textarea,select,input[type=range]')) { mode = 'native'; return; }
    tx = e.touches[0].clientX; tyStart = e.touches[0].clientY;
  }, { passive: true });
  panelEl.addEventListener('touchmove', e => {
    if (mode === 'native' || reorder.active()) return;
    const t = e.touches[0], dx = t.clientX - tx, dy = t.clientY - tyStart;
    if (!mode) {
      if (!dx && !dy) return;
      const inList = body.contains(e.target), open = panelEl.dataset.sheet === 'full';
      // The add/edit and time sheets are lifted out of the list onto the panel: there the finger scrolls the
      // form (and, with the keyboard up, iOS pans the page to reach the buttons), never drags the panel.
      mode = e.target.closest('.qsheet-wrap') ? 'native'
        : Math.abs(dx) > Math.abs(dy) ? (canSwipe(e.target) && swipeStart(tx, e.timeStamp) ? 'swipe' : 'native')  // sideways: change tab, unless a chip row scrolls
        : inList && open && !(dy > 0 && body.scrollTop <= 0) ? 'native'  // open sheet: the list scrolls
        : 'sheet';
      if (mode === 'sheet') begin(tyStart, e.timeStamp);
    }
    if (mode === 'swipe') { if (e.cancelable) e.preventDefault(); swipeMove(t.clientX, e.timeStamp); return; }
    if (mode !== 'sheet') return;
    if (e.cancelable) e.preventDefault();
    drag(t.clientY, e.timeStamp);
  }, { passive: false });
  const touchEnd = e => { if (mode === 'sheet' && dragging) finish(e.type === 'touchend'); if (mode === 'swipe') swipeEnd(e.type === 'touchend'); mode = ''; };
  panelEl.addEventListener('touchend', touchEnd);
  panelEl.addEventListener('touchcancel', touchEnd);
  // Mouse (a narrow desktop window): drag by the handle, the sky banner or the title.
  const mdown = e => {
    if (e.pointerType === 'touch' || !isMobile() || e.target.closest('button:not(.grab),a,input,select')) return;
    if (e.currentTarget.id === 'phead' && !e.target.closest('.ptitle')) return;
    begin(e.clientY, e.timeStamp); e.currentTarget.setPointerCapture(e.pointerId);
  };
  const mmove = e => { if (dragging && e.pointerType !== 'touch') drag(e.clientY, e.timeStamp); };
  const mend = e => { if (dragging && e.pointerType !== 'touch') finish(e.type === 'pointerup'); };
  for (const el of [$('#grab'), panelEl.querySelector('.sky'), $('#phead')]) {
    el.addEventListener('pointerdown', mdown);
    el.addEventListener('pointermove', mmove);
    el.addEventListener('pointerup', mend);
    el.addEventListener('pointercancel', mend);
  }
  // A tap on the handle steps through the three positions.
  $('#grab').addEventListener('click', () => { if (isMobile() && !justDragged) setSheet(SHEETS[(SHEETS.indexOf(panelEl.dataset.sheet) + 1) % 3]); });
  addEventListener('resize', () => placeSheet(0));
  // In peek, tapping the panel heading opens it.
  $('#phead').addEventListener('click', e => {
    if (isMobile() && panelEl.dataset.sheet === 'peek' && !e.target.closest('button,a,input')) setSheet('half');
  });
  panelEl.dataset.sheet = 'peek'; placeSheet(0);
})();
map.on('dragstart', () => { usage.mapMoved(); if (isMobile() && panelEl.dataset.sheet === 'full') setSheet('half'); });

// The add/edit and time sheets (.qsheet-wrap) sit at the bottom of the panel. On an iPhone the keyboard
// covers the bottom of the page without making it shorter, so the form ended up behind the keyboard and,
// since it fitted the panel, had nothing to scroll; iOS only jumped to the field once a key was typed.
// Keep the sheet inside the part of the screen that is really visible (above the keyboard, below any
// shift iOS gave the page), so it becomes scrollable and the field being typed in stays in view.
function fitSheet() {
  const wrap = $('#panel > .qsheet-wrap');
  if (!wrap) return;
  if (!isMobile()) { wrap.style.paddingTop = wrap.style.paddingBottom = ''; return; }
  const p = $('#panel'), r = p.getBoundingClientRect(), vv = window.visualViewport;
  // Measure where the panel is headed, not where its slide is right now.
  const t = getComputedStyle(p).transform, cur = t && t !== 'none' ? new DOMMatrix(t).m42 : 0;
  const goal = +(/translate3d\(0px?,\s*(-?[\d.]+)px/.exec(p.style.transform)?.[1] ?? cur);
  const top = r.top - cur + goal, bottom = r.bottom - cur + goal;
  const seeTop = vv ? vv.offsetTop : 0, seeBottom = vv ? vv.offsetTop + vv.height : innerHeight;
  wrap.style.paddingTop = Math.max(0, Math.round(seeTop - top)) + 'px';
  wrap.style.paddingBottom = Math.max(0, Math.round(bottom - seeBottom)) + 'px';
}
// Scroll the sheet (not the page) so the focused field is in view.
function showField(el) {
  const sh = el?.closest?.('.qsheet');
  if (!sh) return;
  const a = el.getBoundingClientRect(), b = sh.getBoundingClientRect(), m = 12;
  if (a.bottom > b.bottom - m) sh.scrollTop += a.bottom - (b.bottom - m);
  else if (a.top < b.top + m) sh.scrollTop -= b.top + m - a.top;
}
const refitSheet = () => { if (!$('#panel > .qsheet-wrap')) return; fitSheet(); showField(document.activeElement); };
window.visualViewport?.addEventListener('resize', refitSheet);
window.visualViewport?.addEventListener('scroll', refitSheet);
addEventListener('resize', refitSheet);
panelEl.addEventListener('transitionend', e => { if (e.target === panelEl) refitSheet(); });
// The keyboard takes a moment to come up; check again once it has.
panelEl.addEventListener('focusin', e => {
  if (!e.target.closest('.qsheet-wrap')) return;
  refitSheet(); setTimeout(refitSheet, 350);
});

/* ---------- flows ---------- */
// The picture on the clipboard (Paste buttons). Safari asks with a small "Paste" bubble first.
// Returns a Blob, or null after explaining what went wrong.
async function clipboardImage() {
  if (!navigator.clipboard?.read) { toast(isMobile() ? 'This browser can’t paste pictures. Use Add a photo instead.' : 'Press ⌘V / Ctrl+V in the form to paste, or use Add a photo.'); return null; }
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => t.startsWith('image/'));
      if (type) return await item.getType(type);
    }
    toast('There’s no picture on the clipboard. Copy one first.');
  } catch (e) {
    toast(e?.name === 'NotAllowedError' ? 'Pasting was blocked. Allow it when the browser asks, or use Add a photo.' : 'There’s no picture on the clipboard. Copy one first.');
  }
  return null;
}
// "Add a photo" opens a small menu: paste what's on the clipboard, or pick from the photo library. (Safari only
// opens the picker straight from a tap and asks before every clipboard read, so one button can't do both silently.)
function openPhotoMenu(btn, input, onPick) {
  openPop(btn, pi('paste', '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="12" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.5 5V3.8h5V5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>', 'Paste copied picture', 'A screenshot or a picture you copied')
    + pi('choose', '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="m5 17 5-5 3.5 3.5L16 13l3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>', 'Choose from photos', isMobile() ? 'Photo library or camera' : 'A picture file'),
    act => { if (act === 'paste') clipboardImage().then(b => { if (b) onPick(b); }); else input?.click(); });
}
// Straight onto a saved place (place card's Add / Paste a photo).
function photoToPlace(id, blob) {
  photos.shrink(blob).then(d => {
    const at = photos.put(rootId(places.find(x => x.id === id) || { id }), d);
    if (!at) { toast('This phone’s storage for the app is full, so the photo wasn’t saved.'); return; }
    updatePlace(id, { photoAt: at }); renderMap(); renderPanel(); toast('Photo added');
  }).catch(() => toast('That picture couldn’t be read. Try another one.'));
}
// The edit form's photo spot. draft._photo: undefined = unchanged, '' = removed, a data URL = newly picked.
function photoBoxHTML(p) {
  const src = p._photo !== undefined ? p._photo : photos.url(rootId(p), p.photoAt);
  return `${src ? `<img class="phprev" src="${src}" alt="">` : `<span class="phempty" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 8.5h3l1.6-2.2h6.8L17 8.5h3v10H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13.3" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>`}
    <div class="phtx"><span class="l">Photo <small class="opt">so you know it when you see it</small></span>
      <div class="row"><button type="button" class="btn ghost phpick" data-phmenu aria-haspopup="menu" aria-expanded="false">${src ? 'Change' : 'Add a photo'}</button><input type="file" accept="image/*" id="f-photo" hidden>${src ? '<button type="button" class="linkbtn sm" data-phremove>Remove</button>' : ''}</div>
      <small class="fine">Paste a picture or screenshot you copied, or choose one from your photos${isMobile() ? '' : ' (⌘V / Ctrl+V works here too)'}.</small></div>`;
}
// Tap the photo on a place card: show it big over everything; tap or Escape closes.
function showPhoto(p) {
  const src = photos.url(rootId(p), p.photoAt); if (!src) return;
  const el = document.createElement('div');
  el.className = 'phlight'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Photo of ${p.name}`);
  el.innerHTML = `<img src="${src}" alt="Photo of ${esc(p.name)}"><span>${esc(p.name)}</span><button type="button" class="btn">Close</button>`;
  const close = () => { el.remove(); removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  el.addEventListener('click', close); addEventListener('keydown', onKey);
  document.body.appendChild(el); el.querySelector('button').focus();
}
function openEditor(p) { draft = { ...p, tags: [...(p.tags || [])] }; view = { kind: 'edit' }; setMode('browse'); renderMap(); renderPanel(); setSheet(isRough(p) ? 'half' : 'full'); editSnap = editSig(); }   // half: the pin still needs putting in place, so keep it in sight
// Leaving the edit form with unsaved changes asks first (the user's choice): Keep editing / Discard.
// Cancel inside the form and Save don't ask. editSnap is the form as it opened; null = nothing to protect.
let editSnap = null;
function editSig() {
  const f = $('#form');
  return JSON.stringify(draft) + '|' + (f ? [...f.elements].map(e => e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? 1 : 0) : e.value).join('\u0001') : '');
}
const editDirty = () => view.kind === 'edit' && !!draft && editSnap != null && editSig() !== editSnap;
function guardEdit(go) {
  if (!editDirty()) return false;
  askDiscard(() => { editSnap = null; draft = null; go(); });
  return true;
}
function askDiscard(onDiscard) {
  document.querySelector('.askwrap')?.remove();
  const el = document.createElement('div');
  el.className = 'askwrap';
  el.innerHTML = `<div class="askbox" role="alertdialog" aria-modal="true" aria-labelledby="askT" aria-describedby="askP">
    <p class="askt" id="askT">Discard your changes?</p>
    <p class="askp" id="askP">Your edits to “${esc(shortName(draft?.name || 'this place'))}” aren’t saved yet.</p>
    <div class="row"><button type="button" class="btn primary" data-ask="keep">Keep editing</button><button type="button" class="btn ghost askno" data-ask="discard">Discard</button></div></div>`;
  const close = discard => { el.remove(); document.removeEventListener('keydown', esc_); if (discard) onDiscard(); };
  const esc_ = e => { if (e.key === 'Escape') close(false); };
  el.addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) close(b.dataset.ask === 'discard'); else if (e.target === el) close(false); });
  document.addEventListener('keydown', esc_);
  document.body.appendChild(el);
  el.querySelector('[data-ask="keep"]').focus({ preventScroll: true });
}
window.addEventListener('beforeunload', e => { if (editDirty()) { e.preventDefault(); e.returnValue = ''; } });
function openDetail(id, fly = true) {
  if (guardEdit(() => openDetail(id, fly))) return;
  const p = places.find(x => x.id === id); if (!p) return;
  draft = null; setMode('browse');
  view = { kind: 'detail', id };
  if (dayFocus && p.day !== dayFocus && !isKept(p)) dayFocus = null;   // (a key place is on every day's map, so it keeps the day)   // a place from another day: show the whole map, not an empty one
  renderMap(); renderPanel();
  setSheet('half');
  if (fly) flyVis([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: .6 });
  else keepVisible([p.lat, p.lng]);
}
function closeEditor() {
  const toTrip = useTabs() && view.kind !== 'trip' && TRIP_VIEWS.includes(view.kind);
  draft = null; view = { kind: toTrip ? 'trip' : 'list' }; setMode('browse'); renderMap(); renderPanel(); setSheet(toTrip ? 'full' : 'half');
}
function openPreview(item, fly = true) {
  if (guardEdit(() => openPreview(item, fly))) return;
  draft = null; setMode('browse');
  view = { kind: 'preview', item };
  bounceId = '__preview';
  renderMap(); renderPanel();
  setSheet('half');
  if (fly) flyVis([item.lat, item.lng], Math.max(map.getZoom(), 16), { duration: .7 });
  else keepVisible([item.lat, item.lng]);
}
function setMode(m) {
  mode = m;
  $('#banner').hidden = m === 'browse';
  mapEl.classList.toggle('placing', m !== 'browse');
  document.querySelector('.mapwrap').classList.toggle('placing-mode', m !== 'browse');
  if (m !== 'browse') closeSearch();
}
function fitAll() {
  const shown = places.filter(visible);
  if (!shown.length) { map.flyTo(CENTER, 14, { duration: .6 }); return; }
  const b = L.latLngBounds(shown.map(p => [p.lat, p.lng]));
  map.flyToBounds(b.pad(0.25), { maxZoom: 16, duration: .7 });
}
map.on('click', e => {
  if (mode !== 'adding') { setSheet('peek'); return; }
  const id = newId();
  openEditor({ id, name: '', cat: 'see', note: '', fav: false, exact: false, lat: e.latlng.lat, lng: e.latlng.lng });
  bounceId = id; renderMap();
});

let linkJob = { key: '', state: 'idle', loc: null, name: '', msg: '' };
function startLinkJob(text) {
  const key = text.trim();
  if (linkJob.key === key && linkJob.state !== 'idle') return;
  linkJob = { key, state: 'loading', loc: null, name: '', msg: '' };
  resolvePasted(text).then(r => {
    if (linkJob.key !== key) return;
    linkJob = { key, state: 'done', loc: r.loc || null, name: r.name || '', list: r.list || null, msg: '' };
    if (qEl.value.trim() === key) renderSearch();
  }).catch(e => {
    if (linkJob.key !== key) return;
    linkJob = { key, state: 'error', loc: null, name: '', msg: unfurlError(e) };
    if (qEl.value.trim() === key) renderSearch();
  });
}

/* ---------- search ---------- */
const qEl = $('#q'), sres = $('#sres'), qClear = $('#qclear');
let opts = [], active = -1;
let osm = { q: '', state: 'idle', results: [] };
const osmCache = new Map();
let osmTimer = null, osmCtl = null;

function localMatches(q) {
  const nq = norm(q); if (!nq) return [];
  const words = nq.split(' ');
  const scored = [];
  for (const d of DIR) {
    const nn = norm(d.name), hay = nn + ' ' + norm(d.alias || '');
    let s = 0;
    if (nn.startsWith(nq)) s = 100;
    else if (hay.split(' ').some(w => w.startsWith(nq))) s = 80;
    else if (hay.includes(nq)) s = 60;
    else if (words.every(w => hay.includes(w))) s = 40;
    else if (nq.length > 3 && norm(d.blurb).includes(nq)) s = 15;
    if (s) scored.push([s - nn.length / 100, d]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 5).map(x => x[1]);
}
function hl(name, q) {
  const t = q.trim(); const i = name.toLowerCase().indexOf(t.toLowerCase());
  if (!t || i < 0) return esc(name);
  return esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + t.length)) + '</mark>' + esc(name.slice(i + t.length));
}

// OpenStreetMap search via Photon (komoot). Free, autocomplete-friendly, no key.
function osmCat(k, v) {
  if (k === 'aeroway' && /aerodrome|terminal/.test(v)) return 'airport';
  if (k === 'tourism' && /hotel|hostel|guest_house|motel|apartment|chalet|resort/.test(v)) return 'stay';
  if (k === 'amenity' && /restaurant|fast_food|food_court/.test(v)) return 'eat';
  if (k === 'amenity' && v === 'cafe') return 'cafe';
  if (k === 'amenity' && /bar|pub|nightclub/.test(v)) return 'night';
  if (k === 'shop' || (k === 'amenity' && v === 'marketplace')) return 'shop';
  if ((k === 'amenity' && v === 'place_of_worship') || k === 'historic' || (k === 'tourism' && /attraction|museum|viewpoint|gallery|artwork|zoo/.test(v))) return 'see';
  if (k === 'natural' || k === 'waterway' || (k === 'leisure' && /park|garden|nature_reserve/.test(v))) return 'nature';
  return 'other';
}
async function fetchOSM(q) {
  osmCtl?.abort();
  const ctl = new AbortController(); osmCtl = ctl;
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${CENTER[0]}&lon=${CENTER[1]}&limit=10&lang=en`;
  const res = await fetch(url, { signal: ctl.signal });
  if (!res.ok) throw new Error('http ' + res.status);
  const json = await res.json();
  const seen = new Set();
  return (json.features || []).map(f => {
    const pr = f.properties || {}, [lng, lat] = f.geometry?.coordinates || [];
    const name = pr.name || [pr.housenumber, pr.street].filter(Boolean).join(' ');
    const area = [pr.district || pr.locality, pr.city || pr.county, pr.state].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2).join(', ');
    const street = [pr.housenumber, pr.street].filter(Boolean).join(' ');
    return { name, lat, lng, cat: osmCat(pr.osm_key, pr.osm_value), area, blurb: street && street !== name ? street : '', exact: true, source: 'osm', kind: (pr.osm_value || '').replace(/_/g, ' ') };
  }).filter(r => r.name && isFinite(r.lat) && isFinite(r.lng) && km({ lat: CENTER[0], lng: CENTER[1] }, r) < 150)
    .filter(r => { const k = r.name + Math.round(r.lat * 1e3) + Math.round(r.lng * 1e3); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 6);
}
function scheduleOSM(q) {
  clearTimeout(osmTimer);
  const t = q.trim();
  if (t.length < 3) { osm = { q: t, state: 'idle', results: [] }; return; }
  if (osmCache.has(t)) { osm = { q: t, state: 'done', results: osmCache.get(t) }; return; }
  osm = { q: t, state: 'loading', results: [] };
  osmTimer = setTimeout(async () => {
    try {
      const results = await fetchOSM(t);
      osmCache.set(t, results);
      if (qEl.value.trim() === t) { osm = { q: t, state: 'done', results }; renderSearch(); }
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (qEl.value.trim() === t) { osm = { q: t, state: 'error', results: [] }; renderSearch(); }
    }
  }, 300);
}

function optHTML(i, dot, title, sub) {
  return `<button type="button" class="sopt" role="option" data-i="${i}" id="so${i}">${dot}<span style="min-width:0"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
}
function renderSearch() {
  const q = qEl.value; qClear.hidden = !q;
  if (!q.trim()) { if (document.activeElement === qEl) showTips(); else closeSearch(); return; }
  opts = []; let html = '';
  const direct = parseLoc(q);
  if (direct || isShortLink(q) || looksLikeLink(q)) {
    const pinDot = `<span class="dot" style="background:var(--c-eat)"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:70%;height:70%"><path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z" fill="var(--accent-dk)"/><circle cx="12" cy="10" r="2.3" fill="var(--card)"/></svg></span>`;
    const exactOpt = loc => {
      const have = loc.gid && roots().find(p => p.gid === loc.gid);
      if (have) { opts.push({ type: 'mine', id: have.id }); html += '<h4>Already on your map</h4>' + optHTML(opts.length - 1, dotHTML(have.cat), esc(have.name), 'Open it'); }
      opts.push({ type: 'exact', loc });
      if (loc.rough) { html += '<h4>From your link</h4>' + optHTML(opts.length - 1, pinDot, loc.name ? `Add ${esc(loc.name)}` : 'Add this place', 'Right area only, you place the pin'); return; }
      html += '<h4>From your link</h4>' + optHTML(opts.length - 1, pinDot,
        `Drop a pin here${loc.name ? `: ${esc(loc.name)}` : ''}`, `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}${loc.exact ? '' : ' · map view centre, may be slightly off'}`);
    };
    const nameOpt = name => {
      opts.push({ type: 'searchname', name });
      html += optHTML(opts.length - 1, `<span class="dot hash">⌕</span>`, `Search for “${esc(name)}” instead`, 'Finds it on the map by name');
    };
    if (direct) exactOpt({ ...direct, name: direct.name || textBeforeUrl(q) });
    else if (isShortLink(urlIn(q) || q) || isListLink(q)) {
      if (!linkHelperReady) html += `<div class="snote">${SHORT_HELP}</div>`;
      else {
        if (linkJob.key !== q.trim()) startLinkJob(q);
        if (linkJob.state === 'loading') html += `<div class="snote"><span class="spin" aria-hidden="true"></span>Opening the Google Maps link…</div>`;
        else if (linkJob.state === 'error') html += `<div class="snote">${esc(linkJob.msg)}</div>`;
        else if (linkJob.list) {
          const L = linkJob.list, n = L.places.length;
          opts.push({ type: 'importlist', list: L });
          html += '<h4>Google Maps list</h4>' + optHTML(opts.length - 1, `<span class="dot" style="background:var(--c-see)">${artSVG('see')}</span>`,
            `Import “${esc(L.name)}”`, n ? `${n} ${n === 1 ? 'place' : 'places'} · pick which to add` : 'This list is empty');
        }
        else if (linkJob.loc) { exactOpt(linkJob.loc); if (linkJob.loc.rough && linkJob.name) nameOpt(linkJob.name); }
        else {
          html += `<div class="snote">That link opened, but Google didn’t include the exact location in it.${linkJob.name ? '' : ' Long-press the place in Google Maps and copy the numbers instead.'}</div>`;
          if (linkJob.name) nameOpt(linkJob.name);
        }
      }
    } else {
      if (linkJob.key !== q.trim()) startLinkJob(q);   // no network: reads what's in the link itself
      const name = textBeforeUrl(q) || linkName(urlIn(q));
      if (linkJob.loc) exactOpt(linkJob.loc); else if (linkJob.state !== 'loading')
      html += `<div class="snote">That link doesn’t include a location. Long-press the place in Google Maps and copy the numbers like 18.7877, 98.9934, or use Share → Copy link.</div>`;
      if (name) nameOpt(name);
    }
    show(html, opts.length ? 0 : -1); return;
  }
  // Your own pins and tags come first.
  const nq = norm(q.replace(/^#/, ''));
  const tagHits = nq ? allTags().filter(t => norm(t).includes(nq)).slice(0, 4) : [];
  const mine = nq && !q.trim().startsWith('#') ? roots().filter(p => {
    const hay = norm(p.name) + ' ' + norm(p.note) + ' ' + (p.tags || []).map(norm).join(' ');
    return nq.split(' ').every(w => hay.includes(w));
  }).sort((a, b) => (norm(b.name).startsWith(nq) - norm(a.name).startsWith(nq)) || a.name.localeCompare(b.name)).slice(0, 6) : [];
  if (tagHits.length) {
    html += '<h4>Your tags</h4>';
    for (const t of tagHits) {
      const n = roots().filter(p => (p.tags || []).some(x => x.toLowerCase() === t.toLowerCase())).length;
      opts.push({ type: 'tag', tag: t });
      html += optHTML(opts.length - 1, `<span class="dot hash">#</span>`, `Show only #${hl(t, q.replace(/^#/, ''))}`, `${n} ${n === 1 ? 'pin' : 'pins'}`);
    }
  }
  if (mine.length) {
    html += '<h4>Your pins</h4>';
    for (const p of mine) { opts.push({ type: 'mine', id: p.id }); html += optHTML(opts.length - 1, dotHTML(p.cat), hl(p.name, q), esc([(p.tags || []).map(t => '#' + t).join(' '), p.note].filter(Boolean).join(' · '))); }
  }
  if (q.trim().startsWith('#')) {
    if (!tagHits.length) html += `<div class="snote">No tag matches “${esc(q.trim())}”. Add tags when you edit a pin.</div>`;
    show(html, opts.length ? 0 : -1); return;
  }
  const local = localMatches(q).filter(d => !places.some(p => p.ideaId === d.id));
  if (local.length) {
    html += '<h4>Chiang Mai spots</h4>';
    for (const d of local) { opts.push({ type: 'item', item: { ...d, ideaId: d.id, source: 'list' } }); html += optHTML(opts.length - 1, dotHTML(d.cat), hl(d.name, q), esc(d.blurb)); }
  }
  const t = q.trim();
  if (osm.q === t && osm.state === 'done') {
    const fresh = osm.results.filter(r => !local.some(d => norm(d.name) === norm(r.name)));
    html += '<h4>On the map (OpenStreetMap)</h4>';
    if (!fresh.length) html += `<div class="snote">Nothing else found for “${esc(t)}”. Try another spelling, paste a Google Maps link, or drop a pin by hand with <b>Add a place</b>.</div>`;
    for (const r of fresh) { opts.push({ type: 'item', item: r }); html += optHTML(opts.length - 1, dotHTML(r.cat), hl(r.name, q), esc([r.kind, r.blurb, r.area].filter(Boolean).join(' · '))); }
  } else if (osm.q === t && osm.state === 'loading') {
    html += `<div class="snote"><span class="spin" aria-hidden="true"></span>Searching the map…</div>`;
  } else if (osm.q === t && osm.state === 'error') {
    html += `<div class="snote">Map search isn’t responding right now. Paste a Google Maps link instead, or try again in a moment.</div>`;
  } else if (t.length < 3 && !local.length) {
    html += `<div class="snote">Keep typing…</div>`;
  }
  show(html, Math.min(Math.max(active, 0), opts.length - 1));
}
function show(html, act) {
  sres.innerHTML = html; active = act; markActive();
  sres.hidden = false; qEl.setAttribute('aria-expanded', 'true');
}
function markActive() {
  sres.querySelectorAll('.sopt').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.i === active)));
  if (active >= 0) { qEl.setAttribute('aria-activedescendant', 'so' + active); $('#so' + active)?.scrollIntoView({ block: 'nearest' }); }
  else qEl.removeAttribute('aria-activedescendant');
}
function closeSearch() { sres.hidden = true; qEl.setAttribute('aria-expanded', 'false'); active = -1; }
function choose(i) {
  const o = opts[i]; if (!o) return;
  closeSearch(); qEl.blur();
  if (viewOnly && ['exact', 'importlist'].includes(o.type)) { toast('This is a view-only map.'); return; }
  if (o.type === 'importlist') { qEl.value = ''; qClear.hidden = true; openImport(o.list); return; }
  if (o.type === 'searchname') { qEl.value = o.name; qEl.focus(); qEl.dispatchEvent(new Event('input')); return; }
  if (o.type === 'mine') { qEl.value = ''; qClear.hidden = true; openDetail(o.id, true); return; }
  if (o.type === 'tag') {
    qEl.value = ''; qClear.hidden = true;
    tagFilter = new Set([o.tag.toLowerCase()]); view = { kind: 'list' }; draft = null;
    renderMap(); renderPanel();
    const hits = places.filter(visible);
    if (hits.length) map.flyToBounds(L.latLngBounds(hits.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 16, duration: .7 });
    toast(`Showing #${o.tag}. Clear it in the panel.`);
    return;
  }
  if (o.type === 'exact') {
    const n = o.loc.name || '';
    const g = guessCat(n), cat = /hotel|hostel|resort|residence|guest ?house|villa|inn|apartment|airbnb|condo|homestay/i.test(n) ? 'stay' : o.loc.rough && g !== 'other' ? g : 'see';
    qEl.value = ''; qClear.hidden = true;
    const id = newId();
    openEditor({ id, name: n, cat, note: '', fav: false, exact: o.loc.exact, lat: o.loc.lat, lng: o.loc.lng, gid: o.loc.gid || '' });
    bounceId = id; renderMap();
    flyVis([o.loc.lat, o.loc.lng], o.loc.rough ? ROUGH_ZOOM : Math.max(map.getZoom(), 16), { duration: .7 });
    return;
  }
  openPreview(o.item, true);
}
qEl.addEventListener('input', () => { active = qEl.value.trim() ? 0 : -1; if (!looksLikeLink(qEl.value)) scheduleOSM(qEl.value); renderSearch(); });
qEl.addEventListener('focus', () => { setSheet('peek'); if (qEl.value.trim()) renderSearch(); else showTips(); });
qEl.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (sres.hidden) renderSearch(); active = Math.min(active + 1, opts.length - 1); markActive(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); markActive(); }
  else if (e.key === 'Enter') { e.preventDefault(); choose(active >= 0 ? active : 0); }
  else if (e.key === 'Escape') closeSearch();
});
sres.addEventListener('pointerdown', e => e.preventDefault());
sres.addEventListener('click', e => {
  if (e.target.closest('[data-tippaste]')) { pasteIntoSearch(); return; }
  if (e.target.closest('[data-tipsoff]')) { try { localStorage.setItem(TIPS_OFF, '1'); } catch {} closeSearch(); return; }
  const b = e.target.closest('.sopt'); if (b) choose(+b.dataset.i);
});
qClear.addEventListener('click', () => { qEl.value = ''; closeSearch(); qClear.hidden = true; qEl.focus(); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#search')) closeSearch(); });
// Keep map gestures from firing under the overlay controls.
for (const el of document.querySelectorAll('.ovl')) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }

/* ---------- export / import ---------- */
function exportPins() {
  const data = { app: 'chiang-mai-trip-map', version: 3, trip, exportedAt: new Date().toISOString(), places };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chiang-mai-pins-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Exported ${places.length} ${places.length === 1 ? 'place' : 'places'}`);
}
$('#importFile').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = (Array.isArray(data) ? data : data.places || []).map(cleanPlace).filter(Boolean);
    if (data && data.trip) saveTrip(data.trip);
    if (!list.length) { toast('No pins found in that file.'); return; }
    let added = 0, updated = 0;
    const now = Date.now();
    for (const p of list) { p.updatedAt = now; sync.forgetDeleted(p.id); const i = places.findIndex(x => x.id === p.id); if (i >= 0) { places[i] = p; updated++; } else { places.push(p); added++; } }
    persist(); view = { kind: 'list' }; draft = null; renderMap(); renderPanel(); fitAll();
    toast(`Imported: ${added} new, ${updated} updated`);
  } catch { toast('That file isn’t a pins export. Choose a .json file from Export.'); }
});

/* ---------- other events ---------- */
function startAdding() {
  draft = null; view = { kind: 'list' }; renderMap(); renderPanel();
  setMode('adding'); setSheet('peek');
}
$('#addBtn').addEventListener('click', () => { if (mode === 'adding') { setMode('browse'); return; } openAddMenu(); });
$('#bannerCancel').addEventListener('click', () => setMode('browse'));
const openSync = () => { if (guardEdit(openSync)) return; draft = null; setMode('browse'); view = { kind: 'sync' }; renderMap(); renderPanel(); setSheet('half'); };
$('#pfoot').addEventListener('click', openSync);
// Money (js/money.js): one list over the private spending log (js/expenses.js) and the shared bills (js/bills.js).
const spendCtx = () => ({ toast, copyText, rerender: renderPanel });
const billsCtx = () => ({ view, toast, rerender: renderPanel });
const moneyCtx = () => ({ view, toast, toastAction, rerender: renderPanel, celebrate, flip: armFlip, leave: fx.leave });
function openMoney() { if (guardEdit(openMoney)) return; draft = null; setMode('browse'); view = { kind: 'money', edit: null }; navMap(); renderPanel(); setSheet('full'); setTimeout(() => bills.syncNow(), SLIDE_MS + 60); }
document.querySelector('.panel').addEventListener('submit', e => {
  if (e.target.matches('[data-mform]')) { e.preventDefault(); if (view.kind === 'money') money.onSubmit(e.target, moneyCtx()); }
  if (e.target.matches('[data-tform]')) { e.preventDefault(); tt.onSubmit(e.target, ttCtx()); return; }
  if (e.target.matches('[data-bsetup]')) { e.preventDefault(); if (view.kind === 'money') { bills.onSubmit(e.target, billsCtx()); view.setup = false; renderPanel(); } }
  if (e.target.matches('[data-eform]')) { e.preventDefault(); if (view.kind === 'essentials') ess.onSubmit(e.target, essCtx()); }
});
$('#zfit').addEventListener('click', fitAll);
$('#locBtn').addEventListener('click', startLocate);
$('#layersBtn').addEventListener('click', openLayersMenu);
$('#menuBtn').addEventListener('click', openMainMenu);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && mode !== 'browse') setMode('browse'); });

addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('.askwrap')) $('#panel > .qsheet-wrap [data-mcancel], #panel > .qsheet-wrap [data-tcancel]')?.click(); });
document.querySelector('.panel').addEventListener('click', e => {
  if (e.target.matches?.('.qsheet-wrap')) { e.target.querySelector('[data-mcancel], [data-tcancel]')?.click(); return; }
  const t = e.target;
  if (view.kind === 'list' && listMode === 'days' && tt.onClick(t, ttCtx())) return;
  if (view.kind === 'sync' && spend.onClick(t, spendCtx())) return;
  if (view.kind === 'money' && (money.onClick(t, moneyCtx()) || bills.onClick(t, billsCtx()))) return;
  if (onFinClick(t)) return;
  if (t.closest('[data-book]')) { passbook.open(); return; }
  const lts = t.closest('[data-lite-set]');
  if (lts) { try { if (lts.dataset.liteSet === 'auto') localStorage.removeItem('cm-trip-map-lite'); else localStorage.setItem('cm-trip-map-lite', lts.dataset.liteSet); } catch {} toast('Reloading…'); setTimeout(() => location.reload(), 250); return; }
  const ths = t.closest('[data-theme-set]');
  if (ths) { setTheme(ths.dataset.themeSet, ths); return; }
  if (usage.onClick(t, { toast, toastAction, rerender: renderPanel })) return;
  const trp = t.closest('[data-trip]');
  if (trp) {
    const act = trp.dataset.trip;
    if (act === 'essentials') openEssentials();
    else if (act === 'sync') { openSync(); setSheet('full'); }
    else if (act === 'export') exportPins();
    else if (act === 'import') $('#importFile').click();
    return;
  }
  const f = t.closest('[data-f]');
  if (f) {
    const c = f.dataset.f;
    if (filters.has(c) && filters.size === CAT_KEYS.length) filters = new Set([c]);   // first click isolates
    else if (filters.has(c)) { filters.delete(c); if (!filters.size) filters = new Set(CAT_KEYS); }
    else filters.add(c);
    renderMap(); renderPanel(); return;
  }
  const lm = t.closest('[data-listmode]');
  if (lm) { applyListMode(lm.dataset.listmode); navMap(); renderPanel(); $('#pbody').scrollTop = 0; return; }
  if (view.kind === 'essentials' && ess.onClick(t, essCtx())) return;
  const drv = t.closest('[data-edriver]'); if (drv) { ess.showDriver(+drv.dataset.edriver || 0); return; }
  if (t.closest('[data-openess]')) { openEssentials(); return; }
  const sst = t.closest('[data-setstay]');
  if (sst) { const p = places.find(x => x.id === sst.dataset.setstay); if (p) { ess.linkPin(p); renderPanel(); toast(`${shortName(p.name)} is where you stay`); } return; }
  const ust = t.closest('[data-unstay]');
  if (ust) { ess.unlinkPin(ust.dataset.unstay); renderPanel(); toast('No longer marked as your stay'); return; }
  if (t.closest('[data-sortstart]')) { startSort(); return; }
  const sd0 = t.closest('[data-sortday]');
  if (sd0 && view.kind === 'sort') { view.day = sd0.dataset.sortday ? +sd0.dataset.sortday : null; renderPanel(); return; }
  const stp = t.closest('[data-sorttype]');
  if (stp && view.kind === 'sort') {
    const p = sortCur(), c = stp.dataset.sorttype, d = view.day;
    if (p) { updatePlace(p.id, { cat: c, sorted: true, ...(d ? { day: d, order: nextOrder(d, p.id) } : {}) }); toast(`${shortName(p.name)} → ${CATS[c].short || CATS[c].label}${d ? ` · Day ${d}` : ''}`); }
    sortAdvance(true); return;
  }
  if (t.closest('[data-sortskip]') && view.kind === 'sort') { sortAdvance(false); return; }
  if (t.closest('[data-filtertoggle]')) { filtersOpen = !filtersOpen; renderPanel(); return; }
  if (t.closest('[data-fclear]')) { filters = new Set(CAT_KEYS); tagFilter.clear(); hideVisited = false; favOnly = false; renderMap(); renderPanel(); return; }
  if (t.closest('[data-addfirst]')) { openAddMenu(); return; }
  if (t.closest('[data-addday]')) { addDay(); return; }
  const rc = t.closest('[data-recap]');
  if (rc) { recapDay = +rc.dataset.recap; applyListMode('today'); dayFocus = recapDay; view = { kind: 'list' }; navMap(); renderPanel(); $('#pbody').scrollTop = 0; return; }
  if (t.closest('[data-recapback]')) { const from = recapDay; recapDay = null; const ti = todayInfo(); if (ti.state === 'on' && ti.day === from) { dayFocus = from; } else { applyListMode('days'); dayFocus = from; } navMap(); renderPanel(); return; }
  const rsp = t.closest('[data-recapspend]');
  if (rsp) { const iso = isoOfDay(+rsp.dataset.recapspend); draft = null; setMode('browse'); view = { kind: 'money', edit: null, adding: true, date: iso }; navMap(); renderPanel(); setSheet('full'); return; }
  const dadd = t.closest('[data-dayadd]'); if (dadd) { openDayPick(+dadd.dataset.dayadd); return; }
  const dt = t.closest('[data-daytitle]'); if (dt) { editDayTitle(dt); return; }
  const phm = t.closest('[data-phmenu]');
  if (phm && view.kind === 'detail') { const id = phm.dataset.phmenu; openPhotoMenu(phm, $(`[data-phadd="${CSS.escape(id)}"]`), b => photoToPlace(id, b)); return; }
  const phv = t.closest('[data-phview]'); if (phv) { const p = places.find(x => x.id === phv.dataset.phview); if (p) showPhoto(p); return; }
  const dd = t.closest('[data-delday]');
  if (dd) { const d = +dd.dataset.delday, box = $('#dayact-' + d); box.innerHTML = `<span class="fine">Remove Day ${d}? Its places go back to “Not planned”.</span><button type="button" class="btn danger" data-deldayyes="${d}">Remove</button><button type="button" class="btn ghost" data-deldayno>Keep</button>`; return; }
  const ddy = t.closest('[data-deldayyes]'); if (ddy) { const d = +ddy.dataset.deldayyes; withUndo(() => removeDay(d), `Day ${d} removed. Its places are back in “Not planned”.`); return; }
  if (t.closest('[data-deldayno]')) { renderPanel(); return; }
  if (t.closest('[data-back-days]')) { if (view.kind === 'daypick') leaveDayPick(view.day); else { view = { kind: 'list' }; if (listMode !== 'today') listMode = 'days'; renderMap(); renderPanel(); } return; }
  if (t.closest('[data-dpsave]')) { saveDayPick(); return; }
  if (t.closest('[data-hidevisited]')) { hideVisited = !hideVisited; renderMap(); renderPanel(); return; }
  if (t.closest('[data-favonly]')) { favOnly = !favOnly; renderMap(); renderPanel(); return; }
  if (t.closest('[data-locate]')) { startLocate(); return; }
  const sd = t.closest('[data-seeday]');
  if (sd) { applyListMode('days'); dayFocus = +sd.dataset.seeday; navMap(); renderPanel(); return; }
  const df = t.closest('[data-dayfocus]');
  if (df) {
    focusDay(df.dataset.dayfocus ? +df.dataset.dayfocus : null, 'fit' in df.dataset);   // only "Show route" frames the day; day chips leave the map where it is
    return;
  }
  const mv = t.closest('[data-move]');
  if (mv) { moveStop(mv.dataset.move, +mv.dataset.dir); return; }
  const vb = t.closest('[data-visit]');
  if (vb) {
    const p = places.find(x => x.id === vb.dataset.visit); if (!p) return;
    if (vb.hasAttribute('data-undo')) {
      if (handingOff) return;
      handingOff = true;
      fx.leave(vb.closest('.nextcard'), fx.LIFT, 200).then(() => {
        handingOff = false;
        withUndo(() => { updatePlace(p.id, { visited: true }); armFlip([p.id]); renderMap(); renderPanel(); }, `“${shortName(p.name)}” done ✓`);
      });
    }
    else { updatePlace(p.id, { visited: !p.visited }); toast(p.visited ? 'Unmarked' : 'Marked as visited ✓'); renderMap(); renderPanel(); }
    return;
  }
  const lt = t.closest('[data-later]');
  if (lt) { const p = places.find(x => x.id === lt.dataset.later); if (p) withUndo(() => { stopLater(p); renderMap(); renderPanel(); }, `“${shortName(p.name)}” moved to the end of today`); return; }
  const tm = t.closest('[data-tomorrow]');
  if (tm) { const p = places.find(x => x.id === tm.dataset.tomorrow); if (p) withUndo(() => { const d = stopTomorrow(p); renderMap(); renderPanel(); return d; }, d => `“${shortName(p.name)}” moved to Day ${d}`); return; }
  const sw = t.closest('[data-swapday]');
  if (sw) { const a = +sw.dataset.swapday, b = +sw.dataset.with; withUndo(() => { swapDays(a, b); renderMap(); renderPanel(); }, `Day ${a} and Day ${b} swapped`); return; }
  const ia = t.closest('[data-impall]');
  if (ia && view.kind === 'import') { const on = ia.dataset.impall === '1'; view.rows.forEach(r => { r.pick = on; }); renderPanel(); return; }
  if (t.closest('[data-impgo]') && view.kind === 'import') { doImport(); return; }
  const mb = t.closest('[data-more]'); if (mb) { openMenu(mb); return; }
  if (t.closest('[data-offline]')) { saveOffline(); return; }
  if (t.closest('[data-viewlink]')) { copyViewLink(); return; }
  if (t.closest('[data-newcode]')) { sync.setCode(sync.newCode()); autoOffline(); renderPanel(); toast('Trip code created. Now add your phone.'); return; }
  if (t.closest('[data-pastecode]')) { pasteAndJoin(); return; }
  if (t.closest('[data-joinhintoff]')) { try { localStorage.setItem(JOIN_HINT_KEY, '1'); } catch {} renderPanel(); return; }
  if (t.closest('[data-joincode]')) {
    const raw = $('#f-code').value, lm2 = raw.match(/#join=([A-Za-z0-9-]+)/), v = lm2 ? lm2[1] : raw;
    if (!sync.setCode(v)) { toast('That code looks too short. It has 20 letters and numbers.'); $('#f-code').focus(); return; }
    autoOffline(); renderPanel(); toast('Joined. Merging pins…'); return;
  }
  const cp = t.closest('[data-copy]');
  if (cp) { const k = cp.dataset.copy; k === 'link' ? copyText(deviceLink(), 'Link for your device') : k === 'invite' ? copyText(joinLink(), 'Invite link') : copyText(sync.fmtCode(sync.getCode()), 'Code'); return; }
  if (t.closest('[data-syncnow]')) { sync.syncNow(); return; }
  if (t.closest('[data-unlink]')) {
    const row = t.closest('.row');
    row.innerHTML = `<span style="font-weight:700;align-self:center">Stop syncing on this device? Your pins stay here.</span><button type="button" class="btn danger" data-unlinkyes>Stop syncing</button><button type="button" class="btn ghost" data-unlinkno>Keep</button>`;
    return;
  }
  if (t.closest('[data-unlinkno]')) { renderPanel(); return; }
  if (t.closest('[data-unlinkyes]')) { sync.clearCode(); renderPanel(); toast('Sync stopped on this device'); return; }
  const tf = t.closest('[data-tf]');
  if (tf) { const k = tf.dataset.tf.toLowerCase(); tagFilter.has(k) ? tagFilter.delete(k) : tagFilter.add(k); renderMap(); renderPanel(); return; }
  const un = t.closest('[data-untag]');
  if (un && draft) { draft.tags.splice(+un.dataset.untag, 1); renderTagEditor(true); return; }
  const at = t.closest('[data-addtag]');
  if (at && draft) { addTag(at.dataset.addtag); renderTagEditor(); return; }
  const ed = t.closest('[data-edit]');
  if (ed) { const p = places.find(x => x.id === ed.dataset.edit); if (p) { openEditor({ ...p }); if (isRough(p)) flyVis([p.lat, p.lng], ROUGH_ZOOM, { duration: .6 }); } return; }
  const o = t.closest('[data-open]');
  if (o) { openDetail(o.dataset.open, true); return; }
  if (view.from === 'book' && t.closest('#phead [data-back]')) { passbook.back(); return; }
  if (t.closest('[data-back]')) { if (!t.closest('.form') && guardEdit(closeEditor)) return; editSnap = null; closeEditor(); return; }
  if (t.closest('[data-loc]')) { applyLoc(); return; }
  if (t.closest('[data-adopt]') && view.kind === 'preview') {
    const i = view.item;
    const saved = savePlace({ id: newId(), name: i.name, cat: i.cat, note: i.blurb || '', fav: false, exact: i.source === 'osm' || !!i.exact, lat: i.lat, lng: i.lng, ideaId: i.ideaId || null, tags: [], icon: i.icon || null, sorted: i.source === 'transit' });
    bounceId = saved.id; toast('Added to your map. Tap Edit pin to tag it.');
    openDetail(saved.id, false);
    return;
  }
  if (t.closest('[data-del]')) {
    $('#delRow').innerHTML = `<span style="font-weight:700;align-self:center">Delete “${esc(draft.name)}”?</span><button type="button" class="btn danger" data-delyes>Yes, delete</button><button type="button" class="btn ghost" data-delno>Keep</button>`;
    return;
  }
  if (t.closest('[data-delno]')) { renderPanel(); return; }
  if (t.closest('[data-delyes]')) { const id = draft.id; draft = null; view = { kind: 'list' }; setMode('browse'); deleteWithUndo(id); setSheet('half'); }
});

document.querySelector('.panel').addEventListener('input', e => { if (view.kind === 'money') money.onInput(e.target); });
document.querySelector('.panel').addEventListener('change', e => {
  if (view.kind === 'money') { money.onChange(e.target, moneyCtx()); return; }
  const kp = e.target.closest?.('[data-keep]');
  if (kp) { updatePlace(kp.dataset.keep, { keep: kp.checked }); toast(kp.checked ? 'Always on the map' : 'Only on its own days'); renderMap(); return; }
  const pha = e.target.closest?.('[data-phadd]');
  if (pha && pha.files[0]) { photoToPlace(pha.dataset.phadd, pha.files[0]); return; }
  if (e.target.id === 'trip-start') { saveTrip({ start: e.target.value }); if (listMode === 'today') applyListMode('today'); renderMap(); renderPanel(); return; }
  const dpt = e.target.closest?.('[data-dptime]');
  if (dpt && view.kind === 'daypick') { view.times[dpt.dataset.dptime] = /^\d\d:\d\d$/.test(dpt.value) ? dpt.value : ''; return; }
  const dpk = e.target.closest?.('[data-dp]');
  if (dpk && view.kind === 'daypick') { const pb = $('#pbody'), top = pb.scrollTop; dpk.checked ? view.picks.add(dpk.dataset.dp) : view.picks.delete(dpk.dataset.dp); renderPanel(); pb.scrollTop = top; return; }
  const sd = e.target.closest?.('[data-setday]');
  if (sd) { const p0 = places.find(x => x.id === sd.dataset.setday); setDayFromMenu(sd.dataset.setday, sd.value); if (view.kind === 'detail' && !places.some(x => x.id === view.id) && p0) view.id = p0.copyOf; renderMap(); renderPanel(); return; }
  if (view.kind !== 'import') return;
  const t = e.target;
  const pb = $('#pbody'), top = pb.scrollTop;
  if (t.dataset.imp != null) view.rows[+t.dataset.imp].pick = t.checked;
  else if (t.dataset.impcat != null) view.rows[+t.dataset.impcat].cat = t.value;
  else return;
  renderPanel(); renderMap(); pb.scrollTop = top;
});
// Another tab changed the pins → refresh.
window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { load(); if (view.kind !== 'edit') { renderMap(); renderPanel(); } } });

/* ---------- boot ---------- */
(async () => {
  if (viewOnly) {
    $('#syncTxt').textContent = 'View-only shared map';
    document.querySelector('.brand p').textContent = 'a shared trip map · view only';
    if (await loadViewOnly() && places.length) fitAll();
    setInterval(() => { if (document.visibilityState === 'visible') loadViewOnly(); }, 60000);
    return;
  }
  load(); loadTrip(); spend.load(); ess.load(); bills.load(); tt.load(); photos.load(); passport.load(); spend.setShares(bills.myShares);
  // Pins gained time/end (29 Nov 2026). A device that ran an older version kept copies without them, which look
  // up to date. Forgetting what the server has makes the next sync take the server's copy on equal timestamps
  // (syncRows treats a row it hasn't seen as the server's); local edits that are newer still go up.
  // 3 = photoAt (29 Nov 2026). 4 = copyOf, a place on more than one day. 5 = dnote, a note per day (both 29 Nov 2026). 8 = gid, Google's place ID (13 Dec 2026).
  try { if (+(localStorage.getItem('cm-trip-map-schema') || 0) < 8) { localStorage.removeItem('cm-trip-map-known'); localStorage.setItem('cm-trip-map-schema', '8'); } } catch {}
  await seedOnFirstVisit();
  { const ti = todayInfo(); if ((ti.state === 'on' && stopsOf(ti.day).length) || finWaiting()) applyListMode('today'); }
  renderMap(); renderPanel();
  if (finWaiting() && isMobile()) setSheet('half');   // the trip is over: show the way to finish or stamp it
  if (places.length) fitAll();
  // A link for your own devices carries both codes: #join=TRIP&spend=SPENDING. Each module reads its own part.
  const both = location.hash.match(/^#join=([A-Za-z0-9-]+)&spend=([A-Za-z0-9-]+)$/);
  if (both) history.replaceState(null, '', location.pathname + location.search + '#join=' + both[1]);
  sync.startSync({
    getPlaces: () => [...places, ...tt.rows(), ...passport.rows(), ...(trip.updatedAt ? [{ ...trip, id: META_ID, name: 'trip settings' }] : [])],
    applyRemote,
    onStatus: renderStatus,
    onJoined: () => { view = { kind: 'sync' }; draft = null; renderPanel(); toast(both ? 'This device now has your trip and your spending' : 'This device is now synced with your trip'); autoOffline(); },
  });
  if (both) history.replaceState(null, '', location.pathname + location.search + '#spend=' + both[2]);
  renderStatus(sync.getStatus());
  autoOffline();
  sync.onSyncTick(syncPhotos); syncPhotos();
  ess.startSync({ onChange: () => { if ((view.kind === 'essentials' && !view.edit) || (view.kind === 'list' && listMode === 'days' && !view.tt)) renderPanel(); } });
  // Shared bills: a remote change refreshes whichever money panel is open.
  bills.startSync({ onChange: local => {
    if (view.kind === 'money' && !local) money.keepForm(renderPanel);
    if (view.kind === 'passport' && !local) renderPanel();
  } });
  // Private spending sync: its own secret code, never the trip code.
  spend.startSync({
    onChange: () => { if (view.kind === 'money') money.keepForm(renderPanel); },
    onJoined: () => { if (both) return; draft = null; view = { kind: 'money', edit: null }; renderPanel(); setSheet('full'); toast('This device now shows your private spending'); },
    onPrefill: () => { draft = null; view = { kind: 'money', edit: null }; renderPanel(); setSheet('full'); toast('Added to your private spending'); },
  });
})();
