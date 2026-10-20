/* ============================================================
   اختبار سعة الأوفلاين: كم أصلاً يحتمل الهاتف قبل أن تمتلئ ذاكرته؟

   يسجّل أصولاً متتابعة والشبكة مقطوعة، ويقيس بعد كلٍّ منها:
   عدد المنتظر، المساحة المستهلكة، والزمن. ثم يفرّغ الطابور دون رفعه
   حتى لا تتلوّث الورقة بعشرات الصفوف.

   التشغيل:
     NODE_PATH=<...>/node_modules  SP=<scratch>  node offline-capacity.js
   ============================================================ */
const { chromium } = require('playwright');
const fs = require('fs');

const SITE  = process.env.SITE  || 'https://roadassets.vercel.app';
const CODE  = process.env.CODE  || '4VMM-C5HY';
const PHOTO = process.env.PHOTO || (__dirname + '/big-photo.jpg');
const MAX   = Number(process.env.MAX || 60);
const OUT   = process.env.SP || '.';

const mb = b => (b / 1048576).toFixed(1);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    locale: 'ar-EG', timezoneId: 'Africa/Cairo', permissions: ['geolocation'],
    geolocation: { latitude: 24.774265, longitude: 46.738586, accuracy: 6 },
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text().slice(0, 160)); });

  const srcMB = fs.statSync(PHOTO).size / 1048576;
  console.log('الصورة المستخدمة : ' + srcMB.toFixed(2) + ' MB  (4032×3024)');
  console.log('الموقع           : ' + SITE);
  console.log('');

  await page.goto(SITE + '/', { waitUntil: 'networkidle' });
  await page.fill('#gateCode', CODE);
  await page.click('#gateBtn');
  await page.waitForSelector('#gate', { state: 'hidden', timeout: 25000 });
  await page.waitForFunction(() => document.getElementById('lat').value !== '', null, { timeout: 25000 });
  console.log('دخل: ' + (await page.textContent('#whoami')).trim());

  const stat = () => page.evaluate(() => new Promise(res => {
    const q = new Promise(r => {
      const rq = indexedDB.open('road-assets', 1);
      rq.onsuccess = () => {
        const g = rq.result.transaction('outbox').objectStore('outbox').getAll();
        g.onsuccess = () => r({ n: g.result.length, bytes: g.result.reduce((s, x) => s + (x.photoB64 || '').length, 0) });
      };
      rq.onerror = () => r({ n: -1, bytes: 0 });
    });
    const e = (navigator.storage && navigator.storage.estimate)
      ? navigator.storage.estimate().catch(() => ({})) : Promise.resolve({});
    Promise.all([q, e]).then(([a, b]) => res({ n: a.n, b64: a.bytes, usage: b.usage || 0, quota: b.quota || 0 }));
  }));

  const base = await stat();
  console.log('الحصة المتاحة للمتصفح: ' + mb(base.quota) + ' MB  (مستهلك ' + mb(base.usage) + ' MB)');
  console.log('');

  await ctx.setOffline(true);
  console.log('>>> الشبكة اتقطعت — نبدأ التسجيل');
  console.log('');
  console.log(' #   الوقت   إجمالي المخزَّن   المساحة   الحالة');
  console.log('───────────────────────────────────────────────────────');

  const rows = [];
  let stop = null;

  for (let i = 1; i <= MAX; i++) {
    const t0 = Date.now();
    try {
      await page.fill('#roadNo', 'سعة');
      await page.click('.chip[data-value="عكسي"]');
      await page.click('.chip[data-value="جسر"]');
      await page.fill('#kmFrom', String(i));
      await page.fill('#kmTo', String(i));
      await page.click('.chip[data-value="عيب ثانوي"]');
      await page.setInputFiles('#photoGallery', PHOTO);
      await page.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent),
        null, { timeout: 40000 });
      await page.click('#saveBtn');

      const want = (await stat()).n;
      const t1 = Date.now();
      let got = want;
      while (got < i && Date.now() - t1 < 60000) {
        await page.waitForTimeout(250);
        got = (await stat()).n;
      }
      if (got < i) { stop = 'السجل ' + i + ' ما اتحفظش خلال 60 ثانية'; break; }
    } catch (e) {
      stop = 'السجل ' + i + ': ' + e.message.slice(0, 90);
      break;
    }

    const s = await stat();
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    rows.push({ i, secs: +secs, b64: s.b64, usage: s.usage, quota: s.quota });
    console.log(
      String(i).padStart(3) + '  ' + (secs + 's').padStart(6) + '   ' +
      (mb(s.b64) + ' MB').padStart(12) + '   ' + (mb(s.usage) + ' MB').padStart(9) + '   ' +
      (errs.length ? '⚠️ ' + errs.length + ' خطأ' : 'تمام')
    );

    if (s.quota && s.usage / s.quota > 0.9) { stop = 'المساحة وصلت 90% من الحصة'; break; }
  }

  console.log('───────────────────────────────────────────────────────');
  console.log('');

  const last = rows[rows.length - 1];
  if (last) {
    const perRec = last.b64 / last.i;
    const perUsage = last.usage / last.i;
    console.log('اتسجّل بنجاح   : ' + last.i + ' أصل' + (stop ? '  (وقفنا: ' + stop + ')' : '  (وصلنا الحد المطلوب)'));
    console.log('متوسط الصورة   : ' + mb(perRec) + ' MB لكل أصل (base64)');
    console.log('متوسط المساحة  : ' + mb(perUsage) + ' MB لكل أصل فعلياً على القرص');
    console.log('متوسط الزمن    : ' + (rows.reduce((s, r) => s + r.secs, 0) / rows.length).toFixed(1) + ' ثانية للأصل');
    console.log('');
    console.log('الإسقاط على حصص شائعة:');
    [[1, '1 GB — تطبيق مثبّت على iPhone (تقديري)'],
     [0.5, '512 MB — متصفّح على هاتف قديم'],
     [5, '5 GB — متصفّح سطح مكتب']].forEach(([gb, label]) => {
      console.log('  ' + String(Math.floor(gb * 1073741824 / perUsage)).padStart(5) + ' أصل  ←  ' + label);
    });
  }

  // تفريغ الطابور بدل رفعه: عشرات الصفوف لا مكان لها في ورقة حقيقية
  const cleared = await page.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('road-assets', 1);
    rq.onsuccess = () => {
      const tx = rq.result.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').clear();
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    };
  }));
  console.log('');
  console.log('الطابور اتفضّى من غير رفع: ' + (cleared ? 'تم ✓ (الشيت ما اتلمستش)' : 'فشل'));
  console.log('أخطاء الكونسول: ' + (errs.length ? errs.slice(0, 5).join(' | ') : 'لا يوجد'));

  fs.writeFileSync(OUT + '/capacity.json', JSON.stringify({ srcMB, rows, stop, errs }, null, 1));
  await browser.close();
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
