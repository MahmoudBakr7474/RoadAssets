/* ============================================================
   فحص شامل على الموقع المنشور والخادم الحيّ.
   يكتب صفوفاً حقيقية في الورقة — للاختبار ثم الحذف.

     NODE_PATH=<...>  SP=<scratch>  CODE=<رمز مهندس>  ADMIN=<رمز مدير>
     node full-live-test.js
   ============================================================ */
const { chromium } = require('playwright');
const fs = require('fs');

const SITE  = process.env.SITE  || 'https://roadassets.vercel.app';
const CODE  = process.env.CODE  || '4VMM-C5HY';
const ADMIN = process.env.ADMIN || '';
const PHOTO = __dirname + '/test-bridge.jpg';
const OUT   = process.env.SP || '.';

let pass = 0, fail = 0;
const bad = [];
const ok = (c, label, extra) => {
  console.log((c ? '  ✓ ' : '  ✗ ') + label + (extra ? '  → ' + extra : ''));
  if (c) pass++; else { fail++; bad.push(label + (extra ? ' → ' + extra : '')); }
};
const head = t => { console.log(''); console.log('=== ' + t + ' ==='); };

const api = async (payload) => {
  const r = await fetch(process.env.ENDPOINT, {
    method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return { _raw: t.slice(0, 120) }; }
};

(async () => {
  process.env.ENDPOINT = (fs.readFileSync('D:/RoadAssets/web/config.js', 'utf8')
    .match(/ENDPOINT:\s*'([^']*)'/) || [])[1];

  // ---------- واجهة الخادم مباشرة ----------
  head('1) واجهة الخادم');
  const g = await (await fetch(process.env.ENDPOINT)).json();
  ok(g.ok === true, 'doGet يرد', JSON.stringify(g));
  ok(g.version === 6, 'نسخة الخادم 6', String(g.version));

  ok((await api({ action: 'auth', code: CODE })).ok === true, 'رمز صحيح مقبول');
  ok((await api({ action: 'auth', code: 'ZZZZ-ZZZZ' })).revoked === true, 'رمز غلط مرفوض');
  ok((await api({ action: 'auth', code: '' })).revoked === true, 'رمز فاضي مرفوض');
  ok((await api({ action: 'auth' })).revoked === true, 'بلا رمز أصلاً مرفوض');

  const variants = [CODE.toLowerCase(), CODE.replace('-', ' '), CODE.replace('-', ''), ' ' + CODE + ' ',
                    CODE.replace(/[0-9]/g, d => String.fromCharCode(0x0660 + +d))];
  for (const v of variants) {
    ok((await api({ action: 'auth', code: v })).ok === true, 'شكل الرمز: ' + JSON.stringify(v));
  }

  head('2) الصلاحيات');
  const adm = await api({ action: 'adminList', code: CODE });
  ok(adm.ok === false, 'المهندس ممنوع من أوامر الإدارة', adm.error);
  ok((await api({ action: 'adminCreate', code: CODE, name: 'اختراق' })).ok === false,
     'المهندس ممنوع من إنشاء حسابات');
  ok((await api({ action: 'adminStatus', code: CODE, target: CODE, status: 'موقوف' })).ok === false,
     'المهندس ممنوع من إيقاف أحد');
  ok((await api({ action: 'حاجة_غريبة', code: CODE })).ok === false, 'أمر غير معروف مرفوض');

  head('3) حدود طلب الصلاحية');
  ok((await api({ action: 'request', name: 'اب' })).ok === false, 'اسم قصير مرفوض');
  ok((await api({ action: 'request', name: '' })).ok === false, 'اسم فاضي مرفوض');
  ok((await api({ action: 'request' })).ok === false, 'بلا اسم مرفوض');

  head('4) حدود كتابة السجل');
  const rec = (over) => Object.assign({
    recordId: 'live-' + Math.random().toString(36).slice(2, 10),
    capturedAt: new Date().toISOString(), roadNo: 'فحص', direction: 'رئيسي',
    assetType: 'جسر', kmFrom: 1, kmTo: 1, condition: 'سليم', notes: '',
    lat: 24.7, lng: 46.7, photoW: 0, photoH: 0,
  }, over || {});
  const send = (r) => api({ action: 'record', code: CODE, record: r, photo: { base64: '', mimeType: 'image/jpeg' } });

  ok((await api({ action: 'record', code: CODE, record: { roadNo: 'x' } })).ok === false,
     'سجل بلا معرّف مرفوض');

  const inj = await send(rec({ notes: '=SUM(1+1)', roadNo: '=1+1' }));
  ok(inj.ok === true, 'سجل فيه معادلة اتقبل', 'صف ' + inj.row);

  const neg = await send(rec({ kmFrom: -50, kmTo: -10 }));
  ok(neg.ok === true, 'أرقام سالبة اتقبلت (بلا شروط)', 'صف ' + neg.row);

  const huge = await send(rec({ kmFrom: 99999, kmTo: 1, notes: 'ن'.repeat(3000) }));
  ok(huge.ok === true, 'أرقام ضخمة + ملاحظة 3000 حرف', 'صف ' + huge.row);

  const dupId = 'dup-' + Date.now();
  const d1 = await send(rec({ recordId: dupId }));
  const d2 = await send(rec({ recordId: dupId }));
  ok(d2.duplicate === true && d2.row === d1.row, 'التكرار ما بيتكتبش مرتين',
     'صف ' + d1.row + ' / ' + d2.row);

  const legacy = await send(rec({ kmFrom: undefined, kmTo: undefined, km: 77 }));
  ok(legacy.ok === true, 'سجل بنسخة تطبيق قديمة (km وحدها)', 'صف ' + legacy.row);

  const noDir = await send(rec({ direction: undefined }));
  ok(noDir.ok === true, 'سجل بلا اتجاه لا يكسر الخادم', 'صف ' + noDir.row);

  // ---------- المتصفح ----------
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    locale: 'ar-EG', timezoneId: 'Africa/Cairo', permissions: ['geolocation'],
    geolocation: { latitude: 24.774265, longitude: 46.738586, accuracy: 6 },
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => {
    const t = m.text();
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|net::ERR_FAILED/.test(t)) errs.push('CONSOLE: ' + t.slice(0, 140));
  });

  head('5) بوابة الدخول');
  await p.goto(SITE + '/', { waitUntil: 'networkidle' });
  ok(await p.isVisible('#gate'), 'التطبيق مقفول قبل الدخول');
  ok(await p.isHidden('#saveBtn'), 'الفورم مخفي');

  await p.fill('#gateCode', 'ZZZZ-ZZZZ');
  await p.click('#gateBtn');
  await p.waitForTimeout(2500);
  ok(await p.isVisible('#gate'), 'رمز غلط ما بيفتحش', (await p.textContent('#gateErr')).trim());

  await p.click('#toRequest');
  ok(await p.isVisible('#viewRequest'), 'شاشة طلب الصلاحية بتفتح');
  await p.click('#toCode');
  ok(await p.isVisible('#viewCode'), 'والرجوع منها شغال');

  head('6) اللغة');
  await p.click('#gateLang');
  await p.waitForTimeout(400);
  ok(await p.getAttribute('html', 'dir') === 'ltr', 'الإنجليزي بيقلب الاتجاه');
  ok((await p.textContent('#gateBtn')).trim() === 'Enter', 'النصوص اتترجمت');
  await p.click('#gateLang');
  await p.waitForTimeout(400);
  ok(await p.getAttribute('html', 'dir') === 'rtl', 'والرجوع للعربي');

  head('7) الدخول والتحقق من الحقول');
  await p.fill('#gateCode', CODE);
  await p.click('#gateBtn');
  await p.waitForSelector('#gate', { state: 'hidden', timeout: 25000 });
  ok(true, 'دخل: ' + (await p.textContent('#whoami')).trim());
  ok(await p.isHidden('#serverWarn'), 'مفيش تحذير نسخة خادم');

  await p.waitForFunction(() => document.getElementById('lat').value !== '', null, { timeout: 25000 });
  ok(true, 'الموقع اتملا تلقائيًا: ' + (await p.textContent('#gpsStatus')).trim());

  await p.click('#saveBtn');
  await p.waitForTimeout(600);
  for (const [id, label] of [['roadNo', 'رقم الطريق'], ['direction', 'الاتجاه'],
                             ['assetType', 'نوع الأصل'], ['km', 'الكيلومتر'],
                             ['condition', 'الحالة'], ['photo', 'الصورة']]) {
    const txt = (await p.textContent('#err-' + id)).trim();
    ok(txt.length > 0, 'الفورم الفاضي بيرفض: ' + label, txt.slice(0, 40));
  }

  module.exports = { p, ctx, browser, ok, head, errs, pass, fail, bad };
  global.__ctx = { p, ctx, browser, errs };
  await require(__dirname + '/full-live-test-part2.js')({ p, ctx, browser, ok, head, errs, SITE, CODE, ADMIN, PHOTO, OUT, api });

  console.log('');
  console.log('أخطاء الكونسول: ' + (errs.length ? errs.slice(0, 6).join(' | ') : 'لا يوجد'));
  if (errs.length) { fail++; bad.push('أخطاء كونسول: ' + errs.length); }
  console.log('');
  console.log('═'.repeat(60));
  console.log(pass + ' نجح، ' + fail + ' فشل');
  if (bad.length) { console.log(''); console.log('اللي فشل:'); bad.forEach(b => console.log('  ✗ ' + b)); }
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.stack || e.message); process.exit(2); });
