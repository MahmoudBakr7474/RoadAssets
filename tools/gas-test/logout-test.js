/* ============================================================
   اختبار تسجيل الخروج:
   - زرار الخروج ورسالة التأكيد نعم/لا
   - «لا» ما تعملش حاجة، و«نعم» تقفل التطبيق
   - السجلات المنتظرة ما تتمسحش
   - وأهم حاجة: ترتفع باسم صاحبها حتى لو دخل زميل تاني
   ============================================================ */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8099';
const OUT = process.env.SP || '.';
const PHOTO = __dirname + '/test-bridge.jpg';

const CFG = `window.CONFIG={ENDPOINT:'https://script.google.com/macros/s/FAKE/exec',
 DIRECTIONS:[{value:'رئيسي',en:'Main'},{value:'عكسي',en:'Opposite'}],
 ASSET_TYPES:[{value:'جسر',en:'Bridge'},{value:'تجمع رمال',en:'Sand'}],
 CONDITIONS:[{value:'سليم',en:'Clear',tone:'good'},{value:'عيب رئيسي',en:'Major',tone:'bad'}],
 GPS_TARGET_ACCURACY_M:8, GPS_MAX_WAIT_S:6, GPS_WARN_ACCURACY_M:30,
 PHOTO_STAMP:true, PHOTO_MAX_EDGE_PX:0, RETRY_EVERY_MIN:2};`;

let pass = 0, fail = 0;
const ok = (c, l, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + l + (x ? '  → ' + x : '')); c ? pass++ : fail++; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, locale: 'ar-EG', timezoneId: 'Africa/Cairo',
    serviceWorkers: 'block', permissions: ['geolocation'],
    geolocation: { latitude: 30.044420, longitude: 31.235712, accuracy: 6 },
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  await page.route('**/config.js', r => r.fulfill({
    contentType: 'application/javascript; charset=utf-8', body: CFG }));

  const USERS = { 'AAAA-1111': 'م. محمود بكر', 'BBBB-2222': 'م. أحمد سمير' };
  let online = true;
  const sent = [];
  await page.route('**/macros/s/**', r => {
    const J = o => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (r.request().method() === 'GET') return J({ ok: true, version: 6 });
    const b = JSON.parse(r.request().postData());
    const name = USERS[b.code];
    if (b.action === 'auth') {
      return name ? J({ ok: true, name: name, version: 6 })
                  : J({ ok: false, revoked: true, error: 'رمز غير صحيح' });
    }
    if (!online) return r.abort('failed');
    if (b.action === 'ping') return J({ ok: true });
    sent.push({ by: name, km: b.record.kmFrom });     // باسم صاحب الرمز المُرسَل
    return J({ ok: true, row: sent.length + 1 });
  });

  const fill = async (km) => {
    await page.fill('#roadNo', '75');
    await page.click('.chip[data-value="رئيسي"]');
    await page.click('.chip[data-value="تجمع رمال"]');
    await page.click('#gpsBtn');
    await page.waitForFunction(() => document.getElementById('lat').value !== '', null, { timeout: 15000 });
    await page.fill('#kmFrom', String(km));
    await page.fill('#kmTo', String(km));
    await page.click('.chip[data-value="عيب رئيسي"]');
    await page.setInputFiles('#photoGallery', PHOTO);
    await page.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent));
  };
  const queued = () => page.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('road-assets', 1);
    rq.onsuccess = () => {
      const g = rq.result.transaction('outbox').objectStore('outbox').getAll();
      g.onsuccess = () => res(g.result.length);
    };
    rq.onerror = () => res(-1);
  }));
  const waitQueued = async (n) => {
    const t0 = Date.now();
    while ((await queued()) < n && Date.now() - t0 < 25000) await page.waitForTimeout(150);
    return (await queued()) >= n;
  };

  // ---------- دخول محمود ----------
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.fill('#gateCode', 'AAAA-1111');
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 10000 });

  console.log('=== 1) الزرار والتأكيد ===');
  ok(await page.isVisible('#logoutBtn'), 'زرار الخروج ظاهر',
     (await page.textContent('#logoutBtn')).trim());
  ok(await page.isHidden('#confirmBox'), 'صندوق التأكيد مقفول في الأول');

  await page.click('#logoutBtn');
  await page.waitForSelector('#confirmBox:not(.is-hidden)', { timeout: 5000 });
  ok(true, 'الضغط فتح التأكيد');
  ok((await page.textContent('.confirm-text')).includes('هل تريد تسجيل الخروج'), 'السؤال ظاهر',
     (await page.textContent('.confirm-text')).trim());
  ok((await page.textContent('#confirmYes')).trim() === 'نعم', 'زرار نعم');
  ok((await page.textContent('#confirmNo')).trim() === 'لا', 'زرار لا');
  ok(await page.isHidden('#confirmNote'), 'مفيش تحذير والطابور فاضي');
  await page.screenshot({ path: OUT + '/50-logout-confirm.png' });

  console.log('');
  console.log('=== 2) «لا» ما تعملش حاجة ===');
  await page.click('#confirmNo');
  await page.waitForTimeout(400);
  ok(await page.isHidden('#confirmBox'), 'الصندوق اتقفل');
  ok(await page.isHidden('#gate'), 'التطبيق لسه مفتوح');
  ok((await page.textContent('#whoami')).includes('محمود'), 'لسه داخل باسمه',
     (await page.textContent('#whoami')).trim());

  console.log('');
  console.log('=== 3) تحذير السجلات المنتظرة ===');
  online = false;
  await fill(10);
  await page.click('#saveBtn');
  ok(await waitQueued(1), 'سجل محمود اتحفظ على الموبايل');

  await page.click('#logoutBtn');
  await page.waitForSelector('#confirmBox:not(.is-hidden)', { timeout: 5000 });
  ok(await page.isVisible('#confirmNote'), 'التحذير ظهر مع وجود سجل منتظر',
     (await page.textContent('#confirmNote')).trim().slice(0, 50) + '…');
  await page.screenshot({ path: OUT + '/51-logout-warn.png' });

  console.log('');
  console.log('=== 4) «نعم» تقفل التطبيق ===');
  await page.click('#confirmYes');
  await page.waitForSelector('#gate:not(.is-hidden)', { timeout: 6000 });
  ok(true, 'رجع لشاشة الرمز');
  ok((await page.evaluate(() => localStorage.getItem('ra.auth'))) === null, 'الجلسة اتمسحت');
  ok((await queued()) === 1, 'السجل المنتظر ما اتمسحش ✓');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  ok(await page.isVisible('#gate'), 'بعد إعادة الفتح: لسه بيطلب رمز');

  console.log('');
  console.log('=== 5) زميل تاني يدخل على نفس الموبايل ===');
  online = true;
  await page.fill('#gateCode', 'BBBB-2222');
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 10000 });
  ok((await page.textContent('#whoami')).includes('أحمد'), 'أحمد دخل',
     (await page.textContent('#whoami')).trim());

  const t0 = Date.now();
  while (sent.length < 1 && Date.now() - t0 < 25000) await page.waitForTimeout(150);
  ok(sent.length === 1, 'السجل المنتظر اترفع');
  ok(sent[0] && sent[0].by === 'م. محمود بكر',
     'اترفع باسم محمود مش أحمد ✓ (ده كان هيبوظ نسبة الشغل)',
     sent[0] ? sent[0].by : 'لا شيء');

  console.log('');
  console.log('أخطاء الكونسول: ' + (errs.length ? errs.join(' | ') : 'لا يوجد'));
  if (errs.length) fail++;
  console.log('');
  console.log(pass + ' نجح، ' + fail + ' فشل');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(2); });
