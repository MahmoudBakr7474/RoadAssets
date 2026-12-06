// نشر Apps Script من GitHub Actions — بلا محرّر وبلا لابتوب.
//
//   node tools/apps-script-ci.js check    قراءة فقط: هل الاعتماد يعمل؟ وهل المنشور = الريبو؟
//   node tools/apps-script-ci.js deploy   push ثم تحديث النشر نفسه الذي يخاطبه التطبيق، ثم التحقق
//
// النشر المقصود يُستخرج من ENDPOINT في web/config.js — لا من رقم مكتوب هنا.
// فلا يتكرر خطأ «نشرت ولم يتغيّر شيء» مع 16 نشراً متشابهاً في المحرّر.
//
// الريبو عام وسجلات Actions تُقرأ للجميع: لا يُطبع هنا أي سطر من الكود الحيّ،
// فقط أرقام المواضع المختلفة. والاعتماد يُكتب لملف مؤقت ولا يُطبع أبداً.
//
// يحتاج: clasp 3 على PATH (أو CLASP_BIN)، والسر CLASPRC_JSON = محتوى ~/.clasprc.json

'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'apps-script');
const CLASP = process.env.CLASP_BIN || 'clasp';
// للاختبار: رابط بديل لفحص /exec الحيّ
const PROBE_URL = process.env.PROBE_URL || '';
const PROBE_TRIES = Number(process.env.PROBE_TRIES || 6);
const PROBE_WAIT_MS = Number(process.env.PROBE_WAIT_MS || 10000);
// قائمة النشرات تتأخر عن التحديث: أول نشر حقيقي رآها على النسخة السابقة
// لحظة أن أكّد update-deployment الجديدة
const LIST_TRIES = Number(process.env.LIST_TRIES || 9);
const LIST_WAIT_MS = Number(process.env.LIST_WAIT_MS || 10000);

// ---------------- مخرجات تُقرأ من واجهة GitHub ومن الـ API ----------------

const inActions = !!process.env.GITHUB_ACTIONS;
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s) => esc(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function annotate(level, title, msg) {
  if (inActions) console.log('::' + level + ' title=' + escProp(title) + '::' + esc(msg));
  else console.log('[' + level + '] ' + title + ' — ' + msg);
}
function summary(md) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
}
function fail(title, msg) {
  annotate('error', title, msg);
  summary('### ❌ ' + title + '\n\n' + msg + '\n');
  process.exit(1);
}

// ---------------- الإعدادات من الريبو نفسه ----------------

function readConfig() {
  const scriptId = JSON.parse(fs.readFileSync(path.join(SRC, '.clasp.json'), 'utf8')).scriptId;
  const cfg = fs.readFileSync(path.join(ROOT, 'web', 'config.js'), 'utf8');
  const endpoint = (cfg.match(/ENDPOINT:\s*'([^']+)'/) || [])[1];
  const deploymentId = endpoint && (endpoint.match(/\/macros\/s\/([^/]+)\/exec/) || [])[1];
  const code = fs.readFileSync(path.join(SRC, 'Code.gs'), 'utf8');
  const serverVersion = Number((code.match(/var SERVER_VERSION\s*=\s*(\d+)/) || [])[1]);
  if (!scriptId) fail('إعداد ناقص', 'لا يوجد scriptId في apps-script/.clasp.json');
  if (!deploymentId) fail('إعداد ناقص', 'لم أجد رابط /macros/s/<ID>/exec في ENDPOINT داخل web/config.js');
  return { scriptId, endpoint, deploymentId, serverVersion };
}

function writeAuth() {
  const raw = (process.env.CLASPRC_JSON || '').trim();
  if (!raw) {
    fail('السر CLASPRC_JSON غير موجود',
      'أضفه من Settings ← Secrets and variables ← Actions، وقيمته محتوى ملف .clasprc.json في مجلد المستخدم على جهازك.');
  }
  try { JSON.parse(raw); } catch (e) {
    fail('السر CLASPRC_JSON ليس JSON صالحاً', 'انسخ محتوى ملف .clasprc.json كاملاً من أول { إلى آخر }.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clasp-auth-'));
  const file = path.join(dir, '.clasprc.json');
  fs.writeFileSync(file, raw, { mode: 0o600 });
  // يُمسح مع أي خروج، حتى من fail() التي تنهي العملية فوراً
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return file;
}

// ---------------- clasp ----------------

let AUTH = '';

function clasp(args, cwd) {
  try {
    const full = ['--auth', AUTH, '--json'].concat(args);
    // CLASP_BIN بامتداد .js يُشغَّل بـ node — للاختبار بـ clasp مزيّف على أي نظام
    const out = /\.js$/.test(CLASP)
      ? execFileSync(process.execPath, [CLASP].concat(full), opts(cwd))
      : execFileSync(CLASP, full, opts(cwd));
    return parseJson(out);
  } catch (e) {
    const why = ((e.stderr || '') + (e.stdout || '')).trim() || e.message;
    fail('clasp ' + args[0] + ' فشل', explain(why));
  }
}

function opts(cwd) {
  return { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 };
}

function parseJson(out) {
  const s = out.trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { /* قد يسبقه سطر نصي */ }
  const i = s.search(/^[\[{]/m);
  if (i >= 0) { try { return JSON.parse(s.slice(i)); } catch (e) { /* يُعاد كنص */ } }
  return s;
}

/** رسائل Google المختصرة إلى ما يجب فعله */
function explain(why) {
  if (/invalid_grant/.test(why)) {
    return why + '\n\nالاعتماد انتهى أو أُلغي. على جهازك: clasp login، ثم انسخ .clasprc.json من جديد إلى السر CLASPRC_JSON.';
  }
  if (/invalid_client|No credentials/.test(why)) {
    return why + '\n\nمحتوى السر CLASPRC_JSON ليس اعتماد clasp سليماً. انسخ الملف كاملاً كما هو.';
  }
  if (/User has not enabled the Apps Script API/i.test(why)) {
    return why + '\n\nفعّل Apps Script API من https://script.google.com/home/usersettings';
  }
  return why;
}

function listDeployments() {
  const list = clasp(['list-deployments'], SRC);
  if (!Array.isArray(list)) fail('رد غير متوقع من clasp', 'list-deployments لم يُرجع قائمة: ' + String(list).slice(0, 300));
  return list;
}

function findDeployment(cfg) {
  const list = listDeployments();
  const d = list.find((x) => x.deploymentId === cfg.deploymentId);
  if (!d) {
    fail('النشر الذي يخاطبه التطبيق غير موجود في المشروع',
      'المعرّف من web/config.js: ' + cfg.deploymentId + '\nالمشروع فيه ' + list.length + ' نشراً ليس بينها هذا. ' +
      'هل السر لحساب آخر، أو تغيّر scriptId في apps-script/.clasp.json؟');
  }
  return d;
}

/** يسحب نسخة (أو HEAD) إلى مجلد مؤقت ويعيد الملفات باسمها بلا امتداد */
function pull(cfg, versionNumber) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clasp-pull-'));
  fs.writeFileSync(path.join(dir, '.clasp.json'), JSON.stringify({ scriptId: cfg.scriptId, rootDir: '.' }));
  clasp(versionNumber ? ['pull', '--versionNumber', String(versionNumber)] : ['pull'], dir);
  return readFiles(dir);
}

function readFiles(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (!fs.statSync(full).isFile()) continue;
    out[path.parse(name).name] = { name, file: full, text: fs.readFileSync(full, 'utf8') };
  }
  return out;
}

// ---------------- المقارنة: مواضع فقط، بلا محتوى ----------------

const normCode = (s) => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');
function canonJson(s) {
  const sort = (v) => Array.isArray(v) ? v.map(sort)
    : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sort(v[k]), o), {})
      : v;
  try { return JSON.stringify(sort(JSON.parse(s))); } catch (e) { return normCode(s); }
}

/** أرقام أسطر الريبو التي تختلف — من diff -U0 دون نقل أي سطر */
function changedRanges(remoteText, localText) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-'));
  const a = path.join(dir, 'remote'), b = path.join(dir, 'local');
  fs.writeFileSync(a, normCode(remoteText) + '\n');
  fs.writeFileSync(b, normCode(localText) + '\n');
  let out = '';
  try { execFileSync('diff', ['-U0', a, b], { encoding: 'utf8' }); } catch (e) { out = e.stdout || ''; }
  const ranges = [];
  for (const m of out.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]), len = m[2] === undefined ? 1 : Number(m[2]);
    ranges.push(len === 0 ? 'بعد ' + start : len === 1 ? String(start) : start + '-' + (start + len - 1));
  }
  return ranges;
}

function compare(remote) {
  const local = readFiles(SRC);
  const lines = [];
  for (const stem of Object.keys(local)) {
    const l = local[stem], r = remote[stem];
    if (!r) { lines.push(l.name + ': غير موجود هناك'); continue; }
    const isJson = l.name.endsWith('.json');
    const same = isJson ? canonJson(l.text) === canonJson(r.text) : normCode(l.text) === normCode(r.text);
    if (same) continue;
    if (isJson) { lines.push(l.name + ': مختلف'); continue; }
    const rg = changedRanges(r.text, l.text);
    const shown = rg.slice(0, 15).join('، ') + (rg.length > 15 ? ' … و' + (rg.length - 15) + ' غيرها' : '');
    lines.push(l.name + ': ' + rg.length + ' موضع مختلف — أسطر الريبو: ' + shown);
  }
  for (const stem of Object.keys(remote)) {
    if (!local[stem]) lines.push(remote[stem].name + ': موجود هناك وليس في الريبو');
  }
  return { same: lines.length === 0, lines };
}

// ---------------- الرابط الحيّ ----------------

async function probe(cfg) {
  const base = PROBE_URL || cfg.endpoint;
  // diag: جرد عمود الصورة. والطلب نفسه يُكمل تحويل الجدول إن كان أقدم من الكود
  const url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'diag=1';
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    let j;
    try { j = JSON.parse(text); } catch (e) { return { error: 'HTTP ' + res.status + ' — الرد ليس JSON' }; }
    // لا عدد الصفوف ولا معرّفات الملفات في سجل عام: الخطأ يُطبع بلا معرّفات
    return {
      ok: !!j.ok, version: j.version, layout: j.layout, photos: j.photos || null,
      photoError: String(j.photoError || '').replace(/[A-Za-z0-9_-]{20,}/g, '…').slice(0, 300),
    };
  } catch (e) {
    return { error: e.message };
  }
}

/** «10/11» تعني: الجدول على شكل النسخة 10 والكود 11 — لم يكتمل تحويله */
function layoutDone(p) {
  const m = String(p.layout || '').match(/^(\d+)\/(\d+)$/);
  return !!m && m[1] === m[2];
}

function census(p) {
  const c = p.photos;
  if (!c) return '';
  return 'عمود الصورة: ' + c.images + ' صورة فعلية، ' + c.formulas + ' صيغة IMAGE، ' +
    c.text + ' نص بدل الصورة، ' + c.empty + ' فارغة' +
    (c.lastPhotoKB ? '\nآخر صورة في Drive: ' + c.lastPhotoKB + ' ك.ب' : '');
}

function liveLine(p) {
  return 'version ' + p.version + '، layout ' + p.layout + (p.photos ? '\n' + census(p) : '') +
    (p.photoError ? '\nآخر خطأ صورة: ' + p.photoError : '');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- الأوامر ----------------

async function check(cfg) {
  const d = findDeployment(cfg);
  annotate('notice', 'الاعتماد يعمل',
    'النشر الذي يخاطبه التطبيق على النسخة ' + d.versionNumber + (d.description ? ' — ' + d.description : ''));

  const live = compare(pull(cfg, d.versionNumber));
  if (live.same) annotate('notice', 'المنشور = الريبو', 'النسخة ' + d.versionNumber + ' مطابقة لملفات apps-script/');
  else annotate('warning', 'المنشور يختلف عن الريبو', 'النسخة ' + d.versionNumber + ':\n' + live.lines.join('\n'));

  const head = compare(pull(cfg));
  if (head.same) annotate('notice', 'المحرّر = الريبو', 'آخر كود محفوظ في المحرّر (HEAD) مطابق للريبو');
  else annotate('warning', 'المحرّر يختلف عن الريبو', 'آخر كود محفوظ في المحرّر (HEAD):\n' + head.lines.join('\n'));

  const p = await probe(cfg);
  if (p.error) annotate('warning', 'الرابط الحي لم يرد', p.error);
  else annotate(p.version === cfg.serverVersion && layoutDone(p) && !p.photoError ? 'notice' : 'warning',
    'الرابط الحي', '(الريبو ' + cfg.serverVersion + ') ' + liveLine(p));

  summary([
    '### فحص Apps Script',
    '',
    '| | |', '|---|---|',
    '| النشر | `' + cfg.deploymentId.slice(0, 12) + '…` على النسخة ' + d.versionNumber + ' |',
    '| المنشور مقابل الريبو | ' + (live.same ? '✅ مطابق' : '⚠️ ' + live.lines.join('<br>')) + ' |',
    '| المحرّر مقابل الريبو | ' + (head.same ? '✅ مطابق' : '⚠️ ' + head.lines.join('<br>')) + ' |',
    '| الرابط الحي | ' + (p.error ? '⚠️ ' + p.error : liveLine(p).replace(/\n/g, '<br>')) + ' |',
  ].join('\n'));
}

async function deploy(cfg) {
  // قبل أي كتابة: النشر المقصود موجود فعلاً
  const before = findDeployment(cfg);

  clasp(['push', '--force'], SRC);

  const sha = (process.env.GITHUB_SHA || git(['rev-parse', 'HEAD'])).slice(0, 7);
  const description = (sha + ' ' + git(['log', '-1', '--format=%s'])).slice(0, 100);
  const res = clasp(['update-deployment', cfg.deploymentId, '--description', description], SRC);
  const version = res && res.versionNumber;
  if (!version) fail('رد غير متوقع من clasp', 'update-deployment لم يُرجع رقم نسخة');

  // التحقق ١: النشر نفسه صار على النسخة الجديدة — ننتظر القائمة قبل الحكم
  let after;
  for (let i = 0; i < LIST_TRIES; i++) {
    after = findDeployment(cfg);
    if (after.versionNumber === version) break;
    if (i < LIST_TRIES - 1) await sleep(LIST_WAIT_MS);
  }
  if (after.versionNumber !== version) {
    fail('النشر لم يتحدّث', 'المتوقع النسخة ' + version + ' والموجود ' + after.versionNumber +
      ' بعد ' + Math.round(LIST_TRIES * LIST_WAIT_MS / 1000) + ' ثانية');
  }
  // التحقق ٢: محتوى النسخة الجديدة = الريبو حرفياً
  const cmp = compare(pull(cfg, version));
  if (!cmp.same) fail('النسخة المنشورة لا تطابق الريبو', cmp.lines.join('\n'));

  // التحقق ٣: الرابط الذي يفتحه التطبيق يرد بنسخة الخادم الصحيحة،
  // والجدول اكتمل تحويله إلى شكل النسخة الجديدة (كل طلب يُكمل جزءاً منه)
  let p;
  for (let i = 0; i < PROBE_TRIES; i++) {
    p = await probe(cfg);
    if (!p.error && p.ok && p.version === cfg.serverVersion && layoutDone(p)) break;
    if (i < PROBE_TRIES - 1) await sleep(PROBE_WAIT_MS);
  }
  if (p.error || !p.ok || p.version !== cfg.serverVersion) {
    fail('نُشر، لكن الرابط الحي لا يرد كما يجب',
      'النسخة ' + version + ' على النشر الصحيح، لكن /exec ' +
      (p.error ? 'لم يرد: ' + p.error : 'يرد بـ version ' + p.version + ' والمتوقع ' + cfg.serverVersion));
  }
  if (!layoutDone(p)) {
    annotate('warning', 'الجدول لم يكتمل تحويله', 'الكود منشور، والجدول ما زال على شكل أقدم. ' +
      'يكتمل مع كل فتح للتطبيق أو سجل جديد، أو من القائمة «إصلاح مقاس الصور».\n' + liveLine(p));
  }
  if (p.photoError) annotate('warning', 'خطأ في بناء صورة', p.photoError);

  annotate('notice', 'تم النشر والتحقق',
    'النسخة ' + before.versionNumber + ' ← ' + version + ' — ' + description +
    '\nالمحتوى مطابق للريبو، والرابط الحي يرد: ' + liveLine(p));
  summary([
    '### ✅ تم نشر Apps Script',
    '',
    '| | |', '|---|---|',
    '| النسخة | ' + before.versionNumber + ' ← **' + version + '** |',
    '| الوصف | ' + description + ' |',
    '| المحتوى | مطابق للريبو |',
    '| الرابط الحي | ' + liveLine(p).replace(/\n/g, '<br>') + ' |',
  ].join('\n'));
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

// ---------------- التشغيل ----------------

(async () => {
  const mode = process.argv[2];
  if (mode !== 'check' && mode !== 'deploy') {
    console.error('الاستخدام: node tools/apps-script-ci.js check|deploy');
    process.exit(2);
  }
  const cfg = readConfig();
  AUTH = writeAuth();
  if (mode === 'check') await check(cfg);
  else await deploy(cfg);
})().catch((e) => fail('خطأ غير متوقع', e.stack || String(e)));
