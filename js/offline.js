// Offline map: the service worker (sw.js) keeps the app and any map you've looked at. This pre-saves
// the whole Chiang Mai area (city in detail, the wider province roughly) in one go.
let say = () => {}, refresh = () => {};
export const savedAt = () => { try { return +localStorage.getItem(OFFLINE_KEY) || 0; } catch { return 0; } };
export function setup(toast, rerender) { say = toast; refresh = rerender; }

// The service worker (sw.js) keeps the app and any map you've looked at. This pre-saves
// the whole Chiang Mai area (city in detail, the wider province roughly) in one go.
const OFFLINE_KEY = 'cm-trip-map-offline';
const AREAS_OFFLINE = [
  { s: 18.70, w: 98.88, n: 18.87, e: 99.08, z: [10, 14] },   // city + Doi Suthep, full detail
  { s: 18.30, w: 98.40, n: 19.25, e: 99.45, z: [8, 11] },    // day trips (Inthanon, Mae Kampong…), overview
];
let offlineJob = null;
function tileRange(a, z) {
  const n = 2 ** z, x = lng => Math.floor((lng + 180) / 360 * n);
  const y = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
  return { x0: x(a.w), x1: x(a.e), y0: y(a.n), y1: y(a.s) };
}
export function offlineHTML() {
  const saved = savedAt();
  const can = 'serviceWorker' in navigator && 'caches' in window;
  return `<div class="idea offl"><span class="l golabel">Offline map</span>
    <p class="fine" style="margin:0">${can ? (saved ? 'The Chiang Mai map is saved on this device, so it works with weak signal. ' : 'Save the Chiang Mai map onto this device so it still works with weak signal. It saves by itself once this device is on a trip. ') + 'Your pins are always saved on the device.' : 'This browser can’t save the map for offline use. Your pins still work offline.'}</p>
    ${can ? `<div class="row"><button type="button" class="btn ${saved ? 'ghost' : 'primary'}" data-offline ${offlineJob ? 'disabled' : ''}>${offlineJob ? `Saving… ${offlineJob.done}/${offlineJob.total}` : saved ? 'Update offline map' : 'Save Chiang Mai for offline'}</button></div>
    <p class="fine" style="margin:0">${saved ? `Saved ${new Date(saved).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}. ` : ''}A few MB. Search and sync still need a connection.</p>` : ''}</div>`;
}
export async function saveOffline(quiet = false) {
  if (offlineJob) return;
  try {
    await navigator.serviceWorker?.ready;
    const tj = await fetch('https://tiles.openfreemap.org/planet').then(r => r.json());
    const tpl = tj.tiles[0], urls = new Set();
    for (const a of AREAS_OFFLINE) for (let z = a.z[0]; z <= a.z[1]; z++) {
      const r = tileRange(a, z);
      for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) urls.add(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
    for (const f of ['Noto Sans Italic', 'Noto Sans Regular']) urls.add(`https://tiles.openfreemap.org/fonts/${encodeURIComponent(f)}/0-255.pbf`);
    const list = [...urls];
    offlineJob = { done: 0, total: list.length, failed: 0 }; refresh();
    let i = 0;
    const worker = async () => { while (i < list.length) { const u = list[i++]; try { const r = await fetch(u); if (!r.ok) offlineJob.failed++; } catch { offlineJob.failed++; } offlineJob.done++; if (offlineJob.done % 10 === 0) refresh(); } };
    await Promise.all(Array.from({ length: 6 }, worker));
    const { failed, total } = offlineJob;
    offlineJob = null;
    if (failed > total * 0.1) { if (!quiet) say(`Saved most of the map, but ${failed} pieces failed. Try again on Wi-Fi.`); }
    else { try { localStorage.setItem(OFFLINE_KEY, String(Date.now())); } catch {} if (!quiet) say('Chiang Mai map saved for offline'); }
  } catch {
    offlineJob = null; if (!quiet) say('Couldn’t save the map. Check your connection and try again.');
  }
  refresh();
}
