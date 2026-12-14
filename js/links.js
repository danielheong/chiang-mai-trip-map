// Pasted Google Maps links, coordinates and share text → a location (short links go through the Supabase "unfurl" helper).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612142104';

/* ---------- Google's own ID for a place (13 Dec 2026) ----------
   Links shared from the Maps app often carry no coordinates, only the name and an ID ("ftid", two hex numbers).
   - The ID is Google's place ID in another spelling, so links can open the real place: see placeIdIn.
   - Its first half is a cell of Google's world grid (S2), so it says roughly where the place is. Only roughly:
     120 m to 5.3 km off on places with a known spot. Never treat it as the place's location. */
const FTID = /(0x[0-9a-f]{1,16})(?::|%3a)(0x[0-9a-f]{1,16})/i;
export const PLACE_ID = /^ChIJ[\w-]{23}$/;
function placeIdIn(s) {
  const m = String(s).match(FTID); if (!m || !BigInt(m[1])) return '';
  const b = new DataView(new ArrayBuffer(20));
  b.setUint8(0, 10); b.setUint8(1, 18); b.setUint8(2, 9); b.setBigUint64(3, BigInt(m[1]), true); b.setUint8(11, 17); b.setBigUint64(12, BigInt(m[2]), true);
  return btoa(String.fromCharCode(...new Uint8Array(b.buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function cellCentre(hex) {
  const id = BigInt(hex), face = Number(id >> 61n); if (face > 5 || !(id & 1n)) return null;
  const IJ = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]], TURN = [1, 0, 0, 3];
  let o = face & 1, i = 0, j = 0;
  for (let k = 0; k < 30; k++) { const p = Number((id >> BigInt(59 - 2 * k)) & 3n), q = IJ[o][p]; i = i * 2 + (q >> 1); j = j * 2 + (q & 1); o ^= TURN[p]; }
  const uv = n => { const s = (n + .5) / 2 ** 30; return s >= .5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) ** 2) / 3; }, u = uv(i), v = uv(j);
  const [x, y, z] = [[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]][face], deg = 180 / Math.PI;
  return { lat: Math.atan2(z, Math.hypot(x, y)) * deg, lng: Math.atan2(y, x) * deg };
}
// A link with an ID but no coordinates → the right area, to be put in place by hand.
function roughLoc(url) {
  const gid = placeIdIn(url), at = gid && cellCentre(String(url).match(FTID)[1]);
  return at ? { ...at, name: '', exact: false, rough: true, gid } : null;
}
export function parseLoc(raw) { const l = coordsIn(raw); return l && { ...l, gid: placeIdIn(raw) }; }
function placeName(s) {   // …/maps/place/<name>/…
  const m = s.match(/\/place\/([^/@?]+)/); if (!m) return '';
  const n = m[1].replace(/\+/g, ' '); try { return decodeURIComponent(n); } catch { return n; }
}
function coordsIn(raw) {
  const s = String(raw || '').trim(); if (!s) return null;
  const name = placeName(s);
  const ok = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180;
  let m;
  if ((m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/))) { const a = +m[1], b = +m[2]; if (ok(a, b)) return { lat: a, lng: b, name, exact: true }; }
  if ((m = s.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i))) { const a = +m[1], b = +m[2]; if (ok(a, b)) return { lat: a, lng: b, name, exact: true }; }
  if ((m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/))) { const a = +m[1], b = +m[2]; if (ok(a, b)) return { lat: a, lng: b, name, exact: false }; }
  const dms = /(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.]+)\s*["″]?\s*([NS])[\s,]+(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.]+)\s*["″]?\s*([EW])/i.exec(s);
  if (dms) { const a = (+dms[1] + dms[2] / 60 + dms[3] / 3600) * (/s/i.test(dms[4]) ? -1 : 1), b = (+dms[5] + dms[6] / 60 + dms[7] / 3600) * (/w/i.test(dms[8]) ? -1 : 1); if (ok(a, b)) return { lat: a, lng: b, name, exact: true }; }
  if ((m = s.match(/^\(?\s*(-?\d{1,2}\.\d{3,})\s*[, ]\s*(-?\d{1,3}\.\d{3,})\s*\)?$/))) { const a = +m[1], b = +m[2]; if (ok(a, b)) return { lat: a, lng: b, name, exact: true }; }
  return null;
}
export const isShortLink = s => /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(s);
// The app's links put the address after the name with no comma ("Early Owls 36 Soi 5"): keep the name.
const noAddress = s => s.replace(/\s+\d+(?:\/\d+)?,?\s+(?:ม\.|หมู่|ถ\.|ถนน|ซ\.|ซอย|ต\.|ตำบล|moo\b|soi\b|thanon\b|(?:[^\s\d]+\s+){1,3}(?:rd|road|st|street|alley|lane)\b).*$/i, '').trim() || s;
export const isListLink = s => /placelists\/list\/|!11m\d+!2s[A-Za-z0-9_-]{10,}/.test(s);
export const looksLikeLink = s => /https?:\/\//i.test(s) || /google\.[a-z.]+\/maps/i.test(s);
export const SHORT_HELP = 'Short share links can’t be opened yet (the link helper isn’t set up). In Google Maps, long-press the place (phone) or right-click it (computer) and copy the numbers like 18.7877, 98.9934, then paste those.';
// Phone "Share → Copy" gives text like "Home Chiang Mai Hotel\nhttps://maps.app.goo.gl/AbC". Split it.
export const urlIn = s => (String(s).match(/https?:\/\/[^\s<>"']+/) || [])[0] || '';
export const textBeforeUrl = s => urlIn(s) ? String(s).split(/https?:\/\//)[0].replace(/\s+/g, ' ').trim().slice(0, 80) : '';
// A place name carried in ?q= / ?query= when the link has no coordinates.
export function linkName(url) {
  try {
    const u = new URL(url);
    const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
    if (q && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(q)) return noAddress(q.split(',')[0].trim()).slice(0, 80);
  } catch {}
  return '';
}

// Short links (maps.app.goo.gl) are opened by the "unfurl" helper on Supabase,
// because a browser page can't follow Google's redirects itself.
export const linkHelperReady = !!(SUPABASE_URL && SUPABASE_KEY);
export const unfurlCache = new Map();
export async function unfurl(short) {
  if (unfurlCache.has(short)) return unfurlCache.get(short);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  try {
    const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/unfurl`, { method: 'POST', headers, body: JSON.stringify({ url: short }), signal: ctl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(body.error || body.message || `HTTP ${res.status}`); e.status = res.status; throw e;
    }
    unfurlCache.set(short, body);
    return body;
  } finally { clearTimeout(t); }
}
export function unfurlError(e) {
  if (e.status === 404) return 'The link helper isn’t installed on Supabase yet. See “Share links” in the README.';
  if (e.status === 401 || e.status === 403) return 'The link helper refused the request. In Supabase, turn off JWT verification for the “unfurl” function.';
  if (e.name === 'AbortError' || e instanceof TypeError) return navigator.onLine
    ? 'Couldn’t open that link. If the link helper isn’t set up on Supabase yet, see “Share links” in the README.'
    : 'You’re offline. Share links need a connection; pasted coordinates work offline.';
  return 'Couldn’t open that link: ' + e.message;
}
// Resolve any pasted text (coords, full link, short link, share text) to {loc, name}.
export async function resolvePasted(text) {
  const direct = parseLoc(text);
  const pre = textBeforeUrl(text);
  if (direct) return { loc: { ...direct, name: direct.name || pre }, name: direct.name || pre };
  const link = urlIn(text) || text.trim();
  const rough = (url, name) => { const r = roughLoc(url); return { loc: r && { ...r, name }, name }; };
  if (!isShortLink(link) && !isListLink(link)) return rough(link, pre || placeName(link) || linkName(link));
  const got = await unfurl(link);
  if (got.list) return { list: got.list };
  const full = got.url || '';
  const loc = parseLoc(full);
  const name = (loc && loc.name) || pre || placeName(full) || linkName(full);
  return loc ? { loc: { ...loc, name }, name } : rough(full, name);
}
