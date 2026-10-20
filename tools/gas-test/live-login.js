const { chromium } = require('playwright');
const BASE = process.env.BASE || 'https://roadassets.vercel.app';
const CODE = process.env.CODE || 'TEST-CODE';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();

  // نلتقط اللي بيروح للسيرفر الحقيقي واللي بيرجع
  const calls = [];
  page.on('request', r => {
    if (r.url().indexOf('script.google.com') > -1 && r.method() === 'POST')
      calls.push({ sent: r.postData() });
  });
  page.on('response', async r => {
    if (r.url().indexOf('script.google') > -1 || r.url().indexOf('googleusercontent') > -1) {
      const c = calls[calls.length - 1];
      if (c && !c.got) { try { c.got = (await r.text()).slice(0, 160); } catch (e) {} }
    }
  });

  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  console.log('التطبيق فتح على شاشة الرمز ✓');
  console.log('الكود اللي هنجربه : ' + CODE);
  console.log('');

  await page.fill('#gateCode', CODE);
  await page.click('#gateBtn');
  await page.waitForTimeout(9000);

  const open = await page.isHidden('#gate');
  const err = (await page.textContent('#gateErr')).trim();

  console.log('--- اللي اتبعت للسيرفر فعلاً ---');
  calls.forEach(c => {
    console.log('  أرسل : ' + (c.sent || '').slice(0, 120));
    console.log('  رد   : ' + (c.got || '(لم يُقرأ)'));
  });
  console.log('');
  console.log('--- النتيجة على الشاشة ---');
  console.log('  دخل؟  : ' + (open ? 'نعم ✓' : 'لأ ✗'));
  if (err) console.log('  الخطأ : ' + err);
  if (open) console.log('  الاسم : ' + (await page.textContent('#whoami')).trim());

  await browser.close();
  process.exit(open ? 0 : 1);
})().catch(e => { console.error('FAILED:', e.message); process.exit(2); });
