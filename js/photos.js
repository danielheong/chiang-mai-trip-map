// Place photos: one small picture per place, so you remember what it looks like (29 Nov 2026).
// - Shrunk on the device to a JPEG/WebP of at most MAX characters (a data URL), kept in localStorage.
// - Synced as their own rows in a separate namespace ('ph-' + trip code), NOT inside the pin rows: the pin sync
//   downloads every row every 30 s, and photos would make that ~30 times bigger. The pin only carries
//   `photoAt` (when its photo last changed); a device downloads the photo rows only when a pin's photoAt
//   differs from the photo it holds. So a new or changed photo costs one download, and nothing otherwise.
// - Not on view-only links (they only read the pin rows) and not in the pins Export file.
import { rpc, getCode, isConfigured } from './sync.js?v=202612092353';

const KEY = 'cm-trip-map-photos';           // { pinId: { at, d } }
const PENDING_KEY = 'cm-trip-map-photos-pending';   // { pinId: true }: changes the server hasn't got yet
const MAX = 18500;                          // the server takes up to 20000 bytes of data per row
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const ns = code => 'ph-' + code;

let store = {}, hooks = {}, busy = false, again = false;
const tried = {};          // pinId → photoAt we already looked for and the server didn't have (don't keep asking)
const urls = new Map();    // pinId → { at, url }: blob URLs, so lists don't carry 18 KB strings around
export function init(h) { hooks = h; }
export function load() { store = read(KEY, {}); if (!store || typeof store !== 'object') store = {}; }

// A blob URL for the place's photo (at = the pin's photoAt; 0 = it has none), or '' when this device doesn't have it yet.
export function url(id, at) {
  const s = store[id]; if (!s || !at) return '';
  const c = urls.get(id); if (c && c.at === s.at) return c.url;
  try {
    const [head, b64] = s.d.split(','), bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const u = URL.createObjectURL(new Blob([u8], { type: head.slice(5, head.indexOf(';')) }));
    if (c) URL.revokeObjectURL(c.url);
    urls.set(id, { at: s.at, url: u });
    return u;
  } catch { return ''; }
}

// Make a picture small enough to sync: the longest side shrinks and the quality drops until it fits.
let webp = null;
export async function shrink(blob) {
  let img;
  try { img = await createImageBitmap(blob); }
  catch {
    img = await new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(blob); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('not an image')); }; i.src = u; });
  }
  const w0 = img.width, h0 = img.height; if (!w0 || !h0) throw new Error('not an image');
  const c = document.createElement('canvas'), x = c.getContext('2d');
  if (webp == null) { c.width = c.height = 2; webp = c.toDataURL('image/webp').startsWith('data:image/webp'); }
  const type = webp ? 'image/webp' : 'image/jpeg';
  for (const side of [560, 480, 400, 340, 280, 220]) {
    const k = Math.min(1, side / Math.max(w0, h0));
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [.74, .62, .5, .4]) { const d = c.toDataURL(type, q); if (d.length <= MAX) return d; }
  }
  throw new Error('too big');
}

// Returns the new photoAt for the pin, or 0 when the phone's storage is full.
export function put(id, d) {
  const at = Date.now(), prev = store[id];
  store[id] = { at, d };
  if (!write(KEY, store)) { if (prev) store[id] = prev; else delete store[id]; return 0; }
  pending(id); push();
  return at;
}
export function remove(id) { if (!(id in store)) return; delete store[id]; write(KEY, store); pending(id); push(); }
function pending(id) { const p = read(PENDING_KEY, {}); p[id] = true; write(PENDING_KEY, p); }

async function push() {
  const code = getCode(), p = read(PENDING_KEY, {}), ids = Object.keys(p);
  if (!isConfigured() || !code || !ids.length) return;
  const rows = ids.map(id => (store[id] ? { id, data: { d: store[id].d }, deleted: false, updated_at: store[id].at } : { id, data: null, deleted: true, updated_at: Date.now() }));
  try {
    for (let i = 0; i < rows.length; i += 20) await rpc('trip_put', { p_trip: ns(code), p_rows: rows.slice(i, i + 20) });
    // Done, unless it changed again while uploading (then the next push sends the newer one).
    const now = read(PENDING_KEY, {});
    for (const r of rows) if (r.deleted ? !store[r.id] : store[r.id]?.at === r.updated_at) delete now[r.id];
    write(PENDING_KEY, now);
  } catch { /* offline: stays pending, goes up on a later tick */ }
}

// wanted: [{ id, at }] for every pin (at = its photoAt, 0 = no photo).
export async function syncNow(wanted) {
  const code = getCode();
  if (!isConfigured() || !code) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    await push();
    const pend = read(PENDING_KEY, {});
    let changed = false;
    // Removed on another device: drop our copy (never one we haven't uploaded yet).
    for (const w of wanted) if (!w.at && store[w.id] && !pend[w.id]) { delete store[w.id]; changed = true; }
    const need = wanted.filter(w => w.at && store[w.id]?.at !== w.at && tried[w.id] !== w.at && !pend[w.id]);
    if (need.length) {
      const rows = await rpc('trip_get', { p_trip: ns(code) });
      const byId = new Map((Array.isArray(rows) ? rows : []).map(r => [r.id, r]));
      for (const w of need) {
        const r = byId.get(w.id);
        if (r && !r.deleted && typeof r.data?.d === 'string' && /^data:image\/(jpeg|webp|png);base64,/.test(r.data.d) && r.updated_at >= (store[w.id]?.at || 0)) {
          store[w.id] = { at: r.updated_at, d: r.data.d }; changed = true;
          if (r.updated_at !== w.at) tried[w.id] = w.at;
        } else tried[w.id] = w.at;
      }
    }
    if (changed) { write(KEY, store); hooks.onChange?.(); }
  } catch { /* offline: try again next tick */ } finally { busy = false; if (again) { again = false; setTimeout(() => syncNow(hooks.wanted?.() || wanted), 300); } }
}
