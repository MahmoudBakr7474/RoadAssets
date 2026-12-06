// اختبار tools/apps-script-ci.js بـ clasp مزيّف وخادم /exec محلي — بلا Google وبلا شبكة.
//   node tools/gas-test/ci-test.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CI = path.join(ROOT, 'tools', 'apps-script-ci.js');
const FAKE = path.join(__dirname, 'fake-clasp.js');

const CODE = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8');
const MANIFEST = fs.readFileSync(path.join(ROOT, 'apps-script', 'appsscript.json'), 'utf8');
const SERVER_VERSION = Number(CODE.match(/var SERVER_VERSION\s*=\s*(\d+)/)[1]);
const DEPLOYMENT_ID = fs.readFileSync(path.join(ROOT, 'web', 'config.js'), 'utf8')
  .match(/\/macros\/s\/([^/]+)\/exec/)[1];
const SECRET = JSON.stringify({ tokens: { default: { type: 'authorized_user', refresh_token: 'TEST-ONLY' } } });

let pass = 0, fail = 0;
const ok = (c, l, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + l + (!c && x ? '\n      → ' + x : '')); c ? pass++ : fail++; };

// ---------------- خادم /exec محلي ----------------
const DONE = { ok: true, version: SERVER_VERSION, layout: '11/11', rows: 12345,
  photos: { images: 6, formulas: 0, text: 0, empty: 0, lastPhotoKB: 431 } };
let liveReply = DONE;
let liveQueue = [];           // ردود متتالية قبل الرجوع إلى liveReply
const liveUrls = [];
const server = http.createServer((req, res) => {
  liveUrls.push(req.url);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(liveQueue.length ? liveQueue.shift() : liveReply));
});

// ---------------- الحالة والتشغيل ----------------
function seed(over) {
  const state = Object.assign({
    deployments: [
      { deploymentId: 'AKfycbOTHER', versionNumber: 2, description: 'نشر آخر' },
      { deploymentId: DEPLOYMENT_ID, versionNumber: 7, description: 'السابق' },
    ],
    versions: { 7: { Code: CODE, appsscript: MANIFEST } },
    head: { Code: CODE, appsscript: MANIFEST },
    calls: [],
  }, over || {});
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fake-state-')), 'state.json');
  fs.writeFileSync(file, JSON.stringify(state));
  return file;
}
const readState = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function run(mode, stateFile, env) {
  return new Promise((resolve) => {
    const e = Object.assign({}, process.env, {
      CLASP_BIN: FAKE, FAKE_STATE: stateFile, CLASPRC_JSON: SECRET,
      PROBE_URL: 'http://127.0.0.1:' + server.address().port + '/exec',
      PROBE_TRIES: '2', PROBE_WAIT_MS: '20', LIST_TRIES: '3', LIST_WAIT_MS: '20',
    }, env || {});
    delete e.GITHUB_ACTIONS; delete e.GITHUB_STEP_SUMMARY;
    for (const k of Object.keys(env || {})) if (env[k] === undefined) delete e[k];
    execFile(process.execPath, [CI, mode], { env: e, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code : 0, out: stdout + stderr });
    });
  });
}

// نسخة من الكود فيها سطر «سرّي» ليتأكد الاختبار أن محتوى الكود الحيّ لا يُطبع أبداً
const MARK = 'SECRET_LIVE_ONLY_LINE_42';
function codeWithChanges() {
  const lines = CODE.split('\n');
  lines.splice(9, 0, '// ' + MARK);
  lines[29] = lines[29] + ' // ' + MARK;
  return lines.join('\n');
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  console.log('=== check: كل شيء مطابق ===');
  {
    const st = seed();
    const r = await run('check', st);
    ok(r.code === 0, 'يخرج بنجاح', r.out);
    ok(/الاعتماد يعمل/.test(r.out) && /النسخة 7/.test(r.out), 'يجد النشر الصحيح من config.js ونسخته');
    ok(/المنشور = الريبو/.test(r.out), 'المنشور مطابق', r.out);
    ok(/المحرّر = الريبو/.test(r.out), 'HEAD مطابق', r.out);
    ok(new RegExp('version ' + SERVER_VERSION).test(r.out), 'يقرأ version من الرابط الحي');
    ok(!/12345/.test(r.out), 'لا يطبع عدد الصفوف من الرابط الحي في سجل عام');
    const s = readState(st);
    ok(!s.calls.some((c) => /^push|^update-deployment/.test(c)), 'check لا يكتب شيئاً', s.calls.join(' | '));
    ok(s.authSeen === SECRET, 'ملف الاعتماد وصل إلى clasp كما هو');
  }

  console.log('\n=== check: المنشور يختلف ===');
  {
    const st = seed({ versions: { 7: { Code: codeWithChanges(), appsscript: MANIFEST } } });
    const r = await run('check', st);
    ok(r.code === 0, 'الاختلاف تقرير لا فشل', r.out);
    ok(/المنشور يختلف عن الريبو/.test(r.out), 'ينبّه للاختلاف');
    ok(/Code\.gs: 2 موضع مختلف/.test(r.out), 'يعدّ المواضع المختلفة', r.out);
    ok(/المحرّر = الريبو/.test(r.out), 'ويفرّق بين المنشور وHEAD');
    ok(!r.out.includes(MARK), 'لا يطبع أي سطر من الكود الحيّ', r.out);
  }

  console.log('\n=== check: manifest بترتيب مفاتيح مختلف ليس اختلافاً ===');
  {
    const m = JSON.parse(MANIFEST);
    const reordered = JSON.stringify(Object.keys(m).reverse().reduce((o, k) => (o[k] = m[k], o), {}));
    const st = seed({ versions: { 7: { Code: CODE.replace(/\n/g, '\r\n') + '\n\n', appsscript: reordered } } });
    const r = await run('check', st);
    ok(/المنشور = الريبو/.test(r.out), 'CRLF وأسطر فارغة في النهاية وترتيب JSON لا تُعدّ اختلافاً', r.out);
  }

  console.log('\n=== check: أعطال الإعداد ===');
  {
    let r = await run('check', seed(), { CLASPRC_JSON: undefined });
    ok(r.code === 1 && /السر CLASPRC_JSON غير موجود/.test(r.out), 'السر غير موجود → رسالة واضحة', r.out);
    r = await run('check', seed(), { CLASPRC_JSON: 'not json' });
    ok(r.code === 1 && /ليس JSON صالحاً/.test(r.out), 'سر تالف → رسالة واضحة', r.out);
    r = await run('check', seed(), { FAKE_FAIL: 'invalid_grant' });
    ok(r.code === 1 && /clasp login/.test(r.out), 'اعتماد منتهٍ → يقول ماذا تفعل', r.out);
    r = await run('check', seed({ deployments: [{ deploymentId: 'AKfycbOTHER', versionNumber: 2 }] }));
    ok(r.code === 1 && /غير موجود في المشروع/.test(r.out), 'النشر غير موجود → فشل', r.out);
  }

  console.log('\n=== deploy: الطريق السليم ===');
  {
    const st = seed({ versions: { 7: { Code: codeWithChanges(), appsscript: MANIFEST } }, head: { Code: 'old', appsscript: MANIFEST } });
    const r = await run('deploy', st);
    const s = readState(st);
    ok(r.code === 0, 'يخرج بنجاح', r.out);
    ok(s.head.Code === CODE, 'push رفع Code.gs من الريبو');
    const d = s.deployments.find((x) => x.deploymentId === DEPLOYMENT_ID);
    ok(d.versionNumber === 8, 'النشر الصحيح صار على نسخة جديدة', JSON.stringify(d));
    ok(s.deployments[0].versionNumber === 2, 'النشر الآخر لم يُلمس');
    ok(s.versions[8].Code === CODE, 'النسخة الجديدة = الريبو');
    ok(/^[0-9a-f]{7} /.test(d.description), 'الوصف يبدأ بمعرّف الـ commit', d.description);
    ok(/تم النشر والتحقق/.test(r.out) && /7 ← 8/.test(r.out), 'يعلن النشر بعد التحقق', r.out);
    ok(s.calls.indexOf(s.calls.find((c) => /^push/.test(c))) < s.calls.indexOf(s.calls.find((c) => /^update-deployment/.test(c))),
      'push قبل update-deployment');
    ok(!fs.readdirSync(os.tmpdir()).some((n) => n.startsWith('clasp-auth-') &&
      fs.existsSync(path.join(os.tmpdir(), n, '.clasprc.json'))), 'ملف الاعتماد يُمسح بعد الانتهاء');
  }

  console.log('\n=== deploy: أعطال تُكشف ولا تُبلع ===');
  {
    let st = seed({ deployments: [{ deploymentId: 'AKfycbOTHER', versionNumber: 2 }] });
    let r = await run('deploy', st);
    ok(r.code === 1 && !readState(st).calls.some((c) => /^push/.test(c)), 'نشر غير موجود → لا push أصلاً', r.out);

    st = seed();
    r = await run('deploy', st, { FAKE_NO_UPDATE: '1' });
    ok(r.code === 1 && /النشر لم يتحدّث/.test(r.out), 'النسخة أُنشئت والنشر لم يتحرك → فشل', r.out);

    st = seed();
    r = await run('deploy', st, { FAKE_LIST_LAG: '2' });
    ok(r.code === 0 && /7 ← 8/.test(r.out), 'قائمة Google متأخرة مرتين → ينتظرها وينجح', r.out);

    liveReply = { ok: true, version: SERVER_VERSION - 1, layout: '9/9' };
    st = seed();
    r = await run('deploy', st);
    ok(r.code === 1 && /الرابط الحي لا يرد كما يجب/.test(r.out), 'الرابط الحي على نسخة قديمة → فشل', r.out);

    liveReply = DONE;
    r = await run('deploy', seed(), { CLASPRC_JSON: undefined });
    ok(r.code === 1 && /غير موجود/.test(r.out), 'بلا سر → فشل قبل أي شيء', r.out);
  }

  console.log('\n=== deploy: تحويل الجدول بعد النشر ===');
  {
    // أول طلب يلاقي الجدول على الشكل القديم، والتاني بعد ما doGet حوّله
    liveQueue = [{ ok: true, version: SERVER_VERSION, layout: '10/11',
      photos: { images: 0, formulas: 6, text: 0, empty: 0 } }];
    liveUrls.length = 0;
    let r = await run('deploy', seed());
    ok(r.code === 0 && !/لم يكتمل/.test(r.out), 'ينتظر لحد ما الجدول يتحوّل', r.out);
    ok(/6 صورة فعلية، 0 صيغة IMAGE/.test(r.out), 'ويعلن الجرد: صفر صيغ', r.out);
    ok(/آخر صورة في Drive: 431 ك\.ب/.test(r.out), 'وحجم آخر صورة في Drive', r.out);
    ok(liveUrls.length === 2 && liveUrls.every((u) => /[?&]diag=1/.test(u)),
      'بيطلب الجرد في كل مرة', liveUrls.join(' '));

    liveReply = { ok: true, version: SERVER_VERSION, layout: '10/11',
      photos: { images: 2, formulas: 4, text: 0, empty: 0 } };
    r = await run('deploy', seed());
    ok(r.code === 0 && /الجدول لم يكتمل تحويله/.test(r.out) && /4 صيغة IMAGE/.test(r.out),
      'ما اكتملش: الكود منشور، والتنبيه ظاهر بالأرقام', r.out);

    liveReply = Object.assign({}, DONE,
      { photoError: 'float → Exception: bad URL https://lh3.googleusercontent.com/d/1lYDuG-OzOOsHDxAiu88M_aiZMlxjT9u=s800' });
    r = await run('deploy', seed());
    ok(/خطأ في بناء صورة/.test(r.out) && !/1lYDuG-OzOOsHDxAiu88M/.test(r.out),
      'خطأ الصورة بيظهر من غير معرّف الملف — السجل عام', r.out);
    liveReply = DONE;
  }

  server.close();
  console.log('\n' + pass + ' نجح، ' + fail + ' فشل');
  process.exit(fail ? 1 : 0);
})();
