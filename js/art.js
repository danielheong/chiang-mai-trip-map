// Painted icons for places: category art, custom icons, and the round dot (photo if the place has one).
import { CATS, EXTRA_ICONS } from './data.js?v=202612010114';
import * as photos from './photos.js?v=202612010114';

export const col = c => `var(--c-${c})`;
// Painted art is drawn through the watercolour filter once per drawing and kept as a picture (blob URL),
// so lists and map pins show a ready-made image instead of running the filter live for every copy
// (iPhone Safari draws SVG filters on the CPU, which made scrolling and zooming stutter). Same look:
// the filter below is the #wc filter from index.html, and the picture covers the filter's -10%…120% area.
const WC = '<filter id="wc" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="linearRGB">'
  + '<feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="4" result="n"/>'
  + '<feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="d"/>'
  + '<feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="9" result="g"/>'
  + '<feColorMatrix in="g" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -0.9 0.95" result="ga"/>'
  + '<feComposite in="d" in2="ga" operator="in" result="tex"/><feBlend in="tex" in2="d" mode="multiply"/></filter>';
const painted = new Map();
export function artURL(art) {
  let u = painted.get(art);
  if (!u) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4.8 -4.8 57.6 57.6" width="173" height="173"><defs>${WC}</defs><g filter="url(#wc)">${art}</g></svg>`;
    try { u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); }
    catch { u = 'data:image/svg+xml,' + encodeURIComponent(svg); }
    painted.set(art, u);
  }
  return u;
}
export const svgArt = (art, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true"><image href="${artURL(art)}" x="-4.8" y="-4.8" width="57.6" height="57.6"/></svg>`;
export const artSVG = (c, cls = '') => svgArt((CATS[c] || CATS.other).art, cls);

export const dotHTML = c => `<span class="dot" style="background:${col(c)}">${artSVG(c)}</span>`;
// A pin can override its category icon (p.icon): any category icon or an extra one.
export const ICONS = { ...Object.fromEntries(Object.keys(CATS).map(c => [c, { label: CATS[c].short || CATS[c].label, art: CATS[c].art }])), ...EXTRA_ICONS };
export const artOf = p => (p && p.icon && ICONS[p.icon] ? ICONS[p.icon].art : (CATS[p?.cat] || CATS.other).art);

// The place's photo when it has one (round, where the painted icon goes), otherwise the painted icon.
export const dotFor = p => { const ph = p.id && p.photoAt ? photos.url(p.copyOf || p.id, p.photoAt) : ''; return ph ? `<span class="dot ph"><img src="${ph}" alt="" decoding="async"></span>` : `<span class="dot" style="background:${col(p.cat)}">${svgArt(artOf(p))}</span>`; };
