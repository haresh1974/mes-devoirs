const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { open } = require('./db');

const PORT = process.env.PORT || 3000;
const TZ_OFFSET_MIN = parseInt(process.env.TZ_OFFSET_MIN || '330', 10); // 330 = India (IST)
const DAY = 86400000;
const SH = require('./public/shared.js');

const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => express.json({ limit: req.path === '/api/student/writing-photo' ? '4mb' : '1mb' })(req, res, next));

/* ---------- helpers ---------- */
const uid = () => crypto.randomBytes(9).toString('hex');
const now = () => Date.now();
const dayStr = (ms) => new Date(ms + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const potential = (score, total) => score * 10 + (total > 0 && score >= total ? 20 : 0);

function hashPw(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString('hex'); }
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
// Teachers and students use different cookies, so both apps can be signed in on one phone.
function setSession(res, req, token, kind) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${kind === 'teacher' ? 'tsid' : 'sid'}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${secure}`);
}

const hits = new Map();
function limited(key, max, windowMs) {
  const t = now();
  const h = hits.get(key);
  if (!h || h.reset < t) { hits.set(key, { n: 1, reset: t + windowMs }); return false; }
  h.n++;
  return h.n > max;
}
// Wrong-PIN tries: counted only when a try fails, so an honest class is never slowed down.
function blockedNow(key) { const h = hits.get(key); return !!(h && h.reset > now() && h.n >= 8); }
function noteFail(key) { limited(key, 8, 15 * 60000); }
// Each phone or computer gets a long-lived random id; a PIN is tied to the first one that used it.
function deviceOf(req, res) {
  let raw = parseCookies(req).dvc;
  if (!/^[0-9a-f]{48}$/.test(raw || '')) {
    raw = crypto.randomBytes(24).toString('hex');
    res.append('Set-Cookie', `dvc=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${365 * 86400}${req.secure ? '; Secure' : ''}`);
  }
  return crypto.createHash('sha256').update(raw).digest('hex');
}
function deviceLabel(ua) {
  ua = String(ua || '');
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Unknown device';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return os + ' · ' + br;
}
setInterval(() => { const t = now(); for (const [k, v] of hits) if (v.reset < t) hits.delete(k); }, 600000).unref();

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); });

const STUDY_SECS = +process.env.STUDY_SECS || 360;
let db;
async function auth(req, kind) {
  const ck = parseCookies(req);
  const toks = kind === 'teacher' ? [ck.tsid, ck.sid] : [ck.sid]; // sid also covers teacher sessions made before the split
  let s = null;
  for (const tok of toks) {
    if (!tok) continue;
    const r = await db.get('SELECT * FROM sessions WHERE token = ?', [tok]);
    if (r && r.kind === kind && now() - r.created <= 30 * DAY) { s = r; break; }
  }
  if (!s) return null;
  if (kind === 'teacher') return db.get('SELECT id, email, name FROM teachers WHERE id = ?', [s.user_id]);
  const st = await db.get('SELECT * FROM students WHERE id = ?', [s.user_id]);
  if (st && st.suspended_until && st.suspended_until > now()) return null; // suspended by the teacher
  return st;
}
const teacherOnly = (fn) => wrap(async (req, res) => {
  const t = await auth(req, 'teacher');
  if (!t) return res.status(401).json({ error: 'Please sign in.' });
  req.teacher = t;
  return fn(req, res);
});
const studentOnly = (fn) => wrap(async (req, res) => {
  const s = await auth(req, 'student');
  if (!s) return res.status(401).json({ error: 'Please sign in.' });
  req.student = s;
  return fn(req, res);
});
const practiceUser = (fn) => wrap(async (req, res) => {
  const s = await auth(req, 'student');
  if (s) { req.student = s; return fn(req, res); }
  const t = await auth(req, 'teacher');
  if (!t) return res.status(401).json({ error: 'Please sign in.' });
  req.teacher = t; req.student = null; // teachers can try the games; nothing is saved
  return fn(req, res);
});
async function ownClass(req, id) {
  return db.get('SELECT * FROM classes WHERE id = ? AND teacher_id = ?', [id, req.teacher.id]);
}

/* ---------- accounts ---------- */
app.post('/api/teacher/register', wrap(async (req, res) => {
  if (limited('reg:' + req.ip, 10, 3600000)) return res.status(429).json({ error: 'Too many attempts. Try later.' });
  const name = clean(req.body.name, 60), email = clean(req.body.email, 120).toLowerCase(), pw = String(req.body.password || '');
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (pw.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (await db.get('SELECT id FROM teachers WHERE email = ?', [email])) return res.status(400).json({ error: 'That email already has an account. Try signing in.' });
  const salt = crypto.randomBytes(16).toString('hex'), id = uid();
  await db.run('INSERT INTO teachers (id,email,name,salt,hash,created) VALUES (?,?,?,?,?,?)', [id, email, name, salt, hashPw(pw, salt), now()]);
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token,kind,user_id,created) VALUES (?,?,?,?)', [token, 'teacher', id, now()]);
  setSession(res, req, token, 'teacher');
  res.json({ ok: true });
}));

app.post('/api/teacher/login', wrap(async (req, res) => {
  const email = clean(req.body.email, 120).toLowerCase(), pw = String(req.body.password || '');
  if (limited('tl:' + req.ip + email, 8, 600000)) return res.status(429).json({ error: 'Too many attempts. Wait 10 minutes.' });
  const t = await db.get('SELECT * FROM teachers WHERE email = ?', [email]);
  const bad = () => res.status(400).json({ error: 'Email or password is not right.' });
  if (!t) return bad();
  const a = Buffer.from(hashPw(pw, t.salt), 'hex'), b = Buffer.from(t.hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return bad();
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token,kind,user_id,created) VALUES (?,?,?,?)', [token, 'teacher', t.id, now()]);
  setSession(res, req, token, 'teacher');
  res.json({ ok: true });
}));

app.post('/api/student/login', wrap(async (req, res) => {
  const code = clean(req.body.code, 10).toUpperCase(), pin = clean(req.body.pin, 8);
  if (limited('sl:' + req.ip, 40, 600000) || limited('slc:' + code, 120, 600000)) return res.status(429).json({ error: 'Too many tries. Please wait a few minutes.' });
  const fk = 'slf:' + req.ip + ':' + code;
  if (blockedNow(fk)) return res.status(429).json({ error: 'Too many wrong PINs. Please wait 15 minutes, then ask your teacher if you are not sure of your PIN.' });
  const c = await db.get('SELECT id FROM classes WHERE code = ?', [code]);
  const s = c && await db.get('SELECT * FROM students WHERE class_id = ? AND pin = ?', [c.id, pin]);
  if (!s) { noteFail(fk); return res.status(400).json({ error: 'Class code or PIN is not right.' }); }
  if (s.suspended_until && s.suspended_until > now()) return res.status(403).json({ suspended: true, error: s.suspended_until > now() + 3000 * DAY ? 'Your access is paused. Please ask your teacher.' : 'Your access is paused until ' + new Date(s.suspended_until + 19800000).toISOString().slice(0, 10) + '. Please ask your teacher.' });
  const dev = deviceOf(req, res), t = now();
  if (!s.device) await db.run('UPDATE students SET device = ? WHERE id = ?', [dev, s.id]); // first sign-in: this device owns the PIN
  else if (s.device !== dev) {
    const open = await db.get("SELECT id FROM device_requests WHERE student_id = ? AND dev = ? AND status = 'pending'", [s.id, dev]);
    if (!open) await db.run('INSERT INTO device_requests (id,student_id,dev,label,ip,ts,status) VALUES (?,?,?,?,?,?,?)', [uid(), s.id, dev, deviceLabel(req.headers['user-agent']), req.ip, t, 'pending']);
    await db.run('INSERT INTO login_log (id,student_id,dev,ip,ts,result) VALUES (?,?,?,?,?,?)', [uid(), s.id, dev, req.ip, t, 'blocked']);
    return res.status(403).json({ pending: true, error: 'This PIN is already used on another phone or computer. Your teacher has been asked to allow this one. Try again after your teacher says yes.' });
  }
  await db.run('INSERT INTO login_log (id,student_id,dev,ip,ts,result) VALUES (?,?,?,?,?,?)', [uid(), s.id, dev, req.ip, t, 'ok']);
  await db.run('DELETE FROM sessions WHERE kind = ? AND user_id = ?', ['student', s.id]); // one device per PIN
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token,kind,user_id,created) VALUES (?,?,?,?)', [token, 'student', s.id, t]);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [t, s.id]);
  const keep = res.getHeader('Set-Cookie');
  setSession(res, req, token, 'student');
  if (keep) res.setHeader('Set-Cookie', [].concat(keep, res.getHeader('Set-Cookie')));
  res.json({ ok: true });
}));

app.post('/api/logout', wrap(async (req, res) => {
  const ck = parseCookies(req), k = (req.body || {}).kind, clear = [];
  const drop = async (name) => { if (ck[name]) await db.run('DELETE FROM sessions WHERE token = ?', [ck[name]]); clear.push(`${name}=; HttpOnly; Path=/; Max-Age=0`); };
  if (k !== 'student') await drop('tsid');
  if (k !== 'teacher') await drop('sid');
  else if (ck.sid) { const r = await db.get('SELECT kind FROM sessions WHERE token = ?', [ck.sid]); if (r && r.kind === 'teacher') await drop('sid'); }
  res.setHeader('Set-Cookie', clear);
  res.json({ ok: true });
}));

app.get('/api/me', wrap(async (req, res) => {
  const as = req.query.as;
  const t = as === 'student' ? null : await auth(req, 'teacher');
  if (t) return res.json({ role: 'teacher', name: t.name, email: t.email });
  const s = as === 'teacher' ? null : await auth(req, 'student');
  if (s) return res.json({ role: 'student', name: s.name });
  res.json({ role: null });
}));

/* ---------- teacher: classes ---------- */
function newCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c = '';
  for (let i = 0; i < 6; i++) c += L[crypto.randomInt(L.length)];
  return c;
}
app.get('/api/classes', teacherOnly(async (req, res) => {
  const rows = await db.all('SELECT id,name,language,tiers,code,board FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  res.json({ classes: rows.map((c) => ({ ...c, tiers: JSON.parse(c.tiers) })), teacher: { name: req.teacher.name }, tts: ttsOn() });
}));

app.get('/api/classes/suggest-code', teacherOnly(async (req, res) => {
  for (let i = 0; i < 20; i++) {
    const c = newCode();
    if (!(await db.get('SELECT id FROM classes WHERE code = ?', [c]))) return res.json({ code: c });
  }
  res.status(500).json({ error: 'Try again.' });
}));

app.post('/api/classes', teacherOnly(async (req, res) => {
  const name = clean(req.body.name, 60), language = req.body.language === 'Spanish' ? 'Spanish' : 'French';
  let tiers = (Array.isArray(req.body.tiers) ? req.body.tiers : []).filter((t) => ['Foundation', 'Higher'].includes(t));
  if (!tiers.length) tiers = ['Foundation', 'Higher'];
  let code = clean(req.body.code, 10).toUpperCase();
  if (!name) return res.status(400).json({ error: 'Give the class a name.' });
  if (!code) code = newCode();
  if (!/^[A-Z]{4,8}$/.test(code)) return res.status(400).json({ error: 'Class code must be 4 to 8 letters.' });
  if (await db.get('SELECT id FROM classes WHERE code = ?', [code])) return res.status(400).json({ error: 'That class code is taken. Pick another.' });
  const id = uid();
  const board = ['ICSE', 'IGCSE', 'Both'].includes(req.body.board) ? req.body.board : 'Both';
  await db.run('INSERT INTO classes (id,teacher_id,name,language,tiers,code,board,created) VALUES (?,?,?,?,?,?,?,?)', [id, req.teacher.id, name, language, JSON.stringify(tiers), code, board, now()]);
  res.json({ id, code });
}));

app.put('/api/classes/:id/board', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const board = ['ICSE', 'IGCSE', 'Both'].includes(req.body.board) ? req.body.board : 'Both';
  await db.run('UPDATE classes SET board = ? WHERE id = ?', [board, c.id]);
  res.json({ ok: true, board });
}));
app.delete('/api/classes/:id', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const hws = await db.all('SELECT id FROM homework WHERE class_id = ?', [c.id]);
  const sts = await db.all('SELECT id FROM students WHERE class_id = ?', [c.id]);
  for (const h of hws) { await db.run('DELETE FROM attempts WHERE homework_id = ?', [h.id]); await db.run('DELETE FROM assignments WHERE homework_id = ?', [h.id]); await db.run('DELETE FROM activity WHERE homework_id = ?', [h.id]); }
  await db.run('DELETE FROM assignments WHERE class_id = ?', [c.id]);
  for (const s of sts) { await db.run('DELETE FROM activity WHERE student_id = ?', [s.id]); await db.run('DELETE FROM sessions WHERE user_id = ?', [s.id]); }
  await db.run('DELETE FROM homework WHERE class_id = ?', [c.id]);
  await db.run('DELETE FROM students WHERE class_id = ?', [c.id]);
  await db.run('DELETE FROM classes WHERE id = ?', [c.id]);
  res.json({ ok: true });
}));

/* ---------- shared stats ---------- */
function hwStatus(h, studentId, atts) {
  const ex = JSON.parse(h.exercises);
  const mine = atts.filter((a) => a.homework_id === h.id && a.student_id === studentId);
  const done = [...new Set(mine.map((a) => a.lesson))].filter((l) => ex.includes(l));
  const complete = ex.length > 0 && done.length >= ex.length;
  let finishedAt = null;
  if (complete) finishedAt = Math.max(...ex.map((l) => Math.min(...mine.filter((a) => a.lesson === l).map((a) => a.ts))));
  return { done, total: ex.length, status: complete ? 'complete' : (mine.length ? 'progress' : 'new'), finishedAt, coins: mine.reduce((n, a) => n + a.coins, 0) };
}
const listOf = (a) => { try { return JSON.parse(a.student_ids || '[]'); } catch (e) { return []; } };
const idsOf = (a, classStudents) => (a.audience === 'all' ? classStudents.map((s) => s.id) : listOf(a));
const onTime = (st, due) => st.status === 'complete' && (!due || st.finishedAt <= due);
const inList = (arr) => arr.map(() => '?').join(',');
function summarise(a, h, classStudents, atts, className) {
  const ids = idsOf(a, classStudents);
  const counts = { new: 0, progress: 0, complete: 0 };
  ids.forEach((sid) => { counts[hwStatus(h, sid, atts).status]++; });
  return { id: a.id, homework_id: h.id, class_id: a.class_id, class_name: className, start_at: a.start_at, due_at: a.due_at, audience: a.audience,
    size: ids.length, student_ids: ids, counts };
}

app.get('/api/classes/:id/overview', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const students = await db.all('SELECT * FROM students WHERE class_id = ? ORDER BY name', [c.id]);
  const asg = await db.all('SELECT * FROM assignments WHERE class_id = ? ORDER BY start_at DESC', [c.id]);
  const hws = await db.all('SELECT * FROM homework WHERE id IN (SELECT homework_id FROM assignments WHERE class_id = ?)', [c.id]);
  const atts = await db.all('SELECT * FROM attempts WHERE homework_id IN (SELECT homework_id FROM assignments WHERE class_id = ?)', [c.id]);
  const acts = await db.all('SELECT * FROM activity WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)', [c.id]);
  const pendBy = {}, blkBy = {};
  (await db.all("SELECT id, student_id, label, ts FROM device_requests WHERE status = 'pending' AND student_id IN (SELECT id FROM students WHERE class_id = ?) ORDER BY ts", [c.id])).forEach((r) => { pendBy[r.student_id] = { id: r.id, label: r.label, ts: r.ts }; });
  (await db.all("SELECT student_id, COUNT(*) AS n FROM login_log WHERE result = 'blocked' AND ts > ? AND student_id IN (SELECT id FROM students WHERE class_id = ?) GROUP BY student_id", [now() - 14 * DAY, c.id])).forEach((r) => { blkBy[r.student_id] = +r.n; });
  const hwBy = {}; hws.forEach((h) => { hwBy[h.id] = h; });
  const today = dayStr(now()), yest = dayStr(now() - DAY), t = now();
  const sOut = students.map((s) => {
    const a = acts.filter((x) => x.student_id === s.id);
    const sum = (f) => a.filter(f).reduce((n, x) => n + x.secs, 0);
    let ok = 0, tot = 0;
    asg.forEach((x) => {
      if (x.start_at > t || !hwBy[x.homework_id] || !idsOf(x, students).includes(s.id)) return;
      tot++; if (onTime(hwStatus(hwBy[x.homework_id], s.id, atts), x.due_at)) ok++;
    });
    return { id: s.id, name: s.name, pin: s.pin, suspendedUntil: s.suspended_until && s.suspended_until > now() ? s.suspended_until : null, pending: pendBy[s.id] || null, blocked14: blkBy[s.id] || 0, secsTotal: sum(() => true), secsToday: sum((x) => x.day === today), secsYesterday: sum((x) => x.day === yest), lastActive: s.last_active, onTime: ok, hwTotal: tot };
  });
  const hOut = asg.filter((x) => hwBy[x.homework_id]).map((x) => {
    const h = hwBy[x.homework_id], sm = summarise(x, h, students, atts, c.name);
    return { id: h.id, aid: x.id, title: h.title, topic: h.topic, tier: h.tier, start_at: x.start_at, due_at: x.due_at, audience: x.audience, size: sm.size,
      lessons: JSON.parse(h.exercises).length, counts: sm.counts };
  });
  res.json({ cls: { id: c.id, name: c.name, language: c.language, tiers: JSON.parse(c.tiers), code: c.code, board: c.board || 'Both' }, students: sOut, homework: hOut });
}));

/* ---------- library, assigning and timeline ---------- */
async function teacherData(tid) {
  const classes = await db.all('SELECT * FROM classes WHERE teacher_id = ? ORDER BY created', [tid]);
  const students = await db.all('SELECT s.* FROM students s JOIN classes c ON c.id = s.class_id WHERE c.teacher_id = ? ORDER BY s.name', [tid]);
  const hws = await db.all('SELECT h.* FROM homework h JOIN classes c ON c.id = h.class_id WHERE c.teacher_id = ? ORDER BY h.created, h.id', [tid]);
  const asg = await db.all('SELECT a.* FROM assignments a JOIN classes c ON c.id = a.class_id WHERE c.teacher_id = ? ORDER BY a.start_at', [tid]);
  const atts = await db.all('SELECT a.* FROM attempts a JOIN homework h ON h.id = a.homework_id JOIN classes c ON c.id = h.class_id WHERE c.teacher_id = ?', [tid]);
  const stByClass = {}; students.forEach((s) => { (stByClass[s.class_id] = stByClass[s.class_id] || []).push(s); });
  const clsBy = {}; classes.forEach((c) => { clsBy[c.id] = c; });
  const hwBy = {}; hws.forEach((h) => { hwBy[h.id] = h; });
  const summaries = asg.filter((a) => hwBy[a.homework_id] && clsBy[a.class_id]).map((a) => summarise(a, hwBy[a.homework_id], stByClass[a.class_id] || [], atts, clsBy[a.class_id].name));
  return { classes, hws, stByClass, summaries, hwBy, clsBy, atts };
}
/* ---------- resources: organised by board, assignable as homework ---------- */
let RESOURCES = [];
try { RESOURCES = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'resources.json'), 'utf8')); } catch (e) { /* none */ }
const boardOk = (r, board) => !board || board === 'Both' || r.boards.includes(board);
app.get('/api/resources', wrap(async (req, res) => {
  const t = req.query.as === 'student' ? null : await auth(req, 'teacher');
  if (t) {
    const classes = await db.all('SELECT id,name,board FROM classes WHERE teacher_id = ? ORDER BY created', [t.id]);
    const guided = {};
    for (const c of classes) {
      const asg = await db.all('SELECT id,test_id FROM test_assignments WHERE class_id = ?', [c.id]);
      for (const a of asg) { const r = RESOURCES.find((x) => x.guided === a.test_id); if (r) (guided[r.id] = guided[r.id] || []).push({ aid: a.id, class_id: c.id, class_name: c.name }); }
    }
    return res.json({ role: 'teacher', classes, resources: RESOURCES, guided });
  }
  const st = await auth(req, 'student');
  if (!st) return res.status(401).json({ error: 'Please sign in.' });
  const c = await db.get('SELECT board FROM classes WHERE id = ?', [st.class_id]);
  res.json({ role: 'student', board: (c && c.board) || 'Both', resources: RESOURCES.filter((r) => r.access === 'open' && boardOk(r, c && c.board)) });
}));
app.post('/api/resources/assign', teacherOnly(async (req, res) => {
  const b = req.body || {};
  const rids = [...new Set((Array.isArray(b.resource_ids) ? b.resource_ids : []).map(String))].slice(0, 100);
  const cids = [...new Set((Array.isArray(b.class_ids) ? b.class_ids : []).map(String))];
  const picks = rids.map((id) => RESOURCES.find((r) => r.id === id)).filter(Boolean);
  if (!picks.length) return res.status(400).json({ error: 'Choose at least one resource.' });
  const classes = [];
  for (const id of cids) { const c = await ownClass(req, id); if (c) classes.push(c); }
  if (!classes.length) return res.status(400).json({ error: 'Choose at least one class.' });
  const start = parseInt(b.start_at, 10) || now();
  const due = b.due_at ? parseInt(b.due_at, 10) : null;
  if (due && due <= start) return res.status(400).json({ error: 'The due date must be after the start date.' });
  let made = 0;
  for (const c of classes) {
    const students = await db.all('SELECT id FROM students WHERE class_id = ?', [c.id]);
    if (!students.length) continue;
    for (const r of picks) {
      let rurl = r.url;
      if (r.guided) {
        let ta = await db.get('SELECT id FROM test_assignments WHERE test_id = ? AND class_id = ?', [r.guided, c.id]);
        if (!ta) { ta = { id: uid() }; await db.run('INSERT INTO test_assignments (id,test_id,class_id,start_at,due_at,lock_on,max_leaves,created) VALUES (?,?,?,?,?,?,?,?)', [ta.id, r.guided, c.id, start, due, 0, 3, now()]); }
        rurl = '/tests/run/' + ta.id;
      }
      let hw = await db.get('SELECT id FROM homework WHERE class_id = ? AND extra LIKE ?', [c.id, '%"rid":"' + r.id + '"%']);
      if (!hw) {
        const id = uid();
        await db.run('INSERT INTO homework (id,class_id,title,topic,folder,tier,due_at,free_order,exercises,items,extra,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          [id, c.id, r.title, r.group, 'Resources / ' + r.skill, 'Higher', null, 1, JSON.stringify(['RES']), '[]', JSON.stringify({ verbs: [], grammar: [], mixed: false, resource: { rid: r.id, url: rurl, title: r.title, desc: r.desc, skill: r.skill } }), now()]);
        hw = { id };
      }
      await db.run('INSERT INTO assignments (id,homework_id,class_id,start_at,due_at,audience,student_ids,created) VALUES (?,?,?,?,?,?,?,?)', [uid(), hw.id, c.id, start, due, 'all', null, now()]);
      made++;
    }
  }
  if (!made) return res.status(400).json({ error: 'Those classes have no students yet.' });
  res.json({ ok: true, made, classes: classes.length });
}));
app.get('/api/library', teacherOnly(async (req, res) => {
  const D = await teacherData(req.teacher.id);
  const by = {}; D.summaries.forEach((x) => { (by[x.homework_id] = by[x.homework_id] || []).push(x); });
  res.json({
    classes: D.classes.map((c) => ({ id: c.id, name: c.name, language: c.language, n: (D.stByClass[c.id] || []).length })),
    homework: D.hws.map((h) => ({ id: h.id, title: h.title, topic: h.topic, tier: h.tier, folder: h.folder || '', items: JSON.parse(h.items).length, lessons: JSON.parse(h.exercises).length, created: h.created, assignments: by[h.id] || [] }))
  });
}));
app.get('/api/timeline', teacherOnly(async (req, res) => {
  const D = await teacherData(req.teacher.id);
  res.json({
    classes: D.classes.map((c) => ({ id: c.id, name: c.name, language: c.language })),
    assignments: D.summaries.map((x) => ({ ...x, title: D.hwBy[x.homework_id].title, tier: D.hwBy[x.homework_id].tier }))
  });
}));
app.post('/api/assign', teacherOnly(async (req, res) => {
  const b = req.body || {};
  const c = await ownClass(req, String(b.class_id || ''));
  if (!c) return res.status(400).json({ error: 'Choose a class.' });
  const ids = [...new Set((Array.isArray(b.homework_ids) ? b.homework_ids : []).map(String))].slice(0, 60);
  if (!ids.length) return res.status(400).json({ error: 'Choose at least one homework.' });
  const start = parseInt(b.start_at, 10) || now();
  const due = b.due_at ? parseInt(b.due_at, 10) : null;
  if (due && due <= start) return res.status(400).json({ error: 'The due date must be after the start date.' });
  const students = await db.all('SELECT * FROM students WHERE class_id = ? ORDER BY name', [c.id]);
  let audience = 'all', list = null;
  if (b.audience === 'students') {
    const want = new Set((Array.isArray(b.student_ids) ? b.student_ids : []).map(String));
    list = students.filter((s) => want.has(s.id)).map((s) => s.id);
    audience = 'students';
  } else if (b.audience === 'ontime' || b.audience === 'notontime') {
    const prev = await db.get('SELECT * FROM homework WHERE id = ?', [String(b.after_hw_id || '')]);
    const pc = prev && await ownClass(req, prev.class_id);
    if (!pc) return res.status(400).json({ error: 'Choose which homework to check.' });
    const pa = await db.all('SELECT * FROM assignments WHERE homework_id = ? AND class_id = ?', [prev.id, c.id]);
    if (!pa.length) return res.status(400).json({ error: 'That homework has not been assigned to this class yet.' });
    const atts = await db.all('SELECT * FROM attempts WHERE homework_id = ?', [prev.id]);
    list = students.filter((s) => {
      const mine = pa.filter((a) => idsOf(a, students).includes(s.id));
      if (!mine.length) return false; // was never given it, so leave out of both groups
      const st = hwStatus(prev, s.id, atts);
      const good = mine.some((a) => onTime(st, a.due_at));
      return b.audience === 'ontime' ? good : !good;
    }).map((s) => s.id);
    audience = 'students';
  }
  if (audience === 'all' && !students.length) return res.status(400).json({ error: 'This class has no students yet. Add students first.' });
  if (audience === 'students' && !list.length) return res.status(400).json({ error: 'No students match that choice.' });
  let made = 0;
  for (const hid of ids) {
    const h = await db.get('SELECT * FROM homework WHERE id = ?', [hid]);
    if (!h || !(await ownClass(req, h.class_id))) continue;
    await db.run('INSERT INTO assignments (id,homework_id,class_id,start_at,due_at,audience,student_ids,created) VALUES (?,?,?,?,?,?,?,?)',
      [uid(), h.id, c.id, start, due, audience, list ? JSON.stringify(list) : null, now()]);
    made++;
  }
  res.json({ ok: true, made, students: audience === 'all' ? students.length : list.length });
}));
async function ownAssignment(req, id) {
  const a = await db.get('SELECT * FROM assignments WHERE id = ?', [id]);
  return a && (await ownClass(req, a.class_id)) ? a : null;
}
app.put('/api/assignments/:id', teacherOnly(async (req, res) => {
  const a = await ownAssignment(req, req.params.id);
  if (!a) return res.status(404).json({ error: 'Not found.' });
  const start = parseInt(req.body.start_at, 10) || a.start_at;
  const due = req.body.due_at ? parseInt(req.body.due_at, 10) : null;
  if (due && due <= start) return res.status(400).json({ error: 'The due date must be after the start date.' });
  await db.run('UPDATE assignments SET start_at = ?, due_at = ? WHERE id = ?', [start, due, a.id]);
  res.json({ ok: true });
}));
app.delete('/api/assignments/:id', teacherOnly(async (req, res) => {
  const a = await ownAssignment(req, req.params.id);
  if (!a) return res.status(404).json({ error: 'Not found.' });
  await db.run('DELETE FROM assignments WHERE id = ?', [a.id]);
  res.json({ ok: true });
}));

/* ---------- demo student: lets a teacher see the student side without a real child's PIN ---------- */
app.post('/api/teacher/demo-student', teacherOnly(async (req, res) => {
  const t = req.teacher;
  let c = await db.get('SELECT * FROM classes WHERE teacher_id = ? AND name = ?', [t.id, 'Demo class (for testing)']);
  if (!c) {
    let code = newCode();
    while (await db.get('SELECT id FROM classes WHERE code = ?', [code])) code = newCode();
    const id = uid();
    await db.run('INSERT INTO classes (id,teacher_id,name,language,tiers,code,board,created) VALUES (?,?,?,?,?,?,?,?)', [id, t.id, 'Demo class (for testing)', 'French', JSON.stringify(['Foundation', 'Higher']), code, 'Both', now()]);
    c = await db.get('SELECT * FROM classes WHERE id = ?', [id]);
  }
  let st = await db.get('SELECT * FROM students WHERE class_id = ? AND name = ?', [c.id, 'Demo Student']);
  if (!st) {
    const existing = await db.all('SELECT pin FROM students WHERE class_id = ?', [c.id]);
    const id = uid(), pin = newPin(new Set(existing.map((x) => x.pin)));
    await db.run('INSERT INTO students (id,class_id,name,pin,created,last_active) VALUES (?,?,?,?,?,?)', [id, c.id, 'Demo Student', pin, now(), now()]);
    st = await db.get('SELECT * FROM students WHERE id = ?', [id]);
  }
  await db.run('DELETE FROM sessions WHERE kind = ? AND user_id = ?', ['student', st.id]);
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token,kind,user_id,created) VALUES (?,?,?,?)', [token, 'student', st.id, now()]);
  setSession(res, req, token, 'student'); // the teacher's own sign-in is a different cookie and stays as it is
  res.json({ ok: true, code: c.code, pin: st.pin });
}));

/* ---------- teacher: students ---------- */
function newPin(taken) {
  for (let i = 0; i < 200; i++) { const p = String(crypto.randomInt(1000, 10000)); if (!taken.has(p)) { taken.add(p); return p; } }
  throw new Error('no pin');
}
app.post('/api/classes/:id/notify', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const m = clean(req.body.message, 300);
  if (!m) return res.status(400).json({ error: 'Type a message first.' });
  await db.run('INSERT INTO notices (id, class_id, message, created) VALUES (?,?,?,?)', [uid(), c.id, m, Date.now()]);
  res.json({ ok: true });
}));
app.post('/api/classes/:id/students', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const names = (Array.isArray(req.body.names) ? req.body.names : []).map((n) => clean(n, 40)).filter(Boolean).slice(0, 80);
  if (!names.length) return res.status(400).json({ error: 'Add at least one name.' });
  const existing = await db.all('SELECT pin FROM students WHERE class_id = ?', [c.id]);
  const taken = new Set(existing.map((s) => s.pin));
  const out = names.map((name) => ({ id: uid(), name, pin: newPin(taken) }));
  const t = now();
  await db.run('INSERT INTO students (id,class_id,name,pin,created,last_active) VALUES ' + out.map(() => '(?,?,?,?,?,?)').join(','),
    out.flatMap((o) => [o.id, c.id, o.name, o.pin, t, null]));
  res.json({ students: out });
}));

async function ownStudent(req) {
  const s = await db.get('SELECT * FROM students WHERE id = ?', [req.params.id]);
  if (!s) return null;
  return (await ownClass(req, s.class_id)) ? s : null;
}
app.post('/api/device-requests/:id/:action', teacherOnly(async (req, res) => {
  const r = await db.get('SELECT * FROM device_requests WHERE id = ?', [req.params.id]);
  const s = r && await db.get('SELECT * FROM students WHERE id = ?', [r.student_id]);
  if (!s || !(await ownClass(req, s.class_id))) return res.status(404).json({ error: 'Not found.' });
  if (req.params.action === 'approve') {
    await db.run('UPDATE students SET device = ? WHERE id = ?', [r.dev, s.id]);
    await db.run('DELETE FROM sessions WHERE kind = ? AND user_id = ?', ['student', s.id]); // the old device is signed out
    await db.run("UPDATE device_requests SET status = 'denied' WHERE student_id = ? AND status = 'pending' AND id <> ?", [s.id, r.id]);
    await db.run("UPDATE device_requests SET status = 'approved' WHERE id = ?", [r.id]);
  } else {
    await db.run("UPDATE device_requests SET status = 'denied' WHERE id = ?", [r.id]);
  }
  res.json({ ok: true });
}));
// New PINs for a whole class. Every student is signed out and must use the new PIN; the first device to use it becomes theirs.
async function resetClassPins(c) {
  const students = await db.all('SELECT id, name, pin FROM students WHERE class_id = ? ORDER BY name', [c.id]);
  const taken = new Set(students.map((s) => s.pin)), out = [];
  for (const s of students) {
    const pin = newPin(taken);
    await db.run('UPDATE students SET pin = ?, device = NULL WHERE id = ?', [pin, s.id]);
    await db.run('DELETE FROM sessions WHERE user_id = ?', [s.id]);
    await db.run("UPDATE device_requests SET status = 'denied' WHERE student_id = ? AND status = 'pending'", [s.id]);
    out.push({ id: s.id, name: s.name, pin, cls: c.name, code: c.code });
  }
  return out;
}
app.post('/api/classes/:id/resetpins', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  res.json({ students: await resetClassPins(c) });
}));
app.post('/api/teacher/resetpins', teacherOnly(async (req, res) => {
  const cs = await db.all('SELECT * FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  let all = [];
  for (const c of cs) all = all.concat(await resetClassPins(c));
  res.json({ students: all });
}));
app.post('/api/students/:id/newpin', teacherOnly(async (req, res) => {
  const s = await ownStudent(req);
  if (!s) return res.status(404).json({ error: 'Not found.' });
  const taken = new Set((await db.all('SELECT pin FROM students WHERE class_id = ?', [s.class_id])).map((x) => x.pin));
  const pin = newPin(taken);
  await db.run('UPDATE students SET pin = ?, device = NULL WHERE id = ?', [pin, s.id]);
  await db.run('DELETE FROM sessions WHERE user_id = ?', [s.id]);
  res.json({ pin });
}));
// Pause a student for some days (days = 0 lifts it, days = -1 means until the teacher lifts it).
app.post('/api/students/:id/suspend', teacherOnly(async (req, res) => {
  const s = await ownStudent(req);
  if (!s) return res.status(404).json({ error: 'Not found.' });
  const d = Number(req.body.days);
  if (!Number.isFinite(d) || d < -1 || d > 365) return res.status(400).json({ error: 'Choose 1 to 365 days.' });
  const until = d === 0 ? null : d === -1 ? now() + 3650 * DAY : now() + Math.round(d) * DAY;
  await db.run('UPDATE students SET suspended_until = ? WHERE id = ?', [until, s.id]);
  if (until) await db.run("DELETE FROM sessions WHERE kind = 'student' AND user_id = ?", [s.id]);
  res.json({ ok: true, until });
}));
app.delete('/api/students/:id', teacherOnly(async (req, res) => {
  const s = await ownStudent(req);
  if (!s) return res.status(404).json({ error: 'Not found.' });
  await db.run('DELETE FROM attempts WHERE student_id = ?', [s.id]);
  await db.run('DELETE FROM activity WHERE student_id = ?', [s.id]);
  await db.run('DELETE FROM sessions WHERE user_id = ?', [s.id]);
  await db.run('DELETE FROM students WHERE id = ?', [s.id]);
  res.json({ ok: true });
}));

/* ---------- teacher: homework ---------- */
function buildHomework(body, cls) {
  const title = clean(body.title, 80), topic = clean(body.topic, 120), folder = clean(body.folder, 60);
  if (!title) return { error: 'Give the homework a title.' };
  const tiers = JSON.parse(cls.tiers);
  const tier = tiers.includes(body.tier) ? body.tier : tiers[0];
  const items = [], seen = new Set();
  (Array.isArray(body.items) ? body.items : []).slice(0, 300).forEach((it) => {
    const fr = clean(it && it.fr, 140), en = clean(it && it.en, 140);
    if (!fr || !en || seen.has(fr.toLowerCase())) return;
    seen.add(fr.toLowerCase());
    const row = { fr, en, s: it.s != null ? (it.s ? 1 : 0) : (SH.isSentence(fr) ? 1 : 0) };
    const k = clean(it.k, 60); if (k) row.k = k;
    const d = (Array.isArray(it.d) ? it.d : []).map((x) => clean(x, 40)).filter(Boolean).slice(0, 3); if (d.length) row.d = d;
    items.push(row);
  });
  const verbs = [];
  (Array.isArray(body.verbs) ? body.verbs : []).slice(0, 40).forEach((v) => {
    const forms = (Array.isArray(v && v.forms) ? v.forms : []).map((f) => clean(f, 40));
    const inf = clean(v && v.inf, 40);
    if (!inf || forms.length !== 6 || forms.some((f) => !f)) return;
    verbs.push({ inf, en: clean(v.en, 60), tense: clean(v.tense, 40), forms });
  });
  const grammar = [];
  (Array.isArray(body.grammar) ? body.grammar : []).slice(0, 100).forEach((g) => {
    const sent = clean(g && g.s, 200).replace(/_{3,}/g, '___'), a = clean(g && g.a, 60);
    if (!sent.includes('___') || !a) return;
    const o = (Array.isArray(g.o) ? g.o : []).map((x) => clean(x, 60)).filter((x) => x && x.toLowerCase() !== a.toLowerCase()).slice(0, 4);
    grammar.push({ s: sent, a, o, h: clean(g.h, 100) });
  });
  const st = SH.contentStats(items, verbs, grammar);
  if (!items.length && !verbs.length && !grammar.length) return { error: 'Add some vocabulary, verbs or grammar questions.' };
  const mixed = !!body.mixed && items.length >= 4;
  let ex = (Array.isArray(body.exercises) ? body.exercises : []).filter((e) => SH.EXERCISES[e] && !SH.isLesson(e));
  ex = SH.CATALOG.map((c) => c.id).filter((e) => ex.includes(e) && SH.supports(e, st)); // canonical order, only those the content supports
  if (mixed) ex = Array.from({ length: SH.lessonCount(items) }, (_, i) => 'L' + (i + 1));
  if (!ex.length) return { error: 'Pick at least one exercise that your content supports.' };
  let due = body.due_at ? parseInt(body.due_at, 10) : null;
  if (!due || isNaN(due)) due = null;
  return { title, topic, folder, tier, items, extra: { verbs, grammar, mixed }, ex, due, free: body.free_order === false ? 0 : 1 };
}
app.post('/api/classes/:id/homework', teacherOnly(async (req, res) => {
  const c = await ownClass(req, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const h = buildHomework(req.body, c);
  if (h.error) return res.status(400).json({ error: h.error });
  const id = uid();
  await db.run('INSERT INTO homework (id,class_id,title,topic,folder,tier,due_at,free_order,exercises,items,extra,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [id, c.id, h.title, h.topic, h.folder, h.tier, null, h.free, JSON.stringify(h.ex), JSON.stringify(h.items), JSON.stringify(h.extra), now()]);
  res.json({ id });
}));
app.put('/api/homework/:id', teacherOnly(async (req, res) => {
  const hw = await db.get('SELECT * FROM homework WHERE id = ?', [req.params.id]);
  const c = hw && await ownClass(req, hw.class_id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const h = buildHomework(req.body, c);
  if (h.error) return res.status(400).json({ error: h.error });
  await db.run('UPDATE homework SET title=?,topic=?,folder=?,tier=?,free_order=?,exercises=?,items=?,extra=? WHERE id=?',
    [h.title, h.topic, h.folder, h.tier, h.free, JSON.stringify(h.ex), JSON.stringify(h.items), JSON.stringify(h.extra), hw.id]);
  res.json({ ok: true });
}));
app.delete('/api/homework/:id', teacherOnly(async (req, res) => {
  const hw = await db.get('SELECT * FROM homework WHERE id = ?', [req.params.id]);
  if (!hw || !(await ownClass(req, hw.class_id))) return res.status(404).json({ error: 'Not found.' });
  await db.run('DELETE FROM attempts WHERE homework_id = ?', [hw.id]);
  await db.run('DELETE FROM activity WHERE homework_id = ?', [hw.id]);
  await db.run('DELETE FROM assignments WHERE homework_id = ?', [hw.id]);
  await db.run('DELETE FROM homework WHERE id = ?', [hw.id]);
  res.json({ ok: true });
}));
app.get('/api/homework/:id', teacherOnly(async (req, res) => {
  const hw = await db.get('SELECT * FROM homework WHERE id = ?', [req.params.id]);
  const c = hw && await ownClass(req, hw.class_id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const asg = await db.all('SELECT a.*, c.name AS cname FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.homework_id = ? AND c.teacher_id = ? ORDER BY a.start_at', [hw.id, req.teacher.id]);
  const allSt = await db.all('SELECT s.*, c.name AS cname FROM students s JOIN classes c ON c.id = s.class_id WHERE c.teacher_id = ? ORDER BY s.name', [req.teacher.id]);
  const atts = await db.all('SELECT * FROM attempts WHERE homework_id = ?', [hw.id]);
  const acts = await db.all('SELECT * FROM activity WHERE homework_id = ?', [hw.id]);
  const ex = JSON.parse(hw.exercises);
  const seen = new Map();
  asg.forEach((a) => { idsOf(a, allSt.filter((s) => s.class_id === a.class_id)).forEach((sid) => { if (!seen.has(sid)) seen.set(sid, a); }); });
  const students = allSt.filter((s) => seen.has(s.id));
  const rows = students.map((s) => {
    const st = hwStatus(hw, s.id, atts);
    const best = {};
    atts.filter((a) => a.student_id === s.id).forEach((a) => {
      if (!best[a.lesson] || a.score / a.total > best[a.lesson].score / best[a.lesson].total) best[a.lesson] = { score: a.score, total: a.total };
    });
    const secs = acts.filter((a) => a.student_id === s.id).reduce((n, a) => n + a.secs, 0);
    return { id: s.id, name: s.name, cls: s.cname, status: st.status, done: st.done.length, coins: st.coins, best, secs, finishedAt: st.finishedAt, onTime: onTime(st, seen.get(s.id).due_at) };
  });
  const firstStart = asg.length ? Math.min(...asg.map((a) => a.start_at)) : hw.created;
  const dues = asg.filter((a) => a.due_at).map((a) => a.due_at);
  const start = Date.parse(dayStr(firstStart) + 'T00:00:00Z');
  const endMs = dues.length ? Date.parse(dayStr(Math.max(...dues)) + 'T00:00:00Z') : start + 6 * DAY;
  const days = [];
  for (let d = start; d <= Math.max(start, Math.min(endMs, start + 13 * DAY)); d += DAY) {
    const key = new Date(d).toISOString().slice(0, 10);
    days.push({ day: key, n: new Set(acts.filter((a) => a.day === key).map((a) => a.student_id)).size });
  }
  const loggedAny = new Set(acts.map((a) => a.student_id)).size;
  res.json({
    hw: { id: hw.id, title: hw.title, topic: hw.topic, folder: hw.folder || '', tier: hw.tier, created: hw.created, free_order: hw.free_order, exercises: ex, items: JSON.parse(hw.items), extra: JSON.parse(hw.extra || '{}') },
    assignments: asg.map((a) => ({ id: a.id, class_id: a.class_id, class_name: a.cname, start_at: a.start_at, due_at: a.due_at, audience: a.audience, size: idsOf(a, allSt.filter((s) => s.class_id === a.class_id)).length })),
    cls: { id: c.id, name: c.name }, students: rows, days, loggedAny, classSize: students.length
  });
}));

/* ---------- student ---------- */
/* A student sees a homework only when an assignment that has started covers them. */
async function myAssignments(student) {
  const asg = await db.all('SELECT * FROM assignments WHERE class_id = ? AND start_at <= ?', [student.class_id, now()]);
  return asg.filter((a) => a.audience === 'all' || listOf(a).includes(student.id));
}
const dueOf = (asg) => { const d = asg.filter((a) => a.due_at).map((a) => a.due_at); return d.length ? Math.min(...d) : null; };
async function studentHw(req, id) {
  const mine = (await myAssignments(req.student)).filter((a) => a.homework_id === id);
  if (!mine.length) return null;
  const hw = await db.get('SELECT * FROM homework WHERE id = ?', [id]);
  if (hw) hw.due_at = dueOf(mine);
  return hw || null;
}
async function board(hw, student) {
  const asg = (await db.all('SELECT * FROM assignments WHERE class_id = ? AND homework_id = ?', [student.class_id, hw.id]));
  const students = await db.all('SELECT id,name FROM students WHERE class_id = ?', [student.class_id]);
  const covered = new Set(); asg.forEach((a) => idsOf(a, students).forEach((i) => covered.add(i)));
  const atts = await db.all('SELECT student_id,coins FROM attempts WHERE homework_id = ?', [hw.id]);
  return students.filter((s) => covered.has(s.id)).map((s) => ({ id: s.id, name: s.name, coins: atts.filter((a) => a.student_id === s.id).reduce((n, a) => n + a.coins, 0) }))
    .sort((a, b) => b.coins - a.coins || a.name.localeCompare(b.name));
}
/* one child, several classes: each class has its own student record, linked by link_id */
async function linkedStudents(s) {
  const key = s.link_id || s.id;
  return db.all('SELECT s.id, s.class_id, c.name AS cname, c.language FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? OR s.link_id = ? ORDER BY s.created', [key, key]);
}
async function switchStudent(req, id) {
  const tok = parseCookies(req).sid;
  await db.run('DELETE FROM sessions WHERE kind = ? AND user_id = ? AND token <> ?', ['student', id, tok]);
  await db.run('UPDATE sessions SET user_id = ? WHERE token = ? AND kind = ?', [id, tok, 'student']);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [now(), id]);
}
app.get('/api/student/classes', studentOnly(async (req, res) => {
  const rows = await linkedStudents(req.student);
  res.json({ classes: rows.map((r) => ({ id: r.id, name: r.cname, language: r.language, current: r.id === req.student.id })) });
}));
app.post('/api/student/switch', studentOnly(async (req, res) => {
  const rows = await linkedStudents(req.student), t = rows.find((r) => r.id === String(req.body.id || ''));
  if (!t) return res.status(404).json({ error: 'Class not found.' });
  await switchStudent(req, t.id);
  res.json({ ok: true });
}));
app.post('/api/student/join', studentOnly(async (req, res) => {
  const s = req.student, code = clean(req.body.code, 10).toUpperCase();
  if (limited('sj:' + s.id, 10, 600000)) return res.status(429).json({ error: 'Too many tries. Please wait a few minutes.' });
  const c = code && await db.get('SELECT * FROM classes WHERE code = ?', [code]);
  if (!c) return res.status(400).json({ error: 'That class code is not right. Check it with your teacher.' });
  const rows = await linkedStudents(s), have = rows.find((r) => r.class_id === c.id);
  if (have) { await switchStudent(req, have.id); return res.json({ ok: true, already: true, name: c.name }); }
  if (rows.length >= 6) return res.status(400).json({ error: 'You are already in 6 classes. Ask your teacher for help.' });
  const key = s.link_id || s.id;
  if (!s.link_id) await db.run('UPDATE students SET link_id = ? WHERE id = ?', [key, s.id]);
  const taken = new Set((await db.all('SELECT pin FROM students WHERE class_id = ?', [c.id])).map((x) => x.pin));
  const pin = taken.has(s.pin) ? newPin(taken) : s.pin, id = uid();
  await db.run('INSERT INTO students (id,class_id,name,pin,created,last_active,link_id) VALUES (?,?,?,?,?,?,?)', [id, c.id, s.name, pin, now(), now(), key]);
  await switchStudent(req, id);
  res.json({ ok: true, name: c.name, pin, samePin: pin === s.pin });
}));
app.get('/api/student/home', studentOnly(async (req, res) => {
  const s = req.student;
  const c = await db.get('SELECT * FROM classes WHERE id = ?', [s.class_id]);
  const mine = (await myAssignments(s)).sort((a, b) => b.start_at - a.start_at);
  const hwIds = [...new Set(mine.map((a) => a.homework_id))];
  const hws = hwIds.length ? await db.all('SELECT * FROM homework WHERE id IN (' + inList(hwIds) + ')', hwIds) : [];
  const hwBy = {}; hws.forEach((h) => { hwBy[h.id] = h; });
  const classmates = await db.all('SELECT id,name FROM students WHERE class_id = ?', [c.id]);
  const allAsg = await db.all('SELECT * FROM assignments WHERE class_id = ?', [c.id]);
  const allAtts = hwIds.length ? await db.all('SELECT * FROM attempts WHERE homework_id IN (' + inList(hwIds) + ')', hwIds) : [];
  const out = [];
  let coins = 0;
  for (const id of hwIds) {
    const h = hwBy[id]; if (!h) continue;
    const atts = allAtts.filter((a) => a.homework_id === id);
    const st = hwStatus(h, s.id, atts);
    coins += st.coins;
    const covered = new Set(); allAsg.filter((a) => a.homework_id === id).forEach((a) => idsOf(a, classmates).forEach((i) => covered.add(i)));
    const b = classmates.filter((m) => covered.has(m.id)).map((m) => ({ id: m.id, coins: atts.filter((a) => a.student_id === m.id).reduce((n, a) => n + a.coins, 0), name: m.name }))
      .sort((x, y) => y.coins - x.coins || x.name.localeCompare(y.name));
    out.push({ id: h.id, title: h.title, topic: h.topic, tier: h.tier, due_at: dueOf(mine.filter((a) => a.homework_id === id)), done: st.done.length, total: st.total, status: st.status, rank: b.findIndex((x) => x.id === s.id) + 1, of: b.length });
  }
  const notices = await db.all('SELECT id, message, created FROM notices WHERE class_id = ? AND created > ? ORDER BY created DESC LIMIT 3', [c.id, Date.now() - 14 * 86400000]);
  const tAsg = await db.all('SELECT id,due_at,test_id FROM test_assignments WHERE class_id = ? AND start_at <= ?', [c.id, now()]);
  let tTodo = 0;
  for (const a of tAsg) { const r = await db.get('SELECT status FROM test_results WHERE assignment_id = ? AND student_id = ?', [a.id, s.id]); if (!r && !(a.due_at && a.due_at < now())) tTodo++; }
  const ready = [];
  for (const a of tAsg) {
    const t = testById(a.test_id); if (!isGuided(t)) continue;
    const rel = await db.get('SELECT released_at FROM test_releases WHERE assignment_id = ? AND student_id = ?', [a.id, s.id]);
    const sub = await db.get('SELECT submitted_at, tmarks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, s.id]);
    if (rel && sub && sub.submitted_at) {
      const pub = parseJ(sub.tmarks)._pub, sm = pub && pub.sum; // only marks the teacher has released
      ready.push({ aid: a.id, title: t.title, at: Math.max(Number(rel.released_at), pub ? Number(pub.at) || 0 : 0), marks: sm ? { got: sm.got, out: sm.out } : null, marked_at: pub ? Number(pub.at) || 0 : 0 });
    }
  }
  ready.sort((x, y) => y.at - x.at);
  const linked = await linkedStudents(s);
  res.json({ ready: ready.slice(0, 5), classes: linked.map((r) => ({ id: r.id, name: r.cname, current: r.id === s.id })), student: { name: s.name, coins, demo: s.name === 'Demo Student' }, cls: { name: c.name, language: c.language }, homework: out, notices, tts: ttsOn(), tests: { total: tAsg.length, todo: tTodo } });
}));
app.get('/api/student/homework/:id', studentOnly(async (req, res) => {
  const hw = await studentHw(req, req.params.id);
  if (!hw) return res.status(404).json({ error: 'Homework not found.' });
  const c = await db.get('SELECT language FROM classes WHERE id = ?', [req.student.class_id]);
  const atts = await db.all('SELECT * FROM attempts WHERE homework_id = ? AND student_id = ?', [hw.id, req.student.id]);
  const done = {};
  atts.forEach((a) => { if (!done[a.lesson] || a.score / a.total > done[a.lesson].score / done[a.lesson].total) done[a.lesson] = { score: a.score, total: a.total }; });
  const b = await board(hw, req.student);
  const stRow = await db.get('SELECT secs FROM study WHERE id = ?', [req.student.id + ':' + hw.id]);
  res.json({
    study: stRow ? stRow.secs : 0, need: STUDY_SECS,
    hw: { id: hw.id, title: hw.title, topic: hw.topic, tier: hw.tier, due_at: hw.due_at, free_order: hw.free_order, exercises: JSON.parse(hw.exercises), items: JSON.parse(hw.items), extra: JSON.parse(hw.extra || '{}'), language: c.language },
    tts: ttsOn(),
    done, me: req.student.id, coins: b.find((x) => x.id === req.student.id).coins,
    board: b.map((x, i) => ({ rank: i + 1, name: x.name, coins: x.coins, me: x.id === req.student.id }))
  });
}));
app.post('/api/student/attempt', studentOnly(async (req, res) => {
  const hw = await studentHw(req, String(req.body.homework_id || ''));
  if (!hw) return res.status(404).json({ error: 'Homework not found.' });
  const lesson = String(req.body.lesson || '');
  if (!JSON.parse(hw.exercises).includes(lesson)) return res.status(400).json({ error: 'Unknown lesson.' });
  const total = Math.max(1, Math.min(80, parseInt(req.body.total, 10) || 1));
  const score = Math.max(0, Math.min(total, parseInt(req.body.score, 10) || 0));
  const secs = Math.max(0, Math.min(3600, parseInt(req.body.secs, 10) || 0));
  const prev = await db.all('SELECT score,total FROM attempts WHERE homework_id = ? AND student_id = ? AND lesson = ?', [hw.id, req.student.id, lesson]);
  const prevBest = prev.reduce((m, a) => Math.max(m, potential(a.score, a.total)), 0);
  const gain = Math.max(0, potential(score, total) - prevBest);
  await db.run('INSERT INTO attempts (id,student_id,homework_id,lesson,score,total,secs,coins,ts) VALUES (?,?,?,?,?,?,?,?,?)', [uid(), req.student.id, hw.id, lesson, score, total, secs, gain, now()]);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [now(), req.student.id]);
  res.json({ gained: gain });
}));
/* ---------- practice hub (game type > level > up to 3 lessons) ---------- */
async function seedLessons() {
  let seed = [];
  try { seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'practice.json'), 'utf8')); } catch (e) { return; }
  const have = new Set((await db.all('SELECT id FROM lessons')).map((r) => r.id));
  let n = 0;
  for (const [i, l] of seed.entries()) {
    const vals = [l.kind, l.level, l.title, l.topic || '', JSON.stringify(l.items || []), JSON.stringify(l.verbs || []), i];
    if (have.has(l.id)) await db.run('UPDATE lessons SET kind=?,level=?,title=?,topic=?,items=?,verbs=?,sort=? WHERE id=?', [...vals, l.id]);
    else { await db.run('INSERT INTO lessons (kind,level,title,topic,items,verbs,sort,id) VALUES (?,?,?,?,?,?,?,?)', [...vals, l.id]); n++; }
  }
  const ids = new Set(seed.map((l) => l.id));
  for (const id of have) if (!ids.has(id)) await db.run('DELETE FROM lessons WHERE id = ?', [id]);
  if (n) console.log('Practice lessons added:', n);
}
app.get('/api/teacher/practice', teacherOnly(async (req, res) => {
  const classes = await db.all('SELECT id,name FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  const cids = classes.map((c) => c.id);
  if (!cids.length) return res.json({ classes: [], students: [] });
  const students = await db.all('SELECT id,name,class_id FROM students WHERE class_id IN (' + inList(cids) + ') ORDER BY name', cids);
  const sids = students.map((x) => x.id);
  const rows = sids.length ? await db.all('SELECT * FROM practice_results WHERE student_id IN (' + inList(sids) + ') ORDER BY ts DESC', sids) : [];
  const lids = new Set(); rows.forEach((r) => { try { JSON.parse(r.lesson_ids).forEach((i) => lids.add(i)); } catch (e) { /* ignore */ } });
  const L = lids.size ? await db.all('SELECT id,title FROM lessons WHERE id IN (' + inList([...lids]) + ')', [...lids]) : [];
  const titles = {}; L.forEach((l) => { titles[l.id] = l.title; });
  const out = students.map((st) => {
    const r = rows.filter((x) => x.student_id === st.id);
    const score = r.reduce((n, x) => n + x.score, 0), total = r.reduce((n, x) => n + x.total, 0);
    const games = {}; r.forEach((x) => { const g = String(x.game).split('·')[0]; games[g] = (games[g] || 0) + 1; });
    return { id: st.id, name: st.name, class_id: st.class_id, sessions: r.length, pct: total ? Math.round(score / total * 100) : null, secs: r.reduce((n, x) => n + x.secs, 0), last: r[0] ? r[0].ts : null, games,
      recent: r.slice(0, 40).map((x) => { let ids = []; try { ids = JSON.parse(x.lesson_ids); } catch (e) { /* ignore */ } return { game: x.game, level: x.level, lessons: ids.map((i) => titles[i] || i), score: x.score, total: x.total, secs: x.secs, ts: x.ts }; }) };
  });
  res.json({ classes, students: out });
}));
/* every vocab list the teacher has set as homework is also open for free practice (level "class") */
async function hwLessons(req) {
  let tid = null;
  if (req.student) { const c = await db.get('SELECT teacher_id FROM classes WHERE id = ?', [req.student.class_id]); tid = c && c.teacher_id; }
  else if (req.teacher) tid = req.teacher.id;
  if (!tid) return [];
  const rows = await db.all('SELECT h.id,h.title,h.topic,h.folder,h.items,h.created FROM homework h JOIN classes c ON c.id = h.class_id WHERE c.teacher_id = ? ORDER BY h.created DESC', [tid]);
  const seen = new Set(), out = [];
  for (const h of rows) {
    let items = []; try { items = JSON.parse(h.items); } catch (e) { items = []; }
    items = items.filter((x) => x && x.fr && x.en).map((x) => ({ fr: String(x.fr), en: String(x.en) }));
    if (items.length < 2) continue;
    const sig = h.title + '|' + items.length + '|' + items[0].fr; // the same list set for two classes shows once
    if (seen.has(sig)) continue; seen.add(sig);
    out.push({ id: 'hw-' + h.id, kind: 'vocab', level: 'class', title: h.title, topic: (h.folder && h.folder.trim()) || h.topic || 'Class homework', items, verbs: [] });
  }
  return out;
}
app.get('/api/student/practice', practiceUser(async (req, res) => {
  const rows = await db.all('SELECT id,kind,level,title,topic,items,verbs FROM lessons ORDER BY sort');
  const mine = await hwLessons(req);
  res.json({ tts: ttsOn(), lessons: rows.map((r) => ({ id: r.id, kind: r.kind, level: r.level, title: r.title, topic: r.topic, n: JSON.parse(r.items).length + JSON.parse(r.verbs).length * 6 })).concat(mine.map((l) => ({ id: l.id, kind: l.kind, level: l.level, title: l.title, topic: l.topic, n: l.items.length }))) });
}));
app.get('/api/student/practice/verbs', practiceUser(async (req, res) => {
  const rows = await db.all("SELECT verbs FROM lessons WHERE kind = 'verb' ORDER BY sort");
  const TN = { 'présent': 'Present Indicative', 'futur proche': 'Immediate future', 'imparfait': 'Imperfect Indicative', 'passé composé': 'Perfect Indicative', 'futur simple': 'Future Indicative', 'present subjunctive': 'Present Subjunctive', 'subjonctif présent': 'Present Subjunctive', 'conditionnel': 'Present Conditional', 'conditionnel présent': 'Present Conditional', 'past conditional': 'Past Conditional', 'plus-que-parfait': 'Pluperfect Indicative' };
  const seen = new Set(), out = [];
  rows.forEach((r) => JSON.parse(r.verbs).forEach((v) => { const t = TN[v.tense] || v.tense, k = v.inf + '|' + t; if (seen.has(k) || !v.forms || v.forms.length !== 6) return; seen.add(k); out.push({ inf: v.inf, en: v.en, tense: t, forms: v.forms }); }));
  res.json({ tts: ttsOn(), verbs: out });
}));
app.get('/api/student/practice/lessons', practiceUser(async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3);
  if (!ids.length) return res.json({ tts: ttsOn(), lessons: [] });
  const rows = await db.all('SELECT * FROM lessons WHERE id IN (' + inList(ids.filter((i) => !i.startsWith('hw-'))) + ')', ids.filter((i) => !i.startsWith('hw-')));
  let out = rows.map((r) => ({ id: r.id, kind: r.kind, level: r.level, title: r.title, items: JSON.parse(r.items), verbs: JSON.parse(r.verbs) }));
  if (ids.some((i) => i.startsWith('hw-'))) { const mine = await hwLessons(req); out = out.concat(mine.filter((l) => ids.includes(l.id))); }
  res.json({ tts: ttsOn(), lessons: ids.map((i) => out.find((l) => l.id === i)).filter(Boolean) });
}));
app.post('/api/student/practice/result', practiceUser(async (req, res) => {
  if (!req.student) return res.json({ ok: true });
  const b = req.body || {};
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 3);
  const total = Math.max(1, Math.min(200, parseInt(b.total, 10) || 1));
  const score = Math.max(0, Math.min(total, parseInt(b.score, 10) || 0));
  const secs = Math.max(0, Math.min(7200, parseInt(b.secs, 10) || 0));
  await db.run('INSERT INTO practice_results (id,student_id,game,level,lesson_ids,score,total,secs,ts) VALUES (?,?,?,?,?,?,?,?,?)', [uid(), req.student.id, clean(b.game, 20), clean(b.level, 20), JSON.stringify(ids), score, total, secs, now()]);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [now(), req.student.id]);
  res.json({ ok: true });
}));
app.post('/api/student/study', studentOnly(async (req, res) => {
  const hw = await studentHw(req, String(req.body.homework_id || ''));
  if (!hw) return res.status(404).json({ error: 'Homework not found.' });
  const id = req.student.id + ':' + hw.id, t = now();
  const row = await db.get('SELECT * FROM study WHERE id = ?', [id]);
  const asked = Math.max(0, Math.min(30, parseInt(req.body.secs, 10) || 0));
  const gap = row ? Math.ceil((t - row.ts) / 1000) + 2 : 30; // cannot count more time than has really passed
  const add = Math.min(asked, gap);
  const secs = Math.min(STUDY_SECS, (row ? row.secs : 0) + add);
  if (row) await db.run('UPDATE study SET secs = ?, ts = ? WHERE id = ?', [secs, t, id]);
  else await db.run('INSERT INTO study (id,student_id,homework_id,secs,ts) VALUES (?,?,?,?,?)', [id, req.student.id, hw.id, secs, t]);
  res.json({ secs, need: STUDY_SECS });
}));
app.post('/api/student/ping', studentOnly(async (req, res) => {
  const secs = Math.max(0, Math.min(60, parseInt(req.body.secs, 10) || 0));
  const hwId = req.body.homework_id ? String(req.body.homework_id) : null;
  if (hwId && !(await studentHw(req, hwId))) return res.json({ ok: true });
  const day = dayStr(now());
  const row = await db.get('SELECT * FROM activity WHERE student_id = ? AND day = ? AND ' + (hwId ? 'homework_id = ?' : 'homework_id IS NULL'), hwId ? [req.student.id, day, hwId] : [req.student.id, day]);
  if (row) await db.run('UPDATE activity SET secs = secs + ? WHERE id = ?', [secs, row.id]);
  else await db.run('INSERT INTO activity (id,student_id,homework_id,day,secs) VALUES (?,?,?,?,?)', [uid(), req.student.id, hwId, day, secs]);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [now(), req.student.id]);
  res.json({ ok: true });
}));

/* ---------- optional cloud voice (Google Cloud Text-to-Speech) ---------- */
// Off by default. Set GOOGLE_TTS_API_KEY to use natural cloud voices; every phrase is cached in the database.
const TTS_KEY = process.env.GOOGLE_TTS_API_KEY || '';
const TTS_URL = process.env.TTS_API_URL || 'https://texttospeech.googleapis.com/v1/text:synthesize';
const TTS_VOICES = { 'fr-FR': process.env.TTS_VOICE_FR || 'fr-FR-Neural2-A', 'es-ES': process.env.TTS_VOICE_ES || 'es-ES-Neural2-A' };
let EDGE = null; try { EDGE = require('msedge-tts'); } catch (e) { /* optional */ }
const EDGE_VOICES = { 'fr-FR': 'fr-FR-DeniseNeural', 'es-ES': 'es-ES-ElviraNeural' };
let edgeFails = 0, edgeOffUntil = 0;
function ttsOn() { return !!TTS_KEY || (!!EDGE && Date.now() > edgeOffUntil); }
const xmlEsc = (t) => t.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
async function edgeSynth(text, lang, slow) {
  const tts = new EDGE.MsEdgeTTS();
  await tts.setMetadata(EDGE_VOICES[lang], EDGE.OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(xmlEsc(text), { rate: slow ? '-35%' : '-8%' });
  const chunks = [];
  await new Promise((ok, bad) => { const to = setTimeout(() => bad(new Error('timeout')), 15000); audioStream.on('data', (d) => chunks.push(d)); audioStream.on('close', () => { clearTimeout(to); ok(); }); audioStream.on('error', bad); });
  const buf = Buffer.concat(chunks); if (buf.length < 500) throw new Error('empty');
  return buf.toString('base64');
}
async function googleSynth(text, lang, slow) {
  const r = await fetch(TTS_URL + '?key=' + encodeURIComponent(TTS_KEY), { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: { text }, voice: { languageCode: lang, name: TTS_VOICES[lang] }, audioConfig: { audioEncoding: 'MP3', speakingRate: slow ? 0.7 : 0.92 } }) });
  if (!r.ok) throw new Error('google ' + r.status);
  const j = await r.json(); if (!j.audioContent) throw new Error('empty'); return j.audioContent;
}
async function synth(text, lang, slow) {
  if (TTS_KEY) return googleSynth(text, lang, slow);
  try { const a = await edgeSynth(text, lang, slow); edgeFails = 0; return a; }
  catch (e) { if (++edgeFails >= 3) { edgeOffUntil = Date.now() + 600000; edgeFails = 0; } console.error('Edge TTS failed:', e.message); throw e; }
}
app.get('/api/tts', wrap(async (req, res) => {
  const u = (await auth(req, 'student')) || (await auth(req, 'teacher'));
  if (!u) return res.status(401).json({ error: 'Please sign in.' });
  if (!ttsOn()) return res.status(404).json({ error: 'Cloud voice is not set up.' });
  const lang = TTS_VOICES[req.query.lang] ? req.query.lang : 'fr-FR';
  const text = clean(req.query.text, 200), slow = req.query.slow === '1';
  if (!text) return res.status(400).json({ error: 'No text.' });
  if (limited('tts:' + u.id, 600, 3600000)) return res.status(429).json({ error: 'Too many audio requests.' });
  const engine = TTS_KEY ? TTS_VOICES[lang] : EDGE_VOICES[lang];
  const key = crypto.createHash('sha1').update([lang, engine, slow ? 's' : 'n', text].join('|')).digest('hex');
  let row = await db.get('SELECT mp3 FROM audio WHERE key = ?', [key]);
  if (!row) {
    let mp3; try { mp3 = await synth(text, lang, slow); } catch (e) { return res.status(502).json({ error: 'Voice service error.' }); }
    try { await db.run('INSERT INTO audio (key,mp3,created) VALUES (?,?,?)', [key, mp3, now()]); } catch (e) { /* cached by another request */ }
    row = { mp3 };
  }
  res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=86400' });
  res.send(Buffer.from(row.mp3, 'base64'));
}));
// Teacher: pre-generate the voice for every word and sentence so lessons play instantly.
app.post('/api/library/warm', wrap(async (req, res) => {
  const t = await auth(req, 'teacher');
  if (!t) return res.status(401).json({ error: 'Please sign in.' });
  if (!ttsOn()) return res.status(404).json({ error: 'Cloud voice is not set up.' });
  const rows = await db.all('SELECT h.items FROM homework h JOIN classes c ON c.id = h.class_id WHERE c.teacher_id = ?', [t.id]);
  const texts = new Set();
  rows.forEach((r) => JSON.parse(r.items).forEach((i) => texts.add(clean(i.fr, 200))));
  let done = 0, skipped = 0;
  for (const text of texts) {
    const key = crypto.createHash('sha1').update(['fr-FR', TTS_KEY ? TTS_VOICES['fr-FR'] : EDGE_VOICES['fr-FR'], 'n', text].join('|')).digest('hex');
    if (await db.get('SELECT key FROM audio WHERE key = ?', [key])) { skipped++; continue; }
    if (done >= 150) break;
    let mp3; try { mp3 = await synth(text, 'fr-FR', false); } catch (e) { break; }
    try { await db.run('INSERT INTO audio (key,mp3,created) VALUES (?,?,?)', [key, mp3, now()]); } catch (e) {}
    done++;
  }
  res.json({ generated: done, already: skipped, remaining: Math.max(0, texts.size - done - skipped) });
}));

/* ---------- class tests: assigned to a class, hidden from everyone else ---------- */
let TESTBANK = [];
try { TESTBANK = JSON.parse(fs.readFileSync(path.join(__dirname, 'testbank', 'registry.json'), 'utf8')); } catch (e) { /* none */ }
const testById = (id) => TESTBANK.find((t) => t.id === id);
const pubTest = (t) => ({ id: t.id, title: t.title, marks: t.marks, skill: t.skill, desc: t.desc, folder: t.folder || '', sub: t.sub || '', kind: t.kind || 'test' });
const isGuided = (t) => !!t && t.kind === 'guided';
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const ownTestAsg = async (req, id) => {
  const a = await db.get('SELECT * FROM test_assignments WHERE id = ?', [id]);
  if (!a) return null;
  const c = await ownClass(req, a.class_id);
  return c ? { a, c } : null;
};
// a student can only reach an assignment given to their own class, once it has started
const parseJ = (x) => { try { return x ? JSON.parse(x) : {}; } catch (e) { return {}; } };

// The teacher's marks are a draft until they press "Release marks"; students only ever see the released copy (_pub).
const liveMarks = (tm) => { const o = {}; Object.keys(tm).filter((k) => k[0] !== '_').sort().forEach((k) => { o[k] = tm[k]; }); return o; };
const marksState = (tm) => {
  const has = Object.keys(liveMarks(tm)).length > 0, pub = tm._pub || null;
  const same = !!pub && JSON.stringify(liveMarks(tm)) === JSON.stringify(pub.marks || {}) && JSON.stringify(tm._sum || null) === JSON.stringify(pub.sum || null);
  return { reviewed: has, released: !!pub, dirty: has && !same, released_at: pub ? pub.at : null };
};
// a paper the student opened on their own from Resources (the teacher has not assigned it to the class): it is marked as soon as they hand in
async function isSelfStudy(a) {
  const r = RESOURCES.find((x) => x.guided === a.test_id);
  if (!r) return false;
  const hw = await db.get('SELECT id FROM homework WHERE class_id = ? AND extra LIKE ?', [a.class_id, '%"rid":"' + r.id + '"%']);
  return !hw;
}
async function studentTestAsg(student, id) {
  const a = await db.get('SELECT * FROM test_assignments WHERE id = ? AND class_id = ?', [id, student.class_id]);
  return a && a.start_at <= now() && testById(a.test_id) ? a : null;
}
const nz = (v, d) => (Number.isFinite(+v) ? +v : d);

app.get('/api/tests', teacherOnly(async (req, res) => {
  const classes = await db.all('SELECT id,name FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  const out = [];
  for (const c of classes) {
    const asg = await db.all('SELECT * FROM test_assignments WHERE class_id = ? ORDER BY start_at DESC', [c.id]);
    if (!asg.length) continue;
    const n = (await db.get('SELECT COUNT(*) AS n FROM students WHERE class_id = ?', [c.id])).n;
    for (const a of asg) {
      const t = testById(a.test_id); if (!t || (t.hidden && !isGuided(t))) continue;
      if (isGuided(t) && t.hidden && await isSelfStudy(a)) continue; // papers a student opened alone are on the Self-study page
      const rs = await db.all('SELECT status, score FROM test_results WHERE assignment_id = ?', [a.id]);
      const done = rs.filter((r) => r.status === 'done');
      out.push({ id: a.id, test_id: a.test_id, title: t.title, marks: t.marks, folder: t.folder || '', sub: t.sub || '', kind: t.kind || 'test', released: (await db.get('SELECT COUNT(*) AS n FROM test_releases WHERE assignment_id = ?', [a.id])).n, class_id: c.id, class_name: c.name, start_at: a.start_at, due_at: a.due_at, lock_on: !!a.lock_on, max_leaves: a.max_leaves,
        students: n, started: rs.length, done: done.length, avg: done.length ? Math.round(done.reduce((x, r) => x + r.score, 0) / done.length * 10) / 10 : null });
    }
  }
  res.json({ tests: TESTBANK.filter((t) => !t.hidden).map(pubTest), classes, assignments: out });
}));
app.post('/api/tests/assign', teacherOnly(async (req, res) => {
  const b = req.body || {};
  const t = testById(String(b.test_id || ''));
  if (!t) return res.status(400).json({ error: 'Choose a test.' });
  const cids = [...new Set((Array.isArray(b.class_ids) ? b.class_ids : []).map(String))];
  const classes = [];
  for (const id of cids) { const c = await ownClass(req, id); if (c) classes.push(c); }
  if (!classes.length) return res.status(400).json({ error: 'Choose at least one class.' });
  const start = parseInt(b.start_at, 10) || now();
  const due = b.due_at ? parseInt(b.due_at, 10) : null;
  if (due && due <= start) return res.status(400).json({ error: 'The closing time must be after the start time.' });
  const lock = b.lock_on === false ? 0 : 1;
  const max = Math.min(10, Math.max(1, parseInt(b.max_leaves, 10) || 3));
  let made = 0, skipped = [];
  for (const c of classes) {
    if (await db.get('SELECT id FROM test_assignments WHERE test_id = ? AND class_id = ?', [t.id, c.id])) { skipped.push(c.name); continue; }
    await db.run('INSERT INTO test_assignments (id,test_id,class_id,start_at,due_at,lock_on,max_leaves,created) VALUES (?,?,?,?,?,?,?,?)', [uid(), t.id, c.id, start, due, lock, max, now()]);
    made++;
  }
  if (!made) return res.status(400).json({ error: 'This test is already assigned to ' + skipped.join(', ') + '. Remove that assignment first if you want to set it again.' });
  res.json({ ok: true, made, skipped });
}));
app.put('/api/tests/assignments/:id', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  const b = req.body || {};
  const start = parseInt(b.start_at, 10) || o.a.start_at, due = b.due_at ? parseInt(b.due_at, 10) : null;
  if (due && due <= start) return res.status(400).json({ error: 'The closing time must be after the start time.' });
  await db.run('UPDATE test_assignments SET start_at = ?, due_at = ?, lock_on = ?, max_leaves = ? WHERE id = ?',
    [start, due, b.lock_on === false ? 0 : 1, Math.min(10, Math.max(1, parseInt(b.max_leaves, 10) || o.a.max_leaves)), o.a.id]);
  res.json({ ok: true });
}));
app.delete('/api/tests/assignments/:id', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  await db.run('DELETE FROM test_results WHERE assignment_id = ?', [o.a.id]);
  await db.run('DELETE FROM test_assignments WHERE id = ?', [o.a.id]);
  res.json({ ok: true });
}));
app.get('/api/tests/assignments/:id/results', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  const t = testById(o.a.test_id);
  const students = await db.all('SELECT id,name FROM students WHERE class_id = ? ORDER BY name', [o.c.id]);
  const rs = await db.all('SELECT id,student_id,status,started_at,finished_at,score,out_of,percent,secs,leaves,away_secs,auto,fix_done,fix_total FROM test_results WHERE assignment_id = ?', [o.a.id]);
  const by = {}; rs.forEach((r) => { by[r.student_id] = r; });
  const rel = new Set((await db.all('SELECT student_id FROM test_releases WHERE assignment_id = ?', [o.a.id])).map((x) => x.student_id));
  const subs = {}, fin = {}; (await db.all('SELECT student_id, submitted_at, tmarks FROM guided_subs WHERE assignment_id = ?', [o.a.id])).forEach((x) => { subs[x.student_id] = x.submitted_at ? Number(x.submitted_at) : 0; const tm = parseJ(x.tmarks); if (tm._sum) fin[x.student_id] = { got: tm._sum.got, out: tm._sum.out, released: !!tm._pub, dirty: marksState(tm).dirty }; });
  res.json({
    assignment: { id: o.a.id, start_at: o.a.start_at, due_at: o.a.due_at, lock_on: !!o.a.lock_on, max_leaves: o.a.max_leaves },
    test: pubTest(t), cls: { id: o.c.id, name: o.c.name },
    students: students.map((s) => { const r = by[s.id]; return { id: s.id, name: s.name, released: rel.has(s.id), has_draft: s.id in subs, final: fin[s.id] || null, submitted_at: subs[s.id] || null, result_id: r ? r.id : null, status: r ? r.status : 'none',
      score: r ? r.score : null, out_of: r ? r.out_of : null, percent: r ? r.percent : null, secs: r ? r.secs : null, leaves: r ? r.leaves : 0, away: r ? r.away_secs : 0, auto: r ? !!r.auto : false,
      fix_done: r ? r.fix_done : null, fix_total: r ? r.fix_total : null, finished_at: r ? r.finished_at : null, started_at: r ? r.started_at : null }; })
  });
}));
app.get('/api/tests/results/:rid', teacherOnly(async (req, res) => {
  const r = await db.get('SELECT * FROM test_results WHERE id = ?', [req.params.rid]);
  const o = r && await ownTestAsg(req, r.assignment_id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  const st = await db.get('SELECT name FROM students WHERE id = ?', [r.student_id]);
  let report = null; try { report = JSON.parse(r.report || 'null'); } catch (e) { /* none */ }
  res.json({ student: st ? st.name : '', score: r.score, out_of: r.out_of, report });
}));
app.post('/api/tests/results/:rid/reset', teacherOnly(async (req, res) => {
  const r = await db.get('SELECT * FROM test_results WHERE id = ?', [req.params.rid]);
  const o = r && await ownTestAsg(req, r.assignment_id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  await db.run('DELETE FROM test_results WHERE id = ?', [r.id]);
  res.json({ ok: true });
}));


/* ---------- guided papers: a study page whose answers the teacher releases student by student ---------- */
app.post('/api/tests/assignments/:id/release', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Not found.' });
  if (!isGuided(testById(o.a.test_id))) return res.status(400).json({ error: 'This test has no answer release.' });
  const b = req.body || {}, on = b.on !== false;
  const mine = (await db.all('SELECT id FROM students WHERE class_id = ?', [o.c.id])).map((x) => x.id);
  let ids = b.all ? mine : [String(b.student_id || '')].filter((x) => mine.includes(x));
  if (!ids.length) return res.status(400).json({ error: 'Choose a student.' });
  if (on) { // answers can only be released to students who have handed in
    const handed = new Set((await db.all('SELECT student_id FROM guided_subs WHERE assignment_id = ? AND submitted_at IS NOT NULL', [o.a.id])).map((x) => x.student_id));
    const ok = ids.filter((x) => handed.has(x));
    if (!ok.length) return res.status(400).json({ error: ids.length === 1 ? 'This student has not handed in yet, so the answers cannot be released.' : 'No one has handed in yet, so there is nothing to release.' });
    ids = ok;
  }
  for (const sid of ids) {
    await db.run('DELETE FROM test_releases WHERE assignment_id = ? AND student_id = ?', [o.a.id, sid]);
    if (on) await db.run('INSERT INTO test_releases (assignment_id,student_id,released_at) VALUES (?,?,?)', [o.a.id, sid, now()]);
  }
  res.json({ ok: true, changed: ids.length });
}));
const answersFile = (t) => path.join(__dirname, 'testbank', t.id + '.answers.json');
app.get('/api/student/tests/:aid/answers', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  const t = a && testById(a.test_id);
  if (!isGuided(t)) return res.status(404).json({ error: 'Not found.' });
  const rel = await db.get('SELECT 1 AS x FROM test_releases WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  res.set('Cache-Control', 'no-store');
  const sub = await db.get('SELECT submitted_at, tmarks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  if (!rel || !(sub && sub.submitted_at)) return res.json({ released: false }); // answers open only after the student hands in AND the teacher releases
  res.json({ released: true, answers: JSON.parse(fs.readFileSync(answersFile(t), 'utf8')), tmarks: (parseJ(sub.tmarks)._pub || {}).marks || {} });
}));
const cleanAnswers = (b) => {
  const g = {}, c = {}, v = {};
  const src = b && typeof b === 'object' ? b : {};
  Object.entries(src.g || {}).slice(0, 120).forEach(([k, v]) => { if (SAFE_FILE.test(k) && Number.isInteger(v) && v >= 0 && v < 12) g[k] = v; });
  Object.entries(src.c || {}).slice(0, 40).forEach(([k, x]) => { if (SAFE_FILE.test(k) && typeof x === 'string') c[k] = x.slice(0, 2000); });
  Object.entries(src.v || {}).slice(0, 120).forEach(([k, x]) => { if (SAFE_FILE.test(k) && typeof x === 'string') v[k] = x.slice(0, 300); });
  return { g, c, v };
};
app.get('/api/student/tests/:aid/mine', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!isGuided(a && testById(a.test_id))) return res.status(404).json({ error: 'Not found.' });
  const r = await db.get('SELECT answers, submitted_at FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  res.set('Cache-Control', 'no-store');
  let answers = null; try { answers = r ? JSON.parse(r.answers) : null; } catch (e) { /* none */ }
  res.json({ answers, submitted_at: r && r.submitted_at ? Number(r.submitted_at) : null });
}));
app.post('/api/student/tests/:aid/mine', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!isGuided(a && testById(a.test_id))) return res.status(404).json({ error: 'Not found.' });
  const rel = await db.get('SELECT 1 AS x FROM test_releases WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  if (rel) return res.status(403).json({ error: 'Your teacher has already unlocked the answers, so your answers are locked.' });
  const ans = JSON.stringify(cleanAnswers((req.body || {}).answers));
  const final = !!(req.body || {}).submit;
  const old = await db.get('SELECT submitted_at FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  const subAt = final ? now() : (old && old.submitted_at ? Number(old.submitted_at) : null);
  await db.run('DELETE FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  await db.run('INSERT INTO guided_subs (assignment_id,student_id,answers,submitted_at,updated_at) VALUES (?,?,?,?,?)', [a.id, req.student.id, ans, subAt, now()]);
  let released = false;
  if (final && await isSelfStudy(a)) { // self-study: mark straight away
    await db.run('DELETE FROM test_releases WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
    await db.run('INSERT INTO test_releases (assignment_id,student_id,released_at) VALUES (?,?,?)', [a.id, req.student.id, now()]);
    released = true;
  }
  res.json({ ok: true, submitted_at: subAt, released });
}));
// the marks the reader worked out when a student handed in a paper they opened on their own
app.post('/api/student/tests/:aid/marks', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!isGuided(a && testById(a.test_id)) || !(await isSelfStudy(a))) return res.status(404).json({ error: 'Not found.' });
  const sub = await db.get('SELECT submitted_at, marks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  if (!sub || !sub.submitted_at || sub.marks) return res.json({ ok: true });
  const n = (x, max) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
  const b = req.body || {};
  const m = { ex: [n(b.ex && b.ex[0], 200), n(b.ex && b.ex[1], 200)], wr: [n(b.wr && b.wr[0], 200), n(b.wr && b.wr[1], 200)] };
  await db.run('UPDATE guided_subs SET marks = ? WHERE assignment_id = ? AND student_id = ?', [JSON.stringify(m), a.id, req.student.id]);
  res.json({ ok: true });
}));
// teacher: every paper a student did on their own, with the marks
app.get('/api/tests/selfstudy', teacherOnly(async (req, res) => {
  const classes = await db.all('SELECT id,name FROM classes WHERE teacher_id = ? ORDER BY name', [req.teacher.id]);
  const out = [];
  for (const c of classes) {
    const asg = await db.all('SELECT * FROM test_assignments WHERE class_id = ?', [c.id]);
    const students = await db.all('SELECT id,name FROM students WHERE class_id = ?', [c.id]);
    const nm = {}; students.forEach((s) => { nm[s.id] = s.name; });
    for (const a of asg) {
      const t = testById(a.test_id); if (!isGuided(t) || !(await isSelfStudy(a))) continue;
      const subs = await db.all('SELECT student_id, submitted_at, updated_at, marks, tmarks FROM guided_subs WHERE assignment_id = ?', [a.id]);
      for (const g of subs) {
        if (!nm[g.student_id]) continue;
        let marks = null; try { marks = g.marks ? JSON.parse(g.marks) : null; } catch (e) { /* none */ }
        const tm = parseJ(g.tmarks), ms = marksState(tm), reviewed = ms.reviewed;
        out.push({ aid: a.id, sid: g.student_id, student: nm[g.student_id], class_id: c.id, cls: c.name, paper: t.title, submitted_at: g.submitted_at ? Number(g.submitted_at) : null, updated_at: Number(g.updated_at), marks, final: tm._sum ? { got: tm._sum.got, out: tm._sum.out } : null, reviewed, mreleased: ms.released, mdirty: ms.dirty });
      }
    }
  }
  out.sort((x, y) => (y.submitted_at || y.updated_at) - (x.submitted_at || x.updated_at));
  res.json({ items: out });
}));
app.get('/api/tests/assignments/:id/submission/:sid', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  const t = o && testById(o.a.test_id);
  if (!isGuided(t)) return res.status(404).json({ error: 'Not found.' });
  const st = await db.get('SELECT id,name FROM students WHERE id = ? AND class_id = ?', [req.params.sid, o.c.id]);
  if (!st) return res.status(404).json({ error: 'Not found.' });
  const r = await db.get('SELECT answers, submitted_at, tmarks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [o.a.id, st.id]);
  let answers = null; try { answers = r ? JSON.parse(r.answers) : null; } catch (e) { /* none */ }
  res.set('Cache-Control', 'no-store');
  res.json({ student: st.name, answers, tmarks: parseJ(r && r.tmarks), marks_state: marksState(parseJ(r && r.tmarks)), submitted_at: r && r.submitted_at ? Number(r.submitted_at) : null, key: JSON.parse(fs.readFileSync(answersFile(t), 'utf8')) });
}));
app.put('/api/tests/assignments/:id/submission/:sid/tmarks', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o || !isGuided(testById(o.a.test_id))) return res.status(404).json({ error: 'Not found.' });
  const g = await db.get('SELECT tmarks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [o.a.id, req.params.sid]);
  if (!g) return res.status(404).json({ error: 'This student has no work on this paper.' });
  const sm = (req.body || {}).sum;
  if (sm) { // the teacher's running total, kept beside the per-question marks
    const m2 = parseJ(g.tmarks), n = (x) => Math.max(0, Math.min(500, Math.round(Number(x) * 2) / 2 || 0));
    m2._sum = { got: n(sm.got), out: n(sm.out), at: now() };
    await db.run('UPDATE guided_subs SET tmarks = ? WHERE assignment_id = ? AND student_id = ?', [JSON.stringify(m2), o.a.id, req.params.sid]);
    return res.json({ ok: true, state: marksState(m2) });
  }
  const q = clean((req.body || {}).q, 20); if (!q) return res.status(400).json({ error: 'Which question?' });
  const m = parseJ(g.tmarks), mk = (req.body || {}).mark;
  if (mk === null || mk === undefined || mk === '') delete m[q]; else m[q] = Math.max(0, Math.min(20, Math.round(Number(mk) * 2) / 2 || 0));
  await db.run('UPDATE guided_subs SET tmarks = ? WHERE assignment_id = ? AND student_id = ?', [JSON.stringify(m), o.a.id, req.params.sid]);
  res.json({ ok: true, tmarks: m, state: marksState(m) });
}));
app.post('/api/tests/assignments/:id/submission/:sid/release-marks', teacherOnly(async (req, res) => {
  const o = await ownTestAsg(req, req.params.id);
  if (!o || !isGuided(testById(o.a.test_id))) return res.status(404).json({ error: 'Not found.' });
  const g = await db.get('SELECT tmarks FROM guided_subs WHERE assignment_id = ? AND student_id = ?', [o.a.id, req.params.sid]);
  if (!g) return res.status(404).json({ error: 'This student has no work on this paper.' });
  const tm = parseJ(g.tmarks);
  if (!tm._sum) return res.status(400).json({ error: 'Set at least one mark first.' });
  tm._pub = { marks: liveMarks(tm), sum: tm._sum, at: now() };
  await db.run('UPDATE guided_subs SET tmarks = ? WHERE assignment_id = ? AND student_id = ?', [JSON.stringify(tm), o.a.id, req.params.sid]);
  res.json({ ok: true, state: marksState(tm) });
}));
app.get('/tests/review/:aid/:sid', wrap(async (req, res) => {
  const tc = await auth(req, 'teacher');
  if (!tc) return res.redirect('/');
  req.teacher = tc;
  const o = await ownTestAsg(req, req.params.aid);
  const t = o && testById(o.a.test_id);
  if (!isGuided(t)) return res.redirect('/#/t/tests');
  const st = await db.get('SELECT id,name FROM students WHERE id = ? AND class_id = ?', [req.params.sid, o.c.id]);
  if (!st) return res.redirect('/#/t/tests');
  await sendTest(res, t, { mode: 'review', assignment: o.a.id, sid: st.id, sname: st.name, kind: 'guided', title: t.title + ' · ' + st.name, assetBase: '/tests/asset-preview/' + t.id + '/' });
}));
app.get('/api/tests/answers/:tid', teacherOnly(async (req, res) => {
  const t = testById(req.params.tid);
  if (!isGuided(t)) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'no-store');
  res.json({ released: true, answers: JSON.parse(fs.readFileSync(answersFile(t), 'utf8')) });
}));

app.get('/api/student/tests', studentOnly(async (req, res) => {
  const asg = await db.all('SELECT * FROM test_assignments WHERE class_id = ? AND start_at <= ? ORDER BY start_at DESC', [req.student.class_id, now()]);
  const out = [];
  for (const a of asg) {
    const t = testById(a.test_id); if (!t || t.hidden) continue;
    const r = await db.get('SELECT status,score,out_of,percent FROM test_results WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
    const closed = !!(a.due_at && a.due_at < now());
    if (isGuided(t)) {
      const rel = await db.get('SELECT 1 AS x FROM test_releases WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
      out.push({ id: a.id, title: t.title, marks: t.marks, skill: t.skill, desc: t.desc, folder: t.folder || '', sub: t.sub || '', kind: 'guided', due_at: a.due_at, closed: false, status: 'open', released: !!rel });
      continue;
    }
    out.push({ id: a.id, title: t.title, folder: t.folder || '', sub: t.sub || '', kind: 'test', marks: t.marks, skill: t.skill, desc: t.desc, due_at: a.due_at, closed,
      status: r ? r.status : (closed ? 'missed' : 'todo'), score: r && r.status === 'done' ? r.score : null, out_of: r ? r.out_of : null, percent: r ? r.percent : null });
  }
  res.json({ tests: out });
}));
app.post('/api/student/tests/:aid/start', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!a) return res.status(404).json({ error: 'Test not found.' });
  const r = await db.get('SELECT id,status FROM test_results WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  if (r && r.status === 'done') return res.status(409).json({ error: 'You have already finished this test.' });
  if (r) return res.status(409).json({ error: 'You already started this test earlier. Ask your teacher to reset it so you can take it again.' });
  if (a.due_at && a.due_at < now()) return res.status(409).json({ error: 'This test is closed. Ask your teacher.' });
  try {
    await db.run('INSERT INTO test_results (id,assignment_id,student_id,status,started_at,leaves) VALUES (?,?,?,?,?,0)', [uid(), a.id, req.student.id, 'started', now()]);
  } catch (e) { return res.status(409).json({ error: 'You already started this test earlier. Ask your teacher to reset it so you can take it again.' }); }
  res.json({ ok: true });
}));
app.post('/api/student/tests/:aid/event', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!a) return res.status(404).json({ error: 'Test not found.' });
  const n = Math.min(50, Math.max(0, Math.round(nz(req.body.leaves, 0))));
  await db.run("UPDATE test_results SET leaves = ? WHERE assignment_id = ? AND student_id = ? AND status = 'started' AND leaves < ?", [n, a.id, req.student.id, n]);
  res.json({ ok: true });
}));
app.post('/api/student/tests/:aid/submit', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!a) return res.status(404).json({ error: 'Test not found.' });
  const t = testById(a.test_id);
  const r = await db.get('SELECT id,status,started_at,leaves FROM test_results WHERE assignment_id = ? AND student_id = ?', [a.id, req.student.id]);
  if (!r) return res.status(400).json({ error: 'Please start the test first.' });
  if (r.status === 'done') return res.status(409).json({ error: 'This test was already submitted.' });
  const rep = req.body && req.body.report;
  if (!rep || !Array.isArray(rep.questions) || !rep.questions.length || rep.questions.length > 60) return res.status(400).json({ error: 'The result could not be read. Please try again.' });
  // the score is re-added from the individual marks, so it cannot disagree with the answers
  const qs = rep.questions.map((q) => ({ n: Math.round(nz(q.n, 0)), section: clean(q.section, 2), prompt: clean(q.prompt, 200), given: clean(q.given, 300), ans: clean(q.ans, 300),
    marks: [0, 0.5, 1].includes(+q.marks) ? +q.marks : 0, attempts: Math.min(20, Math.max(0, Math.round(nz(q.attempts, 0)))) }));
  const score = qs.reduce((n, q) => n + q.marks, 0);
  const out = t.marks;
  const secs = Math.max(1, Math.round((now() - r.started_at) / 1000));
  const leaves = Math.max(r.leaves, Math.min(50, Math.round(nz(rep.tabLeaves, 0))));
  const fix = rep.fixIt || {};
  const clientSections = Array.isArray(rep.sections) ? rep.sections.slice(0, 12).map((s) => ({ id: clean(s.id, 2), got: nz(s.got, 0), max: nz(s.max, 0) })) : [];
  const report = JSON.stringify({ questions: qs, sections: clientSections, late: !!(a.due_at && a.due_at < now()) });
  await db.run("UPDATE test_results SET status='done', finished_at=?, score=?, out_of=?, percent=?, secs=?, leaves=?, away_secs=?, auto=?, fix_done=?, fix_total=?, report=? WHERE id = ?",
    [now(), score, out, Math.round(score / out * 100), secs, leaves, Math.min(86400, Math.max(0, Math.round(nz(rep.secondsAway, 0)))), rep.autoSubmitted ? 1 : 0,
      Math.max(0, Math.round(nz(fix.done, 0))), Math.max(0, Math.round(nz(fix.total, 0))), report, r.id]);
  res.json({ ok: true, score });
}));
app.post('/api/student/tests/:aid/fix', studentOnly(async (req, res) => {
  const a = await studentTestAsg(req.student, req.params.aid);
  if (!a) return res.status(404).json({ error: 'Test not found.' });
  await db.run("UPDATE test_results SET fix_done = ?, fix_total = ? WHERE assignment_id = ? AND student_id = ? AND status = 'done'",
    [Math.max(0, Math.round(nz(req.body.done, 0))), Math.max(0, Math.round(nz(req.body.total, 0))), a.id, req.student.id]);
  res.json({ ok: true });
}));

// The test pages. Not public files: a student only gets the page for a test assigned to their class.
async function sendTest(res, t, site) {
  let html = fs.readFileSync(path.join(__dirname, 'testbank', t.file), 'utf8');
  if (t.paper) site = Object.assign({}, site, { paper: t.paper });
  html = html.replace('/*__SITE__*/null', () => JSON.stringify(site).replace(/</g, '\\u003c'));
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Type': 'text/html; charset=utf-8' });
  res.send(html);
}
/* ---------- resource hand-in (written work from a resource page) ---------- */
const keepNl = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const subResource = (rid) => RESOURCES.find((r) => r.id === rid && r.handin);
app.get('/api/student/resource-submit', studentOnly(async (req, res) => {
  const r = subResource(String(req.query.rid || ''));
  if (!r) return res.status(404).json({ error: 'Unknown resource.' });
  const row = await db.get('SELECT submitted_at, updated_at FROM resource_subs WHERE student_id = ? AND rid = ?', [req.student.id, r.id]);
  res.json({ submitted: !!row, at: row ? row.updated_at : null });
}));
app.post('/api/student/resource-submit', studentOnly(async (req, res) => {
  const r = subResource(String((req.body || {}).rid || ''));
  if (!r) return res.status(404).json({ error: 'Unknown resource.' });
  const b = req.body || {};
  const data = {
    email: keepNl(b.email, 6000),
    plan: (Array.isArray(b.plan) ? b.plan : []).slice(0, 12).map((p) => ({ l: clean(p && p.l, 80), t: keepNl(p && p.t, 1500) })),
    practice: Math.max(0, Math.min(100, parseInt(b.practice, 10) || 0)),
    tests: (Array.isArray(b.tests) ? b.tests : []).slice(0, 6).map((t) => ({ l: clean(t && t.l, 60), s: clean(t && t.s, 30) }))
  };
  if (!r.scored && data.email.split(/\s+/).filter(Boolean).length < 10) return res.status(400).json({ error: 'Write your e-mail first.' });
  const t = now();
  const had = await db.get('SELECT submitted_at FROM resource_subs WHERE student_id = ? AND rid = ?', [req.student.id, r.id]);
  if (had) await db.run('UPDATE resource_subs SET data = ?, updated_at = ? WHERE student_id = ? AND rid = ?', [JSON.stringify(data), t, req.student.id, r.id]);
  else await db.run('INSERT INTO resource_subs (student_id,rid,data,submitted_at,updated_at) VALUES (?,?,?,?,?)', [req.student.id, r.id, JSON.stringify(data), t, t]);
  // mark the assigned homework as done, so it shows as complete in the teacher's homework view
  const hw = await db.get('SELECT id FROM homework WHERE class_id = ? AND extra LIKE ?', [req.student.class_id, '%"rid":"' + r.id + '"%']);
  if (hw) {
    const a = await db.get('SELECT id FROM attempts WHERE homework_id = ? AND student_id = ? AND lesson = ?', [hw.id, req.student.id, 'RES']);
    if (!a) await db.run('INSERT INTO attempts (id,student_id,homework_id,lesson,score,total,secs,coins,ts) VALUES (?,?,?,?,?,?,?,?,?)', [uid(), req.student.id, hw.id, 'RES', 1, 1, 0, 0, t]);
  }
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [t, req.student.id]);
  res.json({ ok: true, at: t });
}));
app.get('/api/teacher/resource-subs', teacherOnly(async (req, res) => {
  const r = subResource(String(req.query.rid || ''));
  if (!r) return res.status(404).json({ error: 'Unknown resource.' });
  const classes = await db.all('SELECT id,name FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  const out = [];
  for (const c of classes) {
    const students = await db.all('SELECT id,name FROM students WHERE class_id = ? ORDER BY name', [c.id]);
    if (!students.length) continue;
    const rows = await db.all('SELECT rs.* FROM resource_subs rs JOIN students s ON s.id = rs.student_id WHERE s.class_id = ? AND rs.rid = ?', [c.id, r.id]);
    const by = {}; rows.forEach((x) => { by[x.student_id] = x; });
    const hw = await db.get('SELECT id FROM homework WHERE class_id = ? AND extra LIKE ?', [c.id, '%"rid":"' + r.id + '"%']);
    if (!hw && !rows.length) continue;
    out.push({ id: c.id, name: c.name, students: students.map((s) => {
      const x = by[s.id]; let d = null; if (x) { try { d = JSON.parse(x.data); } catch (e) { d = null; } }
      return { id: s.id, name: s.name, at: x ? x.updated_at : null, first: x ? x.submitted_at : null, data: d };
    }) });
  }
  res.json({ title: r.title, scored: !!r.scored, classes: out });
}));
/* ---------- booklets with live exercises (pronouns booklet): progress per student + class report ---------- */
const BOOKLETS = { pronoms: true, tenses: true };
app.get('/api/student/booklet', studentOnly(async (req, res) => {
  const b = String(req.query.b || '');
  if (!BOOKLETS[b]) return res.status(404).json({ error: 'Unknown booklet.' });
  const rows = await db.all('SELECT ex,score,total,done,answers,updated_at FROM booklet_progress WHERE student_id = ? AND book = ?', [req.student.id, b]);
  const exs = {};
  rows.forEach((r) => { let a = null; try { a = JSON.parse(r.answers); } catch (e) { a = null; } exs[r.ex] = { s: r.score, t: r.total, d: r.done, a, u: Number(r.updated_at) }; });
  res.json({ name: req.student.name, exs });
}));
app.post('/api/student/booklet', studentOnly(async (req, res) => {
  const x = req.body || {}, b = String(x.b || '');
  if (!BOOKLETS[b]) return res.status(404).json({ error: 'Unknown booklet.' });
  const ex = clean(x.ex, 12); if (!ex) return res.status(400).json({ error: 'Missing exercise.' });
  const total = Math.max(0, Math.min(200, parseInt(x.t, 10) || 0));
  const score = Math.max(0, Math.min(total, parseInt(x.s, 10) || 0));
  const done = x.d ? 1 : 0;
  const ans = JSON.stringify(x.a == null ? null : x.a).slice(0, 20000);
  let okAns = ans; try { JSON.parse(okAns); } catch (e) { okAns = 'null'; }
  const t = now(), day = new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const had = await db.get('SELECT ex FROM booklet_progress WHERE student_id = ? AND book = ? AND ex = ?', [req.student.id, b, ex]);
  if (had) await db.run('UPDATE booklet_progress SET score = ?, total = ?, done = ?, answers = ?, updated_at = ? WHERE student_id = ? AND book = ? AND ex = ?', [score, total, done, okAns, t, req.student.id, b, ex]);
  else await db.run('INSERT INTO booklet_progress (student_id,book,ex,score,total,done,answers,first_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [req.student.id, b, ex, score, total, done, okAns, t, t]);
  const dd = await db.get('SELECT day FROM booklet_days WHERE student_id = ? AND book = ? AND day = ?', [req.student.id, b, day]);
  if (!dd) await db.run('INSERT INTO booklet_days (student_id,book,day) VALUES (?,?,?)', [req.student.id, b, day]);
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [t, req.student.id]);
  res.json({ ok: true, at: t });
}));
app.get('/api/teacher/booklet-report', teacherOnly(async (req, res) => {
  const b = String(req.query.b || '');
  if (!BOOKLETS[b]) return res.status(404).json({ error: 'Unknown booklet.' });
  const classes = await db.all('SELECT id,name FROM classes WHERE teacher_id = ? ORDER BY created', [req.teacher.id]);
  const out = [];
  for (const c of classes) {
    const students = await db.all('SELECT id,name FROM students WHERE class_id = ? ORDER BY name', [c.id]);
    if (!students.length) continue;
    const rows = await db.all('SELECT p.student_id,p.ex,p.score,p.total,p.done,p.updated_at FROM booklet_progress p JOIN students s ON s.id = p.student_id WHERE s.class_id = ? AND p.book = ?', [c.id, b]);
    const days = await db.all('SELECT d.student_id,d.day FROM booklet_days d JOIN students s ON s.id = d.student_id WHERE s.class_id = ? AND d.book = ?', [c.id, b]);
    const by = {}; students.forEach((s) => { by[s.id] = { id: s.id, name: s.name, exs: {}, days: 0, last: null }; });
    rows.forEach((r) => { const o = by[r.student_id]; if (!o) return; o.exs[r.ex] = { s: r.score, t: r.total, d: r.done, u: Number(r.updated_at) }; if (!o.last || Number(r.updated_at) > o.last) o.last = Number(r.updated_at); });
    days.forEach((d) => { if (by[d.student_id]) by[d.student_id].days++; });
    out.push({ id: c.id, name: c.name, students: students.map((s) => by[s.id]) });
  }
  res.json({ classes: out, now: now() });
}));
/* ---------- written work sent for correction (essays, letters, translations, dialogues) ---------- */
app.post('/api/student/writing-submit', studentOnly(async (req, res) => {
  const b = req.body || {};
  const paper = clean(b.paper, 60), part = clean(b.part, 40), label = clean(b.label, 120);
  const text = keepNl(b.text, 8000);
  if (!paper || !part) return res.status(400).json({ error: 'Missing details.' });
  if (text.split(/\s+/).filter(Boolean).length < 5) return res.status(400).json({ error: 'Write a little more first (at least five words).' });
  const t = now(), parent = b.parent ? clean(b.parent, 40) : null;
  const had = parent ? null : await db.get("SELECT id FROM writing_subs WHERE student_id = ? AND paper = ? AND part = ? AND status = 'new' AND parent IS NULL", [req.student.id, paper, part]);
  let id;
  if (had) { id = had.id; await db.run('UPDATE writing_subs SET text = ?, label = ?, updated = ? WHERE id = ?', [text, label, t, id]); }
  else { id = uid(); await db.run('INSERT INTO writing_subs (id,student_id,paper,part,label,text,parent,status,seen,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, req.student.id, paper, part, label, text, parent, 'new', 0, t, t]); }
  await db.run('UPDATE students SET last_active = ? WHERE id = ?', [t, req.student.id]);
  res.json({ ok: true, id, at: t });
}));
app.post('/api/student/writing-photo', studentOnly(async (req, res) => {
  const b = req.body || {};
  const img = String(b.image || '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 3000000) return res.status(400).json({ error: 'That photo could not be used. Try again.' });
  const t = now();
  let sub = null;
  if (b.sub) sub = await db.get('SELECT id FROM writing_subs WHERE id = ? AND student_id = ? AND status = ?', [clean(b.sub, 40), req.student.id, 'new']);
  if (!sub) {
    const id = uid();
    await db.run('INSERT INTO writing_subs (id,student_id,paper,part,label,text,parent,status,seen,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, req.student.id, 'photo', 'photo-' + id.slice(0, 6), clean(b.label, 120) || 'Notebook work', '', null, 'new', 0, t, t]);
    sub = { id };
  }
  const n = await db.get('SELECT COUNT(*) AS n FROM writing_imgs WHERE sub_id = ?', [sub.id]);
  if (n && Number(n.n) >= 4) return res.status(400).json({ error: 'You can send up to four photos.' });
  await db.run('INSERT INTO writing_imgs (id,sub_id,data,created) VALUES (?,?,?,?)', [uid(), sub.id, img, t]);
  await db.run('UPDATE writing_subs SET updated = ? WHERE id = ?', [t, sub.id]);
  res.json({ ok: true, sub: sub.id });
}));
app.get('/api/writing-img/:id', wrap(async (req, res) => {
  const im = await db.get('SELECT i.data, w.student_id FROM writing_imgs i JOIN writing_subs w ON w.id = i.sub_id WHERE i.id = ?', [req.params.id]);
  if (!im) return res.status(404).end();
  const st = await auth(req, 'student');
  let ok = st && st.id === im.student_id;
  if (!ok) {
    const tc = await auth(req, 'teacher');
    if (tc) ok = !!(await db.get('SELECT s.id FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND c.teacher_id = ?', [im.student_id, tc.id]));
  }
  if (!ok) return res.status(403).end();
  const buf = Buffer.from(im.data.split(',')[1], 'base64');
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' }).send(buf);
}));
app.post('/api/teacher/writing-ocr', teacherOnly(async (req, res) => {
  const row = await db.get('SELECT w.id FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE w.id = ? AND c.teacher_id = ?', [clean((req.body || {}).id, 40), req.teacher.id]);
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const imgs = await db.all('SELECT data FROM writing_imgs WHERE sub_id = ? ORDER BY created', [row.id]);
  if (!imgs.length) return res.status(400).json({ error: 'There are no photos.' });
  const AK = process.env.ANTHROPIC_API_KEY || '', GK = process.env.GOOGLE_VISION_API_KEY || process.env.GOOGLE_TTS_API_KEY || '';
  try {
    if (AK) {
      const content = imgs.map((i) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: i.data.split(',')[1] } }));
      content.push({ type: 'text', text: 'These are photos of a school student\'s handwritten French work, in page order. Transcribe it exactly as written, in French, line by line. Keep every spelling, accent, agreement and grammar mistake exactly as the student wrote it: do NOT correct anything. Keep paragraph breaks. If a word is unreadable write [?]. Output only the transcription, no comments.' });
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': AK, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: process.env.OCR_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, messages: [{ role: 'user', content }] }) });
      const j = await r.json();
      if (!r.ok) return res.status(502).json({ error: 'The reading service said: ' + ((j.error && j.error.message) || r.status) });
      return res.json({ text: (j.content || []).map((c) => c.text || '').join('').trim(), by: 'claude' });
    }
    if (process.env.GEMINI_API_KEY) {
      const parts = imgs.map((i) => ({ inline_data: { mime_type: 'image/jpeg', data: i.data.split(',')[1] } }));
      parts.push({ text: 'These are photos of a school student\'s handwritten French work, in page order. Transcribe it exactly as written, in French, line by line. Keep every spelling, accent, agreement and grammar mistake exactly as the student wrote it: do NOT correct anything. Keep paragraph breaks. If a word is unreadable write [?]. Output only the transcription, no comments.' });
      const models = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash-lite'].filter((m, k, a) => m && a.indexOf(m) === k);
      let j = null, lastErr = '';
      for (const m of models) {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0 } }) });
        const jj = await r.json().catch(() => ({}));
        if (r.ok) { j = jj; break; }
        lastErr = (jj.error && jj.error.message) || String(r.status);
        if (![400, 404, 429, 503].includes(r.status)) break;
      }
      if (!j) return res.status(502).json({ error: 'The reading service said: ' + lastErr });
      const txt = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      return res.json({ text: txt.map((p) => p.text || '').join('').trim(), by: 'gemini' });
    }
    if (GK) {
      let out = [];
      for (const i of imgs) {
        const r = await fetch('https://vision.googleapis.com/v1/images:annotate?key=' + encodeURIComponent(GK), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ image: { content: i.data.split(',')[1] }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['fr'] } }] }) });
        const j = await r.json();
        if (!r.ok) return res.status(502).json({ error: 'The reading service said: ' + ((j.error && j.error.message) || r.status) });
        out.push((j.responses && j.responses[0] && j.responses[0].fullTextAnnotation && j.responses[0].fullTextAnnotation.text) || '');
      }
      return res.json({ text: out.join('\n').trim(), by: 'google' });
    }
    res.status(501).json({ error: 'Photo reading is not switched on yet. Add a GEMINI_API_KEY (free) or an ANTHROPIC_API_KEY in Render (Environment).' });
  } catch (e) { res.status(502).json({ error: 'Could not reach the reading service.' }); }
}));
app.post('/api/teacher/writing-text', teacherOnly(async (req, res) => {
  const b = req.body || {};
  const row = await db.get('SELECT w.id FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE w.id = ? AND c.teacher_id = ?', [clean(b.id, 40), req.teacher.id]);
  if (!row) return res.status(404).json({ error: 'Not found.' });
  await db.run('UPDATE writing_subs SET text = ?, updated = ? WHERE id = ?', [keepNl(b.text, 8000), now(), row.id]);
  res.json({ ok: true });
}));
const imgIds = async (ids) => { const m = {}; if (!ids.length) return m; const rows = await db.all('SELECT id, sub_id FROM writing_imgs WHERE sub_id IN (' + ids.map(() => '?').join(',') + ') ORDER BY created', ids); rows.forEach((r) => { (m[r.sub_id] = m[r.sub_id] || []).push(r.id); }); return m; };
app.get('/api/student/writing', studentOnly(async (req, res) => {
  const rows = await db.all('SELECT id,paper,part,label,text,parent,status,corr,seen,created,updated,corrected_at FROM writing_subs WHERE student_id = ? ORDER BY updated DESC LIMIT 200', [req.student.id]);
  const im = await imgIds(rows.map((r) => r.id));
  res.json({ name: req.student.name, items: rows.map((r) => { let c = null; if (r.corr) { try { c = JSON.parse(r.corr); } catch (e) { c = null; } } return Object.assign({}, r, { corr: c, imgs: im[r.id] || [] }); }) });
}));
app.post('/api/student/writing-seen', studentOnly(async (req, res) => {
  await db.run('UPDATE writing_subs SET seen = 1 WHERE id = ? AND student_id = ?', [clean((req.body || {}).id, 40), req.student.id]);
  res.json({ ok: true });
}));
app.get('/api/teacher/writing', teacherOnly(async (req, res) => {
  const rows = await db.all('SELECT w.*, s.name AS sname, c.name AS cname FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE c.teacher_id = ? ORDER BY w.updated DESC LIMIT 400', [req.teacher.id]);
  const im = await imgIds(rows.map((r) => r.id));
  res.json({ items: rows.map((r) => { let c = null; if (r.corr) { try { c = JSON.parse(r.corr); } catch (e) { c = null; } } return { imgs: im[r.id] || [], id: r.id, student: r.sname, cls: r.cname, paper: r.paper, part: r.part, label: r.label, text: r.text, parent: r.parent, status: r.status, corr: c, created: r.created, updated: r.updated, corrected_at: r.corrected_at }; }) });
}));
app.post('/api/teacher/writing-correct', teacherOnly(async (req, res) => {
  const b = req.body || {};
  const row = await db.get('SELECT w.id FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE w.id = ? AND c.teacher_id = ?', [clean(b.id, 40), req.teacher.id]);
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const c = b.corr || {};
  const corr = {
    notes: (Array.isArray(c.notes) ? c.notes : []).slice(0, 80).map((n) => ({ a: Math.max(0, parseInt(n.a, 10) || 0), b: Math.max(0, parseInt(n.b, 10) || 0), cat: clean(n.cat, 6), note: keepNl(n.note, 700), help: keepNl(n.help, 700), fix: clean(n.fix, 300) })),
    well: keepNl(c.well, 1200), ideas: keepNl(c.ideas, 1500), tense: keepNl(c.tense, 800), comment: keepNl(c.comment, 1500)
  };
  const t = now();
  await db.run("UPDATE writing_subs SET corr = ?, status = 'corrected', seen = 0, corrected_at = ?, updated = ? WHERE id = ?", [JSON.stringify(corr), t, t, row.id]);
  res.json({ ok: true });
}));
async function aiJson(prompt) {
  if (process.env.ANTHROPIC_API_KEY) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: process.env.OCR_MODEL || 'claude-sonnet-5-5', max_tokens: 6000, messages: [{ role: 'user', content: prompt }] }) });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
    return (j.content || []).map((c) => c.text || '').join('');
  }
  if (process.env.GEMINI_API_KEY) {
    const models = [process.env.GEMINI_MODEL, 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'].filter((m, i, a) => m && a.indexOf(m) === i);
    let lastErr = '';
    for (const m of models) {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json' } }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return ((((j.candidates || [])[0] || {}).content || {}).parts || []).map((p) => p.text || '').join('');
      lastErr = (j.error && j.error.message) || String(r.status);
      if (![400, 404, 429, 503].includes(r.status)) break;
    }
    throw new Error(lastErr);
  }
  throw new Error('No AI key is set on the server.');
}
function mapAiNotes(text, d) {
    const toks = []; const re = /\S+/g; let m;
    while ((m = re.exec(text))) toks.push(m[0]);
    const norm = (w) => String(w).toLowerCase().replace(/[’']/g, "'").replace(/[.,;:!?()«»"“”…]/g, '').trim();
    const nt = toks.map(norm);
    const used = new Set(); const notes = [];
    for (const n of (Array.isArray(d.notes) ? d.notes : []).slice(0, 30)) {
      const wr = String(n.wrong || '').split(/\s+/).map(norm).filter(Boolean);
      if (!wr.length) continue;
      const hits = [];
      for (let i = 0; i + wr.length <= nt.length; i++) { let ok = true; for (let j = 0; j < wr.length; j++) if (nt[i + j] !== wr[j]) { ok = false; break; } if (ok) hits.push(i); }
      const bf = norm(n.before || '');
      let at = hits.find((i) => bf && i > 0 && nt[i - 1] === bf && !used.has(i));
      if (at == null) at = hits.find((i) => !used.has(i));
      if (at == null) continue;
      used.add(at);
      notes.push({ a: at, b: at + wr.length - 1, cat: ['T', 'Ag', 'Sp', 'Voc', 'WO', 'Pr', 'Fmt'].includes(n.cat) ? n.cat : 'WO', note: keepNl(n.note, 700), help: keepNl(n.help, 700), fix: clean(n.fix, 300) });
    }
    notes.sort((x, y) => x.a - y.a);
    const clear = []; for (const n of notes) { if (clear.length && n.a <= clear[clear.length - 1].b) continue; clear.push(n); }
  return { notes: clear, well: keepNl(d.well, 1200), ideas: keepNl(d.ideas, 1500), tense: keepNl(d.tense, 800), comment: keepNl(d.comment, 1500), asked: (Array.isArray(d.notes) ? d.notes.length : 0) };
}
const AI_PROMPT = (label, text) => 'You are a kind, careful French teacher correcting the work of a school student (age 13 to 16, ICSE board, level A2). The work type is: ' + label + '.\n\nSTUDENT TEXT (exactly as written, mistakes included):\n<<<\n' + text + '\n>>>\n\nFind the real mistakes: verb forms and tenses (T), agreement of gender, number and adjectives (Ag), spelling and accents (Sp), wrong or invented vocabulary and false friends (Voc), missing or misplaced words and word order (WO), pronouns (Pr), and letter or dialogue format (Fmt). Do NOT flag correct French or style preferences. Be accurate; if unsure, leave it out.\n\nReturn ONLY JSON of this shape:\n{"notes":[{"wrong":"the exact wrong word or words copied from the student text (1 to 4 words)","before":"the one word just before it in the text, or empty","cat":"T|Ag|Sp|Voc|WO|Pr|Fmt","fix":"the corrected words","note":"one or two short simple sentences in English saying why it is wrong, written for a young student","help":"a very short rule with one French example"}],"well":"2 or 3 sentences in English about what the student did well","ideas":"1 or 2 sentences about the ideas or content and how to improve them","tense":"1 or 2 sentences about tenses to use for this kind of writing","comment":"one warm encouraging sentence in English"}\nUse at most 25 notes, in the order they appear. Copy the wrong words exactly, with the own spelling of the student.';
app.post('/api/teacher/writing-ai', teacherOnly(async (req, res) => {
  const row = await db.get('SELECT w.id,w.text,w.label,w.part FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE w.id = ? AND c.teacher_id = ?', [clean((req.body || {}).id, 40), req.teacher.id]);
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const text = String(row.text || '').trim();
  if (!text) return res.status(400).json({ error: 'There is no text yet. Type it, or read the handwriting and save the text first.' });
  try {
    let raw = await aiJson(AI_PROMPT(row.label || row.part || 'writing', text));
    raw = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    let d; try { d = JSON.parse(raw); } catch (e) { const mm = raw.match(/\{[\s\S]*\}/); d = mm ? JSON.parse(mm[0]) : null; }
    if (!d) return res.status(502).json({ error: 'The AI answer could not be read. Try again.' });
    res.json(mapAiNotes(text, d));
  } catch (e) { res.status(502).json({ error: 'The AI said: ' + String(e.message || e).slice(0, 300) }); }
}));
app.post('/api/teacher/writing-import', teacherOnly(async (req, res) => {
  const row = await db.get('SELECT w.id,w.text FROM writing_subs w JOIN students s ON s.id = w.student_id JOIN classes c ON c.id = s.class_id WHERE w.id = ? AND c.teacher_id = ?', [clean((req.body || {}).id, 40), req.teacher.id]);
  if (!row) return res.status(404).json({ error: 'Not found.' });
  let raw = String((req.body || {}).json || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(), d = null;
  try { d = JSON.parse(raw); } catch (e) { const mm = raw.match(/\{[\s\S]*\}/); try { d = mm ? JSON.parse(mm[0]) : null; } catch (e2) { d = null; } }
  if (!d || typeof d !== 'object') return res.status(400).json({ error: 'That is not a correction. Paste exactly what Claude gave you, from the first { to the last }.' });
  let text = String(row.text || '').trim();
  if (typeof d.text === 'string' && d.text.trim()) { text = keepNl(d.text, 6000).trim(); await db.run('UPDATE writing_subs SET text = ?, updated = ? WHERE id = ?', [text, now(), row.id]); }
  if (!text) return res.status(400).json({ error: 'There is no text yet.' });
  res.json(Object.assign(mapAiNotes(text, d), { text }));
}));
app.get('/resources/go/:rid', wrap(async (req, res) => {
  const st = await auth(req, 'student');
  if (!st) return res.redirect('/');
  const r = RESOURCES.find((x) => x.id === req.params.rid && x.guided);
  if (!r) return res.redirect('/resources/');
  let ta = await db.get('SELECT id FROM test_assignments WHERE test_id = ? AND class_id = ?', [r.guided, st.class_id]);
  if (!ta) { ta = { id: uid() }; await db.run('INSERT INTO test_assignments (id,test_id,class_id,start_at,due_at,lock_on,max_leaves,created) VALUES (?,?,?,?,?,?,?,?)', [ta.id, r.guided, st.class_id, now() - 1000, null, 0, 3, now()]); }
  res.redirect('/tests/run/' + ta.id);
}));
app.get('/tests/run/:aid', wrap(async (req, res) => {
  const st = await auth(req, 'student');
  if (!st) return res.redirect('/');
  const a = await studentTestAsg(st, req.params.aid);
  if (!a) return res.redirect('/#/s');
  const c = await db.get('SELECT name FROM classes WHERE id = ?', [st.class_id]);
  const tt = testById(a.test_id);
  await sendTest(res, tt, { mode: 'student', assignment: a.id, title: tt.title, kind: tt.kind || 'test', assetBase: '/tests/asset/' + a.id + '/', self: await isSelfStudy(a), student: { name: st.name, cls: c ? c.name : '' }, lock: { on: !!a.lock_on, max: a.max_leaves } });
}));
app.get('/tests/preview/:tid', wrap(async (req, res) => {
  const t = await auth(req, 'teacher');
  if (!t) return res.redirect('/');
  const test = testById(req.params.tid);
  if (!test) return res.redirect('/#/t/tests');
  await sendTest(res, test, { mode: 'preview', test: test.id, kind: test.kind || 'test', title: test.title, assetBase: '/tests/asset-preview/' + test.id + '/' });
}));
// Files that belong to a guided paper (idea maps, videos). Only a signed-in teacher, or a student whose class was given that paper.
const sendAsset = (res, t, file) => {
  if (!isGuided(t) || !t.assets || !SAFE_FILE.test(file)) return res.status(404).end();
  const fp = path.join(__dirname, 'testbank', 'assets', t.assets, file);
  if (!fp.startsWith(path.join(__dirname, 'testbank', 'assets', t.assets) + path.sep) || !fs.existsSync(fp)) return res.status(404).end();
  res.set({ 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' });
  res.sendFile(fp);
};
app.get('/tests/asset/:aid/:file', wrap(async (req, res) => {
  const st = await auth(req, 'student');
  if (!st) return res.status(403).end();
  const a = await studentTestAsg(st, req.params.aid);
  if (!a) return res.status(404).end();
  sendAsset(res, testById(a.test_id), req.params.file);
}));
app.get('/tests/asset-preview/:tid/:file', wrap(async (req, res) => {
  if (!(await auth(req, 'teacher'))) return res.status(403).end();
  sendAsset(res, testById(req.params.tid), req.params.file);
}));

/* ---------- static ---------- */
/* ---------- everything one student has done (teacher only) ---------- */
app.get('/api/students/:id/profile', teacherOnly(async (req, res) => {
  const st = await db.get('SELECT * FROM students WHERE id = ?', [req.params.id]);
  const c = st && await ownClass(req, st.class_id);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  const id = st.id;
  const days = await db.all('SELECT day, SUM(secs) AS secs FROM activity WHERE student_id = ? GROUP BY day ORDER BY day DESC LIMIT 14', [id]);
  const total = (await db.get('SELECT SUM(secs) AS s FROM activity WHERE student_id = ?', [id])).s || 0;
  const hw = await db.all('SELECT a.homework_id, h.title, h.topic, COUNT(*) AS n, SUM(a.score) AS score, SUM(a.total) AS total, SUM(a.secs) AS secs, MAX(a.ts) AS last FROM attempts a JOIN homework h ON h.id = a.homework_id WHERE a.student_id = ? GROUP BY a.homework_id, h.title, h.topic ORDER BY last DESC LIMIT 30', [id]);
  const pr = await db.all('SELECT * FROM practice_results WHERE student_id = ? ORDER BY ts DESC LIMIT 40', [id]);
  const lids = new Set(); pr.forEach((r) => { try { JSON.parse(r.lesson_ids).forEach((i) => lids.add(i)); } catch (e) { /* ignore */ } });
  const L = lids.size ? await db.all('SELECT id,title FROM lessons WHERE id IN (' + inList([...lids]) + ')', [...lids]) : [];
  const titles = {}; L.forEach((l) => { titles[l.id] = l.title; });
  const gs = await db.all('SELECT g.assignment_id, g.answers, g.submitted_at, g.updated_at, a.test_id FROM guided_subs g JOIN test_assignments a ON a.id = g.assignment_id WHERE g.student_id = ? ORDER BY g.updated_at DESC', [id]);
  const rel = new Set((await db.all('SELECT assignment_id FROM test_releases WHERE student_id = ?', [id])).map((x) => x.assignment_id));
  const papers = gs.map((g) => { let n = 0; try { const a = JSON.parse(g.answers); n = Object.keys(a.g || {}).length + Object.keys(a.c || {}).length + Object.keys(a.v || {}).length; } catch (e) { /* none */ }
    const t = testById(g.test_id); return { aid: g.assignment_id, title: t ? t.title : g.test_id, sub: t ? (t.sub || '') : '', answered: n, submitted_at: g.submitted_at ? Number(g.submitted_at) : null, updated_at: Number(g.updated_at), released: rel.has(g.assignment_id) }; });
  const trs = await db.all('SELECT r.status, r.score, r.out_of, r.percent, r.finished_at, r.started_at, r.leaves, a.test_id FROM test_results r JOIN test_assignments a ON a.id = r.assignment_id WHERE r.student_id = ? ORDER BY r.started_at DESC', [id]);
  const tests = trs.map((r) => { const t = testById(r.test_id); return { title: t ? t.title : r.test_id, status: r.status, score: r.score, out_of: r.out_of, percent: r.percent, finished_at: r.finished_at, started_at: r.started_at, leaves: r.leaves }; });
  const names = {}; RESOURCES.forEach((r) => { const m = /^\/resources\/([\w-]+)\//.exec(r.url || ''); if (m && !names[m[1]]) names[m[1]] = r.group || r.title; });
  const rv = (await db.all('SELECT * FROM resource_visits WHERE student_id = ? ORDER BY last_at DESC', [id])).map((r) => ({ name: names[r.resource] || r.resource, opens: r.opens, first_at: Number(r.first_at), last_at: Number(r.last_at) }));
  res.set('Cache-Control', 'no-store');
  res.json({ student: { id, name: st.name, class_id: c.id, class_name: c.name, last_active: st.last_active ? Number(st.last_active) : null, secs_total: total },
    days, homework: hw, papers, tests, resources: rv,
    practice: pr.map((x) => { let ids = []; try { ids = JSON.parse(x.lesson_ids); } catch (e) { /* ignore */ } return { game: x.game, level: x.level, lessons: ids.map((i) => titles[i] || i), score: x.score, total: x.total, secs: x.secs, ts: Number(x.ts) }; }) });
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
// Private resources: a signed-in teacher, or a student whose class has been assigned that resource.
/* ---------- which resource pages each student opens (so the teacher can see Speaking / Reading / Listening use) ---------- */
// Signed-in students see their own name faintly across every page (watermark.js), so a shared screenshot can be traced.
function injectHtml(root) {
  const st = express.static(root, { etag: true, setHeaders: (res, f) => { if (/\.(js|css|html)$/.test(f)) res.set('Cache-Control', 'no-cache'); } });
  return (req, res, next) => {
    if (req.method !== 'GET') return next();
    let p; try { p = decodeURIComponent(req.path); } catch (e) { return next(); }
    if (p.includes('..') || p.includes('\0')) return next();
    if (!p.endsWith('/') && !/\.html$/i.test(p)) return st(req, res, next);
    const f = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
    if (!f.startsWith(root)) return next();
    fs.readFile(f, 'utf8', (err, html) => {
      if (err) return st(req, res, next);
      const tag = '<script src="/watermark.js" defer></script>';
      if (!html.includes('/watermark.js')) html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tag + '</body>') : html + tag;
      res.set('Cache-Control', 'no-cache').type('html').send(html);
    });
  };
}
app.use('/resources', async (req, res, next) => {
  try {
    if (req.method === 'GET' && (/\/$/.test(req.path) || /\.html$/.test(req.path))) {
      const slug = req.path.split('/')[1];
      if (slug && slug !== 'teacher' && /^[\w-]+$/.test(slug)) {
        const st = await auth(req, 'student');
        if (st) {
          const t = now(), row = await db.get('SELECT opens,last_at FROM resource_visits WHERE student_id = ? AND resource = ?', [st.id, slug]);
          if (!row) await db.run('INSERT INTO resource_visits (student_id,resource,opens,first_at,last_at) VALUES (?,?,?,?,?)', [st.id, slug, 1, t, t]);
          else await db.run('UPDATE resource_visits SET opens = ?, last_at = ? WHERE student_id = ? AND resource = ?', [t - row.last_at > 300000 ? row.opens + 1 : row.opens, t, st.id, slug]);
          await db.run('UPDATE students SET last_active = ? WHERE id = ?', [t, st.id]);
        }
      }
    }
  } catch (e) { console.error('resource visit', e.message); }
  next();
});
app.use(/^\/resources\/teacher\/(grammar-tests|slip-test-4)\//, (req, res) => res.redirect(301, req.originalUrl.replace('/resources/teacher/', '/resources/')));
app.use('/resources/teacher', (req, res, next) => {
  (async () => {
    if (await auth(req, 'teacher')) return true;
    const st = await auth(req, 'student');
    if (!st) return false;
    const seg = req.path.split('/').filter(Boolean)[0];
    if (!seg) return false;
    const mine = await myAssignments(st);
    if (!mine.length) return false;
    const ids = [...new Set(mine.map((a) => a.homework_id))];
    const hws = await db.all('SELECT extra FROM homework WHERE id IN (' + inList(ids) + ')', ids);
    return hws.some((h) => (h.extra || '').includes('/resources/teacher/' + seg + '/'));
  })().then((ok) => { if (!ok) return res.redirect('/'); res.set('Cache-Control', 'private, no-cache'); next(); }).catch(next);
}, injectHtml(path.join(__dirname, 'private')));
app.use('/resources', injectHtml(path.join(__dirname, 'public', 'resources')));
/* ---------- installable apps: the same site, opened as a Teacher app or a Student app ---------- */
const APP_LOOK = { teacher: { color: '#2e4fc4', title: 'French with Haresh: Teacher' }, student: { color: '#d8402f', title: 'French with Haresh: Student' } };
for (const kind of Object.keys(APP_LOOK)) {
  app.get([`/${kind}-app`, `/${kind}-app/`], (req, res, next) => {
    fs.readFile(path.join(__dirname, 'public', 'index.html'), 'utf8', (err, html) => {
      if (err) return next(err);
      const L = APP_LOOK[kind];
      const head = `<link rel="manifest" href="/${kind}.webmanifest"><meta name="theme-color" content="${L.color}"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="${kind === 'teacher' ? 'Teacher' : 'Student'}"><link rel="apple-touch-icon" href="/icons/${kind}-apple-180.png"><script>window.APP='${kind}';if('serviceWorker' in navigator)addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})</script>`;
      res.set('Cache-Control', 'no-cache').type('html').send(html.replace('<title>French with Haresh</title>', `<title>${L.title}</title>`).replace('</head>', head + '</head>'));
    });
  });
}
/* question papers: only readable by the on-page viewer (not by opening the address directly) */
app.get('/qp/:n', (req, res) => {
  const n = parseInt(req.params.n, 10);
  const dest = req.get('sec-fetch-dest'), ref = req.get('referer') || '';
  const fromViewer = /\/resources\/school-papers\/view\//.test(ref) && ref.indexOf('//' + req.get('host')) >= 0;
  if (!n || n < 1 || n > 999 || !fromViewer || (dest && dest !== 'empty')) return res.status(404).type('text').send('Not found');
  const f = path.join(__dirname, 'private', 'school-qpapers', 'school-paper-' + n + '.pdf');
  if (!fs.existsSync(f)) return res.status(404).type('text').send('Not found');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
  fs.createReadStream(f).pipe(res);
});
app.use(express.static(path.join(__dirname, 'public'), { etag: true, setHeaders: (res, f) => { if (/\.(js|css|html)$/.test(f)) res.set('Cache-Control', 'no-cache'); } }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

open().then(async (d) => {
  db = d;
  await seedLessons();
  app.listen(PORT, () => console.log(`French with Haresh running on port ${PORT} (${db.kind})`));
}).catch((e) => { console.error('Could not start:', e); process.exit(1); });
