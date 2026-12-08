// Painted icons for places: category art, custom icons, and the round dot (photo if the place has one).
import { CATS, EXTRA_ICONS } from './data.js?v=202612082209';
import * as photos from './photos.js?v=202612082209';

export const col = c => `var(--c-${c})`;
// Painted art is drawn through the watercolour filter once per drawing, then flattened into a plain PNG
// (blob URL), so lists and map pins show a ready-made bitmap. iPhone Safari draws SVG filters on the CPU and
// redid it for every icon whenever icons changed size (each zoom step), freezing the map for a second.
// Until a drawing's PNG is ready its filtered SVG is shown, and the PNG is swapped in where it is on screen.
// Same look: the filter below is the #wc filter from index.html, and the picture covers the filter's
// -10%…120% area. PX = bitmap size, sharp up to the 96 px empty-state art on a 3x screen.
const WC = '<filter id="wc" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="linearRGB">'
  + '<feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="4" result="n"/>'
  + '<feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="d"/>'
  + '<feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="9" result="g"/>'
  + '<feColorMatrix in="g" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -0.9 0.95" result="ga"/>'
  + '<feComposite in="d" in2="ga" operator="in" result="tex"/><feBlend in="tex" in2="d" mode="multiply"/></filter>';
const PX = 288, U = PX / 57.6;   // bitmap px per drawing unit (1 unit = 1 CSS px on a 48 px pin)
// Pin variants have the pin's shadow (day) or glow (night) baked in, replacing a CSS drop-shadow that Safari
// also redrew per pin on every size change. They get a wider margin so the glow isn't cut off.
const FX = {
  '': { pad: 4.8 },
  shadow: { pad: 9.6, color: 'rgba(74,64,54,.28)', blur: 1.5, y: 2 },
  glow: { pad: 9.6, color: 'rgba(255,214,150,.35)', blur: 5, y: 0 },
};
const painted = new Map();   // art|fx -> { url, svg }
function flatten(rec, fx) {
  const f = FX[fx], size = Math.round((48 + 2 * f.pad) * U), off = (f.pad - 4.8) * U;
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const g = c.getContext('2d');
      if (f.color) { g.shadowColor = f.color; g.shadowBlur = f.blur * U; g.shadowOffsetY = f.y * U; }
      g.drawImage(img, off, off, PX, PX);
      c.toBlob(b => {
        if (!b) return;
        const png = URL.createObjectURL(b);
        rec.url = png;
        for (const el of document.querySelectorAll('image[href="' + rec.svg + '"]')) el.setAttribute('href', png);
      }, 'image/png');
    } catch { /* canvas refused: keep the SVG picture */ }
  };
  img.src = rec.svgPlain;
}
const svgDoc = (art, pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${48 + 2 * pad} ${48 + 2 * pad}" width="${Math.round((48 + 2 * pad) * U)}" height="${Math.round((48 + 2 * pad) * U)}"><defs>${WC}</defs><g filter="url(#wc)">${art}</g></svg>`;
const blobURL = svg => { try { return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); } catch { return 'data:image/svg+xml,' + encodeURIComponent(svg); } };
export function artURL(art, fx = '') {
  const key = fx + '|' + art;
  let rec = painted.get(key);
  if (!rec) {
    const shown = blobURL(svgDoc(art, FX[fx].pad));   // shown until the PNG is ready (no shadow yet, same size)
    rec = { url: shown, svg: shown, svgPlain: fx ? artURL.plainSVG(art) : shown };
    painted.set(key, rec);
    flatten(rec, fx);
  }
  return rec.url;
}
artURL.plainSVG = art => { artURL(art); return painted.get('|' + art).svg; };
// Flatten drawings ahead of time (called at start-up with every category, icon and landmark drawing).
export function prepaint(arts) { const fx = pinFx(); for (const a of arts) if (a) { artURL(a); artURL(a, fx); } }
const pinFx = () => document.documentElement.dataset.theme === 'night' ? 'glow' : 'shadow';
// A map pin's drawing, with its shadow (or night glow) already painted in.
export const pinArt = (art, cls = 'art') => { const p = FX[pinFx()].pad, w = 48 + 2 * p; return `<svg class="${cls} baked" viewBox="0 0 48 48" aria-hidden="true"><image href="${artURL(art, pinFx())}" x="${-p}" y="${-p}" width="${w}" height="${w}"/></svg>`; };

// The paper textures (--grain, --wash in style.css) are SVG noise filters too, laid over the whole screen
// (the map's paper overlay is also blended). Each is flattened into a PNG once per theme and set on <html>.
const tex = new Map();
export function flattenTextures() {
  const root = document.documentElement, theme = root.dataset.theme;
  for (const [name, scale] of [['--grain', 2], ['--wash', 1]]) {
    root.style.removeProperty(name);
    const v = getComputedStyle(root).getPropertyValue(name).trim();
    if (tex.has(v)) { root.style.setProperty(name, tex.get(v)); continue; }
    const m = v.match(/^url\((['"]?)(data:image\/svg\+xml,[\s\S]*)\1\)$/);
    if (!m) continue;
    let src = m[2]; const wh = src.match(/width='(\d+)' height='(\d+)'/);
    if (!wh) continue;
    const w = +wh[1] * scale, h = +wh[2] * scale;
    src = src.replace(wh[0], `width='${w}' height='${h}' viewBox='0 0 ${wh[1]} ${wh[2]}'`);
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        c.toBlob(b => {
          if (!b) return;
          const css = `url("${URL.createObjectURL(b)}")`;
          tex.set(v, css);
          if (root.dataset.theme === theme) root.style.setProperty(name, css);
        }, 'image/png');
      } catch {}
    };
    img.src = src;
  }
}
export const svgArt = (art, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true"><image href="${artURL(art)}" x="-4.8" y="-4.8" width="57.6" height="57.6"/></svg>`;
export const artSVG = (c, cls = '') => svgArt((CATS[c] || CATS.other).art, cls);

export const dotHTML = c => `<span class="dot" style="background:${col(c)}">${artSVG(c)}</span>`;
// A pin can override its category icon (p.icon): any category icon or an extra one.
export const ICONS = { ...Object.fromEntries(Object.keys(CATS).map(c => [c, { label: CATS[c].short || CATS[c].label, art: CATS[c].art }])), ...EXTRA_ICONS };
export const artOf = p => (p && p.icon && ICONS[p.icon] ? ICONS[p.icon].art : (CATS[p?.cat] || CATS.other).art);

// The place's photo when it has one (round, where the painted icon goes), otherwise the painted icon.
export const dotFor = p => { const ph = p.id && p.photoAt ? photos.url(p.copyOf || p.id, p.photoAt) : ''; return ph ? `<span class="dot ph"><img src="${ph}" alt="" decoding="async"></span>` : `<span class="dot" style="background:${col(p.cat)}">${svgArt(artOf(p))}</span>`; };
