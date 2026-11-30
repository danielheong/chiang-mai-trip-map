// Keeping the map tidy: short pin names, bundling close pins, moving names out of each other's way.
import { esc } from './util.js?v=202612010119';
import { svgArt, artOf } from './art.js?v=202612010119';

let map, mapEl, getSelId = () => null;
export function setup(m, el, sel) { map = m; mapEl = el; getSelId = sel; }

// Shorter names on the map (the full name is in the place card).
export function shortName(n) {
  const full = String(n || ''), cut = full.replace(/[\s,–-]+chiang ?mai$/i, '').trim();
  let s = cut.split(/\s+/).length >= 2 ? cut : full;
  if (s.length > 22) s = s.slice(0, 21).replace(/\s+\S*$/, '') + '…';
  return s;
}
// Pins closer than ~38px on screen become one bundle with a count. The selected pin stays alone.
export function clusterPins(list) {
  if (map.getZoom() >= 17) return list.map(p => [p]);
  const selId = getSelId();
  const groups = [];
  const sorted = [...list].sort((a, b) => (b.fav - a.fav) || a.name.localeCompare(b.name));
  for (const p of sorted) {
    const pt = map.project([p.lat, p.lng]);
    if (p.id === selId) { groups.push({ pt, items: [p], solo: true }); continue; }
    const g = groups.find(g => !g.solo && g.pt.distanceTo(pt) < 38);
    if (g) g.items.push(p); else groups.push({ pt, items: [p] });
  }
  return groups.map(g => g.items);
}
export function clusterIcon(g) {
  const lead = g[0], more = g.length - 1;
  return L.divIcon({
    className: 'pinicon cluster', iconSize: [48, 48], iconAnchor: [24, 44],
    html: `<div class="pin">${svgArt(artOf(g[1]), 'art back')}${svgArt(artOf(lead), 'art')}<span class="count">${g.length}</span><span class="nm">${esc(shortName(lead.name))} <i>+${more}</i></span></div>`,
  });
}
// Keep every pin name, but move it to a side of its icon that has room:
// right first, then below, left, above. Selected > must-go > others get first pick.
// Only suggestion ("idea") names are hidden when there's no room. Area names fade under pins.
export const boxHit = (a, b, pad = 2) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
export const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
export const POS = ['r', 'b', 'l', 't'];
// Reads every size first and writes every class at the end, so the browser lays the map out once
// instead of once per name.
export function declutterLabels() {
  const items = [...mapEl.querySelectorAll('.pinicon, .ideaicon, .tricon.hub')].map(el => ({
    el, nm: el.querySelector('.nm'), iconEl: el.querySelector('.art:not(.back)') || el.querySelector('.ring') || el.querySelector('.tb'),
    pr: el.classList.contains('sel') ? 3 : el.classList.contains('fav') ? 2 : el.classList.contains('ideaicon') || el.classList.contains('tricon') ? 0 : 1,
  }));
  // write: back to the default spot
  for (const it of items) it.nm?.classList.remove('clash', 'pos-b', 'pos-l', 'pos-t');
  const areas = [...mapEl.querySelectorAll('.arealbl span')];
  // read: one layout for everything
  const box = mapEl.getBoundingClientRect();
  for (const it of items) { it.icon = it.iconEl?.getBoundingClientRect(); it.r0 = it.nm && it.icon ? it.nm.getBoundingClientRect() : null; }
  const areaRects = areas.map(sp => sp.getBoundingClientRect());
  // work it out
  const placed = [], cls = new Map();
  const order = [...items].sort((a, b) => (b.pr - a.pr) || ((a.icon?.top || 0) - (b.icon?.top || 0)));
  for (const it of order) {
    const r0 = it.r0;
    if (!r0 || !r0.width) continue;
    const w = r0.width, h = r0.height, ic = it.icon, cx = (ic.left + ic.right) / 2, cy = (ic.top + ic.bottom) / 2;
    const cand = {
      r: { left: ic.right - 2, right: ic.right - 2 + w, top: cy - h / 2, bottom: cy + h / 2 },
      b: { left: cx - w / 2, right: cx + w / 2, top: ic.bottom - 1, bottom: ic.bottom - 1 + h },
      l: { left: ic.left + 2 - w, right: ic.left + 2, top: cy - h / 2, bottom: cy + h / 2 },
      t: { left: cx - w / 2, right: cx + w / 2, top: ic.top - h + 1, bottom: ic.top + 1 },
    };
    const others = items.filter(o => o !== it && o.icon).map(o => o.icon);
    const cost = r => placed.reduce((s, q) => s + overlapArea(r, q), 0) + others.reduce((s, q) => s + overlapArea(r, q), 0)
      + (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom ? 1 : 0);
    let best = null, bestCost = Infinity;
    for (const k of it.pr === 0 ? ['r'] : POS) {
      const r = cand[k], c = (placed.some(q => boxHit(r, q)) || others.some(q => boxHit(r, q, 0))) ? cost(r) + 0.5 : cost(r);
      if (c === 0) { best = k; bestCost = 0; break; }
      if (c < bestCost) { best = k; bestCost = c; }
    }
    if (bestCost > 0 && it.pr === 0) { cls.set(it.nm, 'clash'); continue; }
    if (best !== 'r') cls.set(it.nm, 'pos-' + best);
    placed.push(cand[best]);
  }
  const blockers = [...placed, ...items.map(i => i.icon).filter(Boolean)];
  const areaClash = areaRects.map(r => blockers.some(b => boxHit(r, b, 4)));
  // write: all at once
  for (const [nm, c] of cls) nm.classList.add(c);
  areas.forEach((sp, k) => sp.classList.toggle('clash', areaClash[k]));
}
