/* Days: hold a stop to pick it up, drag it to another place in the day or onto another day, let go to drop.
   A still press of HOLD ms lifts it (moving first scrolls or drags the sheet as usual). While lifted, the row
   follows the finger, a red line shows where it will land, and the list scrolls near its top/bottom edge.
   setup(root, ctx): root = the scrolling panel body; ctx.enabled() says whether Days is showing and editable;
   ctx.drop({ id, day, zone: 'timed' | 'loose', before }) applies the move (before = stop id it goes in front of). */
const HOLD = 450, SLOP = 8, EDGE = 56;

export function setup(root, ctx) {
  let pend = null, drag = null, raf = 0;
  const line = document.createElement('div');
  line.className = 'dropline'; line.setAttribute('aria-hidden', 'true');

  const idOf = row => row.querySelector('[data-open]')?.dataset.open;
  const stopRow = t => (t instanceof Element ? t.closest('.ttday .ttrow.k-stop') : null);

  function start(x, y, target) {
    cancelPend();
    if (drag || !ctx.enabled()) return;
    const row = stopRow(target);
    if (!row || !root.contains(row) || !idOf(row)) return;
    pend = { x, y, row, t: setTimeout(() => lift(x, y), HOLD) };
  }
  function cancelPend() { if (pend) { clearTimeout(pend.t); pend = null; } }

  function lift() {
    const { row, x, y } = pend; pend = null;
    if (!row.isConnected) return;
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    drag = { row, id: idOf(row), x, y, y0: y, s0: root.scrollTop, target: null };
    row.classList.add('lifted');
    document.documentElement.classList.add('reordering');
    root.appendChild(line);
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12);   // Android only; iPhones have no web vibrate
    place(x, y);
    raf = requestAnimationFrame(edgeScroll);
  }

  // Where it would land: the day under the finger, then the first stop row whose middle is below the finger.
  function targetAt(x, y) {
    const hit = document.elementFromPoint(x, y)?.closest('.ttday');
    const day = hit && root.contains(hit) ? hit : drag.target?.sec;
    if (!day) return null;
    const rows = [...day.querySelectorAll('.ttrow.k-stop')].filter(r => r !== drag.row);
    const before = rows.find(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 > y; });
    const zone = before ? (before.closest('.ttany') ? 'loose' : 'timed') : 'loose';
    let at;   // where the line goes, in root coordinates
    const top = root.getBoundingClientRect().top - root.scrollTop;
    if (before) at = before.getBoundingClientRect().top - top - 1;
    else {
      const last = rows[rows.length - 1] || day.querySelector('.dmeta') || day;
      at = last.getBoundingClientRect().bottom - top + 1;
    }
    return { sec: day, day: +day.dataset.day, zone, before: before ? idOf(before) : null, at, left: day.getBoundingClientRect().left - root.getBoundingClientRect().left, width: day.getBoundingClientRect().width };
  }
  function place(x, y) {
    drag.x = x; drag.y = y;
    const dy = y - drag.y0 + (root.scrollTop - drag.s0);
    drag.row.style.transform = `translateY(${dy}px)`;
    const t = targetAt(x, y);
    if (t) {
      drag.target = t;
      Object.assign(line.style, { top: t.at + 'px', left: t.left + 'px', width: t.width + 'px' });
    }
  }
  function edgeScroll() {
    if (!drag) return;
    const r = root.getBoundingClientRect();
    const v = drag.y < r.top + EDGE ? -(r.top + EDGE - drag.y) : drag.y > r.bottom - EDGE ? drag.y - (r.bottom - EDGE) : 0;
    if (v) { root.scrollTop += Math.max(-14, Math.min(14, v / 3)); place(drag.x, drag.y); }
    raf = requestAnimationFrame(edgeScroll);
  }
  function end(dropIt) {
    cancelPend();
    if (!drag) return;
    const d = drag; drag = null;
    cancelAnimationFrame(raf);
    line.remove();
    d.row.classList.remove('lifted'); d.row.style.transform = '';
    document.documentElement.classList.remove('reordering');
    // the tap that ends a drag must not also open the place
    const block = e => { e.stopPropagation(); e.preventDefault(); };
    document.addEventListener('click', block, true);
    setTimeout(() => document.removeEventListener('click', block, true), 400);
    if (dropIt && d.target) ctx.drop({ id: d.id, day: d.target.day, zone: d.target.zone, before: d.target.before });
  }

  // touch
  root.addEventListener('touchstart', e => { if (e.touches.length === 1) start(e.touches[0].clientX, e.touches[0].clientY, e.target); else { cancelPend(); end(false); } }, { passive: true });
  root.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (pend && Math.hypot(t.clientX - pend.x, t.clientY - pend.y) > SLOP) cancelPend();
    if (!drag) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();   // not a sheet drag or tab swipe
    place(t.clientX, t.clientY);
  }, { passive: false });
  root.addEventListener('touchend', () => end(true));
  root.addEventListener('touchcancel', () => end(false));
  root.addEventListener('contextmenu', e => { if (pend || drag) e.preventDefault(); });
  // mouse
  root.addEventListener('mousedown', e => { if (e.button === 0 && !e.sourceCapabilities?.firesTouchEvents) start(e.clientX, e.clientY, e.target); });
  document.addEventListener('mousemove', e => {
    if (pend && Math.hypot(e.clientX - pend.x, e.clientY - pend.y) > SLOP) cancelPend();
    if (drag) { e.preventDefault(); place(e.clientX, e.clientY); }
  });
  document.addEventListener('mouseup', () => { if (pend) cancelPend(); else if (drag) end(true); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) end(false); });
  root.addEventListener('scroll', () => { if (pend) cancelPend(); }, { passive: true });
}

export const active = () => document.documentElement.classList.contains('reordering');
