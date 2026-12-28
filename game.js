// ===============================================================
//  لعبة تقييم العائلة
//  الأسئلة في questions.js ، وإعدادات Firebase في firebase-config.js
//  لتبديل أي صوت: ضع ملف mp3 بالاسم نفسه (snd-...) مكان القديم
// ===============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, set, get, update, onValue, remove, runTransaction, push, query, limitToLast,
         onChildAdded, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";
import { QUESTIONS } from "./questions.js";

const $app = document.getElementById('app'), $over = document.getElementById('over'), $fly = document.getElementById('fly');
const $ = id => document.getElementById(id);

if (!firebaseConfig.apiKey || JSON.stringify(firebaseConfig).indexOf('ضع') >= 0 || !firebaseConfig.databaseURL) {
  $app.innerHTML = '<div class="warn"><b>لم تكتمل إعدادات Firebase بعد.</b><br>افتح الملف <code>firebase-config.js</code> وضع فيه إعدادات مشروعك (ومنها <code>databaseURL</code>)، ثم ارفعه من جديد.</div>';
  throw new Error('firebase not configured');
}
const db = getDatabase(initializeApp(firebaseConfig));
const R = p => ref(db, p);

// ---------- أدوات ----------
const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mem = {};
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] || null; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) {} }
};
const digits = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[^0-9]/g, '');
const pretty = c => c.slice(0, 3) + ' ' + c.slice(3);
const fmt = n => Number(n).toFixed(1);
const r1 = n => Math.round(n * 10) / 10;
const EMOJIS = ['🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '🐯', '🐨', '🐵', '🐧', '🦉', '🐳', '🐝', '🐲', '🐰', '🐢', '🐻', '🐬', '🦜', '🐷'];
const COLORS = ['#e0344b', '#1c6fe0', '#f5b61a', '#27973c', '#d6409f', '#ef7a1a', '#12a5a5', '#8a5cf0', '#7d8b1f', '#5b6b8c'];

// ساعة موحدة لكل الأجهزة
let offset = 0;
onValue(R('.info/serverTimeOffset'), s => { offset = s.val() || 0; });
const now = () => Date.now() + offset;

// تنبيه انقطاع الاتصال
let everOnline = false, offTimer = null;
onValue(R('.info/connected'), s => {
  clearTimeout(offTimer);
  if (s.val()) { everOnline = true; toast(''); }
  else offTimer = setTimeout(() => toast(everOnline ? 'انقطع الاتصال، نحاول من جديد…' : 'لا يوجد اتصال بقاعدة البيانات', true), 4000);
});
function toast(msg, stay) {
  let t = $('toast');
  if (!msg) { if (t) t.remove(); return; }
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  if (!stay) setTimeout(() => { if (t.textContent === msg) t.remove(); }, 2600);
}
function keepAwake() {
  if (!navigator.wakeLock) return;
  const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); };
  ask(); document.addEventListener('visibilitychange', ask);
}

// ---------- الدرجات والألوان ----------
// السؤال الإيجابي: 10 أخضر ونزولاً إلى الخمري. السؤال السلبي: العكس تماماً
const STOPS = [[0, [122, 16, 52]], [.28, [208, 52, 46]], [.5, [234, 134, 10]], [.66, [204, 160, 14]], [.8, [104, 162, 36]], [1, [30, 142, 62]]];
function scoreColor(score, kind) {
  let t = Math.max(0, Math.min(1, (score - 1) / 9));
  if (kind === 'neg') t = 1 - t;
  let i = 0; while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++;
  const a = STOPS[i], b = STOPS[i + 1], k = (t - a[0]) / (b[0] - a[0]);
  return 'rgb(' + a[1].map((v, j) => Math.round(v + (b[1][j] - v) * k)).join(',') + ')';
}
const scoreHtml = (s, kind) => '<div class="score" style="background-color:' + scoreColor(s, kind) + '">' + fmt(s) + '</div>';
const okPhoto = p => typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p);
function faceHtml(p, cls) {
  p = p || {};
  return '<div class="face ' + (cls || '') + '" style="background:' + COLORS[(p.color | 0) % COLORS.length] + '">' +
    (okPhoto(p.photo) ? '<img alt="" src="' + p.photo + '">' : '<span>' + esc(p.emoji || '🙂') + '</span>') + '</div>';
}
const P = (st, id) => (st.players && st.players[id]) || { name: '؟' };
const qAt = (st, i) => (st.qs && st.qs[i]) || { t: '', k: 'pos', l: '' };
const total = st => (st.qs || []).length;
const alive = st => (st.roster || []).filter(p => p && st.players && st.players[p]);
const doneCount = st => { const d = (st.done && st.done[st.turn.q]) || {}; return alive(st).filter(p => d[p]).length; };

function compute(answers, roster) {
  const res = [];
  roster.forEach(t => {
    let sum = 0, n = 0;
    roster.forEach(by => { const a = by !== t && answers[by]; if (a && typeof a[t] === 'number') { sum += a[t]; n++; } });
    if (n) res.push({ p: t, s: r1(sum / n) });
  });
  res.sort((a, b) => b.s - a.s);
  let rank = 0, prev = null;
  res.forEach((x, i) => { if (x.s !== prev) { rank = i + 1; prev = x.s; } x.r = rank; });
  return res;
}
// لقب لكل شخص: أولاً من تصدّر سؤالاً، ثم أقرب سؤال له، ولا يتكرر اللقب
function titles(st) {
  const all = [];
  Object.keys(st.results || {}).forEach(q => (st.results[q] || []).forEach(x => all.push({ p: x.p, s: x.s, r: x.r, q: +q })));
  const got = {}, used = {};
  const give = list => list.forEach(x => { if (!got[x.p] && !used[x.q]) { got[x.p] = x; used[x.q] = 1; } });
  give(all.filter(x => x.r === 1).sort((a, b) => b.s - a.s));
  give(all.filter(x => x.r > 1).sort((a, b) => a.r - b.r || b.s - a.s));
  return alive(st).map(p => got[p] || { p });
}
// خلط الأسئلة دون أن يتتالى أكثر من سؤالين من النوع نفسه (ما أمكن)
function shuffled() {
  const mix = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
  const pool = { neg: mix(QUESTIONS.filter(q => q.type === 'neg')), pos: mix(QUESTIONS.filter(q => q.type !== 'neg')) };
  const out = [];
  while (pool.neg.length || pool.pos.length) {
    let k = Math.random() * (pool.neg.length + pool.pos.length) < pool.neg.length ? 'neg' : 'pos';
    const o = k === 'neg' ? 'pos' : 'neg', n = out.length;
    if (n > 1 && out[n - 1].k === k && out[n - 2].k === k && pool[o].length) k = o;
    if (pool[o].length > 2 * (pool[k].length + 1)) k = o;
    if (!pool[k].length) k = o;
    const q = pool[k].pop(); out.push({ t: q.text, k, l: q.title });
  }
  return out;
}

// =====================================================================
//  أوامر اللعبة: تستدعيها شاشة التلفاز أو هاتف المضيف.
//  كل انتقال يتم داخل «معاملة» حتى لا يحدث مرتين إذا ضغط جهازان معاً
// =====================================================================
const LEAD = 700;   // مهلة قصيرة لتبدأ كل الشاشات في اللحظة نفسها
const newQuestion = (st, q) => { const t = { phase: 'question', q, at: now() + LEAD }; const s = +((st.settings || {}).timer || 0); if (s) t.end = t.at + s * 1000; return t; };
function turnTx(code, fn) {
  return runTransaction(R('rooms/' + code + '/turn'), cur => (cur === null ? null : fn(cur)), { applyLocally: false });
}
async function startGame(code) {
  const st = (await get(R('rooms/' + code))).val(); if (!st) return;
  const ids = Object.keys(st.players || {}).sort((a, b) => (st.players[a].joined || 0) - (st.players[b].joined || 0));
  if (ids.length < 2) { toast('يلزم شخصان على الأقل للبدء'); return; }
  const qs = shuffled(), base = 'rooms/' + code + '/', up = {};
  up[base + 'roster'] = ids; up[base + 'qs'] = qs; up[base + 'results'] = null; up[base + 'done'] = null;
  up['answers/' + code] = null; up['live/' + code] = null;
  await update(ref(db), up);
  await turnTx(code, cur => cur.phase === 'lobby' ? newQuestion(st, 0) : undefined);
}
const busy = {};
async function reveal(code, st) {
  const q = st.turn.q, key = code + q; if (busy[key]) return; busy[key] = 1;
  try {
    const ans = (await get(R('answers/' + code + '/' + q))).val() || {};
    const res = compute(ans, alive(st));
    const tx = await turnTx(code, cur => (cur.phase === 'question' && cur.q === q && !cur.paused) ? { phase: 'reveal', q, at: now() + LEAD, res } : undefined);
    if (tx.committed && tx.snapshot.val() && tx.snapshot.val().phase === 'reveal') {
      // تُحفظ المتوسطات فقط، وتُحذف التقييمات الفردية نهائياً
      const up = {}; up['rooms/' + code + '/results/' + q] = res; up['answers/' + code + '/' + q] = null;
      await update(ref(db), up);
    }
  } finally { setTimeout(() => { delete busy[key]; }, 1500); }
}
async function goNext(code, st) {
  const T = st.turn; if (T.phase !== 'reveal' || T.paused) return;
  if (T.back) { await turnTx(code, cur => cur.phase === 'reveal' && cur.back ? comeBack(cur.back) : undefined); return; }
  // من انضم متأخراً يدخل ابتداءً من السؤال القادم
  const ids = alive(st), late = Object.keys(st.players || {}).filter(p => ids.indexOf(p) < 0);
  if (late.length) await set(R('rooms/' + code + '/roster'), ids.concat(late));
  await advance(code, st, 'reveal');
}
async function advance(code, st, phase) {
  const q = st.turn.q, last = q + 1 >= total(st);
  await turnTx(code, cur => (cur.phase === phase && cur.q === q && !cur.paused && !cur.back) ? (last ? { phase: 'final', at: now() + LEAD } : newQuestion(st, q + 1)) : undefined);
}
const skip = (code, st) => advance(code, st, 'question');
const endNow = code => turnTx(code, cur => cur.phase === 'question' || cur.phase === 'reveal' ? { phase: 'final', at: now() + LEAD } : undefined);
const comeBack = b => { const t = { phase: b.phase, at: b.phase === 'question' ? now() + LEAD : now() - 1e7 }; if (b.q !== undefined) t.q = b.q; if (b.res) t.res = b.res; if (b.rem) t.end = t.at + b.rem; return t; };
function replay(code, st, q) {
  const res = (st.results && st.results[q]) || []; q = +q;
  return turnTx(code, cur => {
    if (cur.paused || cur.phase === 'lobby') return undefined;
    let back = cur.back;
    if (!back) { back = { phase: cur.phase }; if (cur.q !== undefined) back.q = cur.q; if (cur.res) back.res = cur.res; if (cur.end) back.rem = Math.max(5000, cur.end - now()); }
    return { phase: 'reveal', q, at: now() + LEAD, res, back };
  });
}
const pause = code => turnTx(code, cur => cur.paused || (cur.phase !== 'question' && cur.phase !== 'reveal') ? undefined : Object.assign({}, cur, { paused: now() }));
const resume = code => turnTx(code, cur => {
  if (!cur.paused) return undefined;
  const d = now() - cur.paused, t = Object.assign({}, cur, { at: cur.at + d }); if (cur.end) t.end = cur.end + d; delete t.paused; return t;
});
async function toLobby(code) {
  const b = 'rooms/' + code + '/', up = {};
  up[b + 'turn'] = { phase: 'lobby', at: now() }; ['roster', 'qs', 'results', 'done'].forEach(k => { up[b + k] = null; });
  up['answers/' + code] = null; up['live/' + code] = null; await update(ref(db), up);
}
async function wipeRoom(code) { const up = {}; ['rooms/', 'answers/', 'live/'].forEach(k => { up[k + code] = null; }); await update(ref(db), up); }
async function kick(code, st, id) {
  const up = {}; up['rooms/' + code + '/players/' + id] = null;
  if (st.roster) up['rooms/' + code + '/roster'] = st.roster.filter(p => p && p !== id);
  await update(ref(db), up);
}
// كشف تلقائي: حين ينتهي الجميع أو ينتهي الوقت
function watchdog(code, getSt, amI) {
  let fullAt = 0;
  setInterval(() => {
    const st = getSt(); if (!st || !st.turn || !amI(st)) return;
    const T = st.turn, n = alive(st).length;
    if (T.phase !== 'question' || T.paused || now() < T.at || !n) { fullAt = 0; return; }
    if (doneCount(st) >= n) { if (!fullAt) fullAt = Date.now(); if (Date.now() - fullAt > 900) reveal(code, st); } else fullAt = 0;
    if (T.end && now() > T.end + 1800) reveal(code, st);
  }, 300);
}

// =====================================================================
//  الصوت
// =====================================================================
const SFX = ['join', 'pop', 'whoosh', 'drum', 'fart', 'cheer', 'violin', 'tick', 'timeup', 'card', 'start'];
const TRACKS = { lobby: .8, think: .62, final: .8 };
const FART_AT = 6200, DRUM_AT = 2165;       // لحظة الظرطة، ولحظة ضربة الطبل الأخيرة داخل الملفين (بالمللي ثانية)
const Snd = {
  ctx: null, out: null, buf: {}, tr: {}, cur: null, muted: false,
  unlock(muted) {
    this.muted = !!muted;
    if (this.ctx) { this.mute(this.muted); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 1;
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -4; lim.ratio.value = 12; lim.knee.value = 3; lim.attack.value = .003;
    this.out.connect(lim); lim.connect(c.destination);
    if (c.state === 'suspended') c.resume();
    SFX.forEach(n => fetch('./snd-' + n + '.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })
      .then(b => new Promise((ok, no) => c.decodeAudioData(b, ok, no))).then(b => { this.buf[n] = b; }).catch(() => console.warn('sound missing: ' + n)));
    Object.keys(TRACKS).forEach(n => {
      const el = new Audio('./snd-' + n + '.mp3'); el.loop = true; el.preload = 'auto';
      const g = c.createGain(); g.gain.value = 0;
      try { c.createMediaElementSource(el).connect(g); } catch (e) {}
      g.connect(this.out); this.tr[n] = { el, g };
      const p = el.play(); if (p) p.then(() => { if (this.cur !== n) el.pause(); }).catch(() => {});   // فتح إذن التشغيل داخل الضغطة نفسها
    });
  },
  mute(m) { this.muted = m; if (this.ctx) { this.out.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, .05); this.ctx.resume(); } },
  play(n, vol, rate) {
    if (!this.ctx || !this.buf[n]) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = this.buf[n]; g.gain.value = vol === undefined ? 1 : vol;
    if (rate) s.playbackRate.value = rate; s.connect(g); g.connect(this.out); s.start(); return s;
  },
  music(n) {
    if (this.cur === n) return; const old = this.tr[this.cur], neu = this.tr[n]; this.cur = n;
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (old) { old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, .18); setTimeout(() => { if (this.tr[this.cur] !== old) old.el.pause(); }, 900); }
    if (neu) {
      if (n === 'final') neu.el.currentTime = 0;                         // أغنية الختام من أولها، والبقية تكمل من حيث توقفت
      const p = neu.el.play(); if (p) p.catch(() => {});
      neu.g.gain.cancelScheduledValues(t); neu.g.gain.setTargetAtTime(TRACKS[n], t + .15, .35);
    }
  }
};

// =====================================================================
//  المؤثرات البصرية
// =====================================================================
const cv = $('fx'), cx = cv.getContext('2d'); let bits = [], drawing = false;
const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function confetti() {
  const W = cv.width = innerWidth, H = cv.height = innerHeight, C = ['#e0344b', '#f5b61a', '#27973c', '#ffffff', '#d6409f', '#12c2c2'], k = W / 1920;
  for (let i = 0; i < 170; i++) {
    const side = i % 3;    // مدفعان من الجانبين، ومطر من الأعلى
    const b = { r: Math.random() * 6.3, vr: (Math.random() - .5) * .22, s: (14 + Math.random() * 18) * k, c: C[i % C.length], f: i % 3, w: 0 };
    if (side === 2) { b.x = Math.random() * W; b.y = -Math.random() * H * .9 - 20; b.vx = 0; b.vy = (4 + Math.random() * 4) * k; }
    else { b.x = side ? -10 : W + 10; b.y = H * .82; b.vx = (side ? 1 : -1) * (9 + Math.random() * 19) * k; b.vy = -(16 + Math.random() * 20) * k; }
    bits.push(b);
  }
  if (drawing) return; drawing = true; let last = performance.now();
  const step = t => {
    const d = Math.min(3, (t - last) / 16.7); last = t; cx.clearRect(0, 0, cv.width, cv.height);
    bits = bits.filter(b => b.y < cv.height + 40);
    bits.forEach(b => {
      b.vy = Math.min(b.vy + .42 * k * d, 7.5 * k); b.vx *= Math.pow(.975, d); b.w += .06 * d; b.x += (b.vx + Math.sin(b.w) * 1.4 * k) * d; b.y += b.vy * d; b.r += b.vr * d;
      cx.save(); cx.translate(b.x, b.y); cx.rotate(b.r); cx.scale(1, .35 + .65 * Math.abs(Math.cos(b.w * 1.7))); cx.fillStyle = b.c; cx.beginPath();
      if (b.f === 0) cx.rect(-b.s / 2, -b.s / 2, b.s, b.s); else if (b.f === 1) cx.arc(0, 0, b.s / 2, 0, 6.3); else { cx.moveTo(0, -b.s * .6); cx.lineTo(b.s * .55, b.s * .45); cx.lineTo(-b.s * .55, b.s * .45); }
      cx.fill(); cx.restore();
    });
    if (bits.length) requestAnimationFrame(step); else { drawing = false; cx.clearRect(0, 0, cv.width, cv.height); }
  };
  requestAnimationFrame(step);
}
function burst(list, n, size, spread) {
  for (let i = 0; i < n; i++) {
    const e = document.createElement('div'); e.textContent = list[i % list.length];
    e.style.cssText = 'left:50%;top:52%;font-size:' + (size * (.7 + Math.random() * .7)) + 'rem'; $fly.appendChild(e);
    const a = Math.random() * 6.28, d = spread * (.62 + Math.random() * .38), x = Math.cos(a) * d * 1.5, y = Math.sin(a) * d * .8;
    e.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 }, { opacity: 1, offset: .12 }, { transform: 'translate(calc(-50% + ' + x * .85 + 'rem),calc(-50% + ' + y * .85 + 'rem)) scale(1.15) rotate(' + (Math.random() - .5) * 90 + 'deg)', opacity: 1, offset: .6 },
      { transform: 'translate(calc(-50% + ' + x + 'rem),calc(-50% + ' + (y - 4) + 'rem)) scale(1.5)', opacity: 0 }],
      { duration: 1900 + Math.random() * 1500, delay: Math.random() * 350, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'both' }).onfinish = () => e.remove();
  }
}
function flies(n) {
  for (let i = 0; i < n; i++) {
    const e = document.createElement('div'); e.textContent = '🪰'; e.style.cssText = 'left:50%;top:48%;font-size:3rem'; $fly.appendChild(e);
    const k = []; for (let j = 0; j < 12; j++) k.push({ transform: 'translate(' + (Math.random() - .5) * 60 + 'rem,' + (Math.random() - .5) * 34 + 'rem) rotate(' + Math.random() * 360 + 'deg)', opacity: j === 0 || j === 11 ? 0 : 1 });
    e.animate(k, { duration: 4200, easing: 'ease-in-out', fill: 'both' }).onfinish = () => e.remove();
  }
}
function floatReaction(e, name) {
  if ($fly.childElementCount > 60) return;
  const d = document.createElement('div'); d.textContent = e; const s = document.createElement('small'); s.textContent = name; d.appendChild(s);
  d.style.cssText = 'bottom:0;left:' + (6 + Math.random() * 84) + '%;font-size:6.5rem'; $fly.appendChild(d);
  const w = (Math.random() - .5) * 12;
  d.animate([{ transform: 'translate(0,100%) scale(.4)', opacity: 0 }, { transform: 'translate(' + w * .3 + 'rem,-6rem) scale(1.1)', opacity: 1, offset: .14 }, { transform: 'translate(' + -w * .5 + 'rem,-26rem)', opacity: 1, offset: .7 }, { transform: 'translate(' + w + 'rem,-42rem)', opacity: 0 }],
    { duration: 3600, easing: 'ease-out', fill: 'both' }).onfinish = () => d.remove();
}
const again = (el, c) => { if (!el) return; el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };

// =====================================================================
//  شاشة العرض (التلفاز)
// =====================================================================
let tv = { key: '', st: null, timers: [], code: '' };
const FULL = '<div class="shape a"></div><div class="shape b"></div>';
function tvUnits() { document.documentElement.style.fontSize = Math.min(innerWidth / 100, innerHeight / 56.25) + 'px'; }
const wait = (ms, fn) => tv.timers.push(setTimeout(fn, ms));
// ينفذ fn عند اللحظة T بتوقيت الخادم. late=true إذا فات وقتها (شاشة انضمت متأخرة) فتظهر النتيجة بلا صوت
const atT = (T, fn) => { const d = T - now(); if (d < -400) fn(true); else wait(Math.max(0, d), () => fn(false)); };
const fit = (t, a) => { const n = t.length; return (n < 34 ? a : n < 55 ? a * .86 : n < 85 ? a * .74 : n < 130 ? a * .6 : a * .48) + 'rem'; };

function runTV(code) {
  tv.code = code; document.title = 'شاشة العرض'; tvUnits(); addEventListener('resize', tvUnits); keepAwake();
  $app.innerHTML = '<div class="tv" id="tv"></div><div class="tv-ctl show" id="ctl"></div>';
  history.replaceState(null, '', location.pathname + '?tv=' + code);
  let hide; const wake = () => { $('ctl').classList.add('show'); document.body.style.cursor = ''; clearTimeout(hide); hide = setTimeout(() => { $('ctl').classList.remove('show'); document.body.style.cursor = 'none'; }, 3500); };
  addEventListener('mousemove', wake); addEventListener('keydown', wake); wake();
  addEventListener('keydown', e => {
    const T = tv.st && tv.st.turn; if (!T) return;
    if (e.code === 'Space' || e.key === 'Enter' || e.key === 'ArrowLeft') { if (document.activeElement && document.activeElement.tagName === 'BUTTON' && e.key !== 'ArrowLeft') return; e.preventDefault(); tvMain(); }
    if (e.code === 'KeyM') tvMute(); if (e.code === 'KeyF') tvFull(); if (e.code === 'KeyP') T.paused ? resume(code) : pause(code);
  });
  onValue(R('rooms/' + code), s => { tv.st = s.val(); renderTV(); }, dbErr);
  onChildAdded(query(R('live/' + code), limitToLast(8)), s => { const v = s.val(); if (v && v.t > now() - 3500 && ['😂', '💀', '🔥', '👏'].indexOf(v.e) >= 0) floatReaction(v.e, v.n); }, () => {});
  watchdog(code, () => tv.st, () => true);
  setInterval(tvClock, 200);
}
function dbErr(e) {
  console.error(e);
  $app.innerHTML = '<div class="warn"><b>قاعدة البيانات رفضت الاتصال.</b><br>غالباً لم تُنشر القواعد بعد: افتح Firebase ← Realtime Database ← Rules، والصق محتوى الملف <code>database.rules.json</code> ثم اضغط Publish.</div>';
}
function tvMute() { Snd.unlock(!Snd.muted); Snd.mute(Snd.muted); tvCtl(); }
function tvFull() { const d = document, e = d.documentElement; if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else { const f = e.requestFullscreen || e.webkitRequestFullscreen; if (f) f.call(e); } }
function tvMain() {
  const st = tv.st, T = st.turn;
  if (T.paused) resume(tv.code); else if (T.phase === 'lobby') startGame(tv.code); else if (T.phase === 'reveal' && now() > T.at + revealTimes(st, T).hint) goNext(tv.code, st);
}
function tvCtl() {
  const c = $('ctl'), T = tv.st && tv.st.turn; if (!c || !T) return;
  const main = T.paused ? 'متابعة' : T.phase === 'lobby' ? 'ابدأ اللعبة' : T.phase === 'reveal' ? 'التالي' : T.phase === 'question' ? 'كشف الآن' : '';
  c.innerHTML = '<button id="cM">' + (Snd.muted ? '🔇 تشغيل الصوت' : '🔊 كتم') + '</button><button id="cF">ملء الشاشة</button>' + (main ? '<button id="cN" style="background:var(--green)">' + main + '</button>' : '');
  $('cM').onclick = tvMute; $('cF').onclick = tvFull;
  if (main) $('cN').onclick = () => { if (T.phase === 'question' && !T.paused) { if (confirm('كشف النتيجة دون انتظار الباقين؟')) reveal(tv.code, tv.st); } else tvMain(); };
}
function renderTV() {
  const st = tv.st, el = $('tv'); if (!el) return;
  if (!st || !st.turn) { tv.timers.forEach(clearTimeout); tv.key = 'gone'; Snd.music(null); el.innerHTML = FULL + '<div class="stage"><div class="big"><div class="t">انتهت هذه الغرفة</div><div class="s">افتح الرابط من جديد لإنشاء غرفة أخرى</div></div></div>'; $('ctl').innerHTML = ''; return; }
  const T = st.turn, key = [T.phase, T.q, T.at, T.paused ? 1 : 0].join('|');
  if (key !== tv.key) {
    tv.key = key; tv.timers.forEach(clearTimeout); tv.timers = []; tv.n = -1; tv.sec = null; $fly.innerHTML = ''; bits = [];
    el.className = 'tv';
    if (T.paused) tvPause(el); else ({ lobby: tvLobby, question: tvQuestion, reveal: tvReveal, final: tvFinal })[T.phase](el, st, T);
    tvCtl();
  }
  if (!T.paused && T.phase === 'lobby') tvCrowd(st);
  if (!T.paused && T.phase === 'question') tvCount(st);
}
function tvPause(el) {
  Snd.music('lobby');
  el.innerHTML = FULL + '<div class="stage"><div class="big"><div class="e">☕</div><div class="t">استراحة قصيرة</div><div class="s">نكمل حين يضغط المضيف «متابعة»</div></div></div>';
}
// ----- الانتظار -----
function tvLobby(el) {
  Snd.music('lobby'); tv.seen = null;
  const base = location.origin + location.pathname.replace(/index\.html$/, ''), url = base + '?room=' + tv.code, shown = base.replace(/^https?:\/\//, '').replace(/\/$/, '');
  el.innerHTML = FULL + '<div class="band"><div class="band-in"><div id="qr"></div><div class="how"><div class="s">امسح الرمز بكاميرا هاتفك، أو افتح</div><div class="u">' + esc(shown) + '</div><div class="s" style="margin-top:.8rem">واكتب رمز الغرفة</div><div class="pin">' + pretty(tv.code) + '</div></div><div class="title">تقييم العائلة</div></div></div>' +
    '<div class="stage"><div class="lob"><div class="cnt" id="cnt"></div><div class="crowd" id="crowd"></div></div></div>';
  try { new QRCode($('qr'), { text: url, width: 480, height: 480, colorDark: '#26203a', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M }); } catch (e) { $('qr').style.display = 'none'; }
}
function tvCrowd(st) {
  const box = $('crowd'); if (!box) return;
  const ps = st.players || {}, ids = Object.keys(ps).sort((a, b) => (ps[a].joined || 0) - (ps[b].joined || 0)), n = ids.length;
  const f = n <= 6 ? 11 : n <= 10 ? 8.6 : n <= 16 ? 6.6 : 5; box.style.setProperty('--f', f + 'rem'); box.style.setProperty('--w', f * (n > 10 ? 1.55 : 1.35) + 'rem');
  $('cnt').textContent = n === 0 ? 'بانتظار أول المنضمين…' : (n === 1 ? 'انضم شخص واحد' : n === 2 ? 'انضم شخصان' : n <= 10 ? 'انضم ' + n + ' أشخاص' : 'انضم ' + n + ' شخصاً') + '، والمضيف يبدأ اللعبة من هاتفه';
  Array.from(box.children).forEach(c => { if (!ps[c.dataset.id]) c.remove(); });
  ids.forEach(id => {
    let c = box.querySelector('[data-id="' + id + '"]'); const p = ps[id], sig = p.name + (p.photo || '').length + (st.hostPid === id);
    if (!c) { c = document.createElement('div'); c.className = 'chip'; c.dataset.id = id; box.appendChild(c); if (tv.seen) Snd.play('join'); }
    if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = faceHtml(p) + '<div class="nm">' + esc(p.name) + (st.hostPid === id ? ' 👑' : '') + '</div>'; }
  });
  tv.seen = 1;
}
// ----- السؤال -----
const pinHtml = () => '<div class="tv-pin">رمز الغرفة <span class="num">' + pretty(tv.code) + '</span></div>';
function tvQuestion(el, st, T) {
  const q = qAt(st, T.q), N = total(st);
  el.innerHTML = FULL + '<div class="qbar" id="qbar" style="transform:scaleX(' + T.q / N + ')"></div>' + pinHtml() + '<div class="stage" id="stg" style="visibility:hidden"><div class="qno">السؤال ' + (T.q + 1) + ' من ' + N + '</div><div class="qcard" style="font-size:' + fit(q.t, 5.6) + '">' + esc(q.t) + '</div>' +
    '<div class="qfoot">' + (T.end ? '<div class="clock" id="clk"></div>' : '') + '<div class="count"><b id="cn">0</b>من <span id="ct"></span> أنهَوا التقييم</div></div></div>';
  if (T.q === 0 && now() < T.at + 300) Snd.play('start');
  atT(T.at, late => { const s = $('stg'); if (!s) return; s.style.visibility = ''; if (!late) s.querySelector('.qcard').classList.add('go'); if (!late) Snd.play('whoosh'); $('qbar').style.transform = 'scaleX(' + (T.q + 1) / N + ')'; Snd.music('think'); });
}
function tvCount(st) {
  const e = $('cn'); if (!e) return; const n = doneCount(st); $('ct').textContent = alive(st).length;
  if (n !== tv.n) { if (tv.n >= 0 && n > tv.n) { Snd.play('pop'); again(e, 'bump'); } e.textContent = n; tv.n = n; }
}
function tvClock() {
  const T = tv.st && tv.st.turn, c = $('clk'); if (!c || !T || !T.end || T.paused) return;
  const s = Math.max(0, Math.ceil((T.end - Math.max(now(), T.at)) / 1000)); if (s === tv.sec) return;
  if (s <= 5 && s > 0 && tv.sec !== null) Snd.play('tick'); if (s === 0 && tv.sec) Snd.play('timeup');
  tv.sec = s; c.textContent = s; c.classList.toggle('hot', s <= 5);
}
// ----- كشف النتيجة -----
function revealTimes(st, T) {
  const res = T.res || [], neg = qAt(st, T.q).k === 'neg', build = 2300, win = res.length ? build + (neg ? FART_AT : DRUM_AT) : 2300;
  const rest = res.filter(x => x.r > 1).length, settle = win + 4300;
  return { neg, build, win, settle, first: settle + 650, gap: 620, hint: res.length ? (rest ? settle + 650 + rest * 620 : win + 2500) : 2300 };
}
function tvReveal(el, st, T) {
  Snd.music(null);
  const q = qAt(st, T.q), res = T.res || [], M = revealTimes(st, T), W = res.filter(x => x.r === 1), O = res.filter(x => x.r > 1), k = O.length;
  const cols = k <= 4 ? 1 : k <= 10 ? 2 : 3, rows = Math.max(1, Math.ceil(k / cols)), h = Math.min(7.4, (25.4 - (rows - 1) * .9) / rows), wide = cols === 1 ? 54 : cols === 2 ? 86 : 94;
  const qlen = q.t.length;
  el.classList.add(M.neg ? 'neg' : 'pos');
  el.innerHTML = FULL + '<div class="wipe" id="wipe"></div><div class="stage"><div class="rq" id="rq" style="font-size:' + fit(q.t, 5.6) + '">' + esc(q.t) + '</div><div class="qtop" id="qt"><span style="font-size:' + (qlen < 45 ? 3.2 : qlen < 68 ? 2.8 : 2.2) + 'rem">' + esc(q.t) + '</span></div>' +
    '<div class="build" id="bld"><div class="roul" id="rl">' + alive(st).map(p => faceHtml(P(st, p))).join('') + '<div class="qm">؟</div></div><div class="t">والمركز الأول…</div></div>' +
    (W.length ? '<div class="win" id="win" style="--nf:' + (W.length > 3 ? 4 : W.length > 1 ? 5.4 : P(st, W[0].p).name.length > 12 ? 6 : 8) + 'rem"><div class="faces">' + W.slice(0, 5).map(w => '<div class="one">' + faceHtml(P(st, w.p)) + '</div>').join('') + '</div><div class="nm">' + W.map(w => esc(P(st, w.p).name)).join(' و') + '</div>' + scoreHtml(W[0].s, q.k) + '</div>'
      : '<div class="big" id="win" style="visibility:hidden"><div class="e">🤷</div><div class="t">لم يقيّم أحد هذا السؤال</div></div>') +
    '<div class="rest" id="rest" style="--h:' + h + 'rem;width:' + wide + 'rem;left:' + (100 - wide) / 2 + 'rem;top:28.6rem;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));grid-template-rows:repeat(' + rows + ',' + h + 'rem)">' +
    O.map(x => '<div class="row"><div class="rk">' + x.r + '</div>' + faceHtml(P(st, x.p)) + '<div class="nm">' + esc(P(st, x.p).name) + '</div>' + scoreHtml(x.s, q.k) + '</div>').join('') + '</div></div>';
  const late0 = now() > T.at + 400; if (late0) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  const rq = $('rq'), bld = $('bld'), rl = $('rl'), win = $('win');
  atT(T.at, late => { rq.classList.add('big'); if (!late) Snd.play('whoosh'); });
  atT(T.at + 1700, () => { rq.classList.remove('big'); rq.classList.add('up'); $('qt').classList.add('on'); });
  if (!W.length) { atT(T.at + M.win, () => { win.style.visibility = ''; }); return; }
  let spinning = true, clip = null;
  atT(T.at + M.build, late => {
    if (late) return; bld.classList.add('on'); clip = Snd.play(M.neg ? 'fart' : 'drum');
    const F = Array.from(rl.querySelectorAll('.face')); let i = Math.floor(Math.random() * F.length);
    const spin = () => { if (!spinning) return; F.forEach(f => f.classList.remove('on')); F[i % F.length].classList.add('on'); i++; wait(M.neg ? 190 - Math.min(110, i * 3) : 95, spin); }; spin();
  });
  // في ملف الظرطة لحظة صمت قبلها: تتوقف الوجوه وتظهر علامة استفهام
  if (M.neg) atT(T.at + M.build + 5150, () => { spinning = false; rl.classList.add('hush'); });
  atT(T.at + M.win, late => {
    spinning = false; bld.classList.remove('on'); $('wipe').classList.add('on'); win.classList.add('on'); if (late) return;
    if (M.neg) { if (!calm) again(el.querySelector('.stage'), 'shake'); burst(['💨', '💨', '💩', '🤢', '💨', '🙈'], 26, 6, 34); wait(700, () => burst(['💨', '🤮', '💨'], 12, 5, 38)); flies(6); }
    else { Snd.play('cheer'); confetti(); wait(1300, confetti); burst(['🎉', '⭐', '👏', '🎊'], 16, 5.4, 38); }
  });
  if (O.length) atT(T.at + M.settle, () => { win.classList.add('settle'); $('wipe').classList.remove('on'); });
  Array.from($('rest').children).forEach((r, i) => atT(T.at + M.first + i * M.gap, late => { r.classList.add('on'); if (!late) Snd.play('violin', .9); }));
}
// ----- الألقاب -----
function tvFinal(el, st, T) {
  const L = titles(st), n = L.length, STEP = 4300, card = x => { const q = x.q === undefined ? null : qAt(st, x.q); return { q, title: q ? q.l : 'النجم الغامض 🕶️', text: q ? q.t : 'لم تكفِ الأسئلة لكشف سرّه' }; };
  const w = n <= 5 ? Math.min(21, 92 / n - 1.7) : n <= 8 ? 17.4 : n <= 12 ? 13.6 : 11.2;
  el.innerHTML = FULL + '<div class="stage"><div class="ftitle" id="ft">ألقاب العائلة</div><div class="big" id="intro" style="visibility:hidden"><div class="e">🏆</div><div class="t">ألقاب العائلة</div></div><div id="solo"></div><div class="grid" style="--w:' + w + 'rem">' +
    L.map(x => { const c = card(x); return '<div class="gc">' + faceHtml(P(st, x.p)) + '<div class="nm">' + esc(P(st, x.p).name) + '</div><div class="tt">' + esc(c.title) + '</div>' + (c.q ? scoreHtml(x.s, c.q.k) : '') + '</div>'; }).join('') + '</div></div>';
  if (now() > T.at + 400) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  atT(T.at, late => { Snd.music('final'); if (!late) { $('intro').style.visibility = ''; Snd.play('start'); wait(1900, () => { $('intro').style.visibility = 'hidden'; }); } });
  L.forEach((x, i) => {
    const c = card(x), t0 = T.at + 2100 + i * STEP;
    atT(t0, late => {
      if (late) return;
      $('solo').innerHTML = '<div class="solo">' + faceHtml(P(st, x.p)) + '<div class="nm">' + esc(P(st, x.p).name) + '</div><div class="tt">' + esc(c.title) + '</div><div class="qq">' + esc(c.text) + '</div>' + (c.q ? scoreHtml(x.s, c.q.k) : '') + '</div>';
      const s = $('solo').firstChild; void s.offsetWidth; s.classList.add('on'); Snd.play('card');
      wait(300, () => burst(c.q && c.q.k === 'neg' ? ['💨', '🙈'] : ['⭐', '🎉'], 8, 4, 36)); wait(STEP - 450, () => { s.classList.remove('on'); s.classList.add('off'); });
    });
  });
  const tg = T.at + 2100 + n * STEP; atT(tg, () => $('ft').classList.add('on'));
  Array.from(el.querySelectorAll('.gc')).forEach((g, i) => atT(tg + i * 130, late => { g.classList.add('on'); if (!late) Snd.play('pop', .7); }));
  atT(tg + n * 130 + 200, late => { if (!late) { Snd.play('cheer'); confetti(); } });
}

// =====================================================================
//  الهاتف
// =====================================================================
let ph = { key: '', st: null, code: '', pid: '', edit: -1, draft: {}, sent: {} };
function pidFor(code) { const k = 'fr_pid_' + code; let v = store.get(k); if (!v) { v = 'p' + Math.random().toString(36).slice(2, 11); store.set(k, v); } return v; }

function home() {
  $app.innerHTML = '<div class="ph"><div class="mid"><h1>تقييم العائلة</h1><p>كل شخص يقيّم من هاتفه، والنتائج تُكشف على الشاشة الكبيرة</p>' +
    '<button class="btn green" id="a">انضمام من الهاتف</button><button class="btn" id="b">شاشة عرض جديدة</button><button class="btn dark" id="c">شاشة إضافية لغرفة مفتوحة</button></div></div>';
  $('a').onclick = () => join('');
  $('b').onclick = async () => {
    Snd.unlock(false); $('b').disabled = true;
    try {
      let code; do { code = String(Math.floor(100000 + Math.random() * 900000)); } while ((await get(R('rooms/' + code + '/created'))).exists());
      await set(R('rooms/' + code), { created: serverTimestamp(), settings: { timer: 0 }, turn: { phase: 'lobby', at: now() } });
      runTV(code);
    } catch (e) { dbErr(e); }
  };
  $('c').onclick = () => extraScreen('');
}
function extraScreen(code) {
  $app.innerHTML = '<div class="ph"><div class="mid"><h2>شاشة إضافية</h2><p>تعرض ما تعرضه الشاشة الأولى في اللحظة نفسها.<br>إن كانت الشاشتان في مكان واحد فشغّل الصوت على واحدة فقط.</p><div class="panel"><input class="field pin" id="t" inputmode="numeric" maxlength="7" placeholder="رمز الغرفة" value="' + esc(code) + '"><div class="err" id="e"></div>' +
    '<button class="btn green" id="s1">فتح مع الصوت</button><button class="btn dark" id="s0">فتح بدون صوت</button></div></div></div>';
  const go = async muted => {
    const c = digits($('t').value); Snd.unlock(muted);
    if (c.length !== 6) { $('e').textContent = 'رمز الغرفة ستة أرقام'; return; }
    try { if (!(await get(R('rooms/' + c + '/created'))).exists()) { $('e').textContent = 'لا توجد غرفة بهذا الرمز'; return; } } catch (e) { dbErr(e); return; }
    runTV(c);
  };
  $('s1').onclick = () => go(false); $('s0').onclick = () => go(true);
}

// ----- الصورة الشخصية -----
function photoPicker(wrap, getState, onPick) {
  const draw = () => {
    const s = getState();
    wrap.innerHTML = '<div class="pick">' + faceHtml(s) + '<div class="bs"><button type="button" class="btn" data-a="cam">📷 التقاط صورة</button><button type="button" class="btn dark" data-a="lib">🖼️ من الصور</button></div></div>' +
      (s.photo ? '<button type="button" class="link" data-a="del">إزالة الصورة</button>' : '') +
      '<input type="file" accept="image/*" capture="user" data-i="cam" hidden><input type="file" accept="image/*" data-i="lib" hidden>';
    wrap.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => { if (b.dataset.a === 'del') { onPick(null); draw(); } else wrap.querySelector('[data-i="' + b.dataset.a + '"]').click(); }; });
    wrap.querySelectorAll('[data-i]').forEach(i => { i.onchange = () => { const f = i.files && i.files[0]; i.value = ''; if (f) cropper(f, d => { onPick(d); draw(); }); }; });
  };
  draw();
}
function cropper(file, ok) {
  const url = URL.createObjectURL(file), im = new Image();
  im.onerror = () => { URL.revokeObjectURL(url); toast('تعذرت قراءة هذه الصورة، جرّب صورة أخرى'); };
  im.onload = () => {
    // نسخة مصغّرة أولاً حتى يكون التحريك سلساً
    const k0 = Math.min(1, 1100 / Math.max(im.naturalWidth, im.naturalHeight)), src = document.createElement('canvas');
    src.width = Math.max(1, Math.round(im.naturalWidth * k0)); src.height = Math.max(1, Math.round(im.naturalHeight * k0)); src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); URL.revokeObjectURL(url);
    const S = Math.min(300, innerWidth - 80), v = document.createElement('div'); v.className = 'veil';
    v.innerHTML = '<div class="crop"><b>حرّك الصورة حتى يتوسط وجهك</b><canvas id="cc" width="' + S * 2 + '" height="' + S * 2 + '" style="width:' + S + 'px;height:' + S + 'px"></canvas><div style="direction:ltr;display:flex;--c:var(--blue)"><input type="range" id="cz" min="0" max="100" value="0" aria-label="تكبير"></div><div class="two"><button class="btn green" id="cy">اعتماد</button><button class="btn light" id="cn0">إلغاء</button></div></div>';
    document.body.appendChild(v);
    const c = v.querySelector('#cc'), g = c.getContext('2d'), zr = v.querySelector('#cz'), min = S / Math.min(src.width, src.height), max = min * 5; let z = min, x = src.width / 2, y = src.height / 2;
    const clamp = () => { z = Math.max(min, Math.min(max, z)); const h = S / 2 / z; x = Math.max(h, Math.min(src.width - h, x)); y = Math.max(h, Math.min(src.height - h, y)); };
    const paint = (gg, size) => { const h = S / 2 / z; gg.drawImage(src, x - h, y - h, h * 2, h * 2, 0, 0, size, size); };
    const draw = () => { clamp(); g.clearRect(0, 0, S * 2, S * 2); paint(g, S * 2); const t = Math.log(z / min) / Math.log(5) * 100; zr.value = t; zr.style.setProperty('--p', t + '%'); };
    const pts = {}; const vals = () => Object.keys(pts).map(k => pts[k]);
    c.onpointerdown = e => { c.setPointerCapture(e.pointerId); pts[e.pointerId] = [e.clientX, e.clientY]; };
    c.onpointermove = e => {
      if (!pts[e.pointerId]) return; const a = vals(), d0 = a.length > 1 ? Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) : 0, o = pts[e.pointerId];
      x -= (e.clientX - o[0]) / z / a.length; y -= (e.clientY - o[1]) / z / a.length; pts[e.pointerId] = [e.clientX, e.clientY];
      if (d0) { const b = vals(); z *= Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]) / d0; } draw();
    };
    c.onpointerup = c.onpointercancel = e => { delete pts[e.pointerId]; };
    c.onwheel = e => { e.preventDefault(); z *= Math.exp(-e.deltaY / 500); draw(); };
    zr.oninput = () => { z = min * Math.pow(5, zr.value / 100); draw(); };
    v.querySelector('#cn0').onclick = () => v.remove();
    v.querySelector('#cy').onclick = () => {
      const o = document.createElement('canvas'); o.width = o.height = 320; const og = o.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0, 0, 320, 320); paint(og, 320);
      let q = .82, d = o.toDataURL('image/jpeg', q); while (d.length > 42000 && q > .35) { q -= .08; d = o.toDataURL('image/jpeg', q); }
      v.remove(); ok(d);
    };
    draw();
  };
  im.src = url;
}

// ----- الانضمام -----
function join(code, err) {
  const me = { emoji: '🙂', color: Math.floor(Math.random() * 10), photo: store.get('fr_photo') || null }; if (!okPhoto(me.photo)) me.photo = null;
  $app.innerHTML = '<div class="ph"><div class="mid"><h1>تقييم العائلة</h1><form class="panel" id="f"><input class="field pin" id="c" inputmode="numeric" maxlength="7" placeholder="رمز الغرفة" value="' + esc(code) + '"><input class="field" id="n" maxlength="16" placeholder="اسمك" autocomplete="off" value="' + esc(store.get('fr_name') || '') + '"><div id="pp"></div><div class="err" id="e">' + esc(err || '') + '</div><button class="btn green" id="g">دخول</button></form></div></div>';
  photoPicker($('pp'), () => me, d => { me.photo = d; if (d) store.set('fr_photo', d); else store.del('fr_photo'); });
  $('f').onsubmit = async ev => {
    ev.preventDefault(); const c = digits($('c').value), name = $('n').value.trim().replace(/\s+/g, ' '), E = m => { $('e').textContent = m; $('g').disabled = false; };
    if (c.length !== 6) return E('رمز الغرفة ستة أرقام'); if (!name) return E('اكتب اسمك');
    $('g').disabled = true;
    try {
      const st = (await get(R('rooms/' + c))).val(); if (!st || !st.turn) return E('لا توجد غرفة بهذا الرمز');
      const ps = st.players || {}, pid = pidFor(c);
      if (Object.keys(ps).some(k => k !== pid && ps[k].name === name)) return E('هذا الاسم مستخدم، اختر اسماً آخر');
      const old = ps[pid], taken = Object.keys(ps).map(k => ps[k].emoji), cols = Object.keys(ps).map(k => ps[k].color);
      let color = COLORS.findIndex((x, i) => cols.indexOf(i) < 0); if (color < 0) color = Math.floor(Math.random() * COLORS.length);
      const free = EMOJIS.filter(x => taken.indexOf(x) < 0);
      const rec = old ? { name, emoji: old.emoji, color: old.color, joined: old.joined } : { name, emoji: free.length ? free[Math.floor(Math.random() * free.length)] : '🙂', color, joined: serverTimestamp() };
      if (me.photo) rec.photo = me.photo;
      await set(R('rooms/' + c + '/players/' + pid), rec);
      await runTransaction(R('rooms/' + c + '/hostPid'), h => h || pid);
      store.set('fr_name', name); history.replaceState(null, '', location.pathname + '?room=' + c); runPhone(c, pid);
    } catch (x) { console.error(x); if (String(x).toLowerCase().indexOf('permission') >= 0) dbErr(x); else E('تعذر الاتصال، حاول مرة أخرى'); }
  };
}

function runPhone(code, pid) {
  ph.code = code; ph.pid = pid; keepAwake();
  onValue(R('rooms/' + code), s => { ph.st = s.val(); renderPhone(); if ($('sheet')) hostSheet(); }, dbErr);
  watchdog(code, () => ph.st, st => st.hostPid === pid);
  setInterval(phoneTick, 250);
}
function bar(st, extra) {
  const me = P(st, ph.pid), T = st.turn;
  return '<div class="ph-bar">' + faceHtml(me) + '<div class="who">' + esc(me.name) + '</div>' + (extra || '') + (st.hostPid === ph.pid ? '<button class="gear" id="gear">⚙️ المضيف</button>' : '') + '</div>';
}
function put(html) { $app.innerHTML = '<div class="ph">' + html + '</div>'; const g = $('gear'); if (g) g.onclick = hostSheet; }
const mid = (e, t, s, more) => '<div class="mid"><div style="font-size:74px;line-height:1.2">' + e + '</div><h2>' + t + '</h2>' + (s ? '<p>' + s + '</p>' : '') + (more || '') + '</div>';

function renderPhone() {
  const st = ph.st, code = ph.code, pid = ph.pid;
  const once = (k, fn) => { if (ph.key !== k) { ph.key = k; fn(); } };
  if (!st || !st.turn) { closeSheet(); return once('gone', () => { put(mid('👋', 'انتهت هذه الغرفة', 'شكراً لمشاركتك')); }); }
  if (!st.players || !st.players[pid]) { closeSheet(); return once('out', () => { put(mid('🚪', 'لست في هذه الغرفة', '', '<button class="btn green" id="rj">الانضمام من جديد</button>')); $('rj').onclick = () => location.reload(); }); }
  const T = st.turn, host = st.hostPid === pid, h = host ? 'h' : '', me = P(st, pid);
  if (T.phase === 'lobby') { ph.draft = {}; ph.sent = {}; ph.edit = -1; ph.key = 'lobby'; return phoneLobby(st, host); }
  if (T.paused) return once('pause' + h, () => { put(bar(st) + mid('☕', 'استراحة قصيرة', host ? '' : 'نكمل حين يضغط المضيف «متابعة»', host ? '<button class="btn green" id="go">متابعة اللعبة</button>' : '')); if (host) $('go').onclick = () => resume(code); });
  if (T.phase === 'final') return once('final' + h, () => {
    put(bar(st) + mid('🏆', 'الألقاب على الشاشة', '', reactHtml() + (host ? '<button class="btn green" id="ng">لعبة جديدة بنفس الأشخاص</button><button class="btn red" id="wr">إنهاء وحذف بيانات الغرفة</button>' : ''))); bindReacts();
    if (host) { $('ng').onclick = () => { if (confirm('العودة إلى شاشة الانتظار لبدء لعبة جديدة؟')) toLobby(code); }; $('wr').onclick = () => { if (confirm('ستُحذف الصور والأسماء والنتائج نهائياً. متابعة؟')) wipeRoom(code); }; }
  });
  if (T.phase === 'reveal') return once('rev' + T.q + T.at + h, () => {
    const lbl = T.back ? 'رجوع إلى حيث كنا' : T.q + 1 >= total(st) ? 'عرض الألقاب' : 'السؤال التالي';
    put(bar(st, '<span class="pill num">' + (T.q + 1) + ' / ' + total(st) + '</span>') + mid('📺', 'انظر إلى الشاشة', '', reactHtml() + (host ? '<button class="btn green" id="nx" disabled>' + lbl + '</button>' : ''))); bindReacts();
    if (host) { ph.nextAt = T.at + (T.back ? 800 : Math.min(revealTimes(st, T).win + 1500, revealTimes(st, T).hint)); $('nx').onclick = () => goNext(code, ph.st); }
  });
  // مرحلة السؤال
  if (alive(st).indexOf(pid) < 0) return once('late' + h, () => put(bar(st) + mid('⏳', 'اللعبة بدأت قبل انضمامك', 'ستدخل معهم ابتداءً من السؤال القادم')));
  const mine = st.done && st.done[T.q] && st.done[T.q][pid], form = !mine || ph.edit === T.q;
  if (form) { const k = 'form' + T.q + h + alive(st).join(); return once(k, () => phoneForm(st, T)); }
  once('sent' + T.q + h, () => {
    put(bar(st, '<span class="pill num">' + (T.q + 1) + ' / ' + total(st) + '</span>') + mid('✅', 'وصل تقييمك', '<span id="wc"></span>', '<button class="btn light" id="ed">تعديل تقييمي</button>' + (host ? '<button class="btn yellow" id="rv">كشف الآن دون انتظار</button>' : '')));
    $('ed').onclick = () => { ph.edit = T.q; renderPhone(); };
    if (host) $('rv').onclick = () => { if (confirm('كشف النتيجة دون انتظار الباقين؟')) reveal(code, ph.st); };
  });
  if ($('wc')) $('wc').textContent = 'أنهى ' + doneCount(st) + ' من ' + alive(st).length;
}
function phoneLobby(st, host) {
  const ps = st.players, ids = Object.keys(ps).sort((a, b) => (ps[a].joined || 0) - (ps[b].joined || 0));
  put(bar(st) + '<div class="mid" style="justify-content:flex-start;padding-top:14px"><h2>أنت في الغرفة</h2><p>' + (host ? 'أنت المضيف 👑 ابدأ حين يكتمل الجميع' : 'بانتظار أن يبدأ المضيف اللعبة') + '</p>' +
    (host ? '<div class="panel"><div class="lab">مؤقت لكل سؤال</div>' + timerSeg(st) + '<button class="btn green" id="sg"' + (ids.length < 2 ? ' disabled' : '') + '>ابدأ اللعبة (' + ids.length + ')</button>' + (ids.length === 2 ? '<div style="font-size:14px;color:var(--soft)">مع شخصين فقط سيعرف كل واحد تقييم الآخر له. الأفضل ثلاثة فأكثر.</div>' : '') + '</div>' : '') +
    '<div class="plist">' + ids.map(id => '<div class="prow">' + faceHtml(ps[id]) + '<div class="nm">' + esc(ps[id].name) + (st.hostPid === id ? ' 👑' : '') + '</div>' + (id === ph.pid ? '<button class="mini" id="cp">تغيير الصورة</button>' : host ? '<button class="mini bad" data-k="' + id + '">إزالة</button>' : '') + '</div>').join('') + '</div></div>');
  if (host) { bindTimer(); $('sg').onclick = () => { $('sg').disabled = true; startGame(ph.code).catch(e => { console.error(e); toast('تعذر البدء، حاول مرة أخرى'); }); }; bindKick(); }
  $('cp').onclick = photoSheet;
}
function photoSheet() {
  const cur = { emoji: P(ph.st, ph.pid).emoji, color: P(ph.st, ph.pid).color, photo: P(ph.st, ph.pid).photo };
  $over.innerHTML = '<div class="veil" id="pv"><div class="sheet"><div class="top"><span>صورتك</span><button class="mini" id="px">تم</button></div><div id="ppp" style="margin-top:14px"></div></div></div>';
  $('px').onclick = () => { $over.innerHTML = ''; };
  photoPicker($('ppp'), () => cur, d => { cur.photo = d; if (d) store.set('fr_photo', d); else store.del('fr_photo'); set(R('rooms/' + ph.code + '/players/' + ph.pid + '/photo'), d); });
}
const timerSeg = st => { const v = +((st.settings || {}).timer || 0); return '<div class="seg" id="seg">' + [[0, 'بدون'], [30, '30 ث'], [60, '60 ث'], [90, '90 ث']].map(o => '<button type="button" data-t="' + o[0] + '" class="' + (o[0] === v ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div>'; };
const bindTimer = () => document.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => set(R('rooms/' + ph.code + '/settings/timer'), +b.dataset.t); });
const bindKick = () => document.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { if (confirm('إزالة «' + P(ph.st, b.dataset.k).name + '» من اللعبة؟')) kick(ph.code, ph.st, b.dataset.k); }; });

// ----- التقييم -----
function phoneForm(st, T) {
  const q = qAt(st, T.q), ids = alive(st).filter(p => p !== ph.pid), D = ph.draft[T.q] = ph.draft[T.q] || {};
  put(bar(st, (T.end ? '<span class="pill num" id="pt"></span>' : '') + '<span class="pill num">' + (T.q + 1) + ' / ' + total(st) + '</span>') + '<div class="q-ph">' + esc(q.t) + '</div><div class="scale" style="direction:ltr"><span>1 لا ينطبق أبداً</span><span>ينطبق تماماً 10</span></div>' +
    ids.map(p => '<div class="rate" data-p="' + p + '"><div class="r1">' + faceHtml(P(st, p)) + '<div class="nm">' + esc(P(st, p).name) + '</div><div class="score">؟</div></div><div class="r2"><button class="step" data-d="-.1" aria-label="أقل">−</button><input type="range" min="1" max="10" step="0.1" value="5.5" aria-label="تقييم ' + esc(P(st, p).name) + '"><button class="step" data-d=".1" aria-label="أكثر">+</button></div></div>').join('') +
    '<button class="btn green" id="sd">إرسال</button>');
  scrollTo(0, 0);
  document.querySelectorAll('.rate').forEach(c => {
    const r = c.querySelector('input'), b = c.querySelector('.score'), p = c.dataset.p;
    const show = v => { const col = scoreColor(v, q.k); r.value = v; b.textContent = fmt(v); b.style.background = col; b.style.color = '#fff'; r.style.setProperty('--c', col); r.style.setProperty('--p', (v - 1) / 9 * 100 + '%'); c.classList.remove('miss'); };
    const setv = v => { v = r1(Math.max(1, Math.min(10, v))); D[p] = v; show(v); };
    r.oninput = () => setv(+r.value); r.onchange = () => setv(+r.value); if (D[p]) show(D[p]);
    c.querySelectorAll('.step').forEach(s => { let t1, t2; const one = () => setv((D[p] || 5.5) + +s.dataset.d), stop = () => { clearTimeout(t1); clearInterval(t2); };   // الضغط المطوّل يسرّع
      s.onpointerdown = e => { e.preventDefault(); one(); t1 = setTimeout(() => { t2 = setInterval(one, 60); }, 350); }; s.onpointerup = s.onpointerleave = s.onpointercancel = stop; s.onclick = e => { if (e.detail === 0) one(); }; s.oncontextmenu = e => e.preventDefault(); });
  });
  $('sd').onclick = () => {
    const miss = ids.filter(p => !D[p]);
    if (miss.length) { document.querySelectorAll('.rate').forEach(c => c.classList.toggle('miss', miss.indexOf(c.dataset.p) >= 0)); document.querySelector('.rate.miss').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast(miss.length === 1 ? 'بقي ' + P(st, miss[0]).name + ' بلا تقييم' : 'بقي ' + miss.length + ' بلا تقييم'); return; }
    send(T.q);
  };
}
async function send(q) {
  const T = ph.st.turn; if (T.phase !== 'question' || T.q !== q || ph.sending) return;
  const ok = alive(ph.st), out = {}; Object.keys(ph.draft[q] || {}).forEach(p => { if (ok.indexOf(p) >= 0 && p !== ph.pid) out[p] = ph.draft[q][p]; });
  const b = $('sd'); if (b) b.disabled = true; ph.sending = true; ph.sent[q] = 1; const was = ph.edit; ph.edit = -1;
  const up = {}; up['answers/' + ph.code + '/' + q + '/' + ph.pid] = out; up['rooms/' + ph.code + '/done/' + q + '/' + ph.pid] = true;
  try { await update(ref(db), up); renderPhone(); } catch (e) { console.error(e); ph.edit = was; ph.sent[q] = 0; toast('لم يصل تقييمك، حاول مرة أخرى'); if ($('sd')) $('sd').disabled = false; }
  ph.sending = false;
}
function phoneTick() {
  const T = ph.st && ph.st.turn; if (!T || T.paused) return;
  if (T.phase === 'reveal' && $('nx') && $('nx').disabled && now() > ph.nextAt) $('nx').disabled = false;
  if (T.phase === 'question' && T.end) {
    const s = Math.max(0, Math.ceil((T.end - Math.max(now(), T.at)) / 1000)), e = $('pt'); if (e) { e.textContent = s; e.classList.toggle('hot', s <= 5); }
    // عند انتهاء الوقت يُرسل ما قيّمه فعلاً فقط
    if (now() > T.end && now() < T.end + 1700 && $('sd') && !ph.sending && ph.auto !== T.at) { ph.auto = T.at; send(T.q); }
  }
}
// ----- التفاعلات -----
const reactHtml = () => '<div class="reacts">' + ['😂', '💀', '🔥', '👏'].map(e => '<button data-e="' + e + '" aria-label="تفاعل ' + e + '">' + e + '</button>').join('') + '</div>';
let lastR = 0;
const bindReacts = () => document.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => {
  if (Date.now() - lastR < 220) return; lastR = Date.now(); const r = push(R('live/' + ph.code)); set(r, { e: b.dataset.e, n: P(ph.st, ph.pid).name, t: serverTimestamp() }).catch(() => {}); setTimeout(() => remove(r).catch(() => {}), 6000);
}; });
// ----- لوحة المضيف -----
function closeSheet() { $over.innerHTML = ''; }
function hostSheet() {
  const st = ph.st, T = st && st.turn; if (!T || st.hostPid !== ph.pid) return closeSheet();
  const code = ph.code, past = Object.keys(st.results || {}).map(Number).sort((a, b) => b - a), old = $('sheet'), keep = old ? old.scrollTop : 0, B = (id, c, t) => '<button class="btn ' + c + '" id="' + id + '">' + t + '</button>';
  $over.innerHTML = '<div class="veil" id="sv"><div class="sheet" id="sheet"><div class="top"><span>لوحة المضيف</span><button class="mini" id="sx">إغلاق</button></div><div style="height:14px"></div>' +
    (T.paused ? B('h1', 'green', 'متابعة اللعبة') : T.phase === 'question' ? B('h2', '', 'إيقاف مؤقت') + B('h3', 'yellow', 'كشف النتيجة الآن') + B('h4', 'dark', 'تخطي هذا السؤال') : T.phase === 'reveal' ? B('h2', '', 'إيقاف مؤقت') : '') +
    '<h3>مؤقت السؤال (من السؤال القادم)</h3>' + timerSeg(st) +
    '<h3>اللاعبون</h3><div class="plist" style="max-width:none;border:1px solid var(--line)">' + Object.keys(st.players).map(id => '<div class="prow">' + faceHtml(P(st, id)) + '<div class="nm">' + esc(P(st, id).name) + '</div>' + (id === ph.pid ? '👑' : '<button class="mini" data-h="' + id + '">اجعله المضيف</button><button class="mini bad" data-k="' + id + '">إزالة</button>') + '</div>').join('') + '</div>' +
    (past.length && !T.paused ? '<h3>إعادة عرض نتيجة سابقة</h3>' + past.map(q => '<button class="qpast" data-q="' + q + '"><b class="num">' + (q + 1) + '</b> · ' + esc(qAt(st, q).t) + '</button>').join('') : '') +
    (T.phase === 'question' || T.phase === 'reveal' ? '<h3>إنهاء</h3>' + B('h5', 'red', 'إنهاء الأسئلة وعرض الألقاب') : '') + '</div></div>';
  $('sheet').scrollTop = keep; const on = (id, fn) => { if ($(id)) $(id).onclick = () => { closeSheet(); fn(); }; };
  $('sx').onclick = closeSheet; $('sv').onclick = e => { if (e.target.id === 'sv') closeSheet(); };
  on('h1', () => resume(code)); on('h2', () => pause(code)); on('h3', () => { if (confirm('كشف النتيجة دون انتظار الباقين؟')) reveal(code, ph.st); }); on('h4', () => skip(code, ph.st));
  on('h5', () => { if (confirm('إنهاء الأسئلة الآن وعرض الألقاب؟')) endNow(code); });
  bindTimer(); bindKick();
  document.querySelectorAll('[data-h]').forEach(b => { b.onclick = () => { if (confirm('نقل الاستضافة إلى «' + P(st, b.dataset.h).name + '»؟')) set(R('rooms/' + code + '/hostPid'), b.dataset.h); }; });
  document.querySelectorAll('[data-q]').forEach(b => { b.onclick = () => { closeSheet(); replay(code, ph.st, b.dataset.q); }; });
}

// =====================================================================
//  البداية
// =====================================================================
(async function () {
  const u = new URLSearchParams(location.search), tvc = digits(u.get('tv') || ''), rc = digits(u.get('room') || '');
  if (tvc.length === 6) return extraScreen(tvc);
  if (rc.length === 6) {
    const pid = store.get('fr_pid_' + rc);
    if (pid) { try { if ((await get(R('rooms/' + rc + '/players/' + pid + '/name'))).exists()) return runPhone(rc, pid); } catch (e) { if (String(e).toLowerCase().indexOf('permission') >= 0) return dbErr(e); } }
    return join(rc);
  }
  home();
})();
