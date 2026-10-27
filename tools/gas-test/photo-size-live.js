/*
 * فحص حي لمقاس الصور في الشيت الحقيقي.
 *
 * يسجّل أصلين: واحد بصورة طولية وواحد بصورة عرضية — وهما الحالتان اللتان
 * كانتا تطلعان بعرضين مختلفين. ثم يتأكد أن رابط كل صورة مفتوح فعلاً، لأن
 * صيغة IMAGE تقرأ منه: لو الرابط مقفول ظهرت الخانة فاضية في الجدول.
 *
 *   node photo-size-live.js
 *
 * الصفوف اللي بيكتبها عليها «فحص المقاس» في رقم الطريق — امسحها بعد ما تبصّ.
 */
const fs = require('fs');
const { execFileSync } = require('child_process');

const ROOT = 'D:/RoadAssets';
const CODE = process.env.CODE || '4VMM-C5HY';
const ENDPOINT = process.env.EP || (() => {
  const cfg = fs.readFileSync(ROOT + '/web/config.js', 'utf8');
  return cfg.match(/https:\/\/script\.google\.com[^'"]+/)[0];
})();

let pass = 0, fail = 0;
const ok = (c, label, extra) => {
  console.log((c ? '  ✓ ' : '  ✗ ') + label + (extra ? '  → ' + extra : ''));
  c ? pass++ : fail++;
};

async function record(name, img, w, h) {
  const body = {
    action: 'record', code: CODE,
    record: {
      recordId: 'size-' + name + '-' + Date.now(),
      capturedAt: new Date().toISOString(),
      roadNo: 'فحص المقاس', direction: 'رئيسي', assetType: 'جسر',
      kmFrom: 1, kmTo: 1, condition: 'سليم',
      notes: 'صف فحص — امسحه (' + w + '×' + h + ')',
      lat: 30.044, lng: 31.236, photoW: w, photoH: h,
    },
    photo: { base64: img.toString('base64'), mimeType: 'image/jpeg' },
  };
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body), redirect: 'follow',
  });
  return JSON.parse(await r.text());
}

(async () => {
  console.log('=== نسخة الخادم ===');
  const g = await (await fetch(ENDPOINT, { redirect: 'follow' })).json();
  ok(g.ok === true, 'الخادم رد', 'version ' + g.version);
  ok(g.version >= 8, 'والنسخة المنشورة فيها مقاس الصور الموحّد', String(g.version));

  console.log('');
  console.log('=== تسجيل صورة طولية وصورة عرضية ===');
  // صورتان ثابتتان فيهما دائرة: التشوّه من المدّ يظهر فيها بالعين فوراً
  const shots = [
    { name: 'portrait', w: 1512, h: 2016 },
    { name: 'landscape', w: 2016, h: 1512 },
  ];

  for (const s of shots) {
    // صور الاختبار مستثناة من المستودع (tools/gas-test/*.jpg) فنولّدها عند الحاجة
    const path = ROOT + '/tools/gas-test/shot-' + s.name + '.jpg';
    if (!fs.existsSync(path)) {
      execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', ROOT + '/tools/gas-test/make-shot.ps1',
        '-Width', String(s.w), '-Height', String(s.h), '-Out', path], { stdio: 'pipe' });
    }
    const img = fs.readFileSync(path);
    const res = await record(s.name, img, s.w, s.h);
    ok(res.ok === true, s.name + ' اتسجّلت', 'صف ' + res.row);
    ok(!!res.photoId, 'ورجّع معرّف الصورة', res.photoId);
    s.id = res.photoId;
  }

  console.log('');
  console.log('=== الرابط اللي الصيغة بتقرا منه ===');
  for (const s of shots) {
    if (!s.id) { ok(false, s.name + ': مفيش معرّف فمفيش رابط نفحصه'); continue; }
    const url = 'https://lh3.googleusercontent.com/d/' + s.id;
    const r = await fetch(url, { redirect: 'follow' });
    const type = r.headers.get('content-type') || '';
    ok(r.ok && type.indexOf('image') === 0, s.name + ': الرابط مفتوح وبيرجّع صورة',
       r.status + ' ' + type);
  }

  console.log('');
  console.log(pass + ' نجح، ' + fail + ' فشل');
  console.log('');
  console.log('فاضل بصّة بالعين: افتح الشيت وشوف الصورتين في عمود «صورة» —');
  console.log('المفروض بعرض واحد وطول واحد بالظبط. وبعدين امسح صفوف «فحص المقاس».');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(2); });
