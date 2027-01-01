// ===============================================================
//  Family Feud: Cards!
//  الأسئلة في questions.js ، وإعدادات Firebase في firebase-config.js
//  لتبديل أي صوت: ضع ملف mp3 بالاسم نفسه (snd-...) مكان القديم
// ===============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, set, get, update, onValue, remove, runTransaction, push, query, limitToLast,
         onChildAdded, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// نسخة قديمة من الصفحة محفوظة في المتصفح: نطلب الجديدة مرة واحدة
if (!window.FAMILY && location.search.indexOf('fresh=') < 0) { location.replace(location.pathname + (location.search ? location.search + '&' : '?') + 'fresh=' + Date.now()); throw new Error('config'); }
// عدد أسئلة الجولة الواحدة، وعدد صفات جولة التقدير الواحدة
const PER_GAME = 20, PER_SELF = 10;
// بعد اكتمال ظهور أي شاشة، ينتقل العرض وحده إلى التالي بعد هذه المدة (بالمللي ثانية)
const AUTO = 15000;
const firebaseConfig = window.FAMILY.config || {}, QUESTIONS = window.FAMILY.questions;

const $app = document.getElementById('app'), $over = document.getElementById('over'), $fly = document.getElementById('fly');
const $ = id => document.getElementById(id);

if (!firebaseConfig.apiKey || JSON.stringify(firebaseConfig).indexOf('ضع') >= 0 || !firebaseConfig.databaseURL) {
  $app.innerHTML = '<div class="warn"><b>لم تكتمل إعدادات Firebase بعد.</b><br>افتح الملف <code>firebase-config.js</code> وضع فيه إعدادات مشروعك (ومنها <code>databaseURL</code>)، ثم ارفعه من جديد.</div>';
  throw new Error('config');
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
const fmt = n => Number(n).toFixed(1).replace('.0', '');   // العدد الصحيح يُكتب وحده: 5 وليس 5.0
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
// السؤال الإيجابي: 10 أخضر ونزولاً إلى الأحمر. السؤال السلبي: العكس تماماً
const STOPS = [[0, [214, 28, 38]], [.28, [228, 78, 34]], [.5, [234, 134, 10]], [.66, [204, 160, 14]], [.8, [104, 162, 36]], [1, [30, 142, 62]]];
function scoreColor(score, kind) {
  let t = Math.max(0, Math.min(1, score / 10));
  if (kind === 'neg') t = 1 - t;
  let i = 0; while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++;
  const a = STOPS[i], b = STOPS[i + 1], k = (t - a[0]) / (b[0] - a[0]);
  return 'rgb(' + a[1].map((v, j) => Math.round(v + (b[1][j] - v) * k)).join(',') + ')';
}
const scoreHtml = (s, kind) => '<div class="score" style="--c:' + scoreColor(s, kind) + '">' + fmt(s) + '</div>';
// قواعد قاعدة البيانات المنشورة تقبل من 1 إلى 10، فنحفظ المقياس 0–10 داخلها: 0 ← 1 و 10 ← 10
const pack = v => Math.round((1 + v * .9) * 100) / 100, unpack = x => r1((x - 1) / .9);
// دائرة الدرجة الكبيرة
const medal = (s, kind) => '<div class="medal" style="--c:' + scoreColor(s, kind) + '"><span>' + fmt(s) + '</span></div>';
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
// مرحلتان يجيب فيهما الجميع من هواتفهم: أسئلة اللعبة (question) وصفات جولة التقدير (sq)
const asking = T => T.phase === 'question' || T.phase === 'sq';
const askKey = T => (T.phase === 'sq' ? 's' : '') + T.q;
const doneCount = st => { const d = (st.done && st.done[askKey(st.turn)]) || {}; return alive(st).filter(p => d[p]).length; };
// صفات جولة التقدير: الاسم، ثم صيغته بعد «أكثر / أقل»
const TRAITS = [['🧠', 'الذكاء', 'ذكاءً'], ['🤗', 'الحنان', 'حناناً'], ['😎', 'الثقة بالنفس', 'ثقةً بالنفس'], ['⏳', 'الصبر', 'صبراً'], ['🎁', 'الكرم', 'كرماً'], ['😄', 'المرح', 'مرحاً'],
  ['🦁', 'الشجاعة', 'شجاعةً'], ['🚀', 'الطموح', 'طموحاً'], ['🦉', 'الحكمة', 'حكمةً'], ['🌿', 'الهدوء', 'هدوءاً'], ['💪', 'الاجتهاد', 'اجتهاداً'], ['🤝', 'الصدق', 'صدقاً'],
  ['🎨', 'الإبداع', 'إبداعاً'], ['🧹', 'الترتيب', 'ترتيباً'], ['🕊️', 'التسامح', 'تسامحاً'], ['🤲', 'التواضع', 'تواضعاً'], ['🎧', 'الإنصات', 'إنصاتاً'], ['⏰', 'الالتزام بالمواعيد', 'التزاماً بالمواعيد'],
  ['💬', 'اللباقة', 'لباقةً'], ['👔', 'الأناقة', 'أناقةً'], ['🌈', 'التفاؤل', 'تفاؤلاً'], ['🎒', 'تحمّل المسؤولية', 'تحمّلاً للمسؤولية'], ['🚩', 'القيادة', 'قدرةً على القيادة'], ['🔐', 'كتمان السر', 'كتماناً للسر'],
  ['🛡️', 'الوفاء', 'وفاءً'], ['📚', 'حب التعلم', 'حباً للتعلم'], ['🔍', 'دقة الملاحظة', 'دقةً في الملاحظة'], ['⚡', 'النشاط', 'نشاطاً'], ['⚖️', 'العدل', 'عدلاً'], ['🥰', 'اللطف', 'لطفاً']];
// صفات الجولة الحالية: عشر من القائمة، تُختار عند بدء جولة التقدير (st.tr.l)
const trs = st => (st.tr && st.tr.l) || [], trait = (st, q) => TRAITS[trs(st)[q]] || TRAITS[q] || TRAITS[0], traitCount = st => trs(st).length || PER_SELF;

// ---------- ذاكرة ما لُعب: حتى تتغير الأسئلة كل مرة ----------
// كل جهاز يحفظ عنده متى ظهر كل سؤال، ويضم ما عنده إلى الغرفة في شاشة الانتظار؛ فتعرف الغرفة ما لعبته العائلة ولو تبدّل الجهاز
const SEEN = 'fr_seen', idOf = (pre, t) => pre + Math.round(hash01(t) * 4294967296).toString(36);
const seenHere = () => { try { const o = JSON.parse(store.get(SEEN) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
const seenAll = st => { const a = Object.assign({}, st.seen), b = seenHere(); Object.keys(b).forEach(k => { if (!(a[k] >= b[k])) a[k] = b[k]; }); return a; };
let marked = '', joinedSeen = '';
function markSeen(code, st, keeper) {
  const T = st.turn; if (!asking(T)) return; const self = T.phase === 'sq', id = self ? idOf('t', trait(st, T.q)[1]) : qAt(st, T.q).i, at = +(self ? st.tr && st.tr.at : st.starting) || 0; if (!id || !at || marked === id + at) return; marked = id + at;
  if (id[0] !== 'c') { const m = seenHere(); if (!(m[id] >= at)) { m[id] = at; store.set(SEEN, JSON.stringify(m)); } }
  if (keeper && !((st.seen || {})[id] >= at)) set(R('rooms/' + code + '/seen/' + id), at).catch(console.error);
}
function shareSeen(code, st) {
  const k = code + st.turn.at; if (joinedSeen === k) return; joinedSeen = k; const m = seenHere(), old = st.seen || {}, up = {};
  Object.keys(m).forEach(id => { if (/^[qt][a-z0-9]+$/.test(id) && +m[id] && !(old[id] >= m[id])) up['rooms/' + code + '/seen/' + id] = +m[id]; }); if (Object.keys(up).length) update(ref(db), up).catch(console.error);
}
const mix = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
// يختار n: ما لم يُلعب أولاً، ثم الأقدم فالأقدم. want: كم نريد من كل نوع، والجديد أهم من تساوي النوعين
function fresh(pool, n, seen, want) {
  const left = mix(pool.slice()), out = [], age = x => +seen[x.i] || 0;
  Array.from(new Set(left.map(age))).sort((a, b) => a - b).forEach(v => [true, false].forEach(strict => left.forEach(x => {
    if (out.length >= n || age(x) !== v || out.indexOf(x) >= 0 || (strict && want && want[x.k] <= 0)) return; out.push(x); if (want) want[x.k]--;
  })));
  return out;
}

// بيانات ناقصة أو غريبة في القاعدة لا يجوز أن تعطل الشاشة
// من أُزيل من اللعبة تُحذف درجاته من النتائج القديمة، وتُحسب المراتب من جديد
const rerank = (a, ps) => { let rank = 0, prev = null; return a.filter(x => ps[x.p]).sort((x, y) => y.s - x.s).map((x, i) => { if (x.s !== prev) { rank = i + 1; prev = x.s; } return { p: x.p, s: x.s, r: rank }; }); };
function clean(st) {
  if (!st || !st.turn) return st;
  const ps = {}; Object.keys(st.players || {}).forEach(k => { const p = st.players[k]; if (/^p[a-z0-9]+$/.test(k) && p && typeof p.name === 'string' && p.name) ps[k] = p; }); st.players = ps;
  const list = a => (Array.isArray(a) ? a : Object.keys(a || {}).map(k => a[k])).filter(Boolean), rows = a => rerank(list(a).map(x => ({ p: String(x.p), s: +x.s || 0 })), ps), T = st.turn;
  st.roster = list(st.roster); if (T.q !== undefined) T.q = +T.q || 0; if (T.res) T.res = rows(T.res);
  if (T.phase === 'final') { T.i = +T.i || 0; T.L = list(T.L).filter(x => ps[x.p]).map(x => x.q === undefined ? { p: x.p } : { p: x.p, q: +x.q || 0, s: +x.s || 0 }); }
  if (T.phase === 'stats') T.S = list(T.S).map(x => Object.assign({}, x, { p: list(x.p).filter(p => ps[p]) })).filter(x => x.p.length);
  if (T.phase === 'sr') { T.i = +T.i || 0; T.L = list(T.L).filter(p => ps[p]); }
  if (st.tr) st.tr = { at: +st.tr.at || 0, l: Object.keys(st.tr.l || {}).map(k => +st.tr.l[k]).filter(n => TRAITS[n]) };
  st.cards = list(st.cards).filter(x => ps[x.p]); const cu = st.custom || {}; st.custom = Object.keys(cu).filter(k => cu[k] && cu[k].t).map(k => ({ id: k, t: String(cu[k].t), k: cu[k].k === 'neg' ? 'neg' : 'pos', l: String(cu[k].l || '') }));
  const se = {}; Object.keys(st.self || {}).forEach(k => { if (st.self[k]) se[k] = list(st.self[k]).map(x => ({ p: String(x.p), me: +x.me || 0, ot: +x.ot || 0 })); }); st.self = se;
  const res = {}; Object.keys(st.results || {}).forEach(k => { if (st.results[k]) res[k] = rows(st.results[k]); }); if (T.phase === 'reveal' && !T.back && T.res && !res[T.q]) res[T.q] = T.res; st.results = res;
  return st;
}
function compute(answers, roster) {
  const res = [];
  roster.forEach(t => {
    let sum = 0, n = 0;
    roster.forEach(by => { const a = by !== t && answers[by]; if (a && typeof a[t] === 'number') { sum += unpack(a[t]); n++; } });
    if (n) res.push({ p: t, s: r1(sum / n) });
  });
  const all = {}; res.forEach(x => { all[x.p] = 1; }); return rerank(res, all);
}
// لقب لكل شخص: أولاً من تصدّر سؤالاً، ثم أقرب سؤال له، ولا يتكرر اللقب
function titles(st) {
  const all = [], here = alive(st);
  Object.keys(st.results || {}).forEach(q => (st.results[q] || []).forEach(x => here.indexOf(x.p) >= 0 && all.push({ p: x.p, s: x.s, r: x.r, q: +q })));
  const got = {}, used = {};
  const give = list => list.forEach(x => { if (!got[x.p] && !used[x.q]) { got[x.p] = x; used[x.q] = 1; } });
  // اللقب لا يُعطى إلا لدرجة تستحقه (5 فأكثر)، وإلا صار «النجم الغامض»
  const fair = all.filter(x => x.s >= 5);
  give(fair.filter(x => x.r === 1).sort((a, b) => b.s - a.s));
  give(fair.filter(x => x.r > 1).sort((a, b) => a.r - b.r || b.s - a.s));
  // التشويق يتصاعد: الأعلى درجة يأتي أخيراً
  return here.map(p => { const x = got[p]; return x ? { p, q: x.q, s: x.s } : { p }; }).sort((a, b) => (a.s === undefined ? -1 : a.s) - (b.s === undefined ? -1 : b.s));
}
// ---------- مجموعات الأسئلة ----------
// مجموعات ثابتة بترتيب questions.js: الأولى أول 10 سلبية مع أول 10 إيجابية، والثانية العشر التالية من كل نوع، وهكذا
const BANK = QUESTIONS.filter(q => q && q.text).map(q => ({ t: String(q.text), k: q.type === 'neg' ? 'neg' : 'pos', l: String(q.title || 'صاحب المركز الأول'), f: String(q.titleF || q.title || 'صاحبة المركز الأول'), i: idOf('q', String(q.text)) }));
const GROUPS = (() => { const n = Math.max(1, Math.round(BANK.length / PER_GAME)), cut = (k, g) => { const a = BANK.filter(q => q.k === k); return a.slice(Math.floor(g * a.length / n), Math.floor((g + 1) * a.length / n)); }; return Array.from({ length: n }, (x, g) => cut('neg', g).concat(cut('pos', g))); })();
// اختيار المضيف: 'own' أسئلة العائلة وحدها ، رقم المجموعة ، 0 تلقائي
const chosen = st => { const s = st.settings || {}; return s.only && st.custom.length ? 'own' : GROUPS[s.set - 1] ? +s.set : 0; };

// خلط الأسئلة دون أن يتتالى أكثر من سؤالين من النوع نفسه (ما أمكن)
function shuffled(custom, only, seen, group) {
  const own = custom.map(q => ({ t: q.t, k: q.k, l: q.l || (q.k === 'neg' ? 'بطل هذا السؤال 😈' : 'نجم هذا السؤال ⭐'), f: q.l || (q.k === 'neg' ? 'بطلة هذا السؤال 😈' : 'نجمة هذا السؤال ⭐'), c: 1, i: 'c' + q.id }));
  let all; if (only && own.length) all = fresh(own, PER_GAME, seen);
  // مجموعة اختارها المضيف: كل أسئلتها كما هي، ومعها أسئلة العائلة التي لم تُلعب بعد
  else if (GROUPS[group - 1]) all = GROUPS[group - 1].concat(own.filter(q => !seen[q.i]));
  else {
    // تلقائي: أول مجموعة لم يُلعب منها شيء. وإن لم توجد، أو كانت هناك أسئلة جديدة للعائلة (تدخل كلها أولاً)، نكمل العدد بما لم يُلعب مناصفةً بين السلبي والإيجابي
    const first = fresh(own.filter(q => !seen[q.i]), PER_GAME, seen), neg = first.filter(q => q.k === 'neg').length, half = PER_GAME / 2, whole = first.length ? null : GROUPS.filter(a => !a.some(q => seen[q.i]))[0];
    all = whole || first.concat(fresh(BANK.concat(own.filter(q => seen[q.i])), PER_GAME - first.length, seen, { neg: half - neg, pos: PER_GAME - half - (first.length - neg) }));
  }
  const pool = { neg: mix(all.filter(q => q.k === 'neg')), pos: mix(all.filter(q => q.k === 'pos')) };
  const out = [];
  while (pool.neg.length || pool.pos.length) {
    // نختار نوعاً عشوائياً، بشرط ألا يصير ثلاثة متتالية الآن ولا يضطرنا الباقي إلى ذلك لاحقاً
    const n = out.length, other = k => (k === 'neg' ? 'pos' : 'neg'), runOf = k => (n && out[n - 1].k === k ? (n > 1 && out[n - 2].k === k ? 2 : 1) : 0);
    const good = k => { const a = pool[k].length, b = pool[other(k)].length, run = runOf(k) + 1; return a > 0 && run < 3 && b <= 2 * a && a - 1 <= 2 * b + 2 - run; };
    let k = Math.random() * (pool.neg.length + pool.pos.length) < pool.neg.length ? 'neg' : 'pos'; if ((!good(k) && good(other(k))) || !pool[k].length) k = other(k);
    out.push(pool[k].pop());
  }
  return out;
}

// =====================================================================
//  أوامر اللعبة: تستدعيها شاشة التلفاز أو هاتف المضيف.
//  كل انتقال يتم داخل «معاملة» حتى لا يحدث مرتين إذا ضغط جهازان معاً
// =====================================================================
const LEAD = 700;   // مهلة قصيرة لتبدأ كل الشاشات في اللحظة نفسها
const newQuestion = (st, q) => { const t = { phase: 'question', q, at: now() + LEAD }; const s = +((st.settings || {}).timer || 0); if (s) t.end = t.at + s * 1000; return t; };
// only: شرط إضافي للانتقال التلقائي (في الأسفل: autoNext)
function turnTx(code, fn, only) {
  return runTransaction(R('rooms/' + code + '/turn'), cur => (cur === null ? null : only && !only(cur) ? undefined : fn(cur)), { applyLocally: false });
}
async function startGame(code) {
  const st = clean((await get(R('rooms/' + code))).val()); if (!st || !st.turn || st.turn.phase !== 'lobby') return;
  const ids = Object.keys(st.players || {}).sort((a, b) => (st.players[a].joined || 0) - (st.players[b].joined || 0));
  if (ids.length < 2) { toast('يلزم شخصان على الأقل للبدء'); return; }
  const lock = await runTransaction(R('rooms/' + code + '/starting'), c => (c && now() - c < 5000 ? undefined : now()), { applyLocally: false }); if (!lock.committed) return;
  const qs = shuffled(st.custom, (st.settings || {}).only, seenAll(st), (st.settings || {}).set), base = 'rooms/' + code + '/', up = {};
  up[base + 'roster'] = ids; up[base + 'qs'] = qs; up[base + 'results'] = null; up[base + 'done'] = null; ['given', 'self', 'cards', 'tr'].forEach(k => { up[base + k] = null; });
  up['answers/' + code] = null; up['live/' + code] = null;
  try { await update(ref(db), up); await turnTx(code, cur => cur.phase === 'lobby' ? newQuestion(st, 0) : undefined); }
  catch (e) { set(R('rooms/' + code + '/starting'), null).catch(() => {}); throw e; }
}
const run = p => Promise.resolve(p).catch(e => { console.error(e); toast('تعذر تنفيذ الأمر، تحقق من الاتصال'); });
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
      // للإحصاءات الختامية: مجموع رضا كل شخص عن غيره في اللعبة كلها، لا من قيّم مَن ولا في أي سؤال
      const neg = qAt(st, q).k === 'neg', add = {}; Object.keys(ans).forEach(by => { let s = 0, n = 0; Object.keys(ans[by] || {}).forEach(t => { const v = unpack(ans[by][t]); s += neg ? 10 - v : v; n++; }); if (n) add[by] = [s, n]; });
      await runTransaction(R('rooms/' + code + '/given'), cur => { cur = cur || {}; Object.keys(add).forEach(by => { const o = cur[by] || { s: 0, n: 0 }; cur[by] = { s: r1(o.s + add[by][0]), n: o.n + add[by][1] }; }); return cur; }, { applyLocally: false });
    }
  } finally { setTimeout(() => { delete busy[key]; }, 1500); }
}
async function admitLate(code, st) {
  const ids = alive(st), late = Object.keys(st.players || {}).filter(p => ids.indexOf(p) < 0); if (late.length) await set(R('rooms/' + code + '/roster'), ids.concat(late));
}
async function goNext(code, st, only) {
  const T = st.turn; if (T.phase !== 'reveal' || T.paused) return;
  if (T.back) { await turnTx(code, cur => cur.phase === 'reveal' && cur.back ? comeBack(cur.back) : undefined, only); return; }
  // من انضم متأخراً يدخل ابتداءً من السؤال القادم
  await admitLate(code, st);
  await advance(code, st, 'reveal', only);
}
async function advance(code, st, phase, only) {
  const q = st.turn.q, last = q + 1 >= total(st);
  await turnTx(code, cur => (cur.phase === phase && cur.q === q && !cur.paused && !cur.back) ? (last ? closing(st) : newQuestion(st, q + 1)) : undefined, only);
}
const forget = (code, st) => (st.turn.phase === 'question' ? remove(R('answers/' + code + '/' + st.turn.q)) : null);
const skip = (code, st) => advance(code, st, 'question').then(() => Promise.all([forget(code, st), admitLate(code, st)]));
// الختام: i هو رقم صاحب اللقب الحالي، وحين يساوي عددهم تظهر كل البطاقات معاً
const finale = st => ({ phase: 'final', i: 0, at: now() + LEAD, L: titles(st) });
const endNow = (code, st) => turnTx(code, cur => cur.phase === 'question' || cur.phase === 'reveal' ? closing(st) : undefined).then(() => forget(code, st));
function statsOf(st) {
  const S = [], here = alive(st), g = st.given || {}, avg = here.filter(p => g[p] && g[p].n).map(p => ({ p, v: r1(g[p].s / g[p].n) })).sort((a, b) => b.v - a.v);
  if (avg.length > 1 && avg[0].v > avg[avg.length - 1].v) { const hi = avg[0].v, lo = avg[avg.length - 1].v, of = v => avg.filter(x => x.v === v).slice(0, 3).map(x => x.p); S.push({ k: 'gen', p: of(hi), v: hi }, { k: 'hard', p: of(lo), v: lo }); }
  let top = null, duel = null;
  Object.keys(st.results || {}).forEach(q => { const a = st.results[q].filter(x => here.indexOf(x.p) >= 0); if (!a.length) return; if (!top || a[0].s > top.v) top = { k: 'top', p: a.filter(x => x.s === a[0].s).slice(0, 3).map(x => x.p), q: +q, v: a[0].s }; if (a.length > 1 && a[0].s >= 5) { const d = r1(a[0].s - a[1].s); if (!duel || d < duel.d) duel = { k: 'duel', p: [a[0].p, a[1].p], q: +q, d, v: a[0].s, w: a[1].s }; } });
  if (duel && Object.keys(st.results).length > 2) S.push(duel); if (top && top.v >= 5) S.push(top); return S;
}
const closing = st => { const S = statsOf(st); return S.length ? { phase: 'stats', i: 0, at: now() + LEAD, S } : finale(st); };
// الانتقال إلى i داخل المرحلة نفسها، بمؤقت جديد
const stepTo = (cur, i) => { const t = Object.assign({}, cur, { i, at: now() + LEAD }); delete t.due; delete t.hold; return t; };
const nextStat = (code, st, only) => { const i = st.turn.i || 0; return turnTx(code, cur => cur.phase === 'stats' && (cur.i || 0) === i ? (i + 1 < (st.turn.S || []).length ? stepTo(cur, i + 1) : finale(st)) : undefined, only); };
const toTitles = (code, st) => turnTx(code, cur => cur.phase === 'stats' ? finale(st) : undefined);
// ----- جولة التقدير -----
const newTrait = (st, q, wait) => { const t = { phase: 'sq', q, at: now() + LEAD + (wait || 0) }, s = +((st.settings || {}).timer || 0); if (s) t.end = t.at + s * 1000; return t; };
async function startSelf(code, st) {
  const ids = Object.keys(st.players).sort((a, b) => (st.players[a].joined || 0) - (st.players[b].joined || 0)), b = 'rooms/' + code + '/', up = {}; if (ids.length < 2) return;
  up[b + 'roster'] = ids; up[b + 'self'] = null; up[b + 'tr'] = { at: now(), l: fresh(TRAITS.map((x, i) => ({ i: idOf('t', x[1]), n: i })), PER_SELF, seenAll(st)).map(x => x.n) }; TRAITS.forEach((x, i) => { up[b + 'done/s' + i] = null; }); if (st.turn.phase === 'final') up[b + 'cards'] = st.turn.L;
  await update(ref(db), up); await turnTx(code, cur => (cur.phase === 'final' || cur.phase === 'sr') && cur.i >= (cur.L || []).length ? newTrait(st, 0, 3600) : undefined);
}
async function nextTrait(code, st, finish) {
  const q = st.turn.q, key = code + 's' + q; if (busy[key]) return; busy[key] = 1;
  try {
    const ans = (await get(R('answers/' + code + '/s' + q))).val(), ids = alive(st), rows = [];
    if (ans) {
      ids.forEach(t => { let s = 0, n = 0; ids.forEach(by => { const a = by !== t && ans[by]; if (a && typeof a[t] === 'number') { s += unpack(a[t]); n++; } }); if (n && ans[t] && typeof ans[t].me === 'number') rows.push({ p: t, me: unpack(ans[t].me), ot: r1(s / n) }); });
      await set(R('rooms/' + code + '/self/' + q), rows.length ? rows : null);
    }
    const last = finish || q + 1 >= traitCount(st), all = Object.assign({}, st.self, rows.length ? { [q]: rows } : {}), L = ids.filter(p => Object.keys(all).some(k => all[k].some(x => x.p === p)));
    const tx = await turnTx(code, cur => cur.phase === 'sq' && cur.q === q && !cur.paused ? (last ? { phase: 'sr', i: 0, at: now() + LEAD, L } : newTrait(st, q + 1)) : undefined);
    if (tx.committed) await remove(R('answers/' + code + '/s' + q));
  } finally { setTimeout(() => { delete busy[key]; }, 1500); }
}
const nextMirror = (code, st, all, only) => { const i = st.turn.i; return turnTx(code, cur => cur.phase === 'sr' && cur.i === i && i < (cur.L || []).length ? stepTo(cur, all ? cur.L.length : i + 1) : undefined, only); };
// لكل شخص: أكثر صفة رأى نفسه فيها أعلى من رأي الآخرين، وأكثر صفة رآها أقل. النسبة من المقياس كله (0–10)
function mirror(st, p) {
  const A = []; Object.keys(st.self || {}).forEach(q => st.self[q].forEach(x => { if (x.p === p) A.push({ q: +q, me: x.me, ot: x.ot, d: Math.round((x.me - x.ot) * 10) }); }));
  const up = A.filter(x => x.d >= 5).sort((a, b) => b.d - a.d)[0], down = A.filter(x => x.d <= -5).sort((a, b) => a.d - b.d)[0];
  return { A, rows: [up, down].filter(Boolean), best: A.filter(x => x.ot >= 5).sort((a, b) => b.ot - a.ot)[0], gap: A.length ? A.reduce((s, x) => s + Math.abs(x.d), 0) / A.length : 1e9 };
}
const she = (st, p) => P(st, p).g === 'f';
const saying = (st, p, x) => (she(st, p) ? 'ترين نفسكِ ' : 'ترى نفسكَ ') + (x.d > 0 ? 'أكثر ' : 'أقل ') + trait(st, x.q)[2] + ' بنسبة <b class="num">' + Math.abs(x.d) + '%</b> مما ' + (she(st, p) ? 'يراكِ' : 'يراكَ') + ' الآخرون';
const same = (st, p) => (she(st, p) ? 'ترين نفسكِ تماماً كما يراكِ الآخرون' : 'ترى نفسكَ تماماً كما يراكَ الآخرون');
const nextTitle = (code, st, only) => { const i = st.turn.i; return turnTx(code, cur => cur.phase === 'final' && cur.i === i && i < (cur.L || []).length ? stepTo(cur, i + 1) : undefined, only); };
const allTitles = code => turnTx(code, cur => cur.phase === 'final' && cur.i < (cur.L || []).length ? stepTo(cur, cur.L.length) : undefined);
const comeBack = b => { const t = Object.assign({}, b, { at: asking(b) ? now() + LEAD : now() - 1e7 }); delete t.rem; if (b.rem) t.end = t.at + b.rem; if (flows(b) && !b.hold) t.due = now() + AUTO; return t; };
function replay(code, st, q) {
  const res = (st.results && st.results[q]) || []; q = +q;
  return turnTx(code, cur => {
    if (cur.paused || cur.phase === 'lobby') return undefined;
    let back = cur.back;
    if (!back) { back = Object.assign({}, cur); delete back.at; delete back.end; delete back.due; if (cur.end) back.rem = Math.max(5000, cur.end - now()); }
    return { phase: 'reveal', q, at: now() + LEAD, res, back };
  });
}
const pause = code => turnTx(code, cur => cur.paused || (cur.phase !== 'question' && cur.phase !== 'reveal' && cur.phase !== 'sq') ? undefined : Object.assign({}, cur, { paused: now() }));
const resume = code => turnTx(code, cur => {
  if (!cur.paused) return undefined;
  const d = now() - cur.paused, t = Object.assign({}, cur, { at: cur.at + d }); if (cur.end) t.end = cur.end + d; if (cur.due) t.due = cur.due + d; delete t.paused; return t;
});
// ---------- الانتقال التلقائي ----------
// لا يظهر له عدّاد في أي مكان. يبدأ بعد اكتمال ظهور الشاشة، ويوقفه المضيف من هاتفه ثم يكمل ما بقي منه.
// turn.hold: ما بقي من الوقت حين أوقفه المضيف ، turn.due: موعد الانتقال بعد المتابعة
const flows = T => T.phase === 'reveal' || T.phase === 'stats' || ((T.phase === 'final' || T.phase === 'sr') && T.i < (T.L || []).length);
const shownAt = (st, T) => T.at + (T.phase === 'reveal' ? revealTimes(st, T).hint : T.phase === 'stats' ? 2700 : T.phase === 'final' ? galaTimes(T).ready : mirrorTimes(st, T).ready);
const dueAt = (st, T) => T.due || shownAt(st, T) + AUTO;
const readyAt = (st, T) => (T.phase === 'reveal' ? revealReady(st, T) : T.phase === 'stats' ? T.at + 3600 : shownAt(st, T));   // متى يُفتح زر «التالي»
const nextStep = (code, st, only) => { const p = st.turn.phase; return p === 'reveal' ? goNext(code, st, only) : p === 'stats' ? nextStat(code, st, only) : p === 'final' ? nextTitle(code, st, only) : nextMirror(code, st, false, only); };
function autoNext(code, st) {
  const T = st.turn, key = code + 'auto' + T.at; if (busy[key]) return; busy[key] = 1; setTimeout(() => { delete busy[key]; }, 1500);
  // لا ننتقل إن كان المضيف قد ضغط شيئاً في اللحظة نفسها
  nextStep(code, st, cur => cur.at === T.at && !cur.hold && !cur.paused && (cur.due || 0) === (T.due || 0)).catch(console.error);
}
const holdAuto = (code, st, on) => { const at = st.turn.at; return turnTx(code, cur => {
  if (cur.at !== at || cur.paused || !flows(cur) || !!cur.hold === on) return undefined; const t = Object.assign({}, cur);
  if (on) { t.hold = Math.round(Math.max(300, Math.min(AUTO, dueAt(st, cur) - now()))); delete t.due; } else { t.due = Math.max(now(), shownAt(st, cur)) + cur.hold; delete t.hold; } return t;
}); };
async function toLobby(code) {
  const b = 'rooms/' + code + '/', up = {};
  up[b + 'turn'] = { phase: 'lobby', at: now() }; up[b + 'settings/set'] = null; ['roster', 'qs', 'results', 'done', 'starting', 'given', 'self', 'cards', 'tr'].forEach(k => { up[b + k] = null; });
  up['answers/' + code] = null; up['live/' + code] = null; await update(ref(db), up);
}
// ----- روبوتات للتجربة: تقيّم وحدها، وتديرها شاشة العرض -----
const BOTS = [['روبوت فهيم', 'm', '🤖'], ['روبوتة حنونة', 'f', '👾'], ['روبوت كسلان', 'm', '🦾'], ['روبوتة نكدية', 'f', '🛸'], ['روبوت فيلسوف', 'm', '👽'], ['روبوتة مشاغبة', 'f', '🎃']];
const isBot = (st, p) => !!P(st, p).bot;
function addBot(code, st) {
  const ps = st.players || {}, names = Object.keys(ps).map(k => ps[k].name), b = BOTS.filter(x => names.indexOf(x[0]) < 0)[0]; if (!b) { toast('الحد الأقصى ستة روبوتات'); return Promise.resolve(); }
  const used = Object.keys(ps).map(k => ps[k].color); let color = COLORS.findIndex((x, i) => used.indexOf(i) < 0); if (color < 0) color = 0;
  return set(R('rooms/' + code + '/players/pbot' + Math.random().toString(36).slice(2, 9)), { name: b[0], g: b[1], emoji: b[2], color, bot: 1, joined: serverTimestamp() });
}
// رقم شبه عشوائي ثابت للنص نفسه: فتعطي كل الشاشات النتيجة ذاتها
function hash01(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
const botSent = {};
function botTick(code, st) {
  const T = st && st.turn; if (!T || !asking(T) || T.paused || now() < T.at) return;
  const K = askKey(T), all = alive(st), done = (st.done && st.done[K]) || {}, seed = code + (st.starting || '') + K;
  all.filter(p => isBot(st, p) && !done[p]).forEach(b => {
    const id = K + b + T.at; if (botSent[id] || now() < T.at + 1500 + hash01(seed + b) * 4000) return; botSent[id] = 1;
    // للجميع رأي متقارب في الشخص الواحد، ولكل روبوت مزاجه فوق ذلك
    const v = (t, swing) => pack(r1(Math.max(0, Math.min(10, hash01(seed + t) * 10 + (hash01(seed + t + b) - .5) * swing)))), out = {}; all.forEach(t => { if (t !== b) out[t] = v(t, 4); }); if (T.phase === 'sq') out.me = v(b, 9);
    const up = {}; up['answers/' + code + '/' + K + '/' + b] = out; up['rooms/' + code + '/done/' + K + '/' + b] = true; update(ref(db), up).catch(e => { console.error(e); delete botSent[id]; });
  });
}
async function wipeRoom(code) { const up = {}; ['rooms/', 'answers/', 'live/'].forEach(k => { up[k + code] = null; }); await update(ref(db), up); }
async function kick(code, st, id) {
  const up = {}; up['rooms/' + code + '/players/' + id] = null;
  if (st.roster) up['rooms/' + code + '/roster'] = st.roster.filter(p => p && p !== id);
  await update(ref(db), up);
}
// كشف تلقائي: حين ينتهي الجميع أو ينتهي الوقت، وانتقال تلقائي بعد كل شاشة
function watchdog(code, getSt, amI) {
  let fullAt = 0;
  setInterval(() => {
    const st = getSt(); if (!st || !st.turn || !amI(st)) return;
    const T = st.turn, n = alive(st).length;
    if (flows(T) && !T.hold && !T.paused && now() > dueAt(st, T)) autoNext(code, st);
    if (!asking(T) || T.paused || now() < T.at || !n) { fullAt = 0; return; }
    const go = T.phase === 'sq' ? nextTrait : reveal;
    if (doneCount(st) >= n) { if (!fullAt) fullAt = Date.now(); if (Date.now() - fullAt > 900) go(code, st).catch(console.error); } else fullAt = 0;
    if (T.end && now() > T.end + 1800) go(code, st).catch(console.error);
  }, 300);
}

// =====================================================================
//  الصوت
// =====================================================================
const SFX = ['join', 'pop', 'whoosh', 'drum', 'fart', 'cheer', 'violin', 'tick', 'timeup', 'card', 'start', 'heart', 'impact'];
// لكل موسيقى: قوتها، ولحظة العودة إلى أولها بالثواني (قبل الصمت الذي في آخر الملف)
const TRACKS = { lobby: [.8, 181], think: [.62, 113.4], final: [.8, 204.4], esteem: [.72, 124.4], mirror: [.8, 121] };   // esteem: تقييم جولة التقدير ، mirror: نتائجها
const SMALL = /TV|Tizen|Web0S|webOS|BRAVIA|AFT|CrKey/i.test(navigator.userAgent) || navigator.deviceMemory <= 2;   // تلفاز أو جهاز ضعيف: موسيقى أخف على ذاكرته
const NEXT_TRACK = { lobby: 'think', think: 'final', final: 'esteem', esteem: 'mirror', mirror: 'esteem' };              // ما يُجهَّز مسبقاً حتى تبدأ كل موسيقى فوراً
const LOUD = .86;      // هامش صغير حتى لا يتشوّه الصوت حين يجتمع التصفيق مع الموسيقى
const FART_AT = 6200, DRUM_AT = 2165;       // لحظة الظرطة، ولحظة ضربة الطبل الأخيرة داخل الملفين (بالمللي ثانية)
// كل الأصوات، والموسيقى معها، تُحمَّل كاملة في الذاكرة ثم تُشغَّل من محرك واحد (Web Audio) بلا مشغّل وسائط (<audio>):
// فمشغّل الوسائط قد يوقفه الجهاز في أي لحظة ولا يعود. وفوق ذلك يراقب watch المحرك كل ثانية ويعيده إن توقف لأي سبب
const Snd = {
  ctx: null, out: null, sfx: null, raw: {}, pcm: {}, busy: {}, live: [], pos: {}, cur: null, last: null, voice: null, muted: false, sick: 0,
  unlock(muted) {
    this.muted = !!muted; if (this.ctx) { this.mute(this.muted); return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!this.graph()) return;
    SFX.reduce((p, n) => p.then(() => this.load(n).catch(() => console.warn('sound missing: ' + n))), Promise.resolve()).then(() => { if (!this.muted) this.ahead(); });
    setInterval(() => this.watch(), 1000);
    const back = () => { if (this.ctx.state !== 'running') this.sick > 8 ? this.rebuild() : this.ctx.resume().catch(() => {}); };
    ['pointerdown', 'keydown', 'focus'].forEach(k => addEventListener(k, back)); document.addEventListener('visibilitychange', back);
  },
  // المؤثرات وحدها تمر على محدِّد الصوت، والموسيقى في مسار مستقل فلا يخفضها أي مؤثر قوي
  graph() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    const c = this.ctx = new AC(), lim = this.sfx = c.createDynamicsCompressor(), trim = c.createGain(); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : LOUD; this.out.connect(c.destination);
    lim.threshold.value = -6; lim.ratio.value = 12; lim.knee.value = 3; lim.attack.value = .003; trim.gain.value = .8; lim.connect(trim); trim.connect(this.out);
    if (c.state === 'suspended') c.resume().catch(() => {}); return true;
  },
  // تحميل ملف مع إعادة المحاولة إن انقطع الإنترنت لحظة
  fetch(n) {
    const go = k => fetch('./snd-' + n + '.mp3').then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer(); }).catch(e => { if (k > 5) throw e; return new Promise(ok => setTimeout(ok, 600 * Math.pow(2, k))).then(() => go(k + 1)); });
    if (!this.raw[n]) { this.raw[n] = go(0); this.raw[n].catch(() => { delete this.raw[n]; }); } return this.raw[n];
  },
  load(n) {
    if (this.pcm[n]) return Promise.resolve(this.pcm[n]); if (this.busy[n]) return this.busy[n];
    const dec = (c, b) => new Promise((ok, no) => { const p = c.decodeAudioData(b.slice(0), ok, no); if (p && p.catch) p.catch(no); });
    const at = (rate, b) => { const O = window.OfflineAudioContext || window.webkitOfflineAudioContext; return dec(new O(1, 1, rate), b); };
    const p = this.busy[n] = this.fetch(n).then(b => (SMALL && TRACKS[n] ? at(32000, b) : dec(this.ctx, b)).catch(() => at(24000, b))).then(b => { this.pcm[n] = b; delete this.busy[n]; return b; }, e => { delete this.busy[n]; throw e; }); return p;
  },
  mute(m) { this.muted = m; if (!this.ctx) return; this.out.gain.setTargetAtTime(m ? 0 : LOUD, this.ctx.currentTime, .05); if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); if (!m) { this.start(); this.ahead(); } },
  play(n, vol, from) {
    const b = this.pcm[n]; if (!this.ctx || !b) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), x = { s, g, end: this.ctx.currentTime + b.duration - (from || 0) }; s.buffer = b; g.gain.value = vol === undefined ? 1 : vol;
    s.connect(g); g.connect(this.sfx); s.start(0, from || 0); this.live.push(x); s.onended = () => { this.live = this.live.filter(y => y !== x); };
  },
  // عند تغيّر المشهد: المؤثر الطويل (تصفيق، ظرطة…) يخفت سريعاً فلا يُسمع فوق مشهد لا يخصه
  hush(left) {
    const t = this.ctx ? this.ctx.currentTime : 0; this.live = this.live.filter(x => { if (x.end - t < (left || 0)) return true; try { x.g.gain.setTargetAtTime(0, t, .07); x.s.stop(t + .4); } catch (e) {} return false; });
  },
  where() { const v = this.voice; return v ? (v.off + Math.max(0, this.ctx.currentTime - v.t)) % v.len : 0; },
  stop() {
    const v = this.voice; if (!v) return; this.pos[v.n] = this.where(); this.voice = null; v.s.onended = null; const t = this.ctx.currentTime;
    try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, .18); v.s.stop(t + 1.2); } catch (e) {}
  },
  // تبدأ من أولها كل مرة، إلا موسيقى التقييم فتكمل بين الأسئلة وبعد الاستراحة
  music(n, fresh) {
    if (this.cur === n) return; this.stop(); this.cur = n; if (n) this.last = n;
    if (n && ((n !== 'think' && n !== 'esteem') || fresh)) this.pos[n] = 0; this.start();
  },
  start() {
    const n = this.cur; if (!n || !this.ctx || this.muted || (this.voice && this.voice.n === n)) return;
    const b = this.pcm[n]; if (!b) { this.load(n).then(() => { if (this.cur === n) this.start(); }, e => console.warn('music: ' + n, e)); return; }
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), len = Math.min(TRACKS[n][1], b.duration), t = c.currentTime + .12, v = this.voice = { n, s, g, t, len, off: (this.pos[n] || 0) % len };
    s.buffer = b; s.loop = true; s.loopStart = 0; s.loopEnd = len; g.gain.value = 0; g.gain.setValueAtTime(0, c.currentTime); g.gain.setTargetAtTime(TRACKS[n][0], t, .3); s.connect(g); g.connect(this.out);
    s.onended = () => { if (this.voice === v) { this.pos[n] = 0; this.voice = null; this.start(); } }; s.start(t, v.off); clearTimeout(this.plan); this.plan = setTimeout(() => this.ahead(), 2500);
  },
  // يُبقي الموسيقى الحالية والتالية فقط في الذاكرة، ويجهّز التالية قبل موعدها
  ahead() {
    const now1 = this.cur || this.last || 'lobby', keep = [now1, this.last, NEXT_TRACK[now1]]; Object.keys(TRACKS).forEach(n => { if (keep.indexOf(n) < 0) delete this.pcm[n]; });
    this.load(now1).then(() => this.load(NEXT_TRACK[now1])).catch(() => {});
  },
  watch() {
    const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, ok = c.state === 'running' && t !== this.seen; this.seen = t;
    if (ok) { if (this.sick > 6) toast(''); this.sick = 0; if (this.cur && !(this.voice && this.voice.n === this.cur) && !this.busy[this.cur]) this.start(); return; }
    this.sick++; if (c.state !== 'closed' && c.state !== 'running') c.resume().catch(() => {});
    if (c.state === 'closed' || this.sick === 4 || this.sick % 15 === 0) this.rebuild(); if (this.sick === 7) toast('🔇 أوقف الجهاز الصوت. اضغط أي زر على هذه الشاشة ليعود', true);
  },
  // محرك جديد مكان المتوقف، والموسيقى تكمل من موضعها
  rebuild() {
    const old = this.ctx; if (this.voice) { this.pos[this.voice.n] = this.where(); this.voice.s.onended = null; this.voice = null; } this.live = [];
    try { if (old.state !== 'closed') old.close().catch(() => {}); } catch (e) {} if (this.graph()) this.start();
  }
};

// =====================================================================
//  المؤثرات البصرية
// =====================================================================
const cv = $('fx'), cx = cv.getContext('2d'); let bits = [], drawing = false;
const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function confetti(n) {
  const W = cv.width = innerWidth, H = cv.height = innerHeight, C = ['#e0344b', '#f5b61a', '#27973c', '#ffffff', '#d6409f', '#12c2c2'], k = W / 1920;
  for (let i = 0; i < n; i++) {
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
    e.style.cssText = 'left:50%;top:50%;font-size:' + (size * (.7 + Math.random() * .7)) + 'rem'; $fly.appendChild(e);
    const x = (i % 4 < 2 ? 1 : -1) * (25 + Math.random() * (spread - 18)), y = (Math.random() - .5) * 38;   // على الجانبين فقط، فلا تغطي الاسم والدرجة
    e.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 }, { opacity: 1, offset: .12 }, { transform: 'translate(calc(-50% + ' + x * .85 + 'rem),calc(-50% + ' + y * .85 + 'rem)) scale(1.15) rotate(' + (Math.random() - .5) * 90 + 'deg)', opacity: 1, offset: .6 },
      { transform: 'translate(calc(-50% + ' + x + 'rem),calc(-50% + ' + (y - 4) + 'rem)) scale(1.5)', opacity: 0 }],
      { duration: 1900 + Math.random() * 1500, delay: Math.random() * 350, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'both' }).onfinish = () => e.remove();
  }
}
// تفاعلات الهواتف: إيموجي متحركة (Noto Emoji Animation من Google، رخصة CC BY 4.0)
const REACT = { '😂': 'laugh', '💀': 'skull', '🔥': 'fire', '👏': 'clap' };
const preload = () => Object.keys(REACT).forEach(k => { const i = new Image(); i.src = './emo-' + REACT[k] + '.webp'; });
let flying = 0, lane = 0;
const LANES = ['left:2.4%', 'right:2.4%', 'left:4.6%', 'right:4.6%'];   // على الجانبين حتى لا تغطي الاسم والدرجة
function floatReaction(e, name) {
  if (flying > 22) return; flying++;
  const d = document.createElement('div'), im = new Image(), s = document.createElement('small'); im.alt = e; im.className = 'emo'; im.src = './emo-' + REACT[e] + '.webp'; im.onerror = () => { im.replaceWith(document.createTextNode(e)); };
  s.textContent = String(name || '').slice(0, 20); d.appendChild(im); d.appendChild(s);
  d.style.cssText = 'bottom:0;' + LANES[lane++ % LANES.length] + ';font-size:8rem'; $fly.appendChild(d);
  const w = (Math.random() < .5 ? -1 : 1) * (.6 + Math.random() * 1.2), X = (x, y, k, r) => 'translate(' + x + 'rem,' + y + 'rem) scale(' + k + ') rotate(' + r + 'deg)';
  const end = () => { d.remove(); flying--; };
  const an = d.animate([{ transform: X(0, 14, .3, 0), opacity: 0 }, { transform: X(0, -5, 1.18, -7), opacity: 1, offset: .1 }, { transform: X(0, -3, 1, 0), offset: .17 }, { transform: X(w, -13, 1, 7), offset: .4 }, { transform: X(-w, -23, 1, -7), offset: .63 }, { transform: X(w * .7, -32, 1, 5), opacity: 1, offset: .84 }, { transform: X(0, -40, .7, 0), opacity: 0 }],
    { duration: 5200, easing: 'linear', fill: 'both' }); an.onfinish = an.oncancel = end;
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
  if (document.fonts && document.fonts.load) ['600 100px Outfit', '900 100px Rubik'].forEach(f => document.fonts.load(f).catch(() => {}));   // جاهزة قبل أول قياس
  tv.code = code; document.title = 'شاشة العرض'; tvUnits(); addEventListener('resize', tvUnits); keepAwake(); preload();
  $app.innerHTML = '<div class="tv" id="tv"></div><div class="tv-ctl show" id="ctl"></div>';
  history.replaceState(null, '', location.pathname + '?tv=' + code);
  let hide; const wake = () => { if (!$('ctl')) return; $('ctl').classList.add('show'); document.body.style.cursor = ''; clearTimeout(hide); hide = setTimeout(() => { if ($('ctl')) $('ctl').classList.remove('show'); document.body.style.cursor = 'none'; }, 3500); };
  addEventListener('mousemove', wake); addEventListener('keydown', wake); wake();
  addEventListener('keydown', e => {
    const T = tv.st && tv.st.turn; if (!T || e.repeat || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space' || e.key === 'Enter' || e.key === 'ArrowLeft') { if (document.activeElement && document.activeElement.tagName === 'BUTTON' && e.key !== 'ArrowLeft') return; e.preventDefault(); tvMain(); }
    if (e.code === 'KeyM') tvMute(); if (e.code === 'KeyF') tvFull(); if (e.code === 'KeyP') run(T.paused ? resume(code) : pause(code));
  });
  onValue(R('rooms/' + code), s => { tv.st = clean(s.val()); renderTV(); }, dbErr);
  onChildAdded(query(R('live/' + code), limitToLast(8)), s => { const v = s.val(); if (v && v.t > now() - 3500 && REACT[v.e]) floatReaction(v.e, v.n); }, () => {});
  watchdog(code, () => tv.st, () => true);
  setInterval(tvClock, 200); setInterval(() => botTick(code, tv.st), 400);
}
function dbErr(e) {
  console.error(e);
  $app.innerHTML = '<div class="warn"><b>قاعدة البيانات رفضت الاتصال.</b><br>غالباً لم تُنشر القواعد بعد: افتح Firebase ← Realtime Database ← Rules، والصق محتوى الملف <code>database.rules.json</code> ثم اضغط Publish.</div>';
}
function tvMute() { Snd.unlock(!Snd.muted); Snd.mute(Snd.muted); tvCtl(); }
function tvFull() { const d = document, e = d.documentElement; if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else { const f = e.requestFullscreen || e.webkitRequestFullscreen; if (f) f.call(e); } }
function tvMain() {
  const st = tv.st, T = st.turn;
  if (T.paused) run(resume(tv.code)); else if (T.phase === 'lobby') run(startGame(tv.code)); else if (flows(T) && now() > readyAt(st, T)) run(nextStep(tv.code, st));
}
function tvCtl() {
  const c = $('ctl'), T = tv.st && tv.st.turn; if (!c || !T) return;
  const end = (T.phase === 'final' || T.phase === 'sr') && T.i >= (T.L || []).length;
  const main = T.paused ? 'متابعة' : end ? 'لعبة جديدة' : { lobby: 'ابدأ اللعبة', reveal: 'التالي', question: 'كشف الآن', final: 'اللقب التالي', stats: 'التالي', sq: 'الصفة التالية', sr: 'التالي' }[T.phase] || '';
  c.innerHTML = '<button id="cM">' + (Snd.muted ? '🔇 تشغيل الصوت' : '🔊 كتم') + '</button><button id="cF">ملء الشاشة</button>' + (T.phase === 'lobby' ? '<button id="cB">🤖 إضافة روبوت</button><button id="cP">🎮 العب من هذا الجهاز</button>' : '') + (main ? '<button id="cN" style="background:var(--green)">' + main + '</button>' : '');
  c.classList.toggle('stay', T.phase === 'lobby');
  if ($('cB')) { $('cB').onclick = () => run(addBot(tv.code, tv.st)); $('cP').onclick = () => { if (!window.open(location.pathname + '?room=' + tv.code, 'player', 'width=430,height=860')) toast('المتصفح منع فتح النافذة، اسمح بالنوافذ المنبثقة ثم أعد الضغط'); }; }
  $('cM').onclick = tvMute; $('cF').onclick = tvFull;
  if (!main) return; const ask = !T.paused && (asking(T) || end); let sure = false;
  const btn = $('cN'); btn.onclick = () => {
    if (!ask) return tvMain();
    if (!sure) { sure = true; btn.textContent = 'اضغط مرة أخرى للتأكيد'; setTimeout(() => { sure = false; btn.textContent = main; }, 3500); return; }
    run(T.phase === 'question' ? reveal(tv.code, tv.st) : T.phase === 'sq' ? nextTrait(tv.code, tv.st) : toLobby(tv.code));
  };
}
function renderTV() {
  const st = tv.st, el = $('tv'); if (!el) return;
  if (!st || !st.turn) { tv.timers.forEach(clearTimeout); tv.key = 'gone'; Snd.hush(); Snd.music(null); el.innerHTML = FULL + '<div class="stage"><div class="big"><div class="t">انتهت هذه الغرفة</div><div class="s">افتح الرابط من جديد لإنشاء غرفة أخرى</div></div></div>'; $('ctl').innerHTML = ''; return; }
  const T = st.turn, key = [T.phase, T.q, T.i, T.at, T.paused ? 1 : 0].join('|');
  if (key !== tv.key) {
    tv.key = key; tv.timers.forEach(clearTimeout); tv.timers = []; Snd.hush(1); tv.n = -1; tv.sec = null; Array.from($fly.children).forEach(e => { if (!e.querySelector || !e.querySelector('small')) e.remove(); }); bits = [];
    el.className = 'tv';
    if (T.paused) tvPause(el); else ({ lobby: tvLobby, question: tvQuestion, reveal: tvReveal, final: tvFinal, stats: tvStats, sq: tvTrait, sr: tvMirror })[T.phase](el, st, T);
    tvCtl();
  }
  if (T.phase === 'lobby') shareSeen(tv.code, st); else markSeen(tv.code, st, true);
  if (!T.paused && T.phase === 'lobby') tvCrowd(st);
  if (!T.paused && asking(T)) tvCount(st);
}
function tvPause(el) {
  Snd.hush(); Snd.music('lobby');
  el.innerHTML = FULL + '<div class="stage"><div class="big"><div class="e">☕</div><div class="t">استراحة قصيرة</div><div class="s">نكمل حين يضغط المضيف «متابعة»</div></div></div>';
}
// ----- الانتظار -----
function tvLobby(el) {
  Snd.music('lobby'); tv.seen = null;
  const base = location.origin + location.pathname.replace(/index\.html$/, ''), url = base + '?room=' + tv.code, shown = base.replace(/^https?:\/\//, '').replace(/\/$/, '');
  el.innerHTML = FULL + '<div class="band"><div class="band-in"><div id="qr"></div><div class="how"><div class="s">امسح الرمز بكاميرا هاتفك، أو افتح</div><div class="u">' + esc(shown) + '</div><div class="s" style="margin-top:.8rem">واكتب رمز الغرفة</div><div class="pin">' + pretty(tv.code) + '</div></div><div class="title" dir="ltr">Family Feud: Cards!</div></div></div>' +
    '<div class="stage"><div class="lob"><div class="cnt" id="cnt"></div><div class="crowd" id="crowd"></div></div></div>';
  try { new QRCode($('qr'), { text: url, width: 480, height: 480, colorDark: '#26203a', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M }); } catch (e) { $('qr').style.display = 'none'; }
}
function tvCrowd(st) {
  const box = $('crowd'); if (!box) return;
  const ps = st.players || {}, ids = Object.keys(ps).sort((a, b) => (ps[a].joined || 0) - (ps[b].joined || 0)), n = ids.length;
  // أكبر مقاس للصور يتسع له المكان بين العدّاد وأزرار التحكم مهما كان العدد
  const wide = n > 10 ? 1.55 : 1.35; let f = 11; while (f > 2.5 && Math.ceil(n / Math.floor(91.8 / (f * wide + 1.6))) * (f * 1.34 + 1.85) > 19.4) f -= .1; box.style.setProperty('--f', f.toFixed(2) + 'rem'); box.style.setProperty('--w', (f * wide).toFixed(2) + 'rem');
  $('cnt').textContent = n === 0 ? 'بانتظار أول المنضمين…' : (n === 1 ? 'انضم شخص واحد' : n === 2 ? 'انضم شخصان' : n <= 10 ? 'انضم ' + n + ' أشخاص' : 'انضم ' + n + ' شخصاً') + '، والمضيف يبدأ اللعبة من هاتفه';
  Array.from(box.children).forEach(c => { if (!ps[c.dataset.id]) c.remove(); });
  ids.forEach(id => {
    let c = box.querySelector('[data-id="' + id + '"]'); const p = ps[id], sig = p.name + p.emoji + p.color + (p.photo || '').length + (p.photo || '').slice(-40) + (st.hostPid === id);
    if (!c) { c = document.createElement('div'); c.className = 'chip'; c.dataset.id = id; box.appendChild(c); if (tv.seen) Snd.play('join'); }
    if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = faceHtml(p) + '<div class="nm">' + esc(p.name) + (st.hostPid === id ? ' 👑' : '') + '</div>'; }
  });
  tv.seen = 1;
}
// ----- السؤال -----
const pinHtml = () => '<div class="tv-pin">رمز الغرفة <span class="num">' + pretty(tv.code) + '</span></div>';
function tvQuestion(el, st, T) {
  const q = qAt(st, T.q), N = total(st);
  el.innerHTML = FULL + '<div class="qbar" id="qbar" style="transform:scaleX(' + T.q / N + ')"></div>' + pinHtml() + '<div class="stage" id="stg" style="visibility:hidden"><div class="qno">السؤال ' + (T.q + 1) + ' من ' + N + (q.c ? '<span class="ours">من أسئلة عائلتنا</span>' : '') + '</div><div class="qcard" style="font-size:' + fit(q.t, 5.6) + '">' + esc(q.t) + '</div>' +
    '<div class="qfoot">' + (T.end ? '<div class="clock" id="clk"></div>' : '') + '<div class="count"><b id="cn">0</b>من <span id="ct"></span> أنهَوا التقييم</div></div></div>';
  if (T.q === 0 && now() < T.at + 300) Snd.play('start');
  atT(T.at, late => { const s = $('stg'); if (!s) return; s.style.visibility = ''; if (!late) s.querySelector('.qcard').classList.add('go'); if (!late) Snd.play('whoosh'); $('qbar').style.transform = 'scaleX(' + (T.q + 1) / N + ')'; Snd.music('think', T.q === 0); });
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
// حركة المركز الأول: صورته في الوسط والدرجة خلفها تماماً وبقطرها نفسه. يصغران معاً بالمقدار نفسه، ثم يفترقان
// بالمسافة نفسها وبالتوقيت نفسه: الصورة واسمها يميناً، والدرجة يساراً، ومركزاهما على خط أفقي واحد دائماً
const SPLIT = { scale: .86, name: .62, dx: 21, move: { duration: 1150, delay: 170, easing: 'cubic-bezier(.68,0,.14,1)', fill: 'both' }, size: { duration: 760, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' } };
const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
// لحظة ظهور الدرجة تُكتب من عشرة على سطر واحد وبحجم واحد (7.4/10)، بأكبر مقاس تتسع له الدائرة.
// وحين تستقر في شريط اللاعب تتلاشى «/10» ويكبر الرقم وحده إلى حجمه المعتاد (في style.css: ‎.medal.of)
function medalOf10(s, kind) {
  ruler.font = '600 100px Outfit, sans-serif'; const w = t => ruler.measureText(t).width / 100, a = w(fmt(s)), b = w('/10'), gap = .055, f = Math.min(.315, .818 / Math.sqrt(Math.pow(a + gap + b, 2) + .5));
  return '<div class="medal of" style="--c:' + scoreColor(s, kind) + ';--f:' + f.toFixed(4) + ';--nx:' + (-(gap + b) / 2 * f).toFixed(4) + ';--ox:' + ((a + gap) / 2 * f).toFixed(4) + '"><span class="v">' + fmt(s) + '</span><span class="o">/10</span></div>';
}
function layoutWinner(win) {
  // الاسم بأكبر حجم يتسع له مكانه بعد الانزياح، ثم يوسَّط الكل عمودياً تحت السؤال
  const nm = win.querySelector('.nm'), sp = nm.firstChild, u = remPx(), many = win.classList.contains('many'); let f = many ? 5 : 11; nm.style.fontSize = f + 'rem';
  const w = sp.offsetWidth / u; if (!many && w > 92) { f *= 92 / w; nm.style.fontSize = f + 'rem'; }
  win.style.setProperty('--top', 30.6 - win.querySelector('.ws').offsetHeight / u / 2 + 'rem');
  // حجم الاسم في بطاقة الترتيب: العرض المتاح بين الصورة والدرجة
  const n = win.querySelectorAll('.face').length, em = sp.offsetWidth / u / f, room = 72 - 3.6 - 4.4 - 11.8 * 2 - 8.6 * (n - 1); win.style.setProperty('--ns', many ? '2.7rem' : Math.min(6.4, room / em) + 'rem');
}
function splitWinner(win, late) {
  const q = s => win.querySelector(s), u = remPx(), F = q('.faces'), last = F.lastElementChild, x0 = tieOffset(F, last) / u, ns = win.classList.contains('many') ? .8 : SPLIT.name, dy = q('.nm').offsetHeight / u * (1 - SPLIT.scale * ns) / 2, X = (x, y) => 'translate(' + x + 'rem,' + y + 'rem)', S = [{ transform: 'scale(1)' }, { transform: 'scale(' + SPLIT.scale + ')' }];
  win.classList.add('split');
  const an = [q('.wx').animate([{ transform: X(0, 0) }, { transform: X(SPLIT.dx, dy) }], SPLIT.move), q('.bx').animate([{ transform: X(x0, 0) }, { transform: X(-SPLIT.dx, dy) }], SPLIT.move), q('.ws').animate(S, SPLIT.size), q('.bs').animate(S, SPLIT.size), q('.nm').animate([{ transform: 'scale(1)' }, { transform: 'scale(' + ns + ')' }], SPLIT.size)];
  if (late) an.forEach(a => a.finish()); return an;
}
// عند التعادل تخرج الدرجة من خلف الصورة الأقرب إلى اليسار
const tieOffset = (F, last) => { const a = F.getBoundingClientRect(), b = last.getBoundingClientRect(); return F.children.length < 2 ? 0 : (b.left + b.width / 2) - (a.left + a.width / 2); };
// شدة المؤثرات: لا شيء تقريباً عند 5، وتبلغ أقصاها كلما اقتربت الدرجة من 10 أو من 0
const power = s => Math.min(1, Math.abs(s - 5) / 5);
// هالة حول الدرجة بلونها: توهّج وأشعة وشرر. كل عنصر يزداد عدداً وحجماً وسرعة مع الشدة
function aura(cv, color, p, radius) {
  if (!cv) return () => {};
  const u = remPx(), side = 92 * u, k = Math.min(1, 1300 / side), g = cv.getContext('2d'), N = cv.width = cv.height = Math.round(side * k), R = radius * u * k, C = N / 2, rgb = color.match(/\d+/g).map(Number), mix = (t, a) => 'rgba(' + rgb.map(v => Math.round(v + (255 - v) * t)).join(',') + ',' + a + ')', tint = [mix(0, 1), mix(.35, 1), mix(.65, 1), '#fff'];
  const hot = p * p, bits = [], t0 = performance.now(); let last = t0, on = true, spawn = 0, wave = 1, frames = 0, z = 1;
  const spark = (v, far) => { const a = Math.random() * 6.283, s = (.55 + Math.random()) * v * R; bits.push({ x: C + Math.cos(a) * R * .96, y: C + Math.sin(a) * R * .96, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: R * (.022 + Math.random() * .05) * (.7 + p * .6), c: tint[Math.floor(Math.random() * 4)], life: 0, max: far * (.6 + Math.random() * .7), line: Math.random() < .25 + p * .3 }); };
  const blast = m => { const n = Math.round((7 + 78 * hot) * m); for (let i = 0; i < n; i++) spark(1.1 + 3.1 * p, .75 + .75 * p); };
  blast(1);
  const step = now => {
    if (!on || !cv.isConnected) return; const t = now - t0, dt = Math.min(.05, (now - last) / 1000); last = now; frames++;
    if (z === 1 && t > 700 && t / frames > 34) { z = .5; cv.width = cv.height = Math.round(N * z); } g.setTransform(z, 0, 0, z, 0, 0); g.clearRect(0, 0, N, N); const rise = 1 - Math.pow(1 - Math.min(1, t / 600), 3), beat = .5 + .5 * Math.sin(t / 1000 * (2.2 + 3 * p));
    // توهّج ينبض
    const gr = R * (1.3 + 1.15 * p + .12 * beat * p) * rise; if (gr > R) { const G = g.createRadialGradient(C, C, R * .8, C, C, gr); G.addColorStop(0, mix(.3, .2 + .62 * p)); G.addColorStop(1, mix(.3, 0)); g.fillStyle = G; g.beginPath(); g.arc(C, C, gr, 0, 6.2832); g.fill(); }
    // أشعة تدور ببطء، تظهر من الدرجات المتوسطة فصاعداً
    if (p > .35) { const n = 10 + Math.round(8 * p), len = R * (1.35 + 1.5 * (p - .35) / .65) * rise; g.save(); g.translate(C, C); g.rotate(t / 9000 * 6.283); g.fillStyle = mix(.45, .1 + .3 * (p - .35)); for (let i = 0; i < n; i++) { const a = i / n * 6.2832, h = 3.1416 / n * .52, l = len * (i % 2 ? .82 : 1); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a - h) * l, Math.sin(a - h) * l); g.lineTo(Math.cos(a + h) * l, Math.sin(a + h) * l); g.fill(); } g.restore(); }
    if (p > .75 && t > wave * (2300 - 900 * p)) { wave++; blast(.35); }
    // شرر متواصل يتصاعد من الحافة
    spawn += dt * 62 * hot; while (spawn > 1) { spawn--; spark(.35 + .9 * p, .9); }
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.life += dt; if (b.life > b.max) { bits.splice(i, 1); continue; } const d = Math.pow(.13, dt); b.vx *= d; b.vy = b.vy * d - R * .5 * dt; b.x += b.vx * dt; b.y += b.vy * dt; const f = 1 - b.life / b.max; g.globalAlpha = Math.min(1, f * 1.6); if (b.line) { const sp = Math.hypot(b.vx, b.vy) || 1, l = Math.min(R * .32, sp * .07) + b.r; g.strokeStyle = b.c; g.lineWidth = b.r * 1.1; g.lineCap = 'round'; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx / sp * l, b.y - b.vy / sp * l); g.stroke(); } else { g.fillStyle = b.c; g.beginPath(); g.arc(b.x, b.y, b.r * (.4 + .6 * f), 0, 6.2832); g.fill(); } }
    g.globalAlpha = 1; requestAnimationFrame(step);
  };
  requestAnimationFrame(step); return () => { cv.style.opacity = 0; setTimeout(() => { on = false; }, 320); };
}
// الانتقال إلى الترتيب: كل عنصر ينتقل من مكانه الحالي إلى مكانه في البطاقة دون قفز
function settleWinner(win, parts, late) {
  const E = ['.faces', '.nm span', '.medal'].map(s => win.querySelector(s)), A = E.map(e => e.getBoundingClientRect()); parts.forEach(a => a.cancel()); win.classList.remove('split'); win.classList.add('settle'); win.style.setProperty('--ff', '11.8rem'); if (late) return;
  const o = { duration: 850, easing: 'cubic-bezier(.62,0,.16,1)', fill: 'backwards' };
  E.forEach((e, i) => { const a = A[i], b = e.getBoundingClientRect(), k = a.height / b.height; e.animate([{ transform: 'translate(' + (a.left + a.width / 2 - b.left - b.width / 2) + 'px,' + (a.top + a.height / 2 - b.top - b.height / 2) + 'px) scale(' + k + ')' }, { transform: 'none' }], o); });
  win.querySelector('.bg').animate([{ opacity: 0, transform: 'scale(.94,.8)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 230, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
}
function revealTimes(st, T) {
  const res = (T.res || []).filter((x, i, a) => a[0].s > 0), neg = qAt(st, T.q).k === 'neg', build = 2300, win = res.length ? build + (neg ? FART_AT : DRUM_AT) : 2300;
  const rest = res.filter(x => x.r > 1).length, side = win + 2600, settle = win + 7600;
  return { neg, build, win, side, settle, first: settle + 950, gap: 620, hint: res.length ? (rest ? settle + 950 + rest * 620 : side + 2500) : 2300 };
}
const revealReady = (st, T) => { const M = revealTimes(st, T); return T.at + (T.back ? 800 : Math.min(M.side + 1600, M.hint)); };
function tvReveal(el, st, T) {
  Snd.music(null);
  const q = qAt(st, T.q), res = T.res || [], M = revealTimes(st, T), zero = res.length > 0 && res[0].s === 0, W = zero ? [] : res.filter(x => x.r === 1), O = zero ? [] : res.filter(x => x.r > 1), k = O.length;
  const cols = k <= 4 ? 1 : k <= 10 ? 2 : 3, rows = Math.max(1, Math.ceil(k / cols)), h = Math.min(7.4, (25.4 - (rows - 1) * .9) / rows), wide = cols === 1 ? 54 : cols === 2 ? 86 : 94;
  const qlen = q.t.length, tie = W.length, ff = tie === 1 ? 27 : tie === 2 ? 26 : tie === 3 ? 22 : 19, shownW = W.slice(0, tie > 4 ? 3 : 4), wname = W.map(w => P(st, w.p).name).join(' و');
  el.classList.add(M.neg ? 'neg' : 'pos');
  el.innerHTML = FULL + '<div class="wipe" id="wipe"></div><div class="stage"><div class="rq" id="rq" style="font-size:' + fit(q.t, 5.6) + '">' + esc(q.t) + '</div><div class="qtop" id="qt"><span style="font-size:' + (qlen < 45 ? 3.2 : qlen < 68 ? 2.8 : 2.2) + 'rem">' + esc(q.t) + '</span></div>' +
    '<div class="build" id="bld"><div class="roul" id="rl">' + alive(st).map(p => faceHtml(P(st, p))).join('') + '<div class="qm">؟</div></div><div class="t">والمركز الأول…</div></div>' +
    (W.length ? '<div class="win' + (tie > 2 ? ' many' : '') + '" id="win" style="--ff:' + ff + 'rem"><div class="bg"></div><div class="bx"><canvas class="aura" id="aura"></canvas><div class="bs">' + medalOf10(W[0].s, q.k) + '</div></div><div class="wx"><div class="ws"><div class="faces">' + shownW.map(w => faceHtml(P(st, w.p))).join('') + (tie > 4 ? '<div class="face more"><span>+' + (tie - 3) + '</span></div>' : '') + '</div><div class="nm"><span>' + esc(wname) + '</span></div></div></div></div>'
      : '<div class="big" id="win" style="visibility:hidden"><div class="e">' + (zero ? '😅' : '🤷') + '</div><div class="t">' + (zero ? 'صفر للجميع!' : 'لم يقيّم أحد هذا السؤال') + '</div>' + (zero ? '<div class="s">لا أحد يستحق المركز الأول هنا</div>' : '') + '</div>') +
    '<div class="rest" id="rest" style="--h:' + h + 'rem;width:' + wide + 'rem;left:' + (100 - wide) / 2 + 'rem;top:28.6rem;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));grid-template-rows:repeat(' + rows + ',' + h + 'rem)">' +
    O.map(x => '<div class="row"><div class="rk">' + x.r + '</div>' + faceHtml(P(st, x.p)) + '<div class="nm"' + (cols > 1 && P(st, x.p).name.length > 11 ? ' style="--k:.33"' : '') + '>' + esc(P(st, x.p).name) + '</div>' + scoreHtml(x.s, q.k) + '</div>').join('') + '</div></div>';
  const late0 = now() > T.at + 400; if (late0) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  const rq = $('rq'), bld = $('bld'), rl = $('rl'), win = $('win');
  atT(T.at, late => { rq.classList.add('zoom'); if (!late) Snd.play('whoosh'); });
  atT(T.at + 1700, () => { rq.classList.remove('zoom'); rq.classList.add('up'); $('qt').classList.add('on'); });
  if (!W.length) { atT(T.at + M.win, () => { win.style.visibility = ''; }); return; }
  let spinning = true;
  atT(T.at + M.build, late => {
    const gone = late ? now() - T.at - M.build : 0; if (gone > M.win - M.build - 300) return;   // بعد الاستراحة يكمل التشويق وصوته من حيث توقف
    bld.classList.add('on'); Snd.play(M.neg ? 'fart' : 'drum', 1, gone / 1000);
    const F = Array.from(rl.querySelectorAll('.face')); let i = Math.floor(Math.random() * F.length);
    const spin = () => { if (!spinning) return; F.forEach(f => f.classList.remove('on')); F[i % F.length].classList.add('on'); i++; wait(M.neg ? 190 - Math.min(110, i * 3) : 95, spin); }; spin();
  });
  // في ملف الظرطة لحظة صمت قبلها: تتوقف الوجوه وتظهر علامة استفهام
  if (M.neg) atT(T.at + M.build + 5150, () => { spinning = false; rl.classList.add('hush'); });
  atT(T.at + M.win, late => {
    spinning = false; bld.classList.remove('on'); $('wipe').classList.add('on'); win.classList.add('on'); $('qt').classList.add('small'); if (late) return;
    if (M.neg) { burst(['💨', '🙈'], 4, 5.4, 34); }
    else { Snd.play('cheer'); confetti(85); burst(['🎉', '⭐', '👏'], 6, 5, 38); }
  });
  layoutWinner(win);
  let parts = [], stopAura = () => {};
  atT(T.at + M.side, late => { parts = splitWinner(win, late);
    const p = power(W[0].s), glow = () => { if (!calm) stopAura = aura($('aura'), scoreColor(W[0].s, q.k), p, ff * SPLIT.scale / 2); };
    if (late) { if (!O.length || now() < T.at + M.settle - 600) glow(); return; }
    Snd.play('whoosh', .8); wait(720, () => { Snd.play('impact', .3 + .7 * p); glow(); });
  });
  // تفاعل الروبوتات أحياناً مع النتيجة
  alive(st).filter(p => isBot(st, p)).forEach(b => { const h = hash01(tv.code + T.at + b); if (h < .5) atT(T.at + M.win + 1000 + h * 7000, late => { if (!late) floatReaction(['😂', '💀', '🔥', '👏'][Math.floor(h * 8)], P(st, b).name); }); });
  if (O.length) atT(T.at + M.settle, late => { stopAura(); settleWinner(win, parts, late); $('qt').classList.remove('small'); $('wipe').classList.remove('on'); });
  Array.from($('rest').children).forEach((r, i) => atT(T.at + M.first + i * M.gap, late => { r.classList.add('on'); if (!late) Snd.play('violin', .9); }));
}
// ----- الألقاب -----
// لكل شخص مشهد: الأضواء تبحث ← صورته ← لمحة من أرقامه ← بكرة الألقاب تدور وتتباطأ ← طبول ← البطاقة
function galaTimes(T) {
  const n = (T.L || []).length, long = n <= 7 ? 1 : 0, b = T.i === 0 ? 3000 : 250, f = b + 2300, up = f + (long ? 2900 : 1300), spin = up + 800, land = spin + (long ? 4300 : 3300), R = land + 650;
  return { b, face: b + 900, name: b + 1500, f, up, spin, land, R, ready: R + 2400, long };
}
function titleOf(st, x) { const q = x.q === undefined ? null : qAt(st, x.q); return { q, k: q ? q.k : 'zero', title: q ? (she(st, x.p) && q.f) || q.l : she(st, x.p) ? 'النجمة الغامضة 🕶️' : 'النجم الغامض 🕶️', text: q ? q.t : 'لم تكشف الدرجات سراً بعد' }; }
// حجم اللقب من عرضه الحقيقي، حتى يبقى داخل بطاقته (عرضها 40 وحدة) مهما طال
const ruler = document.createElement('canvas').getContext('2d');
function titleSize(t) { ruler.font = '900 100px Rubik, sans-serif'; return Math.max(2.4, Math.min(4.8, 35.5 / Math.max(1, ruler.measureText(t).width / 100))).toFixed(2); }
function titleCard(st, x) {
  const c = titleOf(st, x);
  return '<div class="tc ' + c.k + '"><div class="top"></div>' + faceHtml(P(st, x.p)) + '<div class="nm">' + esc(P(st, x.p).name) + '</div><div class="tt" style="--z:' + titleSize(c.title) + '">' + esc(c.title) + '</div><div class="qq">' + esc(c.text) + '</div>' + (c.q ? medal(x.s, c.k) : '') + '</div>';
}
function factsOf(st, p) {
  let first = 0; const m = { pos: [0, 0], neg: [0, 0] };
  Object.keys(st.results || {}).forEach(q => (st.results[q] || []).forEach(x => { if (x.p !== p) return; if (x.r === 1) first++; const a = m[qAt(st, q).k === 'neg' ? 'neg' : 'pos']; a[0] += x.s; a[1]++; }));
  const avg = a => (a[1] ? '<b>' + fmt(a[0] / a[1]) + '</b>' : '—');
  return ['مرات الصدارة <b>' + first + '</b>', 'متوسط الإيجابيات ' + avg(m.pos) + '<i></i>متوسط السلبيات ' + avg(m.neg)];
}
function tvFinal(el, st, T) {
  const L = T.L || [], n = L.length;
  Snd.music('final');
  if (now() > T.at + 400) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  if (T.i >= n) tvGrid(el, st, T, L, n); else tvGala(el, st, T, L, n);
}
function tvGala(el, st, T, L, n) {
  const x = L[T.i], c = titleOf(st, x), M = galaTimes(T), at = (ms, fn) => atT(T.at + ms, fn), F = factsOf(st, x.p);
  const fem = she(st, x.p), given = L.map(y => titleOf(st, y).title), others = (st.qs || []).map(q => (fem && q.f) || q.l).filter(l => l && given.indexOf(l) < 0), reel = []; for (let i = 0; i < (M.long ? 30 : 24); i++) reel.push(others.length ? others[Math.floor(Math.random() * others.length)] : '؟'); reel.push('؟ ؟ ؟');
  const mw = Math.min(13, 94 / Math.max(1, n - 1));
  el.classList.add('gala', c.k);
  el.innerHTML = (T.i ? '<div class="iris ' + titleOf(st, L[T.i - 1]).k + '"></div>' : '') + '<div class="wipe" id="wipe"></div><div class="rays" id="rays"></div><div class="stage"><div class="beam l" id="bl"></div><div class="beam r" id="br"></div>' +
    '<div class="g-open" id="go">حان وقت الألقاب</div><div class="g-no" id="gn">اللقب <span class="num">' + (T.i + 1) + '</span> من <span class="num">' + n + '</span></div>' +
    '<div class="g-who" id="gw">' + faceHtml(P(st, x.p)) + '<div class="nm" id="gnm">' + esc(P(st, x.p).name) + '</div><div class="fc">' + F.map(f => '<div>' + f + '</div>').join('') + '</div></div>' +
    '<div class="g-reel" id="gr"><div class="cap">واللقب هو…</div><div class="slot"><div class="strip" id="strip">' + reel.map(t => '<div>' + esc(t) + '</div>').join('') + '</div></div></div>' +
    '<div class="g-card" id="gc"><div class="in"><div class="bk">؟</div>' + titleCard(st, x) + '</div></div>' +
    '<div class="g-shelf" style="--w:' + mw + 'rem">' + L.slice(0, T.i).map((y, i) => '<div class="mn' + (i === T.i - 1 ? ' new' : '') + '">' + faceHtml(P(st, y.p)) + '<span>' + esc(titleOf(st, y).title) + '</span></div>').join('') + '</div></div><div class="flash" id="flash"></div>';
  const beams = (a, b) => { $('bl').style.transform = 'rotate(' + a + 'deg)'; $('br').style.transform = 'rotate(' + b + 'deg)'; }, facts = Array.from(el.querySelectorAll('.fc>div'));
  if (T.i === 0) { at(150, late => { if (late) return; $('go').classList.add('on'); Snd.play('impact', .8); }); at(2700, () => $('go').classList.remove('on')); }
  // الأضواء تبحث في القاعة ثم تستقر
  at(0, late => { el.classList.add('lit'); beams(-8, 12); if (!late && T.i) Snd.play('whoosh', .7); });
  at(M.b - 100, () => beams(-62, 60)); at(M.b + 420, () => beams(-30, 26)); at(M.face - 60, () => beams(-46, 46));
  at(M.face, late => { $('gw').classList.add('on'); $('gn').classList.add('on'); if (!late) Snd.play('card', .8); });
  at(M.name, () => $('gnm').classList.add('on'));
  at(M.f, late => { facts[0].classList.add('on'); if (!late) Snd.play('heart'); });
  for (let t = M.f + 950; t < M.up + 300; t += 950) at(t, late => { if (!late) Snd.play('heart'); });
  if (M.long) at(M.f + 1250, () => facts[1].classList.add('on'));
  at(M.up, late => { $('gw').classList.add('up'); if (!late) Snd.play('whoosh', .7); });
  at(M.up + 330, () => $('gr').classList.add('on'));
  // البكرة: كل لقب يمر أمام النافذة يطرق طرقة، والطرقات تتباعد
  at(M.spin, late => {
    const s = $('strip'), end = reel.length - 1, put = p => { s.style.transform = 'translateY(' + -p * 9 + 'rem)'; }; if (late) return put(end);
    const T0 = T.at + M.spin, D = M.land - M.spin; let last = 0, swing = 0;
    const step = () => { if (!s.isConnected) return; const k = Math.min(1, (now() - T0) / D), p = end * (1 - Math.pow(1 - k, 2.7)); put(p); const c0 = Math.round(p); if (c0 !== last) { last = c0; Snd.play('tick', .35 + .5 * k); }
      if (now() > swing && k < .8) { swing = now() + 620; beams(-46 + (Math.random() - .5) * 44, 46 + (Math.random() - .5) * 44); } if (k < 1) requestAnimationFrame(step); else $('gr').classList.add('land'); }; step();
  });
  at(M.R - DRUM_AT, late => { if (!late) Snd.play('drum', .9); });
  at(M.land, () => { beams(-46, 46); el.classList.add('hush'); });
  at(M.R - 160, () => { $('gw').classList.add('gone'); $('gr').classList.add('gone'); });
  at(M.R, late => {
    el.classList.remove('hush'); el.classList.add('shown'); $('wipe').classList.add('on'); $('rays').classList.add('on'); $('gc').classList.add('on');
    const m = $('gc').querySelector('.medal'); if (late) return;
    again($('flash'), 'on'); Snd.play('impact'); if (m) { m.style.visibility = 'hidden'; wait(1050, () => { m.style.visibility = ''; again(m, 'stamp'); }); }
    wait(500, () => { if (c.k === 'neg') { Snd.play('fart', .8, FART_AT / 1000 - .01); burst(['💨'], 2, 4.6, 38); } else { Snd.play('cheer', .75); confetti(50); } });
  });
}
function tvGrid(el, st, T, L, n) {
  // أكبر مقاس للبطاقات يملأ الشاشة مهما كان العدد
  let w = 0, cols = 1; for (let c = 1; c <= n; c++) { const rows = Math.ceil(n / c), a = Math.min((93 - c * 1.6) / c, (43.5 / rows - 1.3) * 40 / 43.6, 27); if (a > w + .01 || (Math.abs(a - w) <= .01 && c * rows < cols * Math.ceil(n / cols))) { w = a; cols = c; } }
  el.innerHTML = FULL + '<div class="stage"><div class="ftitle on">ألقاب العائلة</div><div class="grid"><div class="deck" style="--u:' + w / 40 + 'rem;width:' + (cols * (w + 1.6) + .1) + 'rem">' + L.map(x => '<div class="gc">' + titleCard(st, x) + '</div>').join('') + '</div></div></div>';
  Array.from(el.querySelectorAll('.gc')).forEach((g, i) => atT(T.at + 300 + i * 170, late => { g.classList.add('on'); if (!late) Snd.play('pop', .7); }));
  atT(T.at + 500 + n * 170, late => { if (!late) { Snd.play('cheer', .9); confetti(90); } });
}

// ----- الإحصاءات الختامية: شرائح تتوالى وحدها قبل الألقاب -----
const STAT = {
  gen: ['🎁', 'أكرم مُقيِّم', 'ألطف الدرجات للجميع', 'blue', 'أكرم مُقيِّمة'], hard: ['⚖️', 'القاضي القاسي', 'أقسى الدرجات، ولا مجاملات', 'red', 'القاضية القاسية'],
  duel: ['⚔️', 'أشد منافسة', 'أقرب مركزين في اللعبة كلها', 'purple'], top: ['🔥', 'أعلى درجة في اللعبة', 'لم يصل إليها أحد غيره', 'green']
};

function tvStats(el, st, T) {
  Snd.music('final'); const S = T.S || [], n = Math.min(T.i || 0, S.length - 1), from = Math.max(0, n - 1);   // السابقة تبقى خلفية تنزلق الجديدة فوقها
  if (now() > T.at + 400) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  el.innerHTML = FULL + S.slice(from, n + 1).map((x) => {
    const m = STAT[x.k] || STAT.top, q = x.q === undefined ? null : qAt(st, x.q), who = x.p.map(p => faceHtml(P(st, p))), names = x.p.map(p => P(st, p).name).join(' و');
    const body = x.k === 'duel' ? '<div class="vs">' + [0, 1].map(j => '<div class="side">' + (who[j] || '') + '<div class="nm"' + (P(st, x.p[j]).name.length > 12 ? ' style="font-size:3.2rem"' : '') + '>' + esc(P(st, x.p[j]).name) + '</div>' + medal(j ? x.w : x.v, q.k) + '</div>').join('<div class="x">' + (x.d ? 'الفارق<b class="num">' + fmt(x.d) + '</b>' : 'تعادل!') + '</div>') + '</div>'
      : '<div class="solo' + (x.p.length > 1 ? ' many' : '') + '"><div class="fs">' + who.join('') + '</div><div class="tx"><div class="nm" style="font-size:' + Math.min(x.p.length > 1 ? 5 : 7, (x.p.length > 1 ? 88 : 42) / (.47 * names.length)) + 'rem">' + esc(names) + '</div>' + (q ? '' : '<div class="sm">متوسط الرضا عن الجميع</div>') + '</div>' + medal(x.v, q ? q.k : 'pos') + '</div>';
    return '<div class="sl ' + m[3] + '"><div class="stage"><div class="st-h"><span>' + m[0] + '</span>' + ((x.p.every(p => she(st, p)) && m[4]) || m[1]) + '</div><div class="st-s">' + (q ? '«' + esc(q.t) + '»' : m[2]) + '</div><div class="st-b">' + body + '</div></div></div>';
  }).join('');
  Array.from(el.querySelectorAll('.sl')).forEach((s, i) => {
    if (from + i < n) { ['on', 'h', 'b', 'instant'].forEach(k => s.classList.add(k)); return; }
    atT(T.at, late => { s.classList.add('on'); if (!late) Snd.play('whoosh', .8); }); atT(T.at + 700, late => { s.classList.add('h'); if (!late) Snd.play('card', .8); });
    atT(T.at + 2700, late => { s.classList.add('b'); if (late) return; Snd.play('impact', .7); const k = S[n].k; if (k !== 'hard') confetti(k === 'top' ? 70 : 40); });
  });
}
// ----- جولة التقدير: الصفات -----
function tvTrait(el, st, T) {
  const x = trait(st, T.q), N = traitCount(st); el.classList.add('esteem');
  el.innerHTML = FULL + '<div class="qbar" id="qbar" style="transform:scaleX(' + T.q / N + ')"></div>' + pinHtml() + (T.q === 0 ? '<div class="stage" id="hi"><div class="big"><div class="e">🪞</div><div class="t">جولة التقدير</div><div class="s">كيف ترى نفسك؟ وكيف يراك من يحبونك؟</div></div></div>' : '') +
    '<div class="stage" id="stg" style="visibility:hidden"><div class="qno">جولة التقدير، الصفة ' + (T.q + 1) + ' من ' + N + '</div><div class="qcard trait"' + (x[1].length > 8 ? ' style="font-size:' + (x[1].length > 13 ? 5.4 : 7) + 'rem"' : '') + '><span>' + x[0] + '</span>' + x[1] + '</div><div class="trait-s">قيّموا أنفسكم أولاً، ثم الجميع</div><div class="qfoot">' + (T.end ? '<div class="clock" id="clk"></div>' : '') + '<div class="count"><b id="cn">0</b>من <span id="ct"></span> أنهَوا التقييم</div></div></div>';
  Snd.music('esteem', T.q === 0); if (T.q === 0 && now() < T.at - 1500) Snd.play('start');
  atT(T.at, late => { const s = $('stg'); if (!s) return; if ($('hi')) $('hi').style.visibility = 'hidden'; s.style.visibility = ''; if (!late) { s.querySelector('.qcard').classList.add('go'); Snd.play('whoosh'); } $('qbar').style.transform = 'scaleX(' + (T.q + 1) / N + ')'; });
}
// ----- جولة التقدير: مرآة كل شخص -----
function mirrorTimes(st, T) {
  const L = T.L || []; if (T.i >= L.length) return { ready: 2500 };
  const M = mirror(st, L[T.i]), n = M.rows.length, best = 1500 + (n ? n * 4200 : 3000);   // بلا فروق: بطاقة واحدة «كما يراك الآخرون»
  return { row: 1500, step: 4200, best, ready: best + (M.best ? 1800 : 300) };
}
function tvMirror(el, st, T) {
  const L = T.L || [], n = L.length; el.classList.add('esteem'); Snd.music('mirror');
  if (now() > T.at + 400) { el.classList.add('instant'); setTimeout(() => el.classList.remove('instant'), 60); }
  if (T.i >= n) {
    const G = L.map(p => ({ p, g: mirror(st, p).gap })).sort((a, b) => a.g - b.g), W = G.filter(x => Math.round(x.g) === Math.round(G[0].g)).slice(0, 3);
    el.innerHTML = FULL + '<div class="stage"><div class="big mb" id="mb">' + (W.length ? '<div class="s">' + (W.every(x => she(st, x.p)) ? 'أكثر من تعرف نفسها 🪞' : 'أكثر من يعرف نفسه 🪞') + '</div><div class="fs">' + W.map(x => faceHtml(P(st, x.p))).join('') + '</div><div class="t">' + W.map(x => esc(P(st, x.p).name)).join(' و') + '</div><div class="s">متوسط الفرق بين الرأيين <b class="num">' + Math.round(W[0].g) + '%</b>' + (W[0].g <= 20 ? ' فقط' : '') + '</div>' : '<div class="e">🪞</div><div class="t">لم تكتمل التقييمات</div>') + '</div></div>';
    atT(T.at, late => { $('mb').classList.add('on'); if (!late && W.length) { Snd.play('cheer'); confetti(80); } }); return;
  }
  const p = L[T.i], M = mirror(st, p), H = mirrorTimes(st, T), at = (ms, fn) => atT(T.at + ms, fn), f = faceHtml(P(st, p)), X = v => 'calc((100% - 6rem)*' + v / 10 + ')';
  el.innerHTML = FULL + '<div class="stage"><div class="g-no on">' + (T.i + 1) + ' من ' + n + '</div><div class="m-who" id="mw">' + f + '<div class="nm">' + esc(P(st, p).name) + '</div></div><div class="m-rows">' +
    (M.rows.length ? M.rows.map(x => '<div class="m-row" style="--a:' + X(x.ot) + ';--b:' + X(x.me) + ';--l:' + X(Math.min(x.ot, x.me)) + ';--w:calc((100% - 6rem)*' + Math.abs(x.me - x.ot) / 10 + ')"><div class="say"><span class="ic">' + trait(st, x.q)[0] + '</span><div>' + saying(st, p, x) + '</div></div><div class="m-trk"><div class="ln"></div><div class="gp"></div><div class="o">👥</div><div class="me">' + f + '</div></div><div class="m-leg"><span>👥 الآخرون <b class="num">' + fmt(x.ot) + '</b></span><span>' + esc(P(st, p).name) + ' <b class="num">' + fmt(x.me) + '</b></span></div></div>').join('')
      : '<div class="m-row eq"><div class="say"><span class="ic">🎯</span><div>' + same(st, p) + '</div></div></div>') +
    (M.best ? '<div class="m-best" id="mbest"' + (trait(st, M.best.q)[1].length > 9 ? ' style="font-size:2.5rem"' : '') + '>أجمل ما يراه الآخرون ' + (she(st, p) ? 'فيكِ' : 'فيكَ') + ': <b>' + trait(st, M.best.q)[0] + ' ' + trait(st, M.best.q)[1] + '</b> <b class="num">' + fmt(M.best.ot) + '</b></div>' : '') + '</div></div>';
  at(0, late => { $('mw').classList.add('on'); if (!late) Snd.play('card', .8); });
  if (!M.rows.length) at(H.row, late => { el.querySelector('.m-row').classList.add('on'); if (!late) { Snd.play('start', .8); burst(['🎯', '✨'], 6, 4.4, 38); } });
  else Array.from(el.querySelectorAll('.m-row')).forEach((r, i) => { const t = H.row + i * H.step; at(t, late => { r.classList.add('on'); if (!late) Snd.play('whoosh', .6); }); at(t + 1300, late => { r.classList.add('go'); if (!late) Snd.play('pop'); }); at(t + 2100, late => { r.classList.add('pc'); if (!late) Snd.play('violin', .8); }); });
  if (M.best) at(H.best, late => { $('mbest').classList.add('on'); if (late) return; if (M.rows.length) { Snd.play('start', .8); burst(['💛', '✨'], 6, 4.4, 38); } else Snd.play('card', .8); });
}

// =====================================================================
//  الهاتف
// =====================================================================
let ph = { key: '', st: null, code: '', pid: '', edit: -1, draft: {} };
function pidFor(code) { const k = 'fr_pid_' + code; let v = store.get(k); if (!v) { v = 'p' + Math.random().toString(36).slice(2, 11); store.set(k, v); } return v; }

function home() {
  $app.innerHTML = '<div class="ph"><div class="mid"><h1 dir="ltr">Family Feud:<br>Cards!</h1><p>كل شخص يقيّم من هاتفه، والنتائج تُكشف على الشاشة الكبيرة</p>' +
    '<button class="btn green" id="a">انضمام من الهاتف</button><button class="btn" id="b">شاشة عرض جديدة</button><button class="btn dark" id="c">شاشة إضافية لغرفة مفتوحة</button><p style="font-size:12px;opacity:.6">الإيموجي المتحركة: Noto Emoji Animation من Google (CC BY 4.0)</p></div></div>';
  $('a').onclick = () => join('');
  if (innerWidth > 900) SFX.concat('lobby').reduce((p, n) => p.then(() => Snd.fetch(n).catch(() => {})), Promise.resolve());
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
  $app.innerHTML = '<div class="ph"><div class="mid"><h1 dir="ltr">Family Feud:<br>Cards!</h1><form class="panel" id="f"><input class="field pin" id="c" inputmode="numeric" maxlength="7" placeholder="رمز الغرفة" value="' + esc(code) + '"><input class="field" id="n" maxlength="16" placeholder="اسمك" autocomplete="off" value="' + esc(store.get('fr_name') || '') + '"><div class="seg" id="gn"><button type="button" data-g="m">ذكر</button><button type="button" data-g="f">أنثى</button></div><div id="pp"></div><div class="err" id="e">' + esc(err || '') + '</div><button class="btn green" id="g">دخول</button></form></div></div>';
  let gen = store.get('fr_g') || ''; const pg = () => document.querySelectorAll('[data-g]').forEach(b => { b.classList.toggle('on', b.dataset.g === gen); b.onclick = () => { gen = b.dataset.g; $('e').textContent = ''; pg(); }; }); pg();
  photoPicker($('pp'), () => me, d => { me.photo = d; if (d) store.set('fr_photo', d); else store.del('fr_photo'); });
  $('f').onsubmit = async ev => {
    ev.preventDefault(); const c = digits($('c').value), name = $('n').value.trim().replace(/\s+/g, ' '), E = m => { $('e').textContent = m; $('g').disabled = false; };
    if (c.length !== 6) return E('رمز الغرفة ستة أرقام'); if (!name) return E('اكتب اسمك'); if (!gen) return E('اختر: ذكر أم أنثى؟');
    $('g').disabled = true;
    try {
      const st = (await get(R('rooms/' + c))).val(); if (!st || !st.turn) return E('لا توجد غرفة بهذا الرمز');
      const ps = clean(st).players; let pid = pidFor(c); const twin = Object.keys(ps).filter(k => k !== pid && ps[k].name === name)[0]; if (twin && ps[twin].bot) return E('هذا الاسم مستخدم، اختر اسماً آخر');
      if (twin) { if (!confirm('«' + name + '» موجود في الغرفة. هل هو أنت وتريد العودة إلى مكانك؟')) return E('هذا الاسم مستخدم، اختر اسماً آخر'); pid = twin; store.set('fr_pid_' + c, pid); }
      const old = ps[pid], taken = Object.keys(ps).map(k => ps[k].emoji), cols = Object.keys(ps).map(k => ps[k].color);
      let color = COLORS.findIndex((x, i) => cols.indexOf(i) < 0); if (color < 0) color = Math.floor(Math.random() * COLORS.length);
      const free = EMOJIS.filter(x => taken.indexOf(x) < 0);
      const rec = old ? { name, emoji: old.emoji, color: old.color, joined: old.joined } : { name, emoji: free.length ? free[Math.floor(Math.random() * free.length)] : '🙂', color, joined: serverTimestamp() };
      rec.g = gen; store.set('fr_g', gen);
      if (me.photo) rec.photo = me.photo; else if (twin && okPhoto(old && old.photo)) rec.photo = old.photo;
      await set(R('rooms/' + c + '/players/' + pid), rec);
      const hp = (await get(R('rooms/' + c + '/hostPid'))).val(), there = hp && (await get(R('rooms/' + c + '/players/' + hp + '/name'))).exists();
      await runTransaction(R('rooms/' + c + '/hostPid'), h => (h && (h !== hp || there) ? h : pid), { applyLocally: false });
      store.set('fr_name', name); history.replaceState(null, '', location.pathname + '?room=' + c); runPhone(c, pid);
    } catch (x) { console.error(x); if (String(x).toLowerCase().indexOf('permission') >= 0) dbErr(x); else E('تعذر الاتصال، حاول مرة أخرى'); }
  };
}

function runPhone(code, pid) {
  ph.code = code; ph.pid = pid; keepAwake();
  onValue(R('rooms/' + code), s => { ph.st = clean(s.val()); renderPhone(); if ($('sheet')) hostSheet(); }, dbErr);
  watchdog(code, () => ph.st, st => st.hostPid === pid);
  setInterval(phoneTick, 250);
}
function bar(st, extra) {
  const me = P(st, ph.pid);
  return '<div class="ph-bar">' + faceHtml(me) + '<div class="who">' + esc(me.name) + '</div>' + (extra || '') + (st.hostPid === ph.pid ? '<button class="gear" id="gear">⚙️ المضيف</button>' : '') + '</div>';
}
function put(html) { $app.innerHTML = '<div class="ph">' + html + '</div>'; const g = $('gear'); if (g) g.onclick = hostSheet; }
const mid = (e, t, s, more) => '<div class="mid"><div style="font-size:74px;line-height:1.2">' + e + '</div><h2>' + t + '</h2>' + (s ? '<p>' + s + '</p>' : '') + (more || '') + '</div>';

function renderPhone() {
  const st = ph.st, code = ph.code, pid = ph.pid;
  const once = (k, fn) => { if (ph.key !== k) { ph.key = k; fn(); } holdLabel(); };
  if (!st || !st.turn) { closeSheet(); return once('gone', () => { put(mid('👋', 'انتهت هذه الغرفة', 'شكراً لمشاركتك')); }); }
  if (!st.players || !st.players[pid]) { closeSheet(); return once('out', () => { put(mid('🚪', 'لست في هذه الغرفة', '', '<button class="btn green" id="rj">الانضمام من جديد</button>')); $('rj').onclick = () => location.reload(); }); }
  const T = st.turn, host = st.hostPid === pid, h = host ? 'h' : '', look = she(st, pid) ? 'انظري إلى الشاشة' : 'انظر إلى الشاشة';
  if (T.phase === 'lobby') shareSeen(code, st); else markSeen(code, st, host);
  if (T.phase !== 'lobby' && ($('pv') || $('cq') || $('gv'))) closeSheet();
  if (T.phase === 'final' || T.phase === 'sr') ph.draft = {};
  if (T.phase === 'lobby') { ph.draft = {}; ph.edit = -1; ph.key = 'lobby'; return phoneLobby(st, host); }
  if (T.paused) return once('pause' + h, () => { put(bar(st) + mid('☕', 'استراحة قصيرة', host ? '' : 'نكمل حين يضغط المضيف «متابعة»', host ? '<button class="btn green" id="go">متابعة اللعبة</button>' : '')); if (host) $('go').onclick = () => run(resume(code)); });
  const endBtns = again => (host ? '<button class="btn green" id="sf">' + (again ? 'إعادة جولة التقدير' : 'جولة التقدير 🪞') + '</button><button class="btn dark" id="ng">لعبة جديدة بنفس الأشخاص</button><button class="btn red" id="wr">إنهاء وحذف بيانات الغرفة</button>' : '');
  const bindEnd = () => {
    if (!host) return; $('sf').onclick = () => { $('sf').disabled = true; run(startSelf(code, ph.st)); setTimeout(() => { if ($('sf')) $('sf').disabled = false; }, 4000); };
    $('ng').onclick = () => { if (confirm('العودة إلى شاشة الانتظار لبدء لعبة جديدة؟')) run(toLobby(code)); }; $('wr').onclick = () => { if (confirm('ستُحذف الصور والأسماء والنتائج نهائياً. احفظوا بطاقة العائلة أولاً إن أردتم. متابعة؟')) run(wipeRoom(code)); };
  };
  // زرّا المضيف: «التالي» لمن لا يريد الانتظار ، و«إيقاف / متابعة» للانتقال التلقائي
  const nextBtns = lbl => (host ? '<div class="nxr"><button class="btn green" id="nx" disabled>' + lbl + '</button><button class="btn" id="hd"></button></div>' : '');
  const step = () => {
    if (!host) return; ph.nextAt = readyAt(st, T); $('nx').onclick = () => { $('nx').disabled = true; ph.nextAt = now() + 5000; run(nextStep(code, ph.st)); };
    $('hd').onclick = () => { $('hd').disabled = true; const free = () => { if ($('hd')) $('hd').disabled = false; }; run(holdAuto(code, ph.st, !ph.st.turn.hold)).then(free); setTimeout(free, 3000); };
  };
  if (T.phase === 'stats') return once('stats' + T.at + h, () => {
    put(bar(st) + mid('📊', 'أرقام من لعبتكم', look, reactHtml() + nextBtns((T.i || 0) + 1 < (T.S || []).length ? 'البطاقة التالية' : 'إلى الألقاب'))); bindReacts(); step();
  });
  if (T.phase === 'final') return once('final' + T.i + '|' + T.at + h, () => {
    const L = T.L || [], n = L.length, more = T.i < n, mineNow = more && L[T.i].p === pid;
    put(bar(st, more ? '<span class="pill num">' + (T.i + 1) + ' / ' + n + '</span>' : '') + mid(mineNow ? '🔦' : '🏆', mineNow ? 'الأضواء عليك الآن!' : more ? look : 'هذه ألقاب العائلة', '', reactHtml() + (more ? nextBtns(T.i + 1 < n ? 'اللقب التالي' : 'عرض كل البطاقات') : endBtns() + cardHtml(st)))); bindReacts();
    if (!more) { bindEnd(); showCard(st); } else step();
  });
  if (T.phase === 'sr') return once('sr' + T.i + '|' + T.at + h, () => {
    const L = T.L || [], n = L.length, more = T.i < n, at = L.indexOf(pid), mineNow = more && at === T.i, seen = at >= 0 && T.i > at;
    put(bar(st, more ? '<span class="pill num">' + (T.i + 1) + ' / ' + n + '</span>' : '') + mid('🪞', mineNow ? 'هذه مرآتك الآن!' : more ? look : 'انتهت جولة التقدير', '', reactHtml() + (more ? nextBtns('التالي') : endBtns(true)) + (seen ? mirrorHtml(st, pid) : '') + (more ? '' : cardHtml(st)))); bindReacts();
    if (!more) { bindEnd(); showCard(st); } else step();
  });
  if (T.phase === 'reveal') return once('rev' + T.q + T.at + h, () => {
    const lbl = T.back ? 'رجوع إلى حيث كنا' : T.q + 1 >= total(st) ? 'عرض الألقاب' : 'السؤال التالي';
    put(bar(st, '<span class="pill num">' + (T.q + 1) + ' / ' + total(st) + '</span>') + mid('📺', look, '', reactHtml() + nextBtns(lbl))); bindReacts(); step();
  });
  // مرحلة السؤال
  if (alive(st).indexOf(pid) < 0) return once('late' + h, () => put(bar(st) + mid('⏳', 'اللعبة بدأت قبل انضمامك', T.phase === 'sq' ? 'شاهد النتائج معهم على الشاشة' : 'ستدخل معهم ابتداءً من السؤال القادم')));
  const K = askKey(T), self = T.phase === 'sq', cnt = '<span class="pill num">' + (T.q + 1) + ' / ' + (self ? traitCount(st) : total(st)) + '</span>';
  const mine = st.done && st.done[K] && st.done[K][pid], form = !mine || ph.edit === K;
  if (form) { const k = 'form' + K + h + alive(st).join(); return once(k, () => phoneForm(st, T)); }
  once('sent' + K + h, () => {
    put(bar(st, cnt) + mid('✅', 'وصل تقييمك', '<span id="wc"></span>', '<button class="btn light" id="ed">تعديل تقييمي</button>' + (host ? '<button class="btn yellow" id="rv">' + (self ? 'الصفة التالية دون انتظار' : 'كشف الآن دون انتظار') + '</button>' : '')));
    $('ed').onclick = () => { ph.edit = K; renderPhone(); run(set(R('rooms/' + code + '/done/' + K + '/' + pid), null)); };
    if (host) $('rv').onclick = () => { if (confirm('المتابعة دون انتظار الباقين؟')) run((self ? nextTrait : reveal)(code, ph.st)); };
  });
  if ($('wc')) $('wc').textContent = 'أنهى ' + doneCount(st) + ' من ' + alive(st).length;
}
function phoneLobby(st, host) {
  const ps = st.players, ids = Object.keys(ps).sort((a, b) => (ps[a].joined || 0) - (ps[b].joined || 0));
  put(bar(st) + '<div class="mid" style="justify-content:flex-start;padding-top:14px"><h2>أنت في الغرفة</h2><p>' + (host ? (she(st, ph.pid) ? 'أنتِ المضيفة 👑 ابدئي حين يكتمل الجميع' : 'أنت المضيف 👑 ابدأ حين يكتمل الجميع') : 'بانتظار أن يبدأ المضيف اللعبة') + '</p>' +
    (host ? '<div class="panel"><div class="lab">مجموعة الأسئلة</div><button class="pick" id="gs"><span>' + groupName(st) + '</span><i></i></button><div class="lab">مؤقت لكل سؤال</div>' + timerSeg(st) + '<button class="btn dark" id="cqb">أسئلة خاصة بعائلتنا' + (st.custom.length ? ' (' + st.custom.length + ')' : '') + '</button><button class="btn light" id="bt" style="border:2px solid var(--line)">🤖 إضافة روبوت للتجربة</button><button class="btn green" id="sg"' + (ids.length < 2 ? ' disabled' : '') + '>ابدأ اللعبة (' + ids.length + ')</button>' + (ids.length === 2 ? '<div style="font-size:14px;color:var(--soft)">مع شخصين فقط سيعرف كل واحد تقييم الآخر له. الأفضل ثلاثة فأكثر.</div>' : '') + '</div>' : '') +
    '<div class="plist">' + ids.map(id => '<div class="prow">' + faceHtml(ps[id]) + '<div class="nm">' + esc(ps[id].name) + (st.hostPid === id ? ' 👑' : '') + '</div>' + (id === ph.pid ? '<button class="mini" id="cp">تغيير الصورة</button>' : host ? '<button class="mini bad" data-k="' + id + '">إزالة</button>' : '') + '</div>').join('') + '</div></div>');
  if (host) { bindTimer(); $('gs').onclick = groupSheet; groupList(); $('cqb').onclick = customSheet; $('bt').onclick = () => { $('bt').disabled = true; run(addBot(ph.code, ph.st)); setTimeout(() => { if ($('bt')) $('bt').disabled = false; }, 1200); }; customList(); $('sg').onclick = () => { $('sg').disabled = true; startGame(ph.code).catch(e => { console.error(e); toast('تعذر البدء، حاول مرة أخرى'); if ($('sg')) $('sg').disabled = false; }); }; bindKick(); }
  $('cp').onclick = photoSheet;
}
function photoSheet() {
  const cur = { emoji: P(ph.st, ph.pid).emoji, color: P(ph.st, ph.pid).color, photo: P(ph.st, ph.pid).photo };
  $over.innerHTML = '<div class="veil" id="pv"><div class="sheet"><div class="top"><span>صورتك</span><button class="mini" id="px">تم</button></div><div id="ppp" style="margin-top:14px"></div></div></div>';
  $('px').onclick = () => { $over.innerHTML = ''; };
  photoPicker($('ppp'), () => cur, d => { cur.photo = d; if (d) store.set('fr_photo', d); else store.del('fr_photo'); if (ph.st && ph.st.players && ph.st.players[ph.pid]) run(set(R('rooms/' + ph.code + '/players/' + ph.pid + '/photo'), d)); });
}
const timerSeg = st => { const v = +((st.settings || {}).timer || 0); return '<div class="seg" id="seg">' + [[0, 'بدون'], [30, '30 ث'], [60, '60 ث'], [90, '90 ث']].map(o => '<button type="button" data-t="' + o[0] + '" class="' + (o[0] === v ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div>'; };
const bindTimer = () => document.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => run(set(R('rooms/' + ph.code + '/settings/timer'), +b.dataset.t)); });
const bindKick = () => document.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { if (confirm('إزالة «' + P(ph.st, b.dataset.k).name + '» من اللعبة؟')) run(kick(ph.code, ph.st, b.dataset.k)); }; });

// ----- التقييم -----
// صورة الشخص هي المقبض: تسحبها على الشريط من 0 إلى 10
const WORDS = [[0, 'مستحيل!'], [2, 'بالكاد'], [4, 'قليلاً'], [6, 'نوعاً ما'], [8, 'غالباً'], [9.5, 'كثيراً'], [9.95, 'جداً جداً'], [10, 'مئة بالمئة!']];
const LEVELS = [[0, 'صفر!'], [2, 'ضعيف'], [4, 'قليل'], [6, 'متوسط'], [8, 'جيد'], [9.5, 'عالٍ'], [9.95, 'عالٍ جداً'], [10, 'الكمال!']];
const wordFor = (v, W) => { for (let i = 0; i < W.length; i++) if (v <= W[i][0]) return W[i][1]; return ''; };
const has = (D, p) => typeof D[p] === 'number';
function phoneForm(st, T) {
  const K = askKey(T), self = T.phase === 'sq', q = self ? { t: trait(st, T.q)[0] + ' ' + trait(st, T.q)[1], k: 'pos' } : qAt(st, T.q), ids = (self ? ['me'] : []).concat(alive(st).filter(p => p !== ph.pid)), D = ph.draft[K] = ph.draft[K] || {}, who = p => P(st, p === 'me' ? ph.pid : p), nameOf = p => (p === 'me' ? 'أنت' : P(st, p).name);
  put(bar(st, (T.end ? '<span class="pill num" id="pt"></span>' : '') + '<span class="pill num">' + (T.q + 1) + ' / ' + (self ? traitCount(st) : total(st)) + '</span>') + '<div class="q-ph' + (self ? ' tr' : '') + '">' + esc(q.t) + '</div><div class="scale"><span><b>0</b> ' + (self ? 'منخفض جداً' : 'لا ينطبق أبداً') + '</span><span>' + (self ? 'عالٍ جداً' : 'ينطبق تماماً') + ' <b>10</b></span></div>' +
    ids.map((p, i) => '<div class="rate' + (i === 0 && T.q === 0 && !self ? ' hint' : '') + (p === 'me' ? ' mine' : '') + '" data-p="' + p + '"><div class="r1"><div class="who"><div class="nm">' + esc(nameOf(p)) + '</div><div class="wd">' + (p === 'me' ? 'كيف ترى نفسك؟' : i || self ? '' : 'اسحب الصورة') + '</div></div><div class="val"><button class="step" data-d="-.1" aria-label="أقل">−</button><b>؟</b><button class="step" data-d=".1" aria-label="أكثر">+</button></div></div>' +
      '<div class="trk" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="10" aria-label="تقييم ' + esc(nameOf(p)) + '"><div class="lane"><div class="fill"></div>' + '<i></i>'.repeat(9) + '</div><div class="knob">' + faceHtml(who(p)) + '</div></div></div>').join('') +
    '<button class="btn green" id="sd"></button>');
  scrollTo(0, 0);
  const left = () => ids.filter(p => !has(D, p)), label = () => { const n = ids.length - left().length; $('sd').textContent = n === ids.length ? 'إرسال التقييم' : 'إرسال (' + n + ' من ' + ids.length + ')'; $('sd').classList.toggle('dim', n < ids.length); }; label();
  document.querySelectorAll('.rate').forEach(c => rateCard(c, q.k, D, label, self ? LEVELS : WORDS));
  $('sd').onclick = () => {
    const miss = left();
    if (miss.length) { document.querySelectorAll('.rate').forEach(c => c.classList.toggle('miss', miss.indexOf(c.dataset.p) >= 0)); document.querySelector('.rate.miss').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast(miss.length === 1 ? (miss[0] === 'me' ? 'بقي تقييمك لنفسك' : 'بقي ' + P(st, miss[0]).name + ' بلا تقييم') : 'بقي ' + miss.length + ' بلا تقييم'); return; }
    send(K);
  };
}
function rateCard(c, kind, D, changed, words) {
  const p = c.dataset.p, k = c.querySelector('.trk'), num = c.querySelector('.val b'), wd = c.querySelector('.wd'), knob = c.querySelector('.knob');
  const show = v => { c.style.setProperty('--c', scoreColor(v, kind)); c.style.setProperty('--t', v / 10); num.innerHTML = fmt(v) + '<small>/10</small>'; wd.textContent = wordFor(v, words); k.setAttribute('aria-valuenow', v); k.setAttribute('aria-valuetext', fmt(v) + ' ' + wordFor(v, words)); c.classList.add('set'); c.classList.remove('miss', 'hint'); };
  const setv = v => {
    v = r1(Math.max(0, Math.min(10, v))); const old = D[p]; if (old === v) return; const fresh = !has(D, p); D[p] = v; show(v); if (fresh) changed();
    if ((v === 0 || v === 10) && !calm) { again(knob, 'pop'); for (let i = 0; i < 9; i++) { const s = document.createElement('u'), a = i / 9 * 6.28 + .3; knob.appendChild(s); s.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: 'translate(calc(-50% + ' + Math.cos(a) * 54 + 'px),calc(-50% + ' + Math.sin(a) * 46 + 'px)) scale(.3)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.1,.7,.3,1)' }).onfinish = () => s.remove(); } }
  };
  if (has(D, p)) show(D[p]);
  let g = null, rest;
  const at = (x, off) => { const b = k.getBoundingClientRect(), w = knob.offsetWidth; return (x - off - b.left - w / 2) / (b.width - w) * 10; };
  k.onpointerdown = e => { const kb = knob.getBoundingClientRect(), on = e.clientX > kb.left - 6 && e.clientX < kb.right + 6; g = { x: e.clientX, y: e.clientY, lx: e.clientX, off: on ? e.clientX - (kb.left + kb.right) / 2 : 0, live: false }; };
  k.onpointermove = e => {
    if (!g) return;
    if (!g.live) { if (Math.abs(e.clientX - g.x) < 5 || Math.abs(e.clientX - g.x) < Math.abs(e.clientY - g.y)) return; g.live = true; k.setPointerCapture(e.pointerId); c.classList.add('drag'); }
    setv(at(e.clientX, g.off)); knob.style.setProperty('--r', Math.max(-24, Math.min(24, (e.clientX - g.lx) * 2.2)) + 'deg'); g.lx = e.clientX; clearTimeout(rest); rest = setTimeout(() => knob.style.setProperty('--r', '0deg'), 90);
  };
  const end = e => { if (!g) return; if (!g.live && e.type === 'pointerup' && Math.abs(e.clientX - g.x) < 6 && Math.abs(e.clientY - g.y) < 6) { c.classList.add('glide'); setTimeout(() => c.classList.remove('glide'), 260); setv(has(D, p) || !g.off ? at(e.clientX, 0) : 5); } g = null; c.classList.remove('drag'); knob.style.setProperty('--r', '0deg'); };
  k.onpointerup = k.onpointercancel = end;
  k.onkeydown = e => { const d = { ArrowRight: .1, ArrowUp: .1, ArrowLeft: -.1, ArrowDown: -.1, PageUp: 1, PageDown: -1 }[e.key]; if (d) { e.preventDefault(); setv((has(D, p) ? D[p] : 5) + d); } };
  c.querySelectorAll('.step').forEach(s => { let t1, t2; const one = () => setv((has(D, p) ? D[p] : 5) + +s.dataset.d), stop = () => { clearTimeout(t1); clearInterval(t2); };   // الضغط المطوّل يسرّع
    s.onpointerdown = e => { e.preventDefault(); one(); t1 = setTimeout(() => { t2 = setInterval(one, 60); }, 350); }; s.onpointerup = s.onpointerleave = s.onpointercancel = stop; s.onclick = e => { if (e.detail === 0) one(); }; s.oncontextmenu = e => e.preventDefault(); });
}
async function send(q) {
  const T = ph.st.turn; if (!asking(T) || askKey(T) !== q || ph.sending) return;
  const ok = alive(ph.st), out = {}; Object.keys(ph.draft[q] || {}).forEach(p => { if (p === 'me' || (ok.indexOf(p) >= 0 && p !== ph.pid)) out[p] = pack(ph.draft[q][p]); });
  const b = $('sd'); if (b) b.disabled = true; ph.sending = true; const was = ph.edit; ph.edit = -1;
  const up = {}; up['answers/' + ph.code + '/' + q + '/' + ph.pid] = out; up['rooms/' + ph.code + '/done/' + q + '/' + ph.pid] = true;
  try { await update(ref(db), up); renderPhone(); } catch (e) { console.error(e); ph.edit = was; toast('لم يصل تقييمك، حاول مرة أخرى'); if ($('sd')) $('sd').disabled = false; }
  ph.sending = false;
}
function holdLabel() {
  const b = $('hd'), T = ph.st && ph.st.turn; if (!b || !T) return; const on = T.hold ? '1' : '0'; if (b.dataset.on === on) return;
  b.dataset.on = on; b.className = 'btn ' + (T.hold ? 'yellow' : 'light'); b.innerHTML = '<i class="' + (T.hold ? 'pl' : 'ps') + '"></i>' + (T.hold ? 'متابعة' : 'إيقاف'); b.setAttribute('aria-label', T.hold ? 'متابعة الانتقال التلقائي' : 'إيقاف الانتقال التلقائي');
}
function phoneTick() {
  const T = ph.st && ph.st.turn; if (!T || T.paused) return;
  if ($('nx') && $('nx').disabled && now() > ph.nextAt) $('nx').disabled = false;
  if (asking(T) && T.end) {
    const s = Math.max(0, Math.ceil((T.end - Math.max(now(), T.at)) / 1000)), e = $('pt'); if (e) { e.textContent = s; e.classList.toggle('hot', s <= 5); }
    // عند انتهاء الوقت يُرسل ما قيّمه فعلاً فقط
    if (now() > T.end && now() < T.end + 1700 && $('sd') && !ph.sending && ph.auto !== T.at) { ph.auto = T.at; send(askKey(T)); }
  }
}
// ----- التفاعلات -----
const reactHtml = () => '<div class="reacts">' + ['😂', '💀', '🔥', '👏'].map(e => '<button data-e="' + e + '" aria-label="تفاعل ' + e + '">' + e + '</button>').join('') + '</div>';
let lastR = 0;
const bindReacts = () => document.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => {
  if (Date.now() - lastR < 220) return; lastR = Date.now(); const r = push(R('live/' + ph.code)); set(r, { e: b.dataset.e, n: P(ph.st, ph.pid).name, t: serverTimestamp() }).catch(() => {}); setTimeout(() => remove(r).catch(() => {}), 6000);
}; });
// ----- الأسئلة الخاصة (المضيف، قبل البدء) -----
const CQ = 'fr_custom';
const savedQs = () => { try { const a = JSON.parse(store.get(CQ) || '[]'); return Array.isArray(a) ? a.filter(q => q && q.t) : []; } catch (e) { return []; } };
// ----- اختيار مجموعة الأسئلة -----
const groupName = st => { const c = chosen(st); return c === 'own' ? 'أسئلتنا الخاصة' : c ? 'المجموعة ' + c : 'تلقائي'; };
function groupSheet() {
  ph.peek = 0; $over.innerHTML = '<div class="veil" id="gv"><div class="sheet"><div class="top"><span>مجموعة الأسئلة</span><button class="mini" id="gx">تم</button></div><div id="glist"></div></div></div>';
  $('gx').onclick = closeSheet; $('gv').onclick = e => { if (e.target.id === 'gv') closeSheet(); }; groupList();
}
function groupList() {
  const box = $('glist'); if (!box) return; const st = ph.st, cur = chosen(st), seen = seenAll(st), left = BANK.filter(q => !seen[q.i]).length;
  const row = (id, sign, name, note, peek) => '<div class="grow' + (id === cur ? ' on' : '') + '"><button class="gpick" data-g="' + id + '" aria-pressed="' + (id === cur) + '"><span class="gn">' + sign + '</span><span class="gt">' + name + '<small>' + note + '</small></span></button>' + (peek ? '<button class="mini" data-p="' + id + '">' + (ph.peek === id ? 'إخفاء' : 'عرض') + '</button>' : '') + '</div>';
  box.innerHTML = row(0, '✨', 'تلقائي', left ? 'أسئلة لم تلعبوها من قبل' : 'لعبتم كل الأسئلة، فتعود الأقدم أولاً') +
    GROUPS.map((a, i) => { const id = i + 1, k = a.filter(q => seen[q.i]).length; return row(id, id, 'المجموعة ' + id, !k ? 'لم تلعبوها بعد' : k === a.length ? '✓ لعبتموها كلها' : 'لعبتم منها ' + k + ' من ' + a.length, true) + (ph.peek === id ? '<div class="gq">' + a.map(q => '<div>' + (q.k === 'neg' ? '😈' : '😇') + ' ' + esc(q.t) + '</div>').join('') + '</div>' : ''); }).join('') +
    (st.custom.length ? row('own', '🏠', 'أسئلتنا الخاصة', 'الأسئلة التي أضفتموها وحدها: ' + st.custom.length) : '');
  box.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { ph.peek = ph.peek === +b.dataset.p ? 0 : +b.dataset.p; groupList(); }; });
  box.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { const v = b.dataset.g, s = 'rooms/' + ph.code + '/settings/'; run(update(ref(db), { [s + 'set']: +v || null, [s + 'only']: v === 'own' ? true : null })); closeSheet(); }; });
}
function customSheet() {
  let kind = 'pos';
  $over.innerHTML = '<div class="veil" id="cq"><div class="sheet"><div class="top"><span>أسئلة عائلتنا</span><button class="mini" id="cx">تم</button></div><p style="margin:8px 0 14px;color:var(--soft);font-size:15px;line-height:1.6">أضف أسئلة خاصة بكم، وستدخل في الجولة القادمة مع أسئلة اللعبة. لا يراها أحد غيرك قبل اللعب.</p>' +
    '<div class="cf"><textarea class="field" id="ct" maxlength="110" rows="2" placeholder="مثال: أول من يهرب عند غسل الأطباق"></textarea><div class="seg" id="ck"><button type="button" data-c="pos" class="on">إيجابي 😇</button><button type="button" data-c="neg">سلبي 😈</button></div><input class="field" id="cl" maxlength="26" placeholder="اللقب (اختياري)، مثال: ملك الأطباق"><div class="err" id="ce"></div><button class="btn green" id="ca">إضافة السؤال</button></div><div id="clist"></div></div></div>';
  $('cx').onclick = closeSheet; $('cq').onclick = e => { if (e.target.id === 'cq') closeSheet(); };
  document.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { kind = b.dataset.c; document.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); }; });
  $('ca').onclick = () => {
    const t = $('ct').value.trim().replace(/\s+/g, ' '), l = $('cl').value.trim(); if (t.length < 4) { $('ce').textContent = 'اكتب السؤال أولاً'; return; }
    if (ph.st.custom.some(q => q.t === t)) { $('ce').textContent = 'هذا السؤال مضاف من قبل'; return; } if (ph.st.custom.length >= 40) { $('ce').textContent = 'الحد الأقصى 40 سؤالاً خاصاً'; return; }
    const q = { t, k: kind, l }; run(set(push(R('rooms/' + ph.code + '/custom')), q)); store.set(CQ, JSON.stringify(savedQs().filter(x => x.t !== t).concat(q).slice(-40))); $('ct').value = ''; $('cl').value = ''; $('ce').textContent = ''; $('ct').focus();
  };
  customList();
}
function customList() {
  const box = $('clist'); if (!box) return; const st = ph.st, have = st.custom, old = savedQs().filter(q => !have.some(x => x.t === q.t));
  box.innerHTML = (old.length ? '<button class="btn light" id="cr" style="margin-top:12px;border:2px solid var(--line)">استعادة أسئلتي السابقة (' + old.length + ')</button>' : '') +
    (have.length ? '<h3>المضافة (' + have.length + ')</h3>' + have.map(q => '<div class="cqr"><span>' + (q.k === 'neg' ? '😈' : '😇') + '</span><div>' + esc(q.t) + (q.l ? '<small>' + esc(q.l) + '</small>' : '') + '</div><button class="mini bad" data-del="' + esc(q.id) + '">حذف</button></div>').join('') +
      '<h3>عند اللعب</h3><div class="seg"><button type="button" data-o="" class="' + ((st.settings || {}).only ? '' : 'on') + '">مع أسئلة اللعبة</button><button type="button" data-o="1" class="' + ((st.settings || {}).only ? 'on' : '') + '">أسئلتنا فقط</button></div>' : '');
  if ($('cr')) $('cr').onclick = () => { const up = {}; old.slice(0, 40 - have.length).forEach(q => { up['rooms/' + ph.code + '/custom/' + push(R('rooms/' + ph.code + '/custom')).key] = { t: q.t, k: q.k, l: q.l || '' }; }); run(update(ref(db), up)); };
  box.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { const q = have.filter(x => x.id === b.dataset.del)[0]; if (q) store.set(CQ, JSON.stringify(savedQs().filter(x => x.t !== q.t))); run(remove(R('rooms/' + ph.code + '/custom/' + b.dataset.del))); }; });
  box.querySelectorAll('[data-o]').forEach(b => { b.onclick = () => run(set(R('rooms/' + ph.code + '/settings/only'), b.dataset.o ? true : null)); });
}
// ----- بطاقة العائلة: صورة واحدة بكل الألقاب -----
function loadImg(src) { return new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }
async function familyCard(st, L) {
  const n = L.length, cols = n > 8 ? 3 : n === 1 ? 1 : 2, W = 1080, pad = 40, gap = 30, w = n === 1 ? 640 : (W - pad * 2 - gap * (cols - 1)) / cols, u = w / 40, ch = 37 * u, rowH = ch + 6 * u + gap, rows = Math.ceil(n / cols), top = 230, H = Math.round(top + rows * rowH + 70);
  if (document.fonts) await Promise.all(['900 40px Rubik', '700 40px Rubik', '600 40px Outfit'].map(f => document.fonts.load(f, 'ألقاب 9.7').catch(() => {})));
  const pics = await Promise.all(L.map(x => { const p = P(st, x.p); return okPhoto(p.photo) ? loadImg(p.photo) : null; }));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const F = (wt, s, f) => { g.font = wt + ' ' + s + 'px ' + (f || 'Rubik') + ', sans-serif'; }, circ = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); };
  const box = (x, y, bw, bh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + bw, y, x + bw, y + bh, r); g.arcTo(x + bw, y + bh, x, y + bh, r); g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + bw, y, r); g.closePath(); };
  const line = (t, x, y, wt, s, max, f) => { do { F(wt, s, f); s -= 1; } while (g.measureText(t).width > max && s > 10); g.fillText(t, x, y); };
  g.fillStyle = '#4a1fa3'; g.fillRect(0, 0, W, H); circ(120, 60, 420, '#421993'); circ(W - 60, H - 120, 480, '#421993');
  g.fillStyle = '#fff'; line('ألقاب العائلة 🏆', W / 2, 100, 900, 84, W - 80); g.globalAlpha = .85; let day = ''; try { day = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); } catch (e) {} line(day, W / 2, 176, 500, 34, W - 80); g.globalAlpha = 1;
  L.forEach((x, i) => {
    const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), k = i - r * cols, x0 = (W - (inRow * w + (inRow - 1) * gap)) / 2 + (inRow - 1 - k) * (w + gap), y0 = top + r * rowH, cxx = x0 + w / 2, T = titleOf(st, x), p = P(st, x.p), R0 = 8 * u, cy = y0 + 12.2 * u;
    g.fillStyle = '#fff'; box(x0, y0, w, ch, 1.6 * u); g.fill(); g.save(); box(x0, y0, w, ch, 1.6 * u); g.clip(); g.fillStyle = T.k === 'neg' ? '#7c6a12' : T.k === 'pos' ? '#1c6fe0' : '#2c0f6b'; g.fillRect(x0, y0, w, 13 * u); circ(x0 + 3 * u, y0 + 2 * u, 11 * u, 'rgba(255,255,255,.12)'); g.restore();
    circ(cxx, cy, R0 + .8 * u, '#fff'); circ(cxx, cy, R0, COLORS[(p.color | 0) % COLORS.length]);
    if (pics[i]) { g.save(); g.beginPath(); g.arc(cxx, cy, R0, 0, 6.2832); g.clip(); g.drawImage(pics[i], cxx - R0, cy - R0, R0 * 2, R0 * 2); g.restore(); } else { F(400, 9.4 * u); g.fillStyle = '#000'; g.fillText(p.emoji || '🙂', cxx, cy + .5 * u); }
    g.fillStyle = '#26203a'; line(p.name, cxx, y0 + 23.6 * u, 700, 3.3 * u, w * .9); g.fillStyle = T.k === 'neg' ? '#6b5a0c' : T.k === 'pos' ? '#1453ab' : '#4a1fa3'; line(T.title, cxx, y0 + 28.4 * u, 900, 4.4 * u, w * .92);
    if (T.q) { const yy = y0 + ch, s = fmt(x.s); circ(cxx, yy, 6 * u, '#fff'); circ(cxx, yy, 5.4 * u, scoreColor(x.s, T.k)); g.fillStyle = '#fff'; g.direction = 'ltr'; F(600, 5.6 * u, 'Outfit'); g.fillText(s, cxx, yy + .35 * u); g.direction = 'rtl'; }
  });
  g.fillStyle = 'rgba(255,255,255,.7)'; line('\u200eFamily Feud: Cards!\u200e', W / 2, H - 40, 700, 28, W);
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}
const cardOf = st => (st.turn.phase === 'final' ? st.turn.L : st.cards) || [];
const cardHtml = st => (cardOf(st).length ? '<div id="fc" class="fcard"><div class="lab" style="text-align:center">بطاقة العائلة للذكرى</div><div class="fc-w">نجهّز الصورة…</div></div>' : '');
let cardMemo = null;
async function showCard(st) {
  const L = cardOf(st), sig = JSON.stringify(L) + L.map(x => P(st, x.p).name + (P(st, x.p).photo || '').length); if (!$('fc')) return;
  try { if (!cardMemo || cardMemo.sig !== sig) { const blob = await familyCard(st, L); if (cardMemo) URL.revokeObjectURL(cardMemo.url); cardMemo = { sig, blob, url: URL.createObjectURL(blob) }; } } catch (e) { console.error(e); if ($('fc')) $('fc').remove(); return; }
  const box = $('fc'); if (!box) return; const m = cardMemo, file = typeof File === 'function' ? new File([m.blob], 'family-titles.png', { type: 'image/png' }) : null; let can = false; try { can = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) {}
  box.querySelector('.fc-w').outerHTML = '<img alt="بطاقة ألقاب العائلة" src="' + m.url + '">' + (can ? '<button class="btn" id="fs">حفظ أو مشاركة الصورة</button>' : '<a class="btn" id="fs" download="family-titles.png" href="' + m.url + '">تنزيل الصورة</a>');
  if (can) $('fs').onclick = () => navigator.share({ files: [file] }).catch(() => {});
}
// ----- جولة التقدير على الهاتف: مرآتك الكاملة (لك وحدك) -----
function mirrorHtml(st, p) {
  const M = mirror(st, p); if (!M.A.length) return ''; const c = v => 'calc((100% - 16px)*' + v / 10 + ')';
  return '<div class="panel mir"><div class="lab">مرآتك الكاملة، لا تظهر إلا على هاتفك</div><div class="ml"><span class="d1"></span> ' + (she(st, p) ? 'كما ترين نفسك' : 'كما ترى نفسك') + '<span class="d2"></span> كما يراك الآخرون</div>' +
    M.A.sort((a, b) => a.q - b.q).map(x => '<div class="mr"><div class="t">' + trait(st, x.q)[0] + ' ' + trait(st, x.q)[1] + '<b class="num">' + fmt(x.me) + '</b><b class="num o">' + fmt(x.ot) + '</b></div><div class="ln"><i style="left:' + c(x.ot) + '" class="d2"></i><i style="left:' + c(x.me) + '" class="d1"></i></div></div>').join('') + '</div>';
}
// ----- لوحة المضيف -----
function closeSheet() { $over.innerHTML = ''; }
function hostSheet() {
  const st = ph.st, T = st && st.turn; if (!T || st.hostPid !== ph.pid) return closeSheet();
  const code = ph.code, past = Object.keys(st.results || {}).map(Number).sort((a, b) => b - a), old = $('sheet'), keep = old ? old.scrollTop : 0, B = (id, c, t) => '<button class="btn ' + c + '" id="' + id + '">' + t + '</button>';
  const html = '<div class="veil" id="sv"><div class="sheet" id="sheet"><div class="top"><span>لوحة المضيف</span><button class="mini" id="sx">إغلاق</button></div><div style="height:14px"></div>' +
    (T.paused ? B('h1', 'green', 'متابعة اللعبة') : T.phase === 'question' ? B('h2', '', 'إيقاف مؤقت') + B('h3', 'yellow', 'كشف النتيجة الآن') + B('h4', 'dark', 'تخطي هذا السؤال') : T.phase === 'reveal' ? B('h2', '', 'إيقاف مؤقت') : T.phase === 'stats' ? B('h7', 'dark', 'تخطي إلى الألقاب') : T.phase === 'sq' ? B('h2', '', 'إيقاف مؤقت') + B('h8', 'yellow', 'الصفة التالية دون انتظار') + B('h9', 'dark', 'إنهاء الجولة وعرض النتائج') : T.i < (T.L || []).length ? (T.phase === 'sr' ? B('h10', 'dark', 'تخطي إلى نهاية الجولة') : B('h6', 'dark', 'تخطي إلى كل البطاقات')) : '') +
    '<h3>مؤقت السؤال (من السؤال القادم)</h3>' + timerSeg(st) +
    '<h3>اللاعبون</h3><div class="plist" style="max-width:none;border:1px solid var(--line)">' + Object.keys(st.players).map(id => '<div class="prow">' + faceHtml(P(st, id)) + '<div class="nm">' + esc(P(st, id).name) + '</div>' + (id === ph.pid ? '👑' : (isBot(st, id) ? '' : '<button class="mini" data-h="' + id + '">اجعله المضيف</button>') + (['question', 'reveal', 'lobby'].indexOf(T.phase) < 0 ? '' : '<button class="mini bad" data-k="' + id + '">إزالة</button>')) + '</div>').join('') + '</div>' +
    (past.length && !T.paused && T.phase !== 'sq' && T.phase !== 'sr' ? '<h3>إعادة عرض نتيجة سابقة</h3>' + past.map(q => '<button class="qpast" data-q="' + q + '"><b class="num">' + (q + 1) + '</b> · ' + esc(qAt(st, q).t) + '</button>').join('') : '') +
    (T.phase === 'question' || (T.phase === 'reveal' && !T.back) ? '<h3>إنهاء</h3>' + B('h5', 'red', 'إنهاء الأسئلة وعرض الألقاب') : '') + '</div></div>';
  if (old && ph.sheet === html) return; ph.sheet = html; $over.innerHTML = html; $('sheet').scrollTop = keep; const on = (id, fn) => { if ($(id)) $(id).onclick = () => { closeSheet(); fn(); }; };
  $('sx').onclick = closeSheet; $('sv').onclick = e => { if (e.target.id === 'sv') closeSheet(); };
  on('h1', () => run(resume(code))); on('h2', () => run(pause(code))); on('h3', () => { if (confirm('كشف النتيجة دون انتظار الباقين؟')) run(reveal(code, ph.st)); }); on('h4', () => run(skip(code, ph.st))); on('h6', () => run(allTitles(code))); on('h7', () => run(toTitles(code, ph.st))); on('h8', () => run(nextTrait(code, ph.st))); on('h9', () => run(nextTrait(code, ph.st, true))); on('h10', () => run(nextMirror(code, ph.st, true)));
  on('h5', () => { if (confirm('إنهاء الأسئلة الآن وعرض الألقاب؟')) run(endNow(code, ph.st)); });
  bindTimer(); bindKick();
  document.querySelectorAll('[data-h]').forEach(b => { b.onclick = () => { if (confirm('نقل الاستضافة إلى «' + P(st, b.dataset.h).name + '»؟')) run(set(R('rooms/' + code + '/hostPid'), b.dataset.h)); }; });
  document.querySelectorAll('[data-q]').forEach(b => { b.onclick = () => { closeSheet(); run(replay(code, ph.st, b.dataset.q)); }; });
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
