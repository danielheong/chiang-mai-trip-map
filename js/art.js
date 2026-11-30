// Painted icons for places: category art, custom icons, and the round dot (photo if the place has one).
import { CATS, EXTRA_ICONS } from './data.js?v=202611302147';
import * as photos from './photos.js?v=202611302147';

export const col = c => `var(--c-${c})`;
export const artSVG = (c, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true"><g filter="url(#wc)">${(CATS[c] || CATS.other).art}</g></svg>`;
export const dotHTML = c => `<span class="dot" style="background:${col(c)}">${artSVG(c)}</span>`;
// A pin can override its category icon (p.icon): any category icon or an extra one.
export const ICONS = { ...Object.fromEntries(Object.keys(CATS).map(c => [c, { label: CATS[c].short || CATS[c].label, art: CATS[c].art }])), ...EXTRA_ICONS };
export const artOf = p => (p && p.icon && ICONS[p.icon] ? ICONS[p.icon].art : (CATS[p?.cat] || CATS.other).art);
export const svgArt = (art, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true"><g filter="url(#wc)">${art}</g></svg>`;
// The place's photo when it has one (round, where the painted icon goes), otherwise the painted icon.
export const dotFor = p => { const ph = p.id && p.photoAt ? photos.url(p.copyOf || p.id, p.photoAt) : ''; return ph ? `<span class="dot ph"><img src="${ph}" alt="" decoding="async"></span>` : `<span class="dot" style="background:${col(p.cat)}">${svgArt(artOf(p))}</span>`; };
