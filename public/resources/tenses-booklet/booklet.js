(() => {
'use strict';
const BOOK = 'tenses';
const $ = (s, r) => (r || document).querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let mode = 'choose'; try { mode = localStorage.getItem('tenses-booklet-mode') === 'type' ? 'type' : 'choose'; } catch (e) {}
const SH = {};
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let D, role = null, myName = '', P = {}, A = {}, cur = '', tab = 'book', saveOK = true, lastInput = null;
const timers = {};
const LSK = 'tenses-booklet-guest';

/* ---------- answer matching ---------- */
const stripAcc = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const norm = (s) => String(s || '').toLowerCase().replace(/[’ʼ‘`´]/g, "'").replace(/œ/g, 'oe').replace(/\s+/g, ' ')
  .replace(/\s+([!?:;,.])/g, '$1').replace(/[.!?]+$/g, '').replace(/^✓\s*/, '✓').trim();
function variants(a) {
  // "levé(e)" -> levé / levée ; "(les cheveux)" optional ; "(or celle-ci)" optional
  let out = [a];
  const re = /(\S)?\(([^()]*)\)/;
  for (let guard = 0; guard < 6; guard++) {
    const next = [];
    let changed = false;
    for (const v of out) {
      const m = re.exec(v);
      if (!m) { next.push(v); continue; }
      changed = true;
      const inner = m[2].replace(/^or\s+/, '');
      const attached = m[1] !== undefined;
      next.push(v.replace(re, (x, p) => (p || '')));
      next.push(v.replace(re, (x, p) => (p || '') + (attached ? inner : ' ' + inner)));
      if (!attached) next.push(v.replace(re, '').replace(/\s+/g, ' '));
    }
    out = next;
    if (!changed) break;
  }
  out.push(a);
  return out.map((v) => v.replace(/\s+/g, ' ').trim());
}
function grade(val, alts) {
  const v = norm(val);
  if (!v) return 0;
  let acc = false;
  for (const a of alts) for (const x of variants(a)) {
    const n = norm(x);
    if (n === v) return 1;
    if (stripAcc(n) === stripAcc(v)) acc = true;
  }
  return acc ? 2 : -1; // 1 ok, 2 ok but check accents, -1 wrong, 0 empty
}

/* ---------- helpers on the data ---------- */
const exIds = () => D.groups.flatMap((g) => g.blocks.filter((b) => b.t === 'e').map((b) => b.id));
const scorable = (e) => e.kind !== 'write';
function unitOf(g) { return D.units[g.unit] || ''; }

/* ---------- storage ---------- */
function loadGuest() { try { const j = JSON.parse(localStorage.getItem(LSK) || '{}'); P = j.P || {}; } catch (e) { P = {}; } }
function saveGuest() { try { localStorage.setItem(LSK, JSON.stringify({ P })); } catch (e) {} }
function queueSave(id) {
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => flush(id), 1100);
}
async function flush(id) {
  clearTimeout(timers[id]);
  const p = P[id]; if (!p) return;
  if (role === 'student') {
    try {
      const r = await fetch('/api/student/booklet', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: BOOK, ex: id, s: p.s, t: p.t, d: p.d ? 1 : 0, a: p.a }) });
      saveOK = r.ok;
    } catch (e) { saveOK = false; }
    paintWho();
  } else if (!role) saveGuest();
}
addEventListener('pagehide', () => { Object.keys(timers).forEach((id) => { if (timers[id]) flush(id); }); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Object.keys(timers).forEach((id) => { if (timers[id]) flush(id); }); });

/* ---------- exercise state + scoring ---------- */
function collect(id, card) {
  const e = D.ex[id];
  const a = {};
  if (e.kind === 'write') {
    const ta = $('textarea', card); a.text = ta ? ta.value : '';
    a.ticks = [...card.querySelectorAll('.chk input')].map((c) => (c.checked ? 1 : 0));
    a.done = card.dataset.done === '1' ? 1 : 0;
    return a;
  }
  if (e.kind === 'story') {
    a.v = [...card.querySelectorAll('.blank')].map((i) => i.value);
    return a;
  }
  a.v = e.items.map((it, k) => {
    const row = card.querySelector('.it[data-k="' + k + '"]');
    return [...row.querySelectorAll('input')].map((i) => i.value);
  });
  return a;
}
function evalItem(e, it, vals) {
  if (it.free) { const has = !!String((vals || [])[0] || '').trim(); return { st: has ? 3 : 0, parts: [has ? 3 : 0] }; }
  const parts = it.in.map((inp, j) => grade((vals || [])[j] || '', inp.a));
  if (parts.some((p) => p === 0)) return { st: 0, parts };
  if (parts.some((p) => p === -1)) return { st: -1, parts };
  return { st: parts.some((p) => p === 2) ? 2 : 1, parts };
}
function summarize(id, a) {
  const e = D.ex[id];
  if (e.kind === 'write') {
    const w = (a.text || '').trim().split(/\s+/).filter(Boolean).length;
    return { s: 0, t: 0, d: !!a.done && w >= (e.min || 0) };
  }
  if (e.kind === 'story') {
    const gaps = e.story.filter((x) => x.n);
    let s = 0, filled = 0;
    gaps.forEach((g, k) => { const v = (a.v || [])[k] || ''; if (v.trim()) filled++; const r = grade(v, g.a); if (r > 0) s++; });
    return { s, t: gaps.length, d: filled === gaps.length };
  }
  let s = 0, answered = 0;
  e.items.forEach((it, k) => { const r = evalItem(e, it, (a.v || [])[k]); if (r.st === 1 || r.st === 2) s++; if (r.st !== 0) answered++; });
  return { s, t: e.items.filter((it) => !it.free).length, d: answered === e.items.length };
}

/* ---------- painting ---------- */
function syncChips(row) {
  const inputs = [...row.querySelectorAll('input')];
  row.querySelectorAll('.chips[data-j]').forEach((g) => {
    const inp = inputs[+g.dataset.j];
    g.querySelectorAll('.chip').forEach((c) => {
      const on = inp && inp.value !== '' && c.dataset.v === inp.value;
      c.classList.toggle('on', on);
      c.classList.toggle('ok', on && inp.classList.contains('ok'));
      c.classList.toggle('bad', on && inp.classList.contains('bad'));
    });
  });
}
function paintItem(e, it, row, vals, final) {
  const r = evalItem(e, it, vals);
  row.querySelectorAll('.fb').forEach((x) => x.remove());
  const inputs = [...row.querySelectorAll('input')];
  inputs.forEach((inp, j) => {
    inp.classList.remove('ok', 'bad', 'acc');
    const p = r.parts[j];
    if (p === 1) inp.classList.add('ok');
    else if (p === 2) inp.classList.add('ok', 'acc');
    else if (p === -1 && final) inp.classList.add('bad');
  });
  if (it.free) {
    if (final && r.st === 3) row.querySelector('.body').insertAdjacentHTML('beforeend', '<div class="fb mod">Model answer: <b>' + esc(it.free === 1 ? it.in[0].a[0] : it.free) + '</b></div>');
    syncChips(row); return r;
  }
  if (final) {
    const wrong = [], accs = [];
    r.parts.forEach((p, j) => { if (p === -1) wrong.push(it.in[j].a.filter((x) => !/^✓$/.test(x)).slice(0, 2).join(' / ')); if (p === 2) accs.push(1); });
    if (wrong.length) row.querySelector('.body').insertAdjacentHTML('beforeend', '<div class="fb">Answer: <b>' + esc(wrong.join('  ·  ')) + '</b></div>');
    else if (accs.length) row.querySelector('.body').insertAdjacentHTML('beforeend', '<div class="fb acc">Right! Check your accents.</div>');
  }
  syncChips(row);
  return r;
}
function paintCard(id, card, final) {
  const e = D.ex[id];
  const a = collect(id, card);
  if (e.kind === 'items') e.items.forEach((it, k) => paintItem(e, it, card.querySelector('.it[data-k="' + k + '"]'), a.v[k], final));
  if (e.kind === 'story') {
    const gaps = e.story.filter((x) => x.n);
    card.querySelectorAll('.blank').forEach((inp, k) => {
      inp.classList.remove('ok', 'bad', 'acc');
      const r = grade(inp.value, gaps[k].a);
      if (r > 0) { inp.classList.add('ok'); if (r === 2) inp.classList.add('acc'); } else if (r === -1 && final) inp.classList.add('bad');
    });
    card.querySelectorAll('.fb').forEach((x) => x.remove());
    if (final) {
      const wrong = [];
      gaps.forEach((g, k) => { if (grade(card.querySelectorAll('.blank')[k].value, g.a) === -1) wrong.push('(' + g.n + ') ' + g.a[0]); });
      if (wrong.length) card.querySelector('.ex-b').insertAdjacentHTML('beforeend', '<div class="fb">Answers to fix: <b>' + esc(wrong.join('  ·  ')) + '</b></div>');
    }
  }
  const sm = summarize(id, a);
  const st = $('.ex-s', card);
  if (e.kind === 'write') { st.textContent = sm.d ? 'Done ✓' : ''; st.className = 'ex-s' + (sm.d ? ' full' : ''); }
  else if (sm.t === 0) { st.textContent = sm.d ? 'Done ✓' : ''; st.className = 'ex-s' + (sm.d ? ' full' : ''); }
  else { st.textContent = sm.s + ' / ' + sm.t; st.className = 'ex-s' + (sm.s === sm.t ? ' full' : ''); }
  return { a, sm };
}
function persist(id, card, final) {
  const { a, sm } = paintCard(id, card, final);
  const had = P[id];
  const any = (a.text || '').trim() !== '' || (a.ticks || []).some((x) => x) || (a.v || []).some((x) => (Array.isArray(x) ? x.some((y) => y !== '') : String(x).trim() !== ''));
  if (!any && !had) return;
  P[id] = { s: sm.s, t: sm.t, d: sm.d ? 1 : 0, a, u: Date.now() };
  paintNav(); paintTop();
  queueSave(id);
}

/* ---------- rendering of one exercise ---------- */
function txt(q) {
  return esc(q).replace(/\[\[(.+?)\]\]/g, '<u>$1</u>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}
function widthFor(alts) { const n = Math.max(...alts.map((x) => x.length)); return Math.max(5, Math.min(34, n + 2)); }
const typedInp = (inp, j, cls) => '<input class="' + cls + '" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"' + (cls === 'blank' ? ' style="width:' + widthFor(inp.a) + 'ch"' : '') + ' data-j="' + j + '">';
function chipsHTML(id, k, j, o, lab) {
  SH[id] = SH[id] || {}; SH[id][k + '_' + j] = SH[id][k + '_' + j] || shuffle(o);
  const arr = SH[id][k + '_' + j];
  const long = arr.some((x) => x.length > 26);
  return (lab ? '<span class="lab">' + esc(lab) + '</span>' : '') + '<div class="chips' + (long ? ' long' : '') + '" data-j="' + j + '">' + arr.map((x) => '<button type="button" class="chip" data-v="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div><input type="hidden" data-j="' + j + '">';
}
function itemHTML(e, it, k) {
  const id = e.id;
  let h = '<div class="it" data-k="' + k + '"><span class="num">' + it.n + '</span><div class="body">';
  const parts = it.q.split('____');
  const choose = (inp) => inp.o && (mode === 'choose' || it.mc);
  const ng = parts.length - 1;
  h += parts.map((p, i) => '<span class="t">' + txt(p) + '</span>' + (i < ng ? (choose(it.in[i] || it.in[0]) ? '<b>' + (ng > 1 ? '(' + (i + 1) + ') ' : '') + '____</b>' : typedInp(it.in[i] || it.in[0], i, 'blank')) : '')).join('');
  it.in.forEach((inp, j) => {
    const inGap = j < ng && ng > 0;
    if (choose(inp)) h += chipsHTML(id, k, j, inp.o, inp.lab || (it.in.length > 1 ? 'Blank ' + (j + 1) : ''));
    else if (!inGap) h += (inp.lab ? '<span class="lab">' + esc(inp.lab) + '</span>' : '') + typedInp(inp, j, 'line');
  });
  return h + '</div></div>';
}
function exHTML(id) {
  const e = D.ex[id];
  let h = '<section class="ex" id="ex-' + id + '" data-id="' + id + '"><div class="ex-h"><span class="badge">' + esc(id) + '</span><div class="ex-t">' + esc(e.title) + (e.exam ? ' <span class="pill">Exam style</span>' : '') + '</div><span class="ex-s"></span></div>';
  h += '<div class="ex-i">' + esc(e.instr || '') + '</div><div class="ex-b">';
  if (e.kind === 'items') h += e.items.map((it, k) => itemHTML(e, it, k)).join('');
  else if (e.kind === 'story') {
    h += '<div class="story">' + e.story.map((s) => s.n ? '<span class="sg"><span class="sn">' + s.n + '</span>' + (mode === 'choose' && s.o ? '<select class="blank sel"><option value="">…</option>' + shuffle(s.o).map((x) => '<option value="' + esc(x) + '">' + esc(x) + '</option>').join('') + '</select>' : '<input class="blank" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:' + widthFor(s.a.concat(['xxxxxx'])) + 'ch">') + '<span class="hint">' + esc(s.h) + '</span></span>' : esc(s.t)).join('') + '</div>';
  } else {
    h += '<textarea class="wr" placeholder="Write here…" aria-label="your writing"></textarea><div class="fb wc"></div>';
    if (e.checks && e.checks.length) h += '<div style="margin-top:6px">' + e.checks.map((c, i) => '<label class="chk"><input type="checkbox" data-i="' + i + '"> ' + esc(c) + '</label>').join('') + '</div>';
    h += '<div class="note" hidden></div>';
  }
  h += '</div><div class="bar"><span class="msg"></span>';
  if (e.kind === 'write') h += '<button type="button" class="btn pri" data-act="done">Mark as finished</button>';
  else h += '<button type="button" class="btn" data-act="clear">Start again</button><button type="button" class="btn pri" data-act="check">Check answers</button>';
  return h + '</div></section>';
}
function restore(id, card) {
  const e = D.ex[id], p = P[id], a = p && p.a;
  if (!a) { paintCard(id, card, false); return; }
  if (e.kind === 'write') {
    $('textarea', card).value = a.text || '';
    card.querySelectorAll('.chk input').forEach((c, i) => { c.checked = !!(a.ticks || [])[i]; });
    if (a.done) { card.dataset.done = '1'; const n = $('.note', card); n.hidden = false; n.textContent = 'Model note: ' + e.note; $('[data-act=done]', card).textContent = 'Finished ✓'; }
    wc(card);
  } else if (e.kind === 'story') {
    card.querySelectorAll('.blank').forEach((i, k) => { const v = (a.v || [])[k] || ''; if (i.tagName === 'SELECT' && v && ![...i.options].some((o) => o.value === v)) { const o = document.createElement('option'); o.value = v; o.textContent = v; i.appendChild(o); } i.value = v; });
  } else {
    e.items.forEach((it, k) => {
      const row = card.querySelector('.it[data-k="' + k + '"]'), v = (a.v || [])[k] || [];
      row.querySelectorAll('input').forEach((i, j) => { i.value = v[j] || ''; });
    });
  }
  paintCard(id, card, false);
}
function wc(card) {
  const e = D.ex[card.dataset.id];
  const w = ($('textarea', card).value.trim().split(/\s+/).filter(Boolean).length);
  const f = $('.wc', card);
  f.textContent = w + ' words' + (e.min ? ' · aim for at least ' + e.min : '');
}

/* ---------- groups / navigation ---------- */
function groupProgress(g) {
  const ids = g.blocks.filter((b) => b.t === 'e').map((b) => b.id);
  if (!ids.length) return null;
  return Math.round(100 * ids.filter((i) => P[i] && P[i].d).length / ids.length);
}
function navHTML() {
  let h = '', last = null;
  D.groups.forEach((g) => {
    if (g.unit !== last) { last = g.unit; h += '<h4>' + esc(unitOf(g)) + '</h4>'; }
    const p = groupProgress(g);
    h += '<a data-g="' + g.id + '" class="' + (g.id === cur ? 'on' : '') + '"><span class="n">' + (g.id === 'intro' ? '★' : g.id) + '</span><span class="t">' + esc(g.title) + '</span>' + (p === null ? '<span class="ring none"></span>' : '<span class="ring" style="--p:' + p + '"></span>') + '</a>';
  });
  return h;
}
function paintNav() { const n = $('.nav'); if (n) { const sc = n.scrollTop; n.innerHTML = navHTML(); n.scrollTop = sc; } }
function overall() {
  const ids = exIds(); const d = ids.filter((i) => P[i] && P[i].d).length;
  return { d, n: ids.length, pct: Math.round(100 * d / ids.length) };
}
function paintTop() { const o = overall(); const el = $('#prog'); if (el) el.textContent = o.d + ' / ' + o.n + ' exercises done'; }
function paintWho() {
  const el = $('#who'); if (!el) return;
  if (role === 'student') el.innerHTML = '<span class="dot' + (saveOK ? '' : ' off') + '"></span>' + esc(myName) + (saveOK ? ' · saved' : ' · not saved yet');
  else if (role === 'teacher') el.innerHTML = '<span class="dot off"></span>Teacher preview · nothing is saved';
  else el.innerHTML = '<span class="dot off"></span>Guest · saved on this phone only';
}
function showGroup(id, noScroll) {
  const g = D.groups.find((x) => x.id === id) || D.groups[0];
  cur = g.id; try { localStorage.setItem('tenses-booklet-last', cur); } catch (e) {}
  history.replaceState(null, '', '#g=' + encodeURIComponent(cur));
  const i = D.groups.indexOf(g);
  let h = '<div class="ghead"><h2>' + (g.id === 'intro' ? 'Welcome' : esc(g.id + '  ' + g.title)) + '</h2><small>' + esc(unitOf(g)) + '</small>' + (g.blocks.some((b) => b.t === 'e') ? '<span class="modes" role="group" aria-label="How to answer"><span>Answer by</span><button type="button" data-mode="choose" aria-pressed="' + (mode === 'choose') + '">Choosing</button><button type="button" data-mode="type" aria-pressed="' + (mode === 'type') + '">Typing</button></span>' : '') + '</div>';
  g.blocks.forEach((b) => { h += b.t === 'i' ? '<img class="pg-img" loading="lazy" src="pages/' + b.s + '" width="' + b.w + '" height="' + b.h + '" alt="Booklet page">' : exHTML(b.id); });
  h += '<div class="pager"><button class="btn" data-go="' + (i - 1) + '"' + (i ? '' : ' disabled') + '>← Previous</button><button class="btn pri" data-go="' + (i + 1) + '"' + (i < D.groups.length - 1 ? '' : ' disabled') + '>Next →</button></div>';
  $('.page').innerHTML = h;
  g.blocks.filter((b) => b.t === 'e').forEach((b) => restore(b.id, document.getElementById('ex-' + b.id)));
  paintNav();
  $('.nav').classList.remove('open');
  if (!noScroll) scrollTo(0, 0);
}

/* ---------- main screens ---------- */
function shellHTML() {
  return '<div class="top"><div class="in wrap"><a class="back" href="../grammar-practice/">← Grammar practice</a><div class="brand">Verbs &amp; Tenses · Grammar Booklet<small>Learn French with Haresh Sir</small></div>' +
    '<span class="who" id="who"></span><span class="who" id="prog"></span>' +
    '<button class="btn navbtn" id="navbtn">☰ Lessons</button>' +
    '<div class="tabs"><button class="btn" id="tBook" aria-pressed="true">Booklet</button>' + (role === 'teacher' ? '<button class="btn" id="tRep" aria-pressed="false">Class report</button>' : '') + '</div></div></div>' +
    (role ? '' : '<div class="banner wrap">You are not signed in, so your answers are saved on this phone only. <a href="/">Sign in with your student login</a> so your teacher can see your progress.</div>') +
    '<div class="shell wrap" id="shell"><nav class="nav" aria-label="Lessons"></nav><main class="page"></main></div><div class="wrap" id="report" hidden style="max-width:1180px;margin:18px auto 80px"></div>';
}
async function init() {
  try { D = await (await fetch('data.json?v=1')).json(); } catch (e) { $('#app').innerHTML = '<p style="padding:20px">Could not load the booklet. Please try again.</p>'; return; }
  try { const m = await (await fetch('/api/me', { credentials: 'same-origin' })).json(); role = m.role || null; myName = m.name || ''; } catch (e) { role = null; }
  if (role === 'student') {
    try { const r = await fetch('/api/student/booklet?b=' + BOOK, { credentials: 'same-origin' }); if (r.ok) { const j = await r.json(); Object.keys(j.exs).forEach((k) => { P[k] = j.exs[k]; }); } } catch (e) {}
  } else if (!role) loadGuest();
  $('#app').innerHTML = shellHTML();
  paintWho(); paintTop();
  const hashG = decodeURIComponent((location.hash.match(/g=([^&]+)/) || [])[1] || '');
  let start = hashG; try { start = start || localStorage.getItem('tenses-booklet-last') || ''; } catch (e) {}
  showGroup(start, true);
  bind();
}
function bind() {
  const app = $('#app');
  app.addEventListener('click', (ev) => {
    const t = ev.target;
    const a = t.closest('.nav a'); if (a) { showGroup(a.dataset.g); return; }
    if (t.closest('#navbtn')) { $('.nav').classList.toggle('open'); return; }
    const mb = t.closest('[data-mode]'); if (mb) { mode = mb.dataset.mode; try { localStorage.setItem('tenses-booklet-mode', mode); } catch (e) {} Object.keys(SH).forEach((k) => delete SH[k]); showGroup(cur, true); return; }
    const go = t.closest('[data-go]'); if (go && !go.disabled) { showGroup(D.groups[+go.dataset.go].id); return; }
    if (t.closest('#tBook')) { setTab('book'); return; }
    if (t.closest('#tRep')) { setTab('rep'); return; }
    const img = t.closest('.pg-img'); if (img) { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = '<img src="' + img.src + '" alt="">'; z.onclick = () => z.remove(); document.body.appendChild(z); return; }
    const chip = t.closest('.chip');
    if (chip) {
      const row = chip.closest('.it'), card = chip.closest('.ex');
      const g = chip.closest('.chips'), inp = row.querySelectorAll('input')[+g.dataset.j];
      inp.value = chip.dataset.v;
      const id = card.dataset.id, e = D.ex[id], k = +row.dataset.k;
      persist(id, card, false);
      paintItem(e, e.items[k], row, collect(id, card).v[k], true); return;
    }
    const btn = t.closest('[data-act]');
    if (btn) {
      const card = btn.closest('.ex'), id = card.dataset.id, e = D.ex[id];
      if (btn.dataset.act === 'check') { persist(id, card, true); const sm = summarize(id, collect(id, card)); card.querySelector('.msg').textContent = sm.s === sm.t ? 'Perfect! ' + sm.s + ' / ' + sm.t : sm.s + ' / ' + sm.t + ' right. Fix the red ones and check again.'; }
      if (btn.dataset.act === 'clear') { card.querySelectorAll('input,select').forEach((i) => { i.value = ''; }); card.querySelectorAll('.chip').forEach((c) => c.classList.remove('on', 'ok', 'bad')); card.querySelectorAll('.fb').forEach((x) => x.remove()); delete P[id]; paintCard(id, card, false); card.querySelector('.msg').textContent = ''; P[id] = { s: 0, t: summarize(id, collect(id, card)).t, d: 0, a: collect(id, card), u: Date.now() }; paintNav(); paintTop(); queueSave(id); }
      if (btn.dataset.act === 'done') {
        const w = $('textarea', card).value.trim().split(/\s+/).filter(Boolean).length;
        if (w < (e.min || 1)) { card.querySelector('.msg').textContent = 'Write a little more first (at least ' + (e.min || 1) + ' words).'; return; }
        card.dataset.done = '1'; btn.textContent = 'Finished ✓'; const n = $('.note', card); n.hidden = false; n.textContent = 'Model note: ' + e.note; card.querySelector('.msg').textContent = '';
        persist(id, card, true);
      }
    }
  });
  app.addEventListener('input', (ev) => {
    const card = ev.target.closest('.ex'); if (!card) return;
    const id = card.dataset.id;
    if (ev.target.matches('textarea')) wc(card);
    persist(id, card, false);
  });
  app.addEventListener('change', (ev) => { const card = ev.target.closest('.ex'); if (card && ev.target.matches('.chk input')) persist(card.dataset.id, card, false); });
  app.addEventListener('focusout', (ev) => {
    const inp = ev.target; if (!inp.matches || !inp.matches('input.blank,input.line,select.blank')) return;
    const card = inp.closest('.ex'); if (!card) return;
    const id = card.dataset.id, e = D.ex[id];
    if (e.kind === 'items') { const row = inp.closest('.it'); const k = +row.dataset.k; const v = collect(id, card).v[k]; if (v.every((x) => x.trim())) paintItem(e, e.items[k], row, v, true); }
    else if (e.kind === 'story') paintCard(id, card, false);
  });
  app.addEventListener('focusin', (ev) => {
    const fr = $('#fr');
    if (ev.target.matches && ev.target.matches('input.blank,input.line,textarea.wr')) { lastInput = ev.target; fr.hidden = false; }
    else if (!ev.target.closest('#fr')) fr.hidden = true;
  });
  const fr = $('#fr');
  'é è ê à â ç î ï ô ù û ë œ \u2019'.split(' ').forEach((c) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c; b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', () => { if (!lastInput) return; const i = lastInput, s = i.selectionStart || 0, en = i.selectionEnd || 0; i.value = i.value.slice(0, s) + c + i.value.slice(en); i.setSelectionRange(s + 1, s + 1); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); }); fr.appendChild(b); });
}

/* ---------- teacher report ---------- */
function setTab(t) {
  tab = t;
  $('#tBook').setAttribute('aria-pressed', t === 'book'); const r = $('#tRep'); if (r) r.setAttribute('aria-pressed', t === 'rep');
  $('#shell').hidden = t !== 'book'; $('#report').hidden = t !== 'rep';
  if (t === 'rep') loadReport();
}
let REP = null, repClass = 0, repSort = 'name', repOpen = null;
async function loadReport() {
  const box = $('#report'); box.innerHTML = '<p>Loading the report…</p>';
  try { const r = await fetch('/api/teacher/booklet-report?b=' + BOOK, { credentials: 'same-origin' }); if (!r.ok) throw 0; REP = await r.json(); } catch (e) { box.innerHTML = '<p>Could not load the report. Please sign in as teacher and try again.</p>'; return; }
  drawReport();
}
const DAY = 864e5;
function stu(s) {
  const ids = exIds(); let done = 0, sc = 0, tt = 0;
  ids.forEach((i) => { const x = s.exs[i]; if (!x) return; if (x.d) done++; if (x.t) { sc += x.s; tt += x.t; } });
  const ago = s.last ? (REP.now - s.last) / DAY : null;
  const status = s.last === null ? 'Not started' : ago <= 4 ? 'On track' : ago <= 10 ? 'Slowing' : 'Inactive';
  return { s, done, n: ids.length, pct: Math.round(100 * done / ids.length), avg: tt ? Math.round(100 * sc / tt) : null, days: s.days, last: s.last, status };
}
const fmtAgo = (t) => { if (!t) return 'never'; const d = Math.floor((REP.now - t) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const tagC = { 'On track': 'g', Slowing: 'w', Inactive: 'o', 'Not started': 'n' };
function drawReport() {
  const box = $('#report');
  if (!REP.classes.length) { box.innerHTML = '<p>No students yet. When your classes have students, their progress appears here.</p>'; return; }
  const cl = REP.classes[repClass] || REP.classes[0];
  let rows = cl.students.map(stu);
  const started = rows.filter((r) => r.last);
  const avgPct = rows.length ? Math.round(rows.reduce((a, r) => a + r.pct, 0) / rows.length) : 0;
  const sc = started.filter((r) => r.avg !== null);
  const avgSc = sc.length ? Math.round(sc.reduce((a, r) => a + r.avg, 0) / sc.length) : null;
  const act = rows.filter((r) => r.last && (REP.now - r.last) <= 7 * DAY).length;
  const cmp = { name: (a, b) => a.s.name.localeCompare(b.s.name), pct: (a, b) => b.pct - a.pct, avg: (a, b) => (b.avg === null ? -1 : b.avg) - (a.avg === null ? -1 : a.avg), days: (a, b) => b.days - a.days, last: (a, b) => (b.last || 0) - (a.last || 0), status: (a, b) => a.status.localeCompare(b.status) };
  rows.sort(cmp[repSort]);
  let h = '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><h2 style="font:700 20px var(--f-head);margin:0;margin-right:auto">Class report</h2>';
  if (REP.classes.length > 1) h += '<select id="repCl" class="btn">' + REP.classes.map((c, i) => '<option value="' + i + '"' + (i === repClass ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>';
  h += '<button class="btn" id="repCsv">Download CSV</button><button class="btn" id="repRef">Refresh</button></div>';
  h += '<div class="stats"><div class="stat"><b>' + rows.length + '</b><span>students</span></div><div class="stat"><b>' + avgPct + '%</b><span>average completion</span></div><div class="stat"><b>' + (avgSc === null ? '–' : avgSc + '%') + '</b><span>average score</span></div><div class="stat"><b>' + act + '</b><span>active in the last 7 days</span></div></div>';
  h += '<div style="overflow:auto"><table class="rep"><thead><tr>' + [['name', 'Student'], ['pct', 'Completion'], ['avg', 'Average score'], ['days', 'Active days'], ['last', 'Last active'], ['status', 'Status']].map((c) => '<th data-sort="' + c[0] + '">' + c[1] + (repSort === c[0] ? ' ▾' : '') + '</th>').join('') + '</tr></thead><tbody>';
  rows.forEach((r) => {
    h += '<tr class="r" data-sid="' + r.s.id + '"><td><b>' + esc(r.s.name) + '</b></td><td><div style="display:flex;gap:8px;align-items:center"><div class="pb" style="flex:1"><i style="width:' + r.pct + '%"></i></div><span>' + r.pct + '% · ' + r.done + '/' + r.n + '</span></div></td><td>' + (r.avg === null ? '–' : r.avg + '%') + '</td><td>' + r.days + '</td><td>' + fmtAgo(r.last) + '</td><td><span class="tag ' + tagC[r.status] + '">' + r.status + '</span></td></tr>';
    if (repOpen === r.s.id) h += '<tr><td colspan="6">' + drillHTML(r) + '</td></tr>';
  });
  h += '</tbody></table></div><p style="color:var(--mut);font-size:12.5px">On track = active in the last 4 days · Slowing = 5 to 10 days ago · Inactive = more than 10 days. Completion counts an exercise once every answer is filled in. Average score is the share of answers that were right (writing tasks are not scored).</p>';
  box.innerHTML = h;
  const sel = $('#repCl'); if (sel) sel.onchange = () => { repClass = +sel.value; repOpen = null; drawReport(); };
  $('#repRef').onclick = loadReport; $('#repCsv').onclick = () => csv(cl);
  box.querySelectorAll('th[data-sort]').forEach((th) => { th.onclick = () => { repSort = th.dataset.sort; drawReport(); }; });
  box.querySelectorAll('tr.r').forEach((tr) => { tr.onclick = () => { repOpen = repOpen === tr.dataset.sid ? null : tr.dataset.sid; drawReport(); }; });
}
function drillHTML(r) {
  let h = '<div class="drill">';
  let last = null;
  D.groups.forEach((g) => {
    const ids = g.blocks.filter((b) => b.t === 'e').map((b) => b.id); if (!ids.length) return;
    if (g.unit !== last) { last = g.unit; h += '<div style="font:600 12px var(--f-body);color:var(--mut);margin-top:8px">' + esc(unitOf(g)) + '</div><div class="heat">'; }
    ids.forEach((i) => { const x = r.s.exs[i]; const cls = !x ? '' : x.d ? (x.t && x.s === x.t ? 'm' : 'd') : 'p'; h += '<span class="hc ' + cls + '" title="Exercise ' + i + (x ? (x.t ? ': ' + x.s + '/' + x.t : ': written') : ': not started') + '">' + i + (x && x.t ? '<br>' + x.s + '/' + x.t : '') + '</span>'; });
    const nx = D.groups[D.groups.indexOf(g) + 1]; if (!nx || nx.unit !== g.unit) h += '</div>';
  });
  return h + '<div style="font-size:12px;color:var(--mut)">Green = all right · light green = finished · amber = started, not finished · grey = not started</div></div>';
}
function csv(cl) {
  const ids = exIds();
  const head = ['Student', 'Completion %', 'Exercises done', 'Average score %', 'Active days', 'Last active', 'Status'].concat(ids.map((i) => 'Ex ' + i));
  const lines = [head].concat(cl.students.map(stu).map((r) => [r.s.name, r.pct, r.done, r.avg === null ? '' : r.avg, r.days, r.last ? new Date(r.last).toISOString().slice(0, 10) : '', r.status].concat(ids.map((i) => { const x = r.s.exs[i]; return x ? (x.t ? x.s + '/' + x.t : 'done') : ''; }))));
  const text = lines.map((l) => l.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = 'tenses-booklet-' + cl.name.replace(/\W+/g, '-') + '.csv'; document.body.appendChild(a); a.click(); a.remove();
}
init();
})();
