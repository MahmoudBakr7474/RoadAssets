/* تكملة الفحص الشامل: الصورة، المسودة، الأوفلاين، الخروج، صفحة الإدارة */
module.exports = async function ({ p, ctx, ok, head, SITE, CODE, ADMIN, PHOTO, OUT, api }) {

  const fill = async (km) => {
    await p.fill('#roadNo', 'فحص');
    await p.click('.chip[data-value="عكسي"]');
    await p.click('.chip[data-value="جسر"]');
    await p.fill('#kmFrom', String(km));
    await p.fill('#kmTo', String(km));
    await p.click('.chip[data-value="عيب ثانوي"]');
    await p.setInputFiles('#photoGallery', PHOTO);
    await p.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent), null, { timeout: 30000 });
  };
  const queued = () => p.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('road-assets', 1);
    rq.onsuccess = () => { const g = rq.result.transaction('outbox').objectStore('outbox').getAll();
      g.onsuccess = () => res(g.result.length); };
    rq.onerror = () => res(-1);
  }));
  const waitToast = async (kind, ms = 70000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const c = (await p.getAttribute('#toast', 'class')) || '';
      if (c.includes(kind)) return (await p.textContent('#toast')).trim();
      await p.waitForTimeout(300);
    }
    return null;
  };

  head('8) الصورة');
  await p.setInputFiles('#photoGallery', PHOTO);
  await p.waitForFunction(() => /KB|MB/.test(document.getElementById('photoInfo').textContent), null, { timeout: 30000 });
  ok(await p.isVisible('#photoPreview'), 'المعاينة بتظهر', (await p.textContent('#photoInfo')).trim());
  await p.click('#photoRemove');
  ok(await p.isHidden('#photoPreview'), 'وزرار الشيل بيفضّيها');

  head('9) الإدخال اليدوي للموقع');
  await p.fill('#lat', '29.111111');
  await p.fill('#lng', '30.222222');
  await p.waitForTimeout(2500);
  ok((await p.inputValue('#lat')) === '29.111111', 'الإحداثي اليدوي ما اتمسحش');
  ok((await p.textContent('#gpsStatus')).includes('يدوي'), 'وبيقول إنه يدوي');
  await p.click('#gpsBtn');
  await p.waitForFunction(() => document.getElementById('lat').value !== '29.111111', null, { timeout: 25000 });
  ok(true, 'والزرار بيرجّع الجهاز');

  head('10) المسودة بعد إعادة الفتح');
  await fill(11);
  await p.waitForTimeout(1200);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(2500);
  ok((await p.inputValue('#kmFrom')) === '11', 'الكيلومتر رجع');
  ok((await p.getAttribute('.chip[data-value="عكسي"]', 'class')).includes('selected'), 'والاتجاه رجع');
  ok(await p.isVisible('#photoPreview'), 'والصورة رجعت');

  head('11) حفظ حقيقي');
  await p.click('#saveBtn');
  const t = await waitToast('ok');
  ok(!!t, 'السجل وصل الورقة', t || '(ما وصلش)');
  ok((await queued()) === 0, 'والطابور فاضي');
  ok((await p.inputValue('#roadNo')) === 'فحص', 'رقم الطريق فضل محفوظ');
  ok((await p.inputValue('#kmFrom')) === '', 'والكيلومتر اتفضّى');

  head('12) الأوفلاين');
  await ctx.setOffline(true);
  // ننتظر العدّاد نفسه لا التنبيه: تنبيه السجل السابق قد يكون ما زال معروضاً
  let want = 0;
  for (const km of [21, 22]) {
    await p.waitForTimeout(700);
    await fill(km);
    await p.click('#saveBtn');
    want++;
    const t1 = Date.now();
    while ((await queued()) < want && Date.now() - t1 < 60000) await p.waitForTimeout(300);
  }
  ok((await queued()) === 2, 'اتنين اتحفظوا على الجهاز', String(await queued()));
  ok(!(await p.isHidden('#queueChip')), 'عدّاد الانتظار ظهر', (await p.textContent('#queueChip')).trim());

  await p.click('#queueChip');
  await p.waitForSelector('#pendSheet:not(.is-hidden)', { timeout: 8000 });
  ok((await p.locator('.pend-item').count()) === 2, 'اللوح بيعرض الاتنين');
  ok((await p.locator('.pend-thumb[src^="data:"]').count()) === 2, 'وبصورهم');
  await p.screenshot({ path: OUT + '/80-pending-live.png' });

  head('13) رجوع الشبكة');
  await ctx.setOffline(false);

  /* الضغط فوراً بعد عودة الشبكة: حدث online يكون قد بدأ رفعاً تلقائياً،
     فتصطدم الضغطة برفع جارٍ. كان ذلك يترك الزر معطّلاً واللوح مفتوحاً. */
  await p.click('#pendAllBtn');
  const t0 = Date.now();
  while ((await queued()) > 0 && Date.now() - t0 < 120000) await p.waitForTimeout(500);
  ok((await queued()) === 0, 'الاتنين اترفعوا بعد رجوع الشبكة');

  const t1 = Date.now();
  while (!(await p.isHidden('#pendSheet')) && Date.now() - t1 < 20000) await p.waitForTimeout(300);
  ok(await p.isHidden('#pendSheet'), 'اللوح اتقفل لوحده بعد ما فضي');
  ok(!(await p.getAttribute('#pendAllBtn', 'disabled')), 'وزرار «ارفع الكل» رجع شغال');

  head('14) الخروج');
  await p.click('#logoutBtn');
  await p.waitForSelector('#confirmBox:not(.is-hidden)', { timeout: 8000 });
  ok((await p.textContent('.confirm-text')).includes('هل تريد'), 'بيسأل قبل ما يخرج');
  await p.click('#confirmNo');
  ok(await p.isHidden('#gate'), '«لا» ما بتعملش حاجة');
  await p.click('#logoutBtn');
  await p.waitForSelector('#confirmBox:not(.is-hidden)', { timeout: 8000 });
  await p.click('#confirmYes');
  await p.waitForSelector('#gate:not(.is-hidden)', { timeout: 8000 });
  ok(true, 'و«نعم» بتخرج');
  ok((await p.evaluate(() => localStorage.getItem('ra.auth'))) === null, 'والجلسة اتمسحت');

  head('15) صفحة الإدارة');
  await p.goto(SITE + '/admin', { waitUntil: 'networkidle' });
  ok(await p.isVisible('#gate'), 'مقفولة');
  await p.fill('#adminCode', CODE);
  await p.click('#loginBtn');
  await p.waitForTimeout(3000);
  ok(await p.isVisible('#gate'), 'رمز المهندس مرفوض', (await p.textContent('#loginErr')).trim());

  if (ADMIN) {
    await p.fill('#adminCode', ADMIN);
    await p.click('#loginBtn');
    await p.waitForSelector('#gate', { state: 'hidden', timeout: 25000 });
    ok(true, 'رمز المدير فتحها');
    const n = await p.locator('.user').count();
    ok(n > 0, 'بتعرض المستخدمين', n + ' مستخدم');
    ok((await p.locator('.stat').count()) === 5, 'والأرقام السريعة');
    await p.screenshot({ path: OUT + '/81-admin-live.png', fullPage: true });
    const adminCard = p.locator('.user').filter({ hasText: 'مدير' }).first();
    ok((await adminCard.locator('.mini.stop').count()) === 0, 'وحساب المدير مالوش زرار إيقاف');
  } else {
    ok(true, '(تخطّينا اختبار المدير — ما فيش رمز مدير)');
  }

  head('16) الفتح بلا شبكة');
  await p.goto(SITE + '/', { waitUntil: 'networkidle' });
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20000 }).catch(() => {});
  await ctx.setOffline(true);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForTimeout(1500);
  ok((await p.title()).includes('حصر'), 'التطبيق بيفتح من غير نت', await p.title());
  ok((await p.locator('#assetTypes .chip').count()) > 0 || await p.isVisible('#gate'),
     'والواجهة اتحمّلت من الكاش');
  await ctx.setOffline(false);
};
