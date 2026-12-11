// Money (30 Nov 2026): one list and one add sheet for both kinds of money.
//   - "Just mine" entries go to the private spending log (js/expenses.js): never on the trip code,
//     synced only between one person's own devices with the spending code.
//   - Anything shared (split, exact parts, paid by the other person) is a shared bill (js/bills.js):
//     encrypted on the trip code, so both travellers see it.
// Nothing is stored here; this screen reads both stores and writes each entry to the right one.
// The baht-per-ringgit rate is one number for both (the most recently changed one wins).
import * as spend from './expenses.js?v=202612112102';
import * as bills from './bills.js?v=202612112102';

const XCATS = spend.XCATS;
const FILTER_KEY = 'cm-trip-map-money-filter';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const num = (n, dp) => n.toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const rm = n => 'RM ' + num(n, 2);
const baht = n => '฿' + num(n, Math.abs(n % 1) > 0.004 ? 2 : 0);
const money = (v, cur) => (cur === 'MYR' ? rm(v) : baht(v));
const parseNum = s => +String(s).replace(/[,\s]/g, '').replace(/^(rm|฿)/i, '');
const r2 = n => Math.round(n * 100) / 100;
function dayLabel(iso) {
  const d = new Date(iso + 'T12:00:00');
  return iso === today() ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
export function getFilter() { try { const f = localStorage.getItem(FILTER_KEY); return ['all', 'mine', 'shared'].includes(f) ? f : 'all'; } catch { return 'all'; } }
function setFilter(f) { try { localStorage.setItem(FILTER_KEY, f); } catch {} }

// One rate: whichever store changed it last passes it to the other.
function syncRate() {
  const a = spend.getRate(), b = bills.getRate();
  if (Math.abs(a - b) < 1e-9) return a;
  if (bills.hasNames() && bills.rateAt() >= spend.rateChangedAt()) { spend.setRate(b); return b; }
  bills.setRate(a); return a;
}

/* ---------- rows ---------- */
const catOf = k => XCATS[k] || XCATS.misc;
function entryRow(x, view) {
  const c = catOf(x.cat), label = x.what || c.label, id = 'x:' + x.id;
  return `<div class="xrow${view.edit === id ? ' sel' : ''}"><button type="button" class="xitem" data-medit="${id}" aria-label="Edit ${esc(label)}">
    <span class="xdot" style="background:var(--c-${c.c})"></span>
    <span class="xw"><b>${esc(label)}</b><small>${[x.what ? c.label : '', x.plan ? 'planned' : '', x.shared ? 'split in two' : 'just mine'].filter(Boolean).join(' · ')}</small></span>
    <span class="xamt">${x.shared ? rm(spend.mine(x)) : money(x.amount, x.cur)}${x.shared ? `<small>half of ${money(x.amount, x.cur)}</small>` : x.cur === 'THB' ? `<small>${rm(spend.toMYR(x))}</small>` : ''}</span>
  </button><button type="button" class="xdel" data-mdel="${id}" aria-label="Delete ${esc(label)}">×</button></div>`;
}
function billRow(b, view) {
  const n = bills.names(), me = bills.meIdx(), id = 'b:' + b.id;
  if (b.kind === 'settle') {
    return `<div class="xrow"><div class="xitem bsettle"><span class="xdot"></span>
      <span class="xw"><b>${esc(n[b.payer])} paid ${esc(n[1 - b.payer])} back</b><small>settled up</small></span>
      <span class="xamt">${money(b.amount, b.cur)}</span></div>
      <button type="button" class="xdel" data-mdel="${id}" aria-label="Delete this payback">×</button></div>`;
  }
  const c = catOf(b.cat), label = b.what || c.label, mineAmt = bills.shareOf(b, me);
  return `<div class="xrow${view.edit === id ? ' sel' : ''}"><button type="button" class="xitem" data-medit="${id}" aria-label="Edit ${esc(label)}">
    <span class="xdot" style="background:var(--c-${c.c})"></span>
    <span class="xw"><b>${esc(label)}</b><small>${b.payer === me ? 'you paid' : `${esc(n[b.payer])} paid`} · ${bills.splitLabel(b)}</small></span>
    <span class="xamt">${money(b.amount, b.cur)}<small>${mineAmt >= b.amount ? 'all yours' : mineAmt > 0 ? `yours ${money(mineAmt, b.cur)}` : 'not yours'}</small></span>
  </button><button type="button" class="xdel" data-mdel="${id}" aria-label="Delete ${esc(label)}">×</button></div>`;
}
// "Just mine" view of a shared bill: only my part, read-only here (tap edits the bill).
function shareRow(s, view) {
  const c = catOf(s.cat), label = s.what || c.label, id = 'b:' + s.bill.id;
  return `<div class="xrow${view.edit === id ? ' sel' : ''}"><button type="button" class="xitem" data-medit="${id}" aria-label="Edit ${esc(label)}">
    <span class="xdot" style="background:var(--c-${c.c})"></span>
    <span class="xw"><b>${esc(label)}</b><small>shared · ${s.bill.paidByMe ? 'you paid' : `${esc(s.bill.other)} paid`}</small></span>
    <span class="xamt">${money(s.amount, s.cur)}<small>${s.bill.whole ? 'all yours' : `your part of ${money(s.bill.full, s.cur)}`}</small></span>
  </button><span class="xdel xnodel" aria-hidden="true"></span></div>`;
}

/* ---------- quick ฿ ↔ RM converter (under the summary card) ---------- */
// Type in either box and the other follows, at the same rate as everything else in Money.
// What was typed is kept here so a sync or a rate change re-renders without losing it.
let conv = { from: 'THB', val: '' };
const convNum = (v, cur) => (cur === 'MYR' ? num(v, 2) : num(v, v < 100 ? 2 : 0));
function convVals(rate) {
  const v = parseNum(conv.val);
  if (!conv.val.trim() || !isFinite(v) || v < 0) return { thb: conv.from === 'THB' ? conv.val : '', myr: conv.from === 'MYR' ? conv.val : '' };
  return conv.from === 'THB' ? { thb: conv.val, myr: convNum(v / rate, 'MYR') } : { thb: convNum(v * rate, 'THB'), myr: conv.val };
}
function convHTML(rate) {
  const c = convVals(rate);
  return `<div class="mconv" role="group" aria-label="Convert baht and ringgit">
    <label><span>฿</span><input class="xin" id="m-cthb" type="text" inputmode="decimal" placeholder="100" value="${esc(c.thb)}" autocomplete="off" aria-label="Baht"></label>
    <span class="mconv-eq" aria-hidden="true">=</span>
    <label><span>RM</span><input class="xin" id="m-cmyr" type="text" inputmode="decimal" placeholder="${num(100 / rate, 2)}" value="${esc(c.myr)}" autocomplete="off" aria-label="Ringgit"></label>
    <small>at ฿${num(rate, 2)}</small>
  </div>`;
}
// Live as you type (wired to the panel's input event in app.js).
export function onInput(t) {
  if (t.id !== 'm-cthb' && t.id !== 'm-cmyr') return false;
  conv = { from: t.id === 'm-cthb' ? 'THB' : 'MYR', val: t.value };
  const other = document.getElementById(t.id === 'm-cthb' ? 'm-cmyr' : 'm-cthb'), c = convVals(syncRate());
  if (other) other.value = t.id === 'm-cthb' ? c.myr : c.thb;
  return true;
}

/* ---------- screen ---------- */
export function render(head, body, view, ctx) {
  const names = bills.hasNames(), me = bills.meIdx();
  if (view.names || (view.setup && !names)) { head.innerHTML = headHTML(false); body.innerHTML = bills.setupHTML({ ...view, setup: true }); return; }
  if (names && (me == null || view.pick)) { head.innerHTML = headHTML(false); body.innerHTML = bills.pickHTML(); return; }
  head.innerHTML = headHTML(names && me != null);
  const rate = syncRate(), budget = spend.getBudget();
  const shared = names && me != null;
  const f = shared ? (view.mf || getFilter()) : 'mine';
  const priv = spend.entries(), spentPriv = priv.filter(x => !x.plan), planned = priv.filter(x => x.plan);
  const shares = shared ? spend.myBillRows() : [];
  const allBills = shared ? bills.rows() : [];
  const spent = spend.sum([...spentPriv, ...shares]);
  const n = bills.names(), other = shared ? 1 - me : 1;

  // What the list shows for each filter.
  const listRows = f === 'shared' ? allBills.map(b => ({ date: b.date, at: b.createdAt, html: v => billRow(b, v) }))
    : f === 'mine' ? [...spentPriv.map(x => ({ date: x.date, at: x.createdAt, html: v => entryRow(x, v) })), ...shares.map(s => ({ date: s.date, at: s.createdAt, html: v => shareRow(s, v) }))]
    : [...spentPriv.map(x => ({ date: x.date, at: x.createdAt, html: v => entryRow(x, v) })), ...allBills.map(b => ({ date: b.date, at: b.createdAt, html: v => billRow(b, v) }))];
  const dayMine = d => spend.sum([...spentPriv.filter(x => x.date === d), ...shares.filter(s => s.date === d)]);
  const dayBills = d => allBills.filter(b => b.date === d && b.kind === 'bill').reduce((t, b) => t + (b.cur === 'MYR' ? b.amount * rate : b.amount), 0);
  const dates = [...new Set(listRows.map(r => r.date))].sort().reverse();

  // Summary: who owes who (when there are two of you) next to what you've spent.
  const bal = shared ? bills.balance() : 0, mineBal = me === 0 ? bal : -bal, square = Math.abs(mineBal) < 0.5;
  const cats = Object.keys(XCATS).map(k => ({ k, spent: spend.sum([...spentPriv, ...shares].filter(x => (XCATS[x.cat] ? x.cat : 'misc') === k)), plan: spend.sum(planned.filter(x => x.cat === k)) }))
    .filter(c => c.spent > 0 || c.plan > 0).sort((a, b) => Math.max(b.spent, b.plan) - Math.max(a.spent, a.plan));
  const projected = cats.reduce((t, c) => t + Math.max(c.spent, c.plan), 0), top = Math.max(1, ...cats.map(c => Math.max(c.spent, c.plan)));
  const left = budget - spent, pct = v => Math.min(100, Math.max(0, v / (budget || 1) * 100)).toFixed(1);

  body.innerHTML = `<div class="form spend money">
    <div class="mcard${budget && left < 0 ? ' over' : ''}">
      ${shared ? `<span class="mlab">balance</span>
        <b class="mfocal">${square ? 'All square <span class="mnum mbal"><i>฿</i>0</span>' : `${mineBal > 0 ? `${esc(n[other])} owes you` : `You owe ${esc(n[other])}`} <span class="mnum">${baht(Math.round(Math.abs(mineBal)))}</span>`}</b>
        ${square ? '' : `<small class="mmeta">about ${rm(Math.abs(mineBal) / rate)}${view.settle ? '' : ' · <button type="button" class="linkbtn msettle" data-msettle>settle up</button>'}</small>`}
        <div class="mspent"><span>you’ve spent <b class="mnum">${rm(spent)}</b></span>${budget ? `<small>of ${rm(budget)}</small>` : ''}</div>`
      : `<span class="mlab">you’ve spent</span><b class="mfocal"><span class="mnum">${rm(spent)}</span></b>${budget ? `<small class="mmeta">of ${rm(budget)}</small>` : ''}`}
      ${budget ? `<i class="xbar" role="img" aria-label="${pct(spent)}% of budget spent"><u style="width:${pct(projected)}%"></u><b style="width:${pct(spent)}%"></b></i>
        <small class="mmeta mleft">${left >= 0 ? `${rm(left)} left` : `<strong>${rm(-left)} over</strong>`}</small>` : ''}
      ${planned.length ? `<small class="mmeta">With what’s planned: ${rm(projected)}${budget ? ` (${projected > budget ? `${rm(projected - budget)} over` : `${rm(budget - projected)} spare`})` : ''}</small>` : ''}
      ${shared && !square && view.settle
        ? `<div class="row bsettlerow"><span>Record that ${mineBal > 0 ? `${esc(n[other])} paid you` : `you paid ${esc(n[other])}`} ${baht(r2(Math.abs(mineBal)))}?</span><button type="button" class="btn primary" data-msettleyes>Yes, settled</button><button type="button" class="btn ghost" data-mcancel>Not yet</button></div>` : ''}
    </div>
    ${convHTML(rate)}
    <div class="mbar2">${shared ? `<div class="mfilter" role="radiogroup" aria-label="Show">${[['all', 'All'], ['mine', 'Just mine'], ['shared', 'Shared']].map(([k, t]) => `<label><input type="radio" name="m-filter" value="${k}"${f === k ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>` : ''}<button type="button" class="btn primary madd" data-madd>+ Add</button></div>
    ${shared ? '' : `<button type="button" class="minvite" data-bsetupgo><b>Splitting with a travel buddy?</b><span>Set up shared bills: who paid, who owes who, one-tap settle up.</span></button>`}
    ${f === 'mine' && (cats.length > 1 || planned.length) ? `<div class="xcats">${cats.map(c => `<div class="xcat"><span>${XCATS[c.k].label}</span><i>${c.plan ? `<u style="width:${(c.plan / top * 100).toFixed(1)}%"></u>` : ''}<b style="width:${c.spent ? Math.max(3, c.spent / top * 100).toFixed(1) : 0}%;background:var(--c-${XCATS[c.k].c})"></b></i><em>${rm(c.spent)}${c.plan ? `<small> / ${num(c.plan, 0)} planned</small>` : ''}</em></div>`).join('')}</div>` : ''}
    ${dates.length ? dates.map(d => {
      const rows = listRows.filter(r => r.date === d).sort((a, b) => b.at - a.at);
      const tot = f === 'shared' ? (dayBills(d) ? baht(Math.round(dayBills(d))) : '') : rm(dayMine(d));
      return `<div class="group"><h3>${dayLabel(d)} <span>${tot}</span></h3>${rows.map(r => r.html(view)).join('')}</div>`;
    }).join('') : `<p class="lnote">${f === 'shared' ? 'No shared bills yet.' : 'Nothing spent yet.'} Tap <b>+ Add</b>.</p>`}
    ${f !== 'shared' && planned.length ? `<div class="group xplan"><h3>Planned <span>${rm(spend.sum(planned))}</span></h3>
      <p class="fine">Estimates, just for your budget. Each is replaced by real spending in the same category as you log it.</p>
      ${[...planned].sort((a, b) => spend.mine(b) - spend.mine(a)).map(x => entryRow(x, view)).join('')}</div>` : ''}
    <div class="xset">
      <label class="xrate"><span>Trip budget RM</span><input class="xin" id="m-budget" type="text" inputmode="decimal" value="${budget ? num(budget, 0) : ''}" placeholder="none" aria-label="Trip budget in ringgit"></label>
      <label class="xrate"><span>฿ per RM 1</span><input class="xin" id="m-rate" type="text" inputmode="decimal" value="${num(rate, 2)}" aria-label="Baht per ringgit"></label>
      ${names ? '<button type="button" class="linkbtn" data-bnames>Change names</button>' : ''}
      ${priv.length || shares.length ? '<button type="button" class="btn ghost" data-xcsv>Save my spending as CSV</button>' : ''}
    </div>
    <p class="fine">“Just mine” entries are private: never on the trip code, the Export file or view-only maps${spend.getCode() ? '' : ', and only on this device until you link it under Trip → Devices &amp; sharing'}. ${shared ? `Shared bills: ${bills.billsSyncNote()}` : ''}</p>
  </div>${view.adding || view.edit ? sheetHTML(view, ctx) : ''}`;
}
function headHTML(withWho) {
  const n = bills.names(), me = bills.meIdx();
  return `<button type="button" class="back" data-back>‹ My places</button>
    <div class="ptitle" style="margin-top:6px"><h2 class="swash">Money</h2>${withWho ? `<button type="button" class="bwho" data-bwho aria-label="You are ${esc(n[me])}. Change who uses this device">You: ${esc(n[me])}</button>` : ''}</div>`;
}

/* ---------- the add/edit sheet ---------- */
// What the sheet starts with: an existing entry or bill, a "same again" copy, or a blank one.
function formFrom(view) {
  const me = bills.meIdx(), ref = view.edit || view.again;
  // + Add on the Shared filter starts as a shared bill split in two (what people expect there); elsewhere as just mine.
  const onShared = bills.hasNames() && me != null && (view.mf || getFilter()) === 'shared';
  const blank = { amount: '', cur: spend.lastCurrency(), what: '', cat: 'food', date: view.date || today(), payer: me ?? 0, whose: onShared ? 'even' : 'mine', mineAmt: '', plan: false };
  if (!ref) return blank;
  const [k, id] = ref.split(':');
  let f = null;
  if (k === 'x') {
    const x = spend.entries().find(y => y.id === id);
    if (x) f = { amount: x.amount, cur: x.cur, what: x.what, cat: x.cat, date: x.date, payer: me ?? 0, whose: x.shared ? 'even' : 'mine', mineAmt: '', plan: x.plan };
  } else {
    const b = bills.rows().find(y => y.id === id);
    if (b) f = { amount: b.amount, cur: b.cur, what: b.what, cat: b.cat, date: b.date, payer: b.payer, mineAmt: bills.shareOf(b, me),
      whose: b.split === 'even' ? 'even' : b.split === 'exact' ? 'exact' : b.split === 'p' + me ? 'mine' : 'theirs', plan: false };
  }
  if (!f) return blank;
  return view.again ? { ...f, date: today(), plan: false } : f;
}
function recents() {
  const seen = new Set(), out = [];
  const all = [...spend.entries().filter(x => !x.plan).map(x => ({ ref: 'x:' + x.id, x, at: x.createdAt })),
    ...(bills.hasNames() ? bills.rows().filter(b => b.kind === 'bill').map(b => ({ ref: 'b:' + b.id, x: b, at: b.createdAt })) : [])].sort((a, b) => b.at - a.at);
  for (const r of all) { const k = `${r.x.what.toLowerCase()}|${r.x.amount}|${r.x.cur}`; if (seen.has(k)) continue; seen.add(k); out.push(r); if (out.length === 4) break; }
  return out;
}
function sheetHTML(view) {
  const f = formFrom(view), editing = !!view.edit, two = bills.hasNames() && bills.meIdx() != null;
  const n = bills.names(), me = bills.meIdx(), other = two ? 1 - me : 1, rec = editing ? [] : recents();
  const whose = two ? [['mine', 'Just mine'], ['even', 'Split in two'], ['exact', 'Exact parts'], ['theirs', `All ${esc(n[other])}’s`]] : [['mine', 'Just mine'], ['even', 'Split in two']];
  return `<div class="qsheet-wrap form spend money"><form class="qsheet xadd" data-mform novalidate role="dialog" aria-modal="true" aria-labelledby="m-sheet-t">
    <div class="qhead"><span class="qt" id="m-sheet-t">${editing ? 'Edit' : 'Add money'}</span><button type="button" class="qx" data-mcancel aria-label="Close">×</button></div>
    ${rec.length ? `<div class="xagain"><span class="eyebrow">Same again</span><div class="qchips wrap">${rec.map(r => `<button type="button" class="tchip" data-magain="${r.ref}">${esc(r.x.what || catOf(r.x.cat).label)} · ${money(r.x.amount, r.x.cur)}</button>`).join('')}</div></div>` : ''}
    <div class="qamt"><input class="xin qbig" id="m-amount" type="text" inputmode="decimal" placeholder="0" value="${esc(f.amount)}" aria-label="Full amount" autocomplete="off">
      <div class="qchips" role="radiogroup" aria-label="Currency">${[['THB', '฿ Baht'], ['MYR', 'RM']].map(([v, t]) => `<label><input type="radio" name="m-cur" value="${v}"${f.cur === v ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
    <input class="xin" id="m-what" type="text" placeholder="What was it? (optional)" value="${esc(f.what)}" maxlength="80" aria-label="What was it">
    ${two ? `<fieldset class="bseg"><legend class="l">Who paid?</legend>${[me, other].map(i => `<label><input type="radio" name="m-payer" value="${i}"${f.payer === i ? ' checked' : ''}><span>${i === me ? 'Me' : esc(n[i])}</span></label>`).join('')}</fieldset>` : ''}
    <div><span class="l">Whose is it?</span><div class="qchips wrap" role="radiogroup" aria-label="Whose is it">${whose.map(([k, t]) => `<label><input type="radio" name="m-whose" value="${k}"${f.whose === k ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
    <div class="bexact" id="m-exact"${f.whose === 'exact' ? '' : ' hidden'}><label class="l" for="m-share">My part <small class="opt">${two ? esc(n[other]) : 'the other person'} gets the rest</small></label>
      <input class="xin" id="m-share" type="text" inputmode="decimal" placeholder="e.g. 180" value="${f.whose === 'exact' ? esc(f.mineAmt) : ''}" autocomplete="off"></div>
    <div class="qchips wrap" role="radiogroup" aria-label="Category">${Object.keys(XCATS).map(k => `<label><input type="radio" name="m-cat" value="${k}"${f.cat === k ? ' checked' : ''}><span>${XCATS[k].label}</span></label>`).join('')}</div>
    <label class="qdate"><span>Date</span><input class="xin" id="m-date" type="date" value="${esc(f.date)}"></label>
    <label class="xchk"><input type="checkbox" id="m-plan"${f.plan ? ' checked' : ''}><span>Planned, not spent yet <small>an estimate for your budget</small></span></label>
    <p class="fine mwhere" id="m-where"></p>
    <div class="row qbtns"><button type="button" class="btn ghost" data-mcancel>Cancel</button><button type="submit" class="btn primary">${editing ? 'Save changes' : 'Add'}</button></div>
    ${editing ? `<p class="fine"><button type="button" class="linkbtn sm" data-magain="${esc(view.edit)}">Same again today</button> adds a copy, dated today.</p>` : ''}
  </form></div>`;
}
// Where the entry will go, under the buttons, so it's never a surprise.
function routeOf(form) {
  const two = bills.hasNames() && bills.meIdx() != null, me = bills.meIdx();
  const pick = n => form.querySelector(`[name="${n}"]:checked`)?.value;
  const whose = pick('m-whose') || 'mine', plan = form.querySelector('#m-plan')?.checked, payer = two ? +(pick('m-payer') ?? me) : me;
  if (plan || !two) return { to: 'mine', whose, plan, payer };
  return { to: payer === me && whose === 'mine' ? 'mine' : 'bill', whose, plan, payer };
}
function whereText(form) {
  const r = routeOf(form), n = bills.names(), me = bills.meIdx();
  if (r.plan && !['mine', 'even'].includes(r.whose)) return 'Planned entries can be just yours or split in two.';
  if (r.to === 'mine') return r.whose === 'even' ? 'Private: half counts as yours. Nobody else sees it.' : 'Private: only you see it.';
  return `Shared bill: ${n[1 - me]} sees it and it counts in who owes who.`;
}
export function refreshWhere() {
  const form = document.querySelector('[data-mform]'), el = document.querySelector('#m-where'); if (!form || !el) return;
  el.textContent = whereText(form);
  const ex = document.querySelector('#m-exact'), w = form.querySelector('[name="m-whose"]:checked')?.value; if (ex) ex.hidden = w !== 'exact';
}

/* ---------- events ---------- */
export function onSubmit(form, ctx) {
  const q = id => form.querySelector(id), v = ctx.view, me = bills.meIdx();
  const amount = parseNum(q('#m-amount').value);
  if (!isFinite(amount) || amount <= 0) { ctx.toast('Type the amount first'); q('#m-amount').focus(); return; }
  const r = routeOf(form), pick = n => form.querySelector(`[name="${n}"]:checked`)?.value;
  if (r.plan && !['mine', 'even'].includes(r.whose)) { ctx.toast('Planned entries can be just yours or split in two'); return; }
  const base = { amount, cur: pick('m-cur') || spend.lastCurrency(), what: q('#m-what').value, cat: pick('m-cat') || 'misc', date: q('#m-date').value };
  const [k, id] = (v.edit || ':').split(':');
  let saved;
  if (r.to === 'mine') {
    saved = spend.saveEntry({ ...base, shared: r.whose === 'even', plan: r.plan }, k === 'x' ? id : null);
    if (saved && k === 'b') bills.deleteBill(id);           // was a shared bill, now just mine
  } else {
    let share0 = 0, split = r.whose === 'even' ? 'even' : r.whose === 'mine' ? 'p' + me : r.whose === 'theirs' ? 'p' + (1 - me) : 'exact';
    if (split === 'exact') {
      const mineAmt = parseNum(q('#m-share').value);
      if (!q('#m-share').value.trim() || !isFinite(mineAmt) || mineAmt < 0 || mineAmt > amount) { ctx.toast('Your part should be between 0 and the full amount'); q('#m-share').focus(); return; }
      share0 = me === 0 ? mineAmt : amount - mineAmt;
    }
    saved = bills.saveBill({ ...base, kind: 'bill', payer: r.payer, split, share0 }, k === 'b' ? id : null);
    if (saved && k === 'x') spend.deleteEntry(id);           // was private, now shared
  }
  if (!saved) return;
  v.edit = null; v.adding = false; v.again = null; v.settle = false; v.date = null;
  ctx.toast(k ? 'Saved' : r.to === 'mine' ? (r.plan ? `Planned ${money(amount, base.cur)}` : `Added ${money(amount, base.cur)}`) : `Added ${money(amount, base.cur)} to shared bills`);
  ctx.rerender();
}

// Returns true when the click belonged to this screen.
export function onClick(t, ctx) {
  const v = ctx.view;
  if (t.closest('[data-madd]')) { v.date = null; v.adding = true; v.edit = null; v.again = null; v.settle = false; ctx.rerender(); refreshWhere(); document.querySelector('#m-amount')?.focus({ preventScroll: true }); return true; }
  const ed = t.closest('[data-medit]');
  if (ed) { v.edit = ed.dataset.medit; v.adding = false; v.again = null; v.settle = false; ctx.rerender(); refreshWhere(); return true; }
  const ag = t.closest('[data-magain]');
  if (ag) { v.again = ag.dataset.magain; v.adding = true; v.edit = null; ctx.rerender(); refreshWhere(); return true; }
  if (t.closest('[data-mcancel]')) { v.date = null; v.edit = null; v.adding = false; v.again = null; v.settle = false; ctx.rerender(); return true; }
  const del = t.closest('[data-mdel]');
  if (del) {
    const [k, id] = del.dataset.mdel.split(':'), row = del.closest('.xrow');
    if (row?.dataset.leaving) return true;
    if (row) row.dataset.leaving = '1';
    // the row fades off, then the list closes up (js/motion.js)
    (ctx.leave ? ctx.leave(row) : Promise.resolve()).then(() => {
      const undo = k === 'x' ? spend.deleteEntry(id) : bills.deleteBill(id);
      if (v.edit === del.dataset.mdel) v.edit = null;
      ctx.flip?.(); ctx.rerender();
      if (undo) ctx.toastAction('Deleted', 'Undo', () => { undo(); ctx.flip?.(); ctx.rerender(); });
    });
    return true;
  }
  if (t.closest('[data-msettle]')) { v.settle = true; ctx.rerender(); return true; }
  if (t.closest('[data-msettleyes]')) {
    const amt = bills.settleNow();
    v.settle = false; ctx.rerender();
    if (amt) { ctx.toast('Settled up. All square.'); bills.countDown(document.querySelector('.money .mbal'), Math.round(amt)); ctx.celebrate?.(); }
    return true;
  }
  if (t.closest('[data-xcsv]')) { spend.downloadCSV(); ctx.toast('Your spending saved as a CSV file'); return true; }
  return false;
}
export function onChange(t, ctx) {
  if (t.name === 'm-filter') { ctx.view.mf = t.value; setFilter(t.value); ctx.rerender(); return true; }
  if (t.closest?.('[data-mform]')) { refreshWhere(); return true; }
  if (t.id === 'm-rate') {
    const r = parseNum(t.value);
    if (isFinite(r) && r > 0.01 && r < 1000) { const x = Math.round(r * 1000) / 1000; spend.setRate(x); if (bills.hasNames()) bills.setRate(x); ctx.toast(`Baht now converts at ${num(x, 2)} per RM${bills.hasNames() ? ', for both of you' : ''}`); }
    else ctx.toast('That rate doesn’t look right');
    keepForm(ctx.rerender); return true;
  }
  if (t.id === 'm-budget') {
    const b = t.value.trim() ? parseNum(t.value) : 0;
    if (isFinite(b) && b >= 0 && b < 1e7) { spend.setBudget(b); ctx.toast(b ? `Trip budget set to ${rm(Math.round(b))}` : 'Trip budget removed'); }
    else ctx.toast('That budget doesn’t look right');
    keepForm(ctx.rerender); return true;
  }
  return false;
}
// Re-render (e.g. after a sync) without losing what is being typed in the sheet.
export function keepForm(rerender) {
  const ids = ['m-amount', 'm-what', 'm-share', 'm-date', 'b-n0', 'b-n1'], radios = ['m-cur', 'm-payer', 'm-whose', 'm-cat'];
  const vals = ids.map(id => document.getElementById(id)?.value), picked = radios.map(n => document.querySelector(`[name="${n}"]:checked`)?.value);
  const plan = document.getElementById('m-plan')?.checked, focus = document.activeElement?.id;
  rerender();
  ids.forEach((id, i) => { const el = document.getElementById(id); if (el && vals[i] != null) el.value = vals[i]; });
  radios.forEach((n, i) => { if (picked[i] != null) { const el = document.querySelector(`[name="${n}"][value="${picked[i]}"]`); if (el) el.checked = true; } });
  const pl = document.getElementById('m-plan'); if (pl && plan != null) pl.checked = plan;
  refreshWhere();
  if (ids.includes(focus)) document.getElementById(focus)?.focus();
}
