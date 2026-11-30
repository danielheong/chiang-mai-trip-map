// Small helpers shared by the app's modules (no app state here).
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PRICE = ['', '฿', '฿฿', '฿฿฿', '฿฿฿฿'];
export const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Open/closed in Chiang Mai time (UTC+7), from the hours you entered.
export function openStatus(p) {
  const h = p.hours; if (!h) return null;
  const now = new Date(Date.now() + 7 * 3600e3), dow = now.getUTCDay(), mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const toM = t => t ? +t.slice(0, 2) * 60 + +t.slice(3) : null;
  const o = toM(h.open), c = toM(h.close);
  if (h.closed.includes(dow) && !(o != null && c != null && c < o && mins < c)) return { open: false, text: 'Closed today' };
  if (o == null || c == null) return h.closed.length ? { open: null, text: `Closed ${h.closed.map(d => DAYNAMES[d]).join(', ')}` } : null;
  const open = c > o ? mins >= o && mins < c : mins >= o || mins < c;
  if (open) { const left = (c - mins + 1440) % 1440; return { open: true, text: left <= 60 ? `Open · closes soon (${h.close})` : `Open now · until ${h.close}` }; }
  return { open: false, text: `Closed · opens ${h.open}` };
}
export const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const isMobile = () => window.matchMedia('(max-width:860px)').matches;
export function km(a, b) {
  const R = 6371, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const fmtDist = d => d < 1 ? `${Math.max(50, Math.round(d * 1000 / 50) * 50)} m` : `${d.toFixed(d < 10 ? 1 : 0)} km`;
export const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
