/* ============================================================
   Service Worker — بيخلي التطبيق يفتح حتى من غير نت
   لو عدّلت أي ملف، غيّر رقم النسخة تحت عشان الموبايل ياخد الجديد.
   ============================================================ */
var VERSION = 'v11';
var CACHE = 'road-assets-' + VERSION;

var SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './config.js',
  './lang.js',
  './admin.html',
  './admin.css',
  './admin.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // addAll بيفشل كله لو ملف واحد مش موجود، فبنضيفهم واحد واحد
      return Promise.all(SHELL.map(function (u) {
        return c.add(u).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;

  // إرسال البيانات لـ Apps Script ما ينفعش يتعمله كاش أبدًا
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.hostname.indexOf('script.google') >= 0 ||
      url.hostname.indexOf('googleusercontent') >= 0) return;

  // السياسة: الشبكة الأول، والكاش احتياطي.
  //
  // ليه مش الكاش الأول (اللي هو الأسرع)؟ عشان config.js.
  // لو خزّناه، تبقى غيّرت لينك Apps Script أو كلمة السر ورفعت،
  // والموبايل يفضل شغال بالنسخة القديمة وإنت مش فاهم إيه اللي حصل.
  // التطبيق كله أقل من 100 ك.ب، فالفرق في السرعة مش محسوس،
  // وبيفضل شغال تمام من غير نت من الكاش.
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        // لو الصفحة نفسها مش في الكاش، نرجّع الصفحة الرئيسية
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
