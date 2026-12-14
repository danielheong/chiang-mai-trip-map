// My passport: the book (14 Dec 2026). Opens over the whole app from the small cover in the Trip tab (Menu on a
// computer), turns to the Chiang Mai page, and the chop is a window: tap it and its outline grows until the trip
// itself, running underneath, fills the screen. Going back shrinks the same window into the chop again.
// - It stores nothing. The finish, the stamp and the chop drawing live in js/passport.js.
// - Everything on screen follows from a few numbers (how far each leaf is turned, how far the book has come out of
//   its row), so a finger and a timeline move the same thing: see draw().
// - Paper leaves are cut into strips while they turn, so they bend; lying flat they are one whole page (sharp, no seams).
// - Light look: stiff pages and fades instead of the window. Reduced motion: no turning at all.
import { esc } from './util.js?v=202612142104';
import { CATS } from './data.js?v=202612142104';
import * as passport from './passport.js?v=202612142104';

let hooks = { ctx: () => ({}), trip: () => '', openTrip() {}, openPage() {}, home() {}, left() {}, calm: () => false, lite: () => false };
export function init(h) { hooks = { ...hooks, ...h }; }

const { LANTERN, CITY, COUNTRY } = passport;
const W = 320, H = 452, CW = 325;   // a page; the cover is a touch bigger
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const io = t => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), out = t => 1 - (1 - t) ** 3, soft = t => (1 - Math.cos(Math.PI * t)) / 2;

/* ---------- what is printed on it ---------- */
const star = (r, q, o = 0) => Array.from({ length: 8 }, (_, i) => { const a = Math.PI * i / 4 - Math.PI / 2 + o, R = i % 2 ? q : r; return `${(162.5 + Math.cos(a) * R).toFixed(1)} ${(188 + Math.sin(a) * R).toFixed(1)}`; }).join('L');
let coverNo = 0;
const coverHTML = () => {
  const id = 'foil' + (++coverNo), F = `url(#${id})`;
  return `<span class="bkcover"><svg viewBox="0 0 325 460" aria-hidden="true"><defs><linearGradient id="${id}" class="foil" gradientUnits="userSpaceOnUse" x1="-160" y1="0" x2="480" y2="300"><stop offset="0" stop-color="#CDA24A"/><stop offset=".4" stop-color="#DDBB68"/><stop offset=".5" stop-color="#FFF3C4"/><stop offset=".6" stop-color="#DDBB68"/><stop offset="1" stop-color="#CDA24A"/></linearGradient></defs>
    <g fill="none" stroke="${F}" stroke-linecap="round" stroke-linejoin="round"><path d="M30 24c70-3 190 2 271-1 3 110-2 300 1 413-84 3-190-2-272 1-3-120 2-290 0-413z" stroke-width="1.6"/><circle cx="162.5" cy="188" r="74" stroke-width="2.2"/><circle cx="162.5" cy="188" r="67" stroke-width="1" stroke-dasharray="1 7.4"/>
      <path d="M${star(60, 13)}Z" stroke-width="2"/><path d="M${star(34, 12, Math.PI / 4)}Z" stroke-width="1.3"/><path d="M112 372c16-7 22 7 38 0s22 7 38 0 18 5 25 2" stroke-width="1.8"/></g>
    <g fill="${F}"><path d="M162.5 128l9.2 50.8-9.2 9.2zM222.5 188l-50.8 9.2-9.2-9.2zM162.5 248l-9.2-50.8 9.2-9.2zM102.5 188l50.8-9.2 9.2 9.2z"/><text x="165" y="338" text-anchor="middle" font-size="60" letter-spacing="7" stroke="${F}" stroke-width="1">PASSPORT</text></g></svg></span>`;
};
const mrz = s => String(s || '').normalize('NFD').toUpperCase().replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]+/g, '<').replace(/^<|<$/g, '');
const line = s => esc((s + '<'.repeat(44)).slice(0, 44));
function idPage(f, c) {
  const me = c.names && c.me != null ? c.names[c.me] : '', buddy = me ? c.names[1 - c.me] : '';
  const rows = f ? [['Trips', 1], ['Days away', f.days], ['Places seen', f.seen]] : [['Trips', 'No chops yet']];
  return `<div class="bkpg bkid"><div class="bkhd"><span>This passport belongs to</span><span>1</span></div>
    <div class="bkphoto"><svg viewBox="0 0 106 132" aria-hidden="true"><path d="M0 92l26-26 22 20 24-30 34 34v42H0z" fill="#2F8A86"/><path d="M0 108c30-16 70-14 106-4v28H0z" fill="#3F7F45"/><circle cx="80" cy="30" r="11" fill="#F2C93F"/><g transform="translate(16 48) scale(1.55)">${CATS.see.art}</g></svg></div>
    <div class="bkname"><small>Name</small><b>${esc(me || 'Traveller')}</b>${buddy ? `<small>Travels with</small><span>${esc(buddy)}</span>` : ''}</div>
    <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <p class="bkmrz">${line(`P<${mrz(me) || 'TRAVELLER'}<<${f ? mrz(CITY) : ''}`)}<br>${line(f ? `${mrz(passport.dates(f))}<<${f.days}DAYS<<${f.seen}PLACES` : '')}</p><i class="bkcast"></i></div>`;
}
const chopPage = (f, c) => `<div class="bkpg"><div class="bkhd"><span>${COUNTRY}</span><span>2</span></div>${passport.chopImg(f, c.names, 'bkchop')}<p class="bksay">${esc(passport.inShort(f))}</p><p class="bkhint">Tap the chop to open the trip</p><i class="bkcast"></i></div>`;
const ROUND = 'M131 26c70-3 117 52 118 121 1 72-50 124-119 124C62 271 10 218 11 148 12 80 62 28 131 26z';
const blankPage = (n, shape, text) => `<div class="bkpg"><div class="bkhd"><span></span><span>${n}</span></div><svg class="bkblank" viewBox="0 0 260 300" aria-hidden="true"><path d="${shape}"/></svg><p class="bkwait">${text}</p><i class="bkcast"></i></div>`;
const plain = '<div class="bkpg left"></div>';

// The way in: a small closed passport. The book comes out of this cover and goes back into it.
export function cardHTML(c) {
  const f = passport.fin(), done = f && passport.stamped(c.me);
  return `<button type="button" class="tcard bookcard" data-book="open"><span class="minicover">${coverHTML()}</span><span><b>My passport</b><small>${done ? `${CITY}, ${passport.dates(f)}` : f ? `Your ${CITY} page is waiting for its chop` : hooks.trip() === 'after' ? `Finish the trip to get your ${CITY} chop` : 'No chops yet'}</small></span></button>`;
}

/* ---------- the book on screen ---------- */
let B = null;   // the open book, or null
export const isOpen = () => !!B;

function leaf(book, front, back, cover) {
  const full = cover ? CW : W, n = cover || hooks.lite() ? 1 : 10, w = full / n, el = document.createElement('div'), strips = [];
  el.className = 'bkleaf' + (cover ? ' cover' : '');
  let parent = el;
  for (let k = 0; k < n; k++) {
    const s = document.createElement('div');
    s.className = 'bkstrip' + (k === n - 1 ? ' last' : ''); s.style.width = w + 'px'; if (k) s.style.left = w + 'px';
    s.innerHTML = `<div class="bkface f"><div class="in" style="left:${-k * w}px;width:${full}px">${front}</div><i></i></div><div class="bkface b"><div class="in" style="left:${(k + 1) * w - full}px;width:${full}px">${back}</div><i></i></div>`;
    parent.append(s); parent = s;
    strips.push({ s, f: s.querySelector('.f > i:last-child'), b: s.querySelector('.b > i:last-child') });
  }
  const flat = cover ? null : [front, back].map((h, i) => { const d = document.createElement('div'); d.className = 'bkface flat ' + 'fb'[i]; d.innerHTML = `<div class="in" style="width:${full}px">${h}</div>`; el.append(d); return d; });
  book.append(el);
  return { el, strips, n, flat };
}
function build() {
  const c = hooks.ctx(), f = passport.fin(), done = !!f && passport.stamped(c.me), root = document.createElement('div');
  root.className = 'bkroom'; root.tabIndex = -1; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'My passport');
  root.innerHTML = `<div class="bkback"></div><button type="button" class="bkbtn bkclose" data-bk="close">‹ Close</button>
    <div class="bkstage" aria-hidden="true"><div class="bkbook"><div class="bkboard"></div><div class="bkblock"></div><div class="bkleaf base"></div></div></div>
    <button type="button" class="bkhit" data-bk="chop" aria-label="Open the ${CITY} trip"></button>
    <div class="bkfoot"><button type="button" class="bkbtn" data-bk="prev">‹ Back</button><span class="bkmid"></span><button type="button" class="bkbtn" data-bk="next">Turn ›</button></div>
    <p class="bksr" role="status"></p>`;
  const rim = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); rim.setAttribute('class', 'bkrim'); rim.setAttribute('aria-hidden', 'true'); rim.innerHTML = '<polygon/>';
  const book = root.querySelector('.bkbook'), $ = s => root.querySelector(s);
  const L = [leaf(book, coverHTML(), '<div class="bkend"></div>', true), leaf(book, idPage(f, c), plain)];
  if (done) L.push(leaf(book, chopPage(f, c), plain));
  $('.base').innerHTML = done ? blankPage(3, ROUND, 'Your next chop goes here') : blankPage(2, LANTERN, f ? 'Your page is ready' : `Your ${CITY} chop goes here`);
  root.querySelectorAll('img').forEach(i => { i.draggable = false; });
  document.body.append(root, rim);
  B = { root, rim, book, L, $, done, waiting: !!f && !done, f, p: L.map(() => 0), at: 0, fly: 0, hole: -1, busy: false, raf: 0, foil: $('.foil'), last: L.length, target: 2, ac: new AbortController() };
  measure(); listen();
  document.querySelectorAll('.top, .app, .tabbar').forEach(e => { e.inert = true; });
}
const coverEl = () => [...document.querySelectorAll('.minicover')].find(e => { const r = e.getBoundingClientRect(); return r.width && r.top > -r.height && r.top < innerHeight; }) || null;
function measure() {
  const vw = B.root.clientWidth, vh = B.root.clientHeight, st = getComputedStyle(B.root), top = 56 + (parseFloat(st.paddingTop) || 0), foot = 76 + (parseFloat(st.paddingBottom) || 0);
  const wide = vw >= 760, S = clamp(Math.min(wide ? (vw - 120) / (W * 2) : (vw - 57) / W, (vh - top - foot - 16) / (H + 8)), .4, 1.25);
  const open = { x: wide ? vw / 2 : vw - W * S - 18, y: top + (vh - top - foot - H * S) / 2, s: S, r: 0 };
  const cs = S * .78, shut = { x: (vw - CW * cs) / 2, y: open.y + (H * S - H * cs) / 2, s: cs, r: -4 };
  const e = coverEl(), m = e || document.querySelector('#menuBtn'), r = m?.getBoundingClientRect();
  // On the way out of its row it keeps the row's size and tilt; without a row (the Menu) it comes from the button.
  const from = e ? { x: r.left + r.width / 2 - CW * (e.offsetWidth / CW) / 2, y: r.top + r.height / 2 - H * (e.offsetWidth / CW) / 2, s: e.offsetWidth / CW, r: -6 } : r?.width ? { x: r.left + r.width / 2 - 10, y: r.top, s: .06, r: 0 } : { ...shut, y: vh + 40 };
  B.g = { vw, vh, open, shut, from, wide };
  const h = B.$('.bkhit').style; h.left = `${open.x + 40 * S}px`; h.top = `${open.y + 54 * S}px`; h.width = `${240 * S}px`; h.height = `${277 * S}px`;
  B.rim.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
}
function draw() {
  const { g, p, L } = B, c = io(clamp(p[0])), f = B.fly, q = k => mix(mix(g.from[k], g.shut[k], f), g.open[k], c), arc = Math.sin(Math.PI * f) * (1 - c);
  B.book.style.transform = `translate3d(${q('x').toFixed(2)}px,${(q('y') - arc * 26).toFixed(2)}px,0) rotate(${(q('r') + arc * 5).toFixed(2)}deg) scale(${q('s').toFixed(4)})`;
  B.foil.setAttribute('gradientTransform', `translate(${mix(-330, 330, clamp(f * .45 + p[0] * 1.1)).toFixed(0)} 0)`);   // the gold catches the light as it moves
  L.forEach((l, i) => {
    const t = clamp(p[i]), bend = l.n > 1 ? Math.sin(Math.PI * t) * 88 : 0, a = -180 * t - bend / 2, still = l.flat && (t <= 0 || t >= 1);
    l.el.style.transform = `translateZ(${mix((L.length - i) * .8, (i + 1) * .8, t).toFixed(2)}px) rotateY(${a.toFixed(2)}deg)`;
    if (l.flat && l.still !== still) { l.still = still; l.strips[0].s.style.visibility = still ? 'hidden' : 'visible'; l.flat.forEach(x => { x.style.visibility = still ? 'visible' : 'hidden'; }); }
    if (!still && !(i === 0 && l.t === t)) {
      const d = l.n > 1 ? bend / (l.n - 1) : 0, dark = k => Math.abs(Math.sin((a + k * d) * Math.PI / 180)), wash = (deg, x, y) => `linear-gradient(${deg}deg,rgba(58,42,16,${x.toFixed(3)}),rgba(58,42,16,${y.toFixed(3)}))`;
      l.strips.forEach((s, k) => { if (k) s.s.style.transform = `rotateY(${d.toFixed(2)}deg)`; const x = dark(k - .5), y = dark(k + .5); s.f.style.background = wash(90, x * .3, y * .3); s.b.style.background = wash(270, x * .2, y * .2); });
    }
    l.t = t;
    (L[i + 1]?.el || B.$('.base')).style.setProperty('--cast', (Math.sin(Math.PI * t) * .9 * (1 - t * .3)).toFixed(3));
  });
  B.$('.bkback').style.opacity = clamp(f * 1.7);
  const ui = clamp(c * 2.4 - 1.4); B.$('.bkclose').style.opacity = B.$('.bkfoot').style.opacity = ui;
}
// What can be pressed, and what a screen reader hears, once things lie still.
function settle() {
  const { at, last, done, waiting, busy, $ } = B, over = hooks.trip(), hit = $('.bkhit');
  hit.hidden = busy || !done || at !== 2;
  B.root.classList.toggle('moving', busy);
  $('[data-bk=prev]').disabled = at < 2; $('[data-bk=next]').disabled = at >= last;
  const end = at === last && !done, act = end && waiting ? ['stamp', 'Stamp your passport', 1] : end && over ? ['finish', 'Finish the trip', over === 'after'] : done && at === 2 ? ['page', 'Look back at the trip', 0] : null;
  const html = act ? `<button type="button" class="${act[2] ? 'btn primary' : 'bkbtn bklink'}" data-bk="${act[0]}">${act[1]}</button>` : '';
  if (B.mid !== html) { B.mid = html; $('.bkmid').innerHTML = html; }
  if (!busy) $('.bksr').textContent = at === 1 ? 'Page 1, about you' : done && at === 2 ? `Page 2, the ${CITY} chop, ${passport.dates(B.f)}` : at ? `Page ${at}, empty` : '';
}

/* ---------- moving it ---------- */
// steps: [set, from, to, start ms, length ms, easing, sound when it starts]
function play(steps, done) {
  const b = B, t0 = performance.now(), heard = new Set(), calm = hooks.calm();
  cancelAnimationFrame(b.raf); clearTimeout(b.late); b.busy = true; settle();
  const at = now => {
    if (B !== b) return;
    let end = true;
    steps.forEach(([set, from, to, start, len, ease, snd], i) => {
      const u = calm ? 1 : clamp((now - t0 - start) / len); if (u < 1) end = false;
      if (u > 0) { set(mix(from, to, ease(u))); if (snd && !calm && !heard.has(i)) { heard.add(i); snd(); } }
    });
    draw();
    if (!end) { b.raf = requestAnimationFrame(at); return; }
    clearTimeout(b.late); b.busy = false; settle(); done?.();
  };
  b.raf = requestAnimationFrame(at);
  b.late = setTimeout(() => { cancelAnimationFrame(b.raf); at(Infinity); }, Math.max(...steps.map(s => s[3] + s[4])) + 900);   // lands even if frames stop coming
}
const turnTo = i => v => { B.p[i] = v; }, flyTo = v => { B.fly = v; };
const swish = () => passport.paper(.42, 2600, 1300, .16), creak = () => passport.paper(.6, 700, 420, .2, .5), shut = () => passport.paper(.09, 300, 140, .5, .04);

export function open() {
  if (B) return;
  passport.wake(); build(); document.documentElement.classList.add('bookout');
  const b = B; b.at = b.target; b.root.focus({ preventScroll: true });
  if (hooks.calm()) { b.fly = 1; b.p.fill(0).fill(1, 0, b.target); draw(); settle(); fade(b, 0, 1); return; }
  draw();
  const go = () => { if (B === b) play([[flyTo, 0, 1, 0, 520, soft], [turnTo(0), 0, 1, 380, 1150, soft, creak], [turnTo(1), 0, 1, 1240, 900, soft, swish]]); };
  requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(() => { if (!b.raf) go(); }, 300);
}
function fade(b, from, to, done) { const a = b.root.animate([{ opacity: from }, { opacity: to }], { duration: 220, easing: 'ease-out', fill: to ? 'none' : 'forwards' }); setTimeout(() => done?.(), 220); return a; }
function gone() {
  if (!B) return;
  cancelAnimationFrame(B.raf); clearTimeout(B.late); B.ac.abort(); B.root.remove(); B.rim.remove(); B = null;
  document.documentElement.classList.remove('bookout');
  document.querySelectorAll('.top, .app, .tabbar').forEach(e => { e.inert = false; });
  passport.hush();
}
// The cover shuts and the book goes back into its row.
export function close() {
  const b = B; if (!b || b.busy) return;
  const end = () => { gone(); (document.querySelector('[data-book=open]') || document.querySelector('#menuBtn'))?.focus({ preventScroll: true }); };
  if (hooks.calm()) { b.busy = true; fade(b, 1, 0, end); return; }
  measure();
  const steps = []; let s = 0;
  for (let i = b.p.length - 1; i > 0; i--) if (b.p[i] > 0) { steps.push([turnTo(i), b.p[i], 0, s, 520, soft, swish]); s += 170; }
  if (b.p[0] > 0) steps.push([turnTo(0), b.p[0], 0, s + 60, 820, soft, creak]);
  const t = steps.length ? s + 800 : 0;
  steps.push([flyTo, b.fly, 0, t, 460, soft, shut]);
  b.at = 0; play(steps, end);
}
function turn(to) {
  if (B.busy || to > B.last) return;
  if (to < 1) { close(); return; }
  const i = to > B.at ? B.at : to; B.at = to;
  play([[turnTo(i), B.p[i], to > i ? 1 : 0, 0, 820, soft, swish]]);
}

/* ---------- the chop as a window ---------- */
let outline = null;
const pts = () => { if (!outline) { const q = document.createElementNS('http://www.w3.org/2000/svg', 'path'); q.setAttribute('d', LANTERN); const n = q.getTotalLength(); outline = Array.from({ length: 84 }, (_, i) => { const a = q.getPointAtLength(n * i / 84); return [a.x - 130, a.y - 150]; }); } return outline; };
// t: 0 = shut, .25 = exactly the chop, 1 = wider than the screen.
function hole(t) {
  const { g, root, rim } = B, o = g.open, s0 = .923 * o.s, s1 = Math.max(g.vw / 150, g.vh / 240, s0 * 2) * 1.35, k = clamp((t - .25) / .75), s = t < .25 ? s0 * out(t / .25) : s0 * (s1 / s0) ** k;
  const r = -7 * (1 - k) * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r), cx = mix(o.x + 160 * o.s, g.vw / 2, k), cy = mix(o.y + 192.5 * o.s, g.vh / 2, k);
  const P = pts().map(([x, y]) => [(cx + (x * cos - y * sin) * s).toFixed(1), (cy + (x * sin + y * cos) * s).toFixed(1)]), px = P.concat([P[0]]).map(a => `${a[0]}px ${a[1]}px`).join(',');
  root.style.clipPath = t <= 0 ? '' : `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${px},0 0)`;
  const line = rim.firstChild; line.setAttribute('points', P.map(a => a.join(',')).join(' ')); line.setAttribute('stroke-width', (4.6 * s).toFixed(1));
  rim.style.opacity = t <= 0 ? 0 : clamp(1.2 - k);
}
// go() puts the screen that should be seen underneath; it runs while the book still covers everything.
async function through(go) {
  const b = B; if (!b || b.busy) return;
  b.busy = true; settle();
  const plainly = hooks.calm() || hooks.lite();
  if (!plainly) b.$('.bkhit').animate([{ transform: 'rotate(-7deg)' }, { transform: 'rotate(-7deg) scale(.96)' }, { transform: 'rotate(-7deg)' }], 240);
  await new Promise(r => setTimeout(r, 30));
  await Promise.race([Promise.resolve(go()), new Promise(r => setTimeout(r, 500))]);
  if (B !== b) return;
  if (plainly) { fade(b, 1, 0, gone); return; }
  play([[hole, 0, 1, 60, 1050, io, swish]], gone);
}
// Back from the trip (or its page) into the book, lying open where it was left.
export function back() {
  if (B) return;
  passport.wake(); build(); document.documentElement.classList.add('bookout');
  const b = B; b.at = b.target; b.fly = 1; b.p.fill(0).fill(1, 0, b.target); draw(); settle();
  const end = () => { if (B !== b) return; b.root.style.clipPath = ''; hooks.home(); measure(); draw(); b.root.focus({ preventScroll: true }); };
  if (hooks.calm() || hooks.lite()) { fade(b, 0, 1, end); return; }
  hole(1); play([[hole, 1, 0, 0, 880, io]], end);
}

/* ---------- fingers, buttons, keys ---------- */
function listen() {
  const b = B, { root } = b, on = (el, t, fn, o = {}) => el.addEventListener(t, fn, { ...o, signal: b.ac.signal });
  let g = null, swallow = 0;
  on(root, 'pointerdown', e => { if (!b.busy && !e.button && !g && !e.target.closest('.bkclose, .bkfoot')) g = { id: e.pointerId, x: e.clientX, y: e.clientY, i: -1, tr: [[e.timeStamp, e.clientX]] }; });
  on(window, 'pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.i < 0) {
      if (Math.hypot(dx, dy) < 9) return;
      const i = dx < 0 ? b.at : b.at - 1;
      if (Math.abs(dy) > Math.abs(dx) || i < 0 || i >= b.last || hooks.calm()) { g = null; return; }
      Object.assign(g, { i, from: b.p[i], x: e.clientX }); b.busy = true; settle(); passport.wake(); swish(); return;
    }
    g.tr.push([e.timeStamp, e.clientX]); if (g.tr.length > 6) g.tr.shift();
    b.p[g.i] = clamp(g.from - dx / (W * b.g.open.s * .95)); draw();
  });
  const drop = e => {
    if (!g || e.pointerId !== g.id) return;
    const q = g; g = null; if (q.i < 0) return;
    swallow = performance.now() + 80;
    const [a, z] = [q.tr[0], q.tr[q.tr.length - 1]], v = (z[1] - a[1]) / Math.max(1, z[0] - a[0]);
    const turned = e.type === 'pointercancel' ? q.from > .5 : Math.abs(v) > .35 ? v < 0 : b.p[q.i] > .5, from = b.p[q.i];
    b.at = turned ? q.i + 1 : q.i;
    play([[turnTo(q.i), from, turned ? 1 : 0, 0, Math.max(240, 720 * Math.abs((turned ? 1 : 0) - from)), out]], b.at ? null : close);   // pulling the cover shut puts it away
  };
  on(window, 'pointerup', drop); on(window, 'pointercancel', drop);
  on(root, 'click', e => {
    if (performance.now() < swallow) { e.stopPropagation(); return; }
    const act = e.target.closest('[data-bk]')?.dataset.bk; if (!act || b.busy) return;
    passport.wake();
    if (act === 'close') close();
    else if (act === 'prev') turn(b.at - 1);
    else if (act === 'next') turn(b.at + 1);
    else if (act === 'chop') through(hooks.openTrip);
    else through(hooks.openPage);   // the look back, the stamp, or finishing
  });
  on(window, 'keydown', e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') turn(b.at + 1); else if (e.key === 'ArrowLeft' && b.at > 1) turn(b.at - 1); });
  // Its own size, not the window's: a phone can briefly report a wider page mid-slide and send no resize event.
  const ro = new ResizeObserver(() => { if (B === b && (root.clientWidth !== b.g.vw || root.clientHeight !== b.g.vh)) { measure(); draw(); } });
  ro.observe(root); b.ac.signal.addEventListener('abort', () => ro.disconnect());
}
