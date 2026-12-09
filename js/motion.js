/* Small motion for everyday actions (the user asked for clean, minimal animation, 1 Dec 2026):
   - taps: what you press sinks a little and springs back (setupPress)
   - lists: rows slide to their new places instead of jumping (measure before a re-render, play after)
   - leaving: a row fades off before it is removed; the Today card lifts off like a torn ticket (leave)
   - ink: the red title swash and the switch underline draw themselves (lineState / drawLines)
   Only transform, opacity and clip-path move (cheap on an iPhone). Everything is off under reduced motion. */
export const calm = () => document.documentElement.classList.contains('lite') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

/* ---------- taps ---------- */
const SMALL = '.more,.mv button,.xdel';
const BUTTON = '.btn,#tabbar .tab,.fchip,.tchip,.mode,.filterbtn,.linkbtn,.dpill,#mapDays button';
const ROWISH = '.item,.ttcard,.xitem,.nexthead';
const PRESS = [SMALL, BUTTON, ROWISH].join(',');
export function setupPress() {
  let el = null, at = 0, x0 = 0, y0 = 0, anim = null;
  const release = () => {
    if (!el) return;
    const e = el, a = anim, s = +e.dataset.pressS;
    el = null; anim = null;
    // a very quick tap still shows the dip before springing back
    setTimeout(() => { a?.cancel(); if (e.isConnected) e.animate([{ scale: s }, { scale: 1 }], { duration: 220, easing: EASE }); }, Math.max(0, 80 - (performance.now() - at)));
  };
  document.addEventListener('pointerdown', ev => {
    if (calm() || ev.button > 0) return;
    const t = ev.target.closest(PRESS);
    if (!t || t.disabled) return;
    release();
    const s = t.matches(SMALL) ? .85 : t.matches(BUTTON) ? .94 : .97;
    t.dataset.pressS = s;
    el = t; at = performance.now(); x0 = ev.clientX; y0 = ev.clientY;
    anim = t.animate([{ scale: 1 }, { scale: s }], { duration: 70, easing: 'ease-out', fill: 'forwards' });
  }, { passive: true });
  // a drag, scroll or sheet swipe is not a press
  document.addEventListener('pointermove', ev => { if (el && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) release(); }, { passive: true });
  ['pointerup', 'pointercancel', 'dragstart'].forEach(t => document.addEventListener(t, release, true));
  window.addEventListener('scroll', release, true);
}

/* ---------- lists ---------- */
const ROWS = '.itemrow,.ttrow,.xrow,.nextcard';
function keyOf(el) {
  const a = el.querySelector('[data-open],[data-ttent],[data-medit]');
  return a ? a.dataset.open || a.dataset.ttent || a.dataset.medit : '';
}
// Where each row is before a re-render. `fresh`: keys that should come in as new (e.g. the stop just done).
export function measure(root, fresh = []) {
  if (calm() || !root) return null;
  const m = new Map();
  root.querySelectorAll(ROWS).forEach(el => {
    const k = keyOf(el); if (!k || m.has(k)) return;
    m.set(k, { top: el.getBoundingClientRect().top, card: el.classList.contains('nextcard') });
  });
  return m.size ? { m, fresh: new Set(fresh) } : null;
}
// After the re-render: each row slides from where it was; rows that weren't there ease in.
export function play(root, snap) {
  if (!snap || !root) return;
  const box = root.getBoundingClientRect(), seen = new Set();
  root.querySelectorAll(ROWS).forEach(el => {
    const k = keyOf(el); if (!k || seen.has(k)) return; seen.add(k);
    const r = el.getBoundingClientRect();
    if (r.bottom < box.top || r.top > box.bottom) return;   // off screen: nothing to see
    const was = snap.m.get(k);
    if (!was || snap.fresh.has(k)) {
      el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE, delay: 90, fill: 'backwards' });
      return;
    }
    const dy = was.top - r.top;
    if (Math.abs(dy) < 1) return;
    if (el.classList.contains('nextcard') && !was.card) {
      // the next stop rises from its row into the card
      el.animate([{ opacity: 0, transform: `translateY(${Math.max(-90, Math.min(dy, 90))}px) scale(.96)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE });
      return;
    }
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: EASE });
  });
}

/* ---------- leaving ---------- */
const OUT = 'cubic-bezier(.4,0,1,1)';
export const LIFT = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-16px) rotate(-1.5deg)' }];
export const FADE_LEFT = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-18px)' }];
// Animate elements out, then resolve (at once under reduced motion or when there's nothing to animate).
export function leave(els, frames = FADE_LEFT, ms = 170) {
  els = [].concat(els).filter(Boolean);
  if (calm() || !els.length) return Promise.resolve();
  return new Promise(res => {
    const anims = els.map(el => el.animate(frames, { duration: ms, easing: OUT, fill: 'forwards' }));
    let done = false; const end = () => { if (!done) { done = true; res(); } };
    anims[0].onfinish = end;
    setTimeout(end, ms + 120);   // never wait on stalled animation frames
  });
}
// Rows in `root` that show one of these ids.
export const rowsFor = (root, ids) => [...root.querySelectorAll(ROWS)].filter(el => ids.includes(keyOf(el)));

/* ---------- ink lines ---------- */
const GROUPS = '.modes,.mfilter';
const selOf = g => g.querySelector('.mode[aria-selected="true"], input:checked + span');
// Which word each switch shows (kept after each render: a radio is already ticked when its change handler runs).
export const lineState = panel => [...panel.querySelectorAll(GROUPS)].map(g => selOf(g)?.textContent || '');
// After it: a new screen draws its title swash; a switch whose word changed draws the new underline.
// `late`: the screen is sliding in, so wait until it is mostly there.
export function drawLines(panel, was, newScreen, late) {
  if (calm()) return;
  const d = late ? 170 : 0;
  if (newScreen) panel.querySelectorAll('h2.swash').forEach(h => { h.style.setProperty('--dd', d + 'ms'); h.classList.add('draw'); });
  [...panel.querySelectorAll(GROUPS)].forEach((g, i) => {
    const s = selOf(g);
    if (s && was[i] !== undefined && was[i] !== s.textContent) { s.style.setProperty('--dd', (d + 40) + 'ms'); s.classList.add('draw'); }
  });
}
// Draw an element's line again (an element that stays on screen, like a tab label).
export function redraw(el) {
  if (!el || calm()) return;
  el.classList.remove('draw'); void el.offsetWidth; el.classList.add('draw');
}
