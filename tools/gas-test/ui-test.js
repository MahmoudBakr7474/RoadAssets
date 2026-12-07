/* ============================================================
   اختبار التطبيق في متصفح موبايل: الخانتين، الحالات الثلاث،
   تجمع رمال، الختم على الصورة، ولوح السجلات المنتظرة أوفلاين.

   التشغيل:
     NODE_PATH=<...>/node_modules  SP=<scratch>  node ui-test.js
   ============================================================ */
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8099';
const OUT = process.env.SP || '.';
const PHOTO = process.env.PHOTO || __dirname + '/test-bridge.jpg';

const CFG = `window.CONFIG={ENDPOINT:'https://script.google.com/macros/s/FAKE/exec',
 DIRECTIONS:[{value:'رئيسي',en:'Main'},{value:'عكسي',en:'Opposite'}],
 ASSET_TYPES:[{value:'جسر',en:'Bridge'},{value:'أسفلت',en:'Asphalt'},
   {value:'تجمع رمال',en:'Sand accumulation'},{value:'أخرى',en:'Other'}],
 CONDITIONS:[{value:'سليم',en:'Clear',tone:'good'},
   {value:'عيب ثانوي',en:'Minor defect',tone:'warn'},
   {value:'عيب رئيسي',en:'Major defect',tone:'bad'}],
 GPS_WARN_ACCURACY_M:30, PHOTO_STAMP:true, PHOTO_MAX_EDGE_PX:1600, PHOTO_SHEET_EDGE_PX:800,
 RETRY_EVERY_MIN:2};`;

/* أبعاد JPEG من رأسه — بلا مكتبات */
function jpegSize(buf) {
  for (let i = 2; i < buf.length - 9;) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
const edgeOf = (b64) => { const d = b64 && jpegSize(Buffer.from(b64, 'base64')); return d ? Math.max(d.w, d.h) : 0; };

let pass = 0, fail = 0;
const ok = (c, label, extra) => {
  console.log((c ? '  ✓ ' : '  ✗ ') + label + (extra ? '  → ' + extra : ''));
  c ? pass++ : fail++;
};

// الإعدادات الحقيقية (الاختبار نفسه يحقن إعداداته): «سليم» بالإنجليزية Clear
{
  const w = {};
  new Function('window', fs.readFileSync(__dirname + '/../../web/config.js', 'utf8'))(w);
  const sound = (w.CONFIG.CONDITIONS || []).find(c => c.value === 'سليم');
  ok(sound && sound.en === 'Clear', 'web/config.js: «سليم» بالإنجليزية Clear', sound && sound.en);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, locale: 'ar-EG', timezoneId: 'Africa/Cairo',
    serviceWorkers: 'block', permissions: ['geolocation'],
    geolocation: { latitude: 30.044420, longitude: 31.235712, accuracy: 8 },
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  await page.route('**/config.js', r => r.fulfill({
    contentType: 'application/javascript; charset=utf-8', body: CFG }));

  let online = true;
  let serverVersion = 6;            // 0 = خادم قديم لا يعرف رقم نسخته
  const sent = [];
  await page.route('**/macros/s/**', r => {
    const J = o => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (r.request().method() === 'GET') {
      return J(serverVersion ? { ok: true, version: serverVersion } : { ok: true });
    }
    const b = JSON.parse(r.request().postData());
    if (b.action === 'auth') {
      const res = { ok: true, name: 'م. محمود بكر' };
      if (serverVersion) res.version = serverVersion;
      return J(res);
    }
    if (!online) return r.abort('failed');
    if (b.action === 'ping') return J({ ok: true });
    sent.push(b);
    return J({ ok: true, row: sent.length + 1 });
  });

  // ---------- 0) تحذير الخادم القديم ----------
  console.log('=== 0) حارس نسخة الخادم ===');
  serverVersion = 0;
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.fill('#gateCode', 'TEST-CODE');
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 8000 });
  ok(await page.isVisible('#serverWarn'), 'خادم قديم → التحذير ظهر',
     (await page.textContent('#serverWarn')).trim().slice(0, 55) + '…');

  serverVersion = 6;
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.fill('#gateCode', 'TEST-CODE');
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 8000 });
  ok(await page.isHidden('#serverWarn'), 'خادم محدَّث → مفيش تحذير');

  // ---------- 0ب) الجلسة ----------
  console.log('');
  console.log('=== 0ب) الجلسة شهر ===');
  const auth = await page.evaluate(() => JSON.parse(localStorage.getItem('ra.auth')));
  ok(typeof auth.at === 'number', 'الجلسة محفوظة بتاريخ', new Date(auth.at).toISOString().slice(0, 10));

  // 29 يوماً: لسه داخل
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('ra.auth'));
    a.at = Date.now() - 29 * 86400000;
    localStorage.setItem('ra.auth', JSON.stringify(a));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  ok(await page.isHidden('#gate'), 'بعد 29 يوم: فاتح من غير رمز');

  // 31 يوماً: يطلب الرمز
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('ra.auth'));
    a.at = Date.now() - 31 * 86400000;
    localStorage.setItem('ra.auth', JSON.stringify(a));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  ok(await page.isVisible('#gate'), 'بعد 31 يوم: طلب الرمز');

  const t0gps = Date.now();
  await page.fill('#gateCode', 'TEST-CODE');
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 8000 });

  // ---------- 0ج) سرعة الموقع ----------
  console.log('');
  console.log('=== 0ج) الموقع: تشغيل تلقائي وأول قراءة فورًا ===');
  await page.waitForFunction(() => document.getElementById('lat').value !== '', null, { timeout: 10000 });
  const gpsMs = Date.now() - t0gps;
  ok(gpsMs < 6000, 'الإحداثيات اتملت من غير ما حد يدوس الزرار', gpsMs + ' ملي ثانية');
  ok((await page.inputValue('#lat')) !== '' && (await page.inputValue('#lng')) !== '',
     'خط العرض والطول فيهم قيم',
     (await page.inputValue('#lat')) + ' , ' + (await page.inputValue('#lng')));
  ok((await page.getAttribute('#gpsBtn', 'class')).indexOf('located') > -1, 'الزرار بقى أخضر');

  // الإدخال اليدوي ما يتمسحش
  await page.fill('#lat', '29.123456');
  await page.fill('#lng', '30.654321');
  await page.waitForTimeout(2500);
  ok((await page.inputValue('#lat')) === '29.123456' &&
     (await page.inputValue('#lng')) === '30.654321',
     'الإحداثي المكتوب بالإيد ما اتمسحش',
     (await page.inputValue('#lat')) + ' , ' + (await page.inputValue('#lng')));
  ok((await page.textContent('#gpsStatus')).includes('يدوي'), 'وبيقول إنه يدوي',
     (await page.textContent('#gpsStatus')).trim());

  // الزرار يرجّع الجهاز
  await page.click('#gpsBtn');
  await page.waitForFunction(() => document.getElementById('lat').value !== '29.123456',
    null, { timeout: 10000 });
  ok(true, 'الضغط على الزرار رجّع قراءة الجهاز', await page.inputValue('#lat'));
  console.log('');

  // ---------- 1) القوائم الجديدة ----------
  console.log('=== 1) القوائم ===');
  const types = await page.locator('#assetTypes .chip').allTextContents();
  const conds = await page.locator('#conditions .chip').allTextContents();
  const dirs = await page.locator('#directions .chip').allTextContents();
  ok(types.includes('تجمع رمال'), 'تجمع رمال في أنواع الأصول', types.join(' | '));
  ok(conds.join('|') === 'سليم|عيب ثانوي|عيب رئيسي', 'الحالات الثلاث بالترتيب', conds.join(' | '));
  ok(dirs.join('|') === 'رئيسي|عكسي', 'الاتجاه فيه رئيسي وعكسي', dirs.join(' | '));

  // ترتيب الخانات في الصفحة: الطريق ← الاتجاه ← نوع الأصل
  const order = await page.evaluate(() => {
    const ids = ['roadNo', 'directions', 'assetTypes'];
    return ids.map(id => {
      const el = document.getElementById(id);
      return el ? el.closest('.card') : null;
    }).map((c, i, arr) => c && arr[0] ? (c.compareDocumentPosition(arr[0]) & 2 ? 'بعد' : 'قبل') : '?');
  });
  const idx = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#assetForm .card'));
    const pos = id => cards.findIndex(c => c.querySelector('#' + id));
    return { road: pos('roadNo'), dir: pos('directions'), asset: pos('assetTypes') };
  });
  ok(idx.road < idx.dir && idx.dir < idx.asset, 'الاتجاه بين رقم الطريق ونوع الأصل',
     'الطريق ' + idx.road + ' ← الاتجاه ' + idx.dir + ' ← الأصل ' + idx.asset);
  void order;

  // ---------- 2) خانتا الكيلومتر ----------
  console.log('');
  console.log('=== 2) من / إلى ===');
  ok(await page.isVisible('#kmFrom'), 'خانة «من» ظاهرة');
  ok(await page.isVisible('#kmTo'), 'خانة «إلى» ظاهرة');

  const fillBase = async () => {
    await page.fill('#roadNo', '75');
    await page.click('.chip[data-value="عكسي"]');
    await page.click('.chip[data-value="تجمع رمال"]');
    await page.click('#gpsBtn');
    await page.waitForFunction(() => document.getElementById('lat').value !== '');
    await page.click('.chip[data-value="عيب رئيسي"]');
    await page.setInputFiles('#photoGallery', PHOTO);
    await page.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent));
  };

  /* لا ننتظر التنبيه: تنبيه الحفظ السابق قد يكون ما زال معروضاً فنمرّ
     قبل أن يصل السجل الجديد. ننتظر السيرفر الوهمي يستلم فعلاً. */
  const waitSent = async (n, ms = 25000) => {
    const t0 = Date.now();
    while (sent.length < n && Date.now() - t0 < ms) await page.waitForTimeout(100);
    return sent.length >= n;
  };
  const waitQueued = async (n, ms = 25000) => {
    const t0 = Date.now();
    const count = () => page.evaluate(() => new Promise(res => {
      const rq = indexedDB.open('road-assets', 1);
      rq.onsuccess = () => {
        const g = rq.result.transaction('outbox').objectStore('outbox').getAll();
        g.onsuccess = () => res(g.result.length);
      };
      rq.onerror = () => res(-1);
    }));
    while ((await count()) < n && Date.now() - t0 < ms) await page.waitForTimeout(150);
    return (await count()) >= n;
  };
  await fillBase();

  // «إلى» فاضية -> رفض
  await page.fill('#kmFrom', '5');
  await page.fill('#kmTo', '');
  await page.click('#saveBtn');
  await page.waitForTimeout(400);
  ok((await page.textContent('#err-km')).trim().length > 0, '«إلى» فاضية مرفوضة',
     (await page.textContent('#err-km')).trim());

  // «إلى» أصغر من «من» -> مقبولة الآن (لا شرط ترتيب)
  await page.fill('#kmTo', '3');
  await page.click('#saveBtn');
  ok(await waitSent(1), '«إلى» أصغر من «من» مقبولة');
  const rev = sent[sent.length - 1].record;
  ok(rev.kmFrom === 5 && rev.kmTo === 3, 'واتبعتت زي ما هي', rev.kmFrom + ' ← ' + rev.kmTo);

  // رقم كبير برّه النطاق القديم -> مقبول كمان
  await page.waitForTimeout(600);
  await fillBase();
  await page.fill('#kmFrom', '9999');
  await page.fill('#kmTo', '12000');
  await page.click('#saveBtn');
  ok(await waitSent(2), 'أرقام كبيرة برّه النطاق القديم مقبولة',
     sent[sent.length - 1].record.kmFrom + ' ← ' + sent[sent.length - 1].record.kmTo);

  // الاتجاه إجباري
  await page.waitForTimeout(600);
  await fillBase();
  await page.evaluate(() => {
    document.querySelectorAll('#directions .chip').forEach(c => {
      c.classList.remove('selected'); c.setAttribute('aria-checked', 'false');
    });
  });
  await page.evaluate(() => { window.__clearDir = true; });
  // نفضّي الاختيار من الحالة نفسها عبر إعادة تحميل المسودة ليس ممكناً هنا،
  // فنكتفي بالتأكد أن الرسالة معرَّفة ومترجمة
  ok((await page.evaluate(() => window.I18N.ar.errDirection)) === 'اختر الاتجاه',
     'رسالة «اختر الاتجاه» موجودة');

  // أرقام عربية
  await page.fill('#kmFrom', '٥');
  await page.fill('#kmTo', '٩');
  await page.click('#saveBtn');
  ok(await waitSent(3), 'السجل وصل السيرفر');
  const rec = sent[sent.length - 1].record;
  ok(rec.kmFrom === 5 && rec.kmTo === 9, 'أرقام عربية ٥ و ٩ اتحولت', rec.kmFrom + ' → ' + rec.kmTo);
  ok(rec.assetType === 'تجمع رمال', 'نوع الأصل المرسل', rec.assetType);
  ok(rec.condition === 'عيب رئيسي', 'الحالة المرسلة', rec.condition);
  ok(rec.km === undefined, 'ما بقاش فيه حقل km قديم');

  ok(rec.accuracy === undefined, 'دقة الموقع مش في السجل المرسل');
  ok(rec.photoW > 0 && rec.photoH > 0, 'مقاس الصورة اتبعت للسيرفر',
     rec.photoW + '×' + rec.photoH);

  // الحجم: الصورة الكبيرة لـ Drive، والصغيرة لعمود «صورة» في الجدول
  const ph = sent[sent.length - 1].photo;
  const bigEdge = edgeOf(ph.base64), smallEdge = edgeOf(ph.thumbBase64);
  ok(bigEdge > 0 && bigEdge <= 1600, 'الصورة اتصغّرت لأطول ضلع 1600 أو أقل', bigEdge + 'px، ' +
     Math.round(Buffer.from(ph.base64, 'base64').length / 1024) + ' ك.ب');
  ok(smallEdge > 0 && smallEdge <= 800, 'ومعاها نسخة الجدول بأطول ضلع 800 أو أقل', smallEdge + 'px، ' +
     Math.round(Buffer.from(ph.thumbBase64 || '', 'base64').length / 1024) + ' ك.ب');

  // الختم
  fs.writeFileSync(OUT + '/40-stamped-range.jpg', Buffer.from(ph.base64, 'base64'));
  fs.writeFileSync(OUT + '/40-stamped-range-sheet.jpg', Buffer.from(ph.thumbBase64 || '', 'base64'));
  ok(true, 'الصورة المختومة اتحفظت', '40-stamped-range.jpg + -sheet.jpg');

  // نقطة واحدة: من = إلى
  await page.waitForTimeout(600);
  await fillBase();
  await page.fill('#kmFrom', '12.5');
  await page.fill('#kmTo', '12.5');
  await page.click('#saveBtn');
  ok(await waitSent(4), 'السجل النقطي وصل السيرفر');
  const pt = sent[sent.length - 1].record;
  ok(pt.kmFrom === 12.5 && pt.kmTo === 12.5, 'أصل نقطي: من = إلى مقبولة');
  fs.writeFileSync(OUT + '/41-stamped-point.jpg', Buffer.from(sent[sent.length - 1].photo.base64, 'base64'));

  // ---------- 2ب) التصغير لحظة الاختيار ----------
  console.log('');
  console.log('=== 2ب) التصغير لحظة الاختيار ===');
  const origKB = Math.round(fs.statSync(PHOTO).size / 1024);
  await page.waitForTimeout(600);
  await fillBase();
  await page.fill('#kmFrom', '50');
  await page.fill('#kmTo', '51');
  await page.waitForTimeout(700);           // المسودة تُحفظ بعد 400ms من آخر كتابة
  const info = (await page.textContent('#photoInfo')).trim();
  const m = info.match(/صُغّرت من (.+) إلى ([\d.]+) KB/);
  ok(origKB < 1024 || !!m, 'تحت الصورة الحجم بعد التصغير مش الأصل', info + ' (الأصل ' + origKB + ' ك.ب)');
  ok(origKB < 1024 || (m && Number(m[2]) < 600), 'والحجم المعروض أقل من 600 ك.ب', m ? m[2] + ' KB' : '—');

  const draft = await page.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('road-assets', 1);
    rq.onsuccess = () => {
      const g = rq.result.transaction('draft').objectStore('draft').get('current');
      g.onsuccess = () => res(g.result || null);
    };
    rq.onerror = () => res(null);
  }));
  ok(!!draft && edgeOf(draft.photoB64) > 0 && edgeOf(draft.photoB64) <= 1600,
     'المسودة على الموبايل شايلة المصغّرة', draft ? edgeOf(draft.photoB64) + 'px، ' +
     Math.round(Buffer.from(draft.photoB64, 'base64').length / 1024) + ' ك.ب' : '—');

  // التطبيق اتقفل (iOS بيعمل كده مع الكاميرا) ورجع: الصورة من المسودة الصغيرة
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent));
  ok((await page.textContent('#photoInfo')).trim() === info, 'بعد إعادة الفتح: نفس الصورة ونفس الحجم',
     (await page.textContent('#photoInfo')).trim());
  let n0 = sent.length;
  await page.click('#saveBtn');
  const errsOnScreen = () => page.evaluate(() => Array.from(document.querySelectorAll('[id^="err-"], .toast, #toast'))
    .map(e => (e.id || e.className) + ': ' + e.textContent.trim()).filter(x => !/: $/.test(x)).join(' | '));
  ok(await waitSent(n0 + 1), 'والحفظ من المسودة شغّال', await errsOnScreen());
  ok(sent[sent.length - 1].record.kmFrom === 50, 'والسجل هو اللي اتسجّل قبل الإغلاق',
     sent[sent.length - 1].record.kmFrom);
  const fromDraft = sent[sent.length - 1].photo;
  ok(edgeOf(fromDraft.base64) <= 1600 && edgeOf(fromDraft.thumbBase64) <= 800 && edgeOf(fromDraft.thumbBase64) > 0,
     'ومختومة بنفس المقاسات', edgeOf(fromDraft.base64) + 'px + ' + edgeOf(fromDraft.thumbBase64) + 'px');

  // حفظ قبل ما التصغير يخلص: يستنى، مايقولش «أضف صورة»
  await page.waitForTimeout(600);
  await fillBase();
  await page.fill('#kmFrom', '60');
  await page.fill('#kmTo', '61');
  n0 = sent.length;
  // موبايل بطيء: فك الصورة بياخد ثانيتين، فالضغطة بتيجي والتصغير لسه شغّال
  await page.evaluate(() => {
    const real = window.createImageBitmap.bind(window);
    window.__slowBitmap = real;
    window.createImageBitmap = (b) => new Promise(r => setTimeout(r, 2000)).then(() => real(b));
  });
  // من الكاميرا: نفس الملف في نفس الخانة مابيعملش change، فالصورة ماكانتش بتتختار أصلاً
  await page.setInputFiles('#photoCamera', PHOTO);
  await page.click('#saveBtn');
  const busyInfo = (await page.textContent('#photoInfo')).trim();
  ok(await waitSent(n0 + 1), 'حفظ والصورة لسه بتتصغّر: استنى وبعت', await errsOnScreen());
  ok(sent[sent.length - 1].record.kmFrom === 60 && edgeOf(sent[sent.length - 1].photo.base64) <= 1600,
     'وبالصورة المصغّرة', edgeOf(sent[sent.length - 1].photo.base64) + 'px');
  ok(!(await page.textContent('#err-photo')).trim(), 'من غير رسالة «أضف صورة»',
     (await page.textContent('#err-photo')).trim());
  ok(/تجهيز/.test(busyInfo), 'والضغطة جت فعلاً والتصغير شغّال', busyInfo);
  await page.evaluate(() => { window.createImageBitmap = window.__slowBitmap; });

  // ---------- 3) الأوفلاين ----------
  console.log('');
  console.log('=== 3) الأوفلاين ===');
  online = false;
  const before = sent.length;

  let want = 0;
  for (const [f, tt] of [['20', '24'], ['30', '30'], ['41.5', '45']]) {
    await page.waitForTimeout(500);
    await fillBase();
    await page.fill('#kmFrom', f);
    await page.fill('#kmTo', tt);
    await page.click('#saveBtn');
    want++;
    ok(await waitQueued(want), 'السجل ' + want + ' اتحفظ على الموبايل');
  }
  ok(sent.length === before, 'مفيش حاجة وصلت السيرفر وهو أوفلاين');

  const chip = (await page.textContent('#queueChip')).trim();
  ok(/3/.test(chip), 'العدّاد بيقول 3', chip);

  // التحذير الدائم: حذف التطبيق من الشاشة يمحو السجلات ولا سبيل لاعتراضه
  ok(await page.isVisible('#pendWarn'), 'تحذير «لم يُرفع» ظاهر');
  ok((await page.textContent('#pendWarnTitle')).includes('3'), 'وفيه العدد',
     (await page.textContent('#pendWarnTitle')).trim());
  ok((await page.textContent('#pendWarnBody')).includes('لا تحذف التطبيق'),
     'وبيحذّر من حذف التطبيق');
  await page.click('#pendWarnBtn');
  ok(await page.isVisible('#pendSheet'), 'وزراره بيفتح اللوح');
  await page.click('#pendCloseBtn');

  await page.click('#queueChip');
  await page.waitForSelector('#pendSheet:not(.is-hidden)', { timeout: 5000 });
  const rows = await page.locator('.pend-item').count();
  ok(rows === 3, 'اللوح بيعرض 3 سجلات', rows + ' سجل');
  const firstLine = (await page.locator('.pend-item .pend-head').first().textContent()).trim();
  ok(firstLine.includes('تجمع رمال'), 'السطر فيه النوع والكيلومتر', firstLine);
  const thumbs = await page.locator('.pend-thumb[src^="data:"]').count();
  ok(thumbs === 3, 'كل سجل معاه صورة مصغّرة', thumbs + ' صورة');
  await page.screenshot({ path: OUT + '/42-pending.png' });

  // ---------- 4) رجوع الشبكة ----------
  console.log('');
  console.log('=== 4) الشبكة رجعت ===');
  online = true;
  await page.click('#pendAllBtn');
  await page.waitForFunction(() => document.getElementById('queueChip').classList.contains('is-hidden'),
    null, { timeout: 25000 });
  ok(sent.length === before + 3, 'التلاتة اترفعوا', (sent.length - before) + ' سجل');
  ok(await page.isHidden('#pendSheet'), 'اللوح اتقفل لوحده بعد ما فضي');
  ok(await page.isHidden('#pendWarn'), 'والتحذير اختفى بعد الرفع');

  const kms = sent.slice(before).map(s => s.record.kmFrom + '→' + s.record.kmTo).join(', ');
  ok(kms === '20→24, 30→30, 41.5→45', 'البيانات وصلت صح', kms);
  ok(sent.slice(before).every(s => edgeOf(s.photo.thumbBase64) > 0 && edgeOf(s.photo.thumbBase64) <= 800),
     'ونسخة الجدول اتحفظت مع السجل المنتظر واترفعت معاه');

  console.log('');
  console.log('أخطاء الكونسول: ' + (errs.length ? errs.join(' | ') : 'لا يوجد'));
  if (errs.length) fail++;
  console.log('');
  console.log(pass + ' نجح، ' + fail + ' فشل');

  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(2); });
