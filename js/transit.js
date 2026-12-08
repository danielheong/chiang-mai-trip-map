// Getting around: the transport layer (off by default). Hubs (airport, train, bus terminals) show at any zoom,
// taxi stands from zoom 14, bus stops from zoom 15. Data: data/transit.json, a snapshot of OpenStreetMap.
import { $, esc } from './util.js?v=202612082209';
import { declutterLabels } from './maptidy.js?v=202612082209';

// Off by default. Hubs (airport, train, bus terminals) show at any zoom, taxi stands from
// zoom 14, and individual bus stops only as tiny dots from zoom 15, so the map stays calm.
// Data: data/transit.json, a snapshot of OpenStreetMap.
const L = window.L;
let showTransit = false, transit = null, map, mapEl, transitLayer, ctx;
// ctx: { canOpen(), open(item), picked(), onToggle(), ctx.toast(msg) }
export function setup(m, el, c) { map = m; mapEl = el; ctx = c; transitLayer = L.layerGroup().addTo(map); map.on('zoomend moveend', renderTransit); }
export const isOn = () => showTransit;
const TR_GLYPH = {
  plane: '<path d="M21 3 3 10.5l6.5 2.6L12 20l3-5 4.5 1.5z" fill="currentColor"/>',
  train: '<rect x="6" y="3.5" width="12" height="13" rx="3" fill="currentColor"/><path d="M8.5 20 10 17M15.5 20 14 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="8.2" y="6" width="7.6" height="4" rx="1" fill="#fff"/><circle cx="9.3" cy="13.3" r="1" fill="#fff"/><circle cx="14.7" cy="13.3" r="1" fill="#fff"/>',
  bus: '<rect x="4.5" y="4" width="15" height="13" rx="2.5" fill="currentColor"/><rect x="6.5" y="6.5" width="11" height="4.5" rx="1" fill="#fff"/><circle cx="8.2" cy="18" r="1.7" fill="currentColor"/><circle cx="15.8" cy="18" r="1.7" fill="currentColor"/><circle cx="7.8" cy="13.8" r=".9" fill="#fff"/><circle cx="16.2" cy="13.8" r=".9" fill="#fff"/>',
  songthaew: '<path d="M3.5 16V9.5L6.5 6H11v10z" fill="currentColor"/><rect x="11" y="5" width="9.5" height="11" rx="1.2" fill="currentColor"/><rect x="12.5" y="7.5" width="6.5" height="3.2" fill="#fff"/><circle cx="7.5" cy="17.5" r="1.8" fill="currentColor"/><circle cx="16.5" cy="17.5" r="1.8" fill="currentColor"/>',
  taxi: '<path d="M5 15.5 6.6 10a2 2 0 0 1 1.9-1.4h7a2 2 0 0 1 1.9 1.4L19 15.5V18H5z" fill="currentColor"/><rect x="10" y="5.5" width="4" height="2.4" rx=".6" fill="currentColor"/><circle cx="8" cy="18.3" r="1.6" fill="currentColor"/><circle cx="16" cy="18.3" r="1.6" fill="currentColor"/>',
};
export const trGlyph = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${TR_GLYPH[k] || TR_GLYPH.bus}</svg>`;
const KIND_LABEL = { plane: 'Airport', train: 'Train station', bus: 'Bus terminal', songthaew: 'Songthaew stand', taxi: 'Taxi stand', stop: 'Bus stop' };
function trOpen(kind, name, lat, lng, blurb) {
  if (!ctx.canOpen()) return;
  ctx.open({ name, cat: 'other', icon: kind === 'songthaew' ? 'songthaew' : null, lat, lng, exact: true, source: 'transit', trKind: kind, area: KIND_LABEL[kind], blurb });
}
export function renderTransit() {
  transitLayer.clearLayers();
  $('#trLegend').hidden = !showTransit || !transit;
  if (!showTransit || !transit) return;
  const z = map.getZoom();
  mapEl.classList.toggle('hide-tr-names', z < 13);
  $('#trLegend').classList.toggle('zoomhint', z < 15);
  // The one you tapped is highlighted and keeps its name showing.
  const picked = ctx.picked();
  const isSel = (lat, lng) => picked && picked.lat === lat && picked.lng === lng ? ' sel' : '';
  for (const h of transit.hubs) {
    L.marker([h.lat, h.lng], { title: h.name, zIndexOffset: 40, riseOnHover: true,
      icon: L.divIcon({ className: `tricon hub k-${h.kind}${isSel(h.lat, h.lng)}`, iconSize: [26, 26], iconAnchor: [13, 13], html: `<span class="tb">${trGlyph(h.kind)}</span><span class="nm">${esc(h.name)}</span>` }) })
      .on('click', () => trOpen(h.kind, h.name, h.lat, h.lng, h.blurb)).addTo(transitLayer);
  }
  if (z >= 14) for (const [lat, lng, name] of transit.taxis) {
    L.marker([lat, lng], { title: name, zIndexOffset: 20,
      icon: L.divIcon({ className: `tricon k-taxi small${isSel(lat, lng)}`, iconSize: [20, 20], iconAnchor: [10, 10], html: `<span class="tb">${trGlyph('taxi')}</span>${isSel(lat, lng) ? `<span class="nm">${esc(name)}</span>` : ''}` }) })
      .on('click', () => trOpen('taxi', name, lat, lng, 'Metered taxi stand. Grab and Bolt also work across the city.')).addTo(transitLayer);
  }
  if (z >= 15) {
    const b = map.getBounds().pad(0.15);
    for (const [lat, lng, name] of transit.stops) {
      if (!b.contains([lat, lng])) continue;
      const sel = isSel(lat, lng);
      L.marker([lat, lng], { title: name ? `Bus stop: ${name}` : 'Bus stop', zIndexOffset: sel ? 60 : 10,
        icon: L.divIcon({ className: `tricon stop${sel}`, iconSize: [20, 20], iconAnchor: [10, 10], html: `<span class="tb">${trGlyph('bus')}</span>${sel ? `<span class="nm">${esc(name || 'Bus stop')}</span>` : ''}` }) })
        .on('click', () => trOpen('stop', name || 'Bus stop', lat, lng, 'City bus stop. Buses can be infrequent; red songthaews can be flagged down on most main roads.')).addTo(transitLayer);
    }
  }
  setTimeout(declutterLabels, 0);
}
export async function toggleTransit() {
  showTransit = !showTransit;
  ctx.onToggle();
  if (showTransit && !transit) {
    try { transit = await fetch('data/transit.json').then(r => { if (!r.ok) throw 0; return r.json(); }); }
    catch { showTransit = false; ctx.onToggle(); ctx.toast('Couldn’t load the transport spots. Check your connection.'); return; }
  }
  renderTransit();
  if (showTransit) ctx.toast(map.getZoom() < 15 ? 'Showing stations and terminals. Zoom in to see bus stops.' : 'Showing transport spots');
}
