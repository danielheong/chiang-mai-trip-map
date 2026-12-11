// Private usage log, for planning the next version of the app (and a trip simulation based on real use).
// Off unless turned on, per device (Trip → Usage log). It records what was tapped and which screen
// was open, with the time — never amounts, names, notes, typed text or locations. It stays on this
// device: nothing is synced or sent anywhere; Export hands a file to the user.
// Events are [time ms, kind, what]: open | show | hide | screen | tap | submit | focus | sheet | map | net | error.
const KEY = 'cm-trip-map-usage';
const MAX = 5000;                       // oldest events drop off first (~200 KB at most)
const SAFE = /^(?:[a-z][a-z-]{0,23}|\d{1,2})$/i;   // only plain words and day numbers (tab=money, recap=3), never ids

let on = false, since = 0, events = [], disabled = false, flushT = 0, lastScreen = '', lastSheet = '', lastMap = 0;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
function store() {
  clearTimeout(flushT); flushT = 0;
  const data = JSON.stringify({ v: 1, on, since, events });
  try { localStorage.setItem(KEY, data); }
  catch { events = events.slice(events.length >> 1); try { localStorage.setItem(KEY, JSON.stringify({ v: 1, on, since, events })); } catch {} }
}
const later = () => { if (!flushT) flushT = setTimeout(store, 4000); };

export function log(kind, what = '') {
  if (!on || disabled) return;
  events.push([Date.now(), kind, String(what).slice(0, 80)]);
  if (events.length > MAX) events.splice(0, events.length - MAX);
  later();
}
export const isOn = () => on && !disabled;
export const count = () => events.length;

// What a tap was on, without any of the content: the first data-* name of the control (plus its value
// only when it is a short word), else its id, else its form field name.
function describe(el) {
  if (el.closest('.toastbtn')) return 'toast:' + el.textContent.trim().toLowerCase().slice(0, 12);
  for (const a of el.attributes) {
    if (!a.name.startsWith('data-')) continue;
    const n = a.name.slice(5);
    return SAFE.test(a.value) ? `${n}=${a.value}` : n;
  }
  if (el.id) return '#' + el.id;
  if (el.name) return el.name + (SAFE.test(el.value) && /^(radio|checkbox)$/.test(el.type) ? '=' + el.value : '');
  return el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '');
}
const CONTROL = 'button,a,input,select,textarea,summary,[role="button"],[role="tab"],[role="radio"],[data-open],[data-more]';
function onTap(e) {
  const t = e.target;
  if (!(t instanceof Element)) return;
  if (t.matches('.qsheet-wrap')) { log('tap', 'sheet-backdrop'); return; }
  if (t.closest('.leaflet-marker-icon')) { log('tap', 'map-pin'); return; }
  const el = t.closest(CONTROL);
  if (!el || el.tagName === 'LABEL') return;
  if (el.matches('input[type=text],input[type=search],input:not([type]),textarea,input[inputmode]')) return;   // focus covers these
  log('tap', describe(el));
}

export function setup({ viewOnly }) {
  disabled = !!viewOnly;
  const saved = read();
  if (saved) { on = !!saved.on; since = saved.since || 0; events = Array.isArray(saved.events) ? saved.events : []; }
  document.addEventListener('click', onTap, true);
  document.addEventListener('submit', e => log('submit', describe(e.target)), true);
  document.addEventListener('focusin', e => { const t = e.target; if (t.matches?.('input,textarea,select') && !/^(radio|checkbox)$/.test(t.type)) log('focus', t.id || t.name || t.type); });
  document.addEventListener('visibilitychange', () => { log(document.hidden ? 'hide' : 'show'); if (document.hidden && on) store(); });
  addEventListener('pagehide', () => { if (on) store(); });
  addEventListener('online', () => log('net', 'online'));
  addEventListener('offline', () => log('net', 'offline'));
  addEventListener('error', e => log('error', e.message || 'error'));
  addEventListener('unhandledrejection', e => log('error', String(e.reason?.message || e.reason || 'rejection')));
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  log('open', standalone ? 'home-screen' : 'browser');
}

// Called by the app when the screen or the sheet height changes, and when the map is dragged.
export function screen(key) { if (key !== lastScreen) { lastScreen = key; log('screen', key); } }
export function sheet(state) { if (state !== lastSheet) { lastSheet = state; log('sheet', state); } }
export function mapMoved() { const n = Date.now(); if (n - lastMap > 5000) { lastMap = n; log('map', 'drag'); } }

/* ---------- Trip tab block ---------- */
const day = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export function html() {
  if (disabled) return '';
  const body = on
    ? `<p class="fine" style="margin:0">On for this phone since ${day(since)} · ${events.length} ${events.length === 1 ? 'event' : 'events'}. Records which screens and buttons you use, with the time. No amounts, names, notes or locations, and nothing leaves this phone until you export it.</p>
       <div class="row"><button type="button" class="btn" data-usage="export">Export the log</button><button type="button" class="btn ghost" data-usage="off">Turn off</button><button type="button" class="btn ghost" data-usage="clear">Clear</button></div>`
    : `<p class="fine" style="margin:0">Off. When on, it records which screens and buttons you use on this phone (no amounts, names, notes or locations), to help plan the next version. It stays on this phone until you export it.</p>
       <div class="row"><button type="button" class="btn" data-usage="on">Turn on for this phone</button>${events.length ? `<button type="button" class="btn ghost" data-usage="export">Export the log</button>` : ''}</div>`;
  return `<h3 class="ehead">Usage log</h3><div class="usage">${body}</div>`;
}

export function onClick(t, ctx) {
  const b = t.closest('[data-usage]');
  if (!b) return false;
  const act = b.dataset.usage;
  if (act === 'on') { on = true; if (!since) since = Date.now(); log('usage', 'on'); store(); ctx.rerender(); ctx.toast('Usage log is on for this phone'); }
  else if (act === 'off') { log('usage', 'off'); on = false; store(); ctx.rerender(); ctx.toast('Usage log is off. What was recorded stays until you clear it.'); }
  else if (act === 'clear') {
    const old = { events, since };
    events = []; since = on ? Date.now() : 0; store(); ctx.rerender();
    ctx.toastAction('Usage log cleared', 'Undo', () => { events = old.events; since = old.since; store(); ctx.rerender(); });
  }
  else if (act === 'export') exportLog(ctx);
  return true;
}

async function exportLog(ctx) {
  store();
  const ver = (import.meta.url.match(/[?&]v=(\d+)/) || [])[1] || '';
  const data = {
    app: 'chiang-mai-trip-map', kind: 'usage-log', version: ver, exportedAt: new Date().toISOString(),
    timeZoneOffsetMin: -new Date().getTimezoneOffset(), screen: [window.screen.width, window.screen.height],
    standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
    userAgent: navigator.userAgent, since: since ? new Date(since).toISOString() : null,
    fields: ['time ms', 'kind', 'what'], events,
  };
  const name = `usage-log-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  // On a phone the share sheet is the easy way out (AirDrop, Files, Mail); elsewhere a download.
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  ctx.toast(`Exported ${events.length} events`);
}
