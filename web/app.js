/* ============================================================
   حصر أصول الطرق — منطق التطبيق
   جافاسكريبت عادي: لا مكتبات خارجية ولا خطوة بناء.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.CONFIG || {};
  var I18N = window.I18N || {};

  var LANG_KEY  = 'ra.lang';
  var AUTH_KEY  = 'ra.auth';
  var PEND_KEY  = 'ra.pending';
  var STICKY_KEY = 'ra.sticky';
  var COUNT_KEY  = 'ra.count';

  var lang = 'ar';

  /* ------------------------------------------------------------
     أدوات صغيرة
     ------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function t(key, vars) {
    var pack = I18N[lang] || I18N.ar || {};
    var s = pack[key];
    if (s === undefined) s = (I18N.ar && I18N.ar[key]) || key;
    if (vars) for (var k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : ((r & 0x3) | 0x8)).toString(16);
    });
  }

  var toastTimer = null;
  function toast(msg, kind, ms) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, ms || 3200);
  }

  /* التاريخ والوقت بتوقيت الجهاز مع فرق التوقيت — يضبط الصيف والشتاء تلقائياً */
  function localIso(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var a = Math.abs(off);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) +
      sign + p(Math.floor(a / 60)) + ':' + p(a % 60);
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result), i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : s);
      };
      fr.onerror = function () { reject(fr.error || new Error('read error')); };
      fr.readAsDataURL(blob);
    });
  }

  function b64ToBlob(b64, type) {
    var bin = atob(b64), n = bin.length, arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: type || 'image/jpeg' });
  }

  function human(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  /* ------------------------------------------------------------
     الحالة
     ------------------------------------------------------------ */
  var state = {
    direction: '',
    assetType: '',
    condition: '',
    accuracy: null,
    photoB64: '',      // الصورة مصغّرة بلا ختم — هي ما تحفظه المسودة
    photoName: '',
    photoType: '',
    photoSize: 0,      // حجم photoB64
    photoOrigSize: 0,  // حجم الملف كما التقطه الهاتف — للعرض فقط
    photoFile: null,   // الملف الأصلي في الذاكرة: منه يُختم بضغطة واحدة. لا يُحفظ
    photoBusy: null,   // وعد التصغير الجاري
    photoUrl: '',
  };
  var photoSeq = 0;

  function loadSticky() {
    try { return JSON.parse(localStorage.getItem(STICKY_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveSticky(o) {
    try { localStorage.setItem(STICKY_KEY, JSON.stringify(o)); } catch (e) {}
  }

  /* ------------------------------------------------------------
     اللغة
     ------------------------------------------------------------ */
  function applyLang(code) {
    lang = I18N[code] ? code : 'ar';
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}

    document.documentElement.lang = lang;
    document.documentElement.dir = I18N[lang].dir || 'rtl';
    document.title = t('appName');

    all('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    all('[data-i18n-ph]').forEach(function (el) { el.placeholder = t(el.getAttribute('data-i18n-ph')); });

    $('langBtn').textContent = t('langBtn');
    $('gateLang').textContent = t('langBtn');
    $('gateCode').placeholder = t('gatePlaceholder');

    buildChipSets();
    paintCounter();
    paintWhoami();
    refreshQueueChip();

    if (!$('gpsBtn').classList.contains('located')) $('gpsBtnText').textContent = t('gpsBtn');
    if (loadSticky().roadNo) $('roadSticky').textContent = t('roadSticky');
    paintPendingCode();
  }

  /* ------------------------------------------------------------
     أزرار الاختيار
     ------------------------------------------------------------ */
  function labelOf(item) {
    return (lang === 'ar') ? item.value : (item.en || item.value);
  }

  function buildChips(container, items, onPick) {
    container.innerHTML = '';
    items.forEach(function (item) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = labelOf(item);
      b.setAttribute('data-value', item.value);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      if (item.tone) b.setAttribute('data-tone', item.tone);
      b.addEventListener('click', function () {
        selectChip(container, item.value);
        onPick(item.value);
      });
      container.appendChild(b);
    });
  }

  function selectChip(container, value) {
    container.querySelectorAll('.chip').forEach(function (c) {
      var on = c.getAttribute('data-value') === value;
      c.classList.toggle('selected', on);
      c.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  /* تُستدعى عند بدء التشغيل وعند تغيير اللغة — تحافظ على الاختيار الحالي */
  function buildChipSets() {
    buildChips($('directions'), CFG.DIRECTIONS || [], function (v) {
      state.direction = v;
      clearError('direction');
      saveDraft();
    });
    buildChips($('assetTypes'), CFG.ASSET_TYPES || [], function (v) {
      state.assetType = v;
      $('assetTypeOther').classList.toggle('is-hidden', v !== 'أخرى');
      if (v === 'أخرى') $('assetTypeOther').focus();
      clearError('assetType');
      saveDraft();
    });
    buildChips($('conditions'), CFG.CONDITIONS || [], function (v) {
      state.condition = v;
      clearError('condition');
      saveDraft();
    });
    if (state.direction) selectChip($('directions'), state.direction);
    if (state.assetType) selectChip($('assetTypes'), state.assetType);
    if (state.condition) selectChip($('conditions'), state.condition);
    $('assetTypeOther').classList.toggle('is-hidden', state.assetType !== 'أخرى');
  }

  /* ------------------------------------------------------------
     التخزين المحلي: طابور الإرسال + المسودة
     ------------------------------------------------------------ */
  var DB_NAME = 'road-assets', STORE = 'outbox', DRAFT = 'draft';
  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'recordId' });
        if (!db.objectStoreNames.contains(DRAFT)) db.createObjectStore(DRAFT);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function idbRun(mode, fn, storeName) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var name = storeName || STORE;
        var tx = db.transaction(name, mode);
        var out = fn(tx.objectStore(name));
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  function queuePut(r) { return idbRun('readwrite', function (s) { return s.put(r); }); }
  function queueDel(id) { return idbRun('readwrite', function (s) { return s.delete(id); }); }
  /* مرتَّبة بترتيب التسجيل. getAll يرجّعها بترتيب المفتاح، والمفتاح معرّف
     عشوائي — فلولا الترتيب هنا لوصلت صفوف اليوم إلى الجدول مبعثرة. */
  function queueAll() {
    return idbRun('readonly', function (s) { return s.getAll(); }).then(function (items) {
      return (items || []).sort(function (a, b) {
        return (a.queuedAt || 0) - (b.queuedAt || 0);
      });
    });
  }

  function refreshQueueChip() {
    return queueAll().then(function (items) {
      var n = (items || []).length;
      $('queueChip').textContent = t('queueChip', { n: n });
      $('queueChip').classList.toggle('is-hidden', n === 0);

      /* حذف التطبيق من شاشة الهاتف يمحو هذه السجلات، ولا يملك أي موقع
         اعتراض تلك اللحظة — فالتحذير يبقى ظاهراً ما دام هناك ما لم يُرفع. */
      $('pendWarn').classList.toggle('is-hidden', n === 0);
      if (n > 0) {
        $('pendWarnTitle').textContent = t('pendWarnTitle', { n: n });
        $('pendWarnBody').textContent = t('pendWarnBody');
        $('pendWarnBtn').textContent = t('pendWarnBtn');
      }
      // اللوح مفتوح والطابور فضي — يُغلق وحده مهما كان من فرّغه
      if (!$('pendSheet').classList.contains('is-hidden')) {
        if (n === 0) closePendSheet(); else paintPendList(items);
      }
      return n;
    }).catch(function () { return 0; });
  }

  /* ------------------------------------------------------------
     لوح السجلات المنتظرة
     المهندس يشتغل في الصحرا بلا شبكة، فلازم يشوف بعينه إن شغله
     محفوظ ولا ضاع — غير كده هيفضل يشك ويعيد التسجيل.
     ------------------------------------------------------------ */
  /* في القائمة نختصر: 20.000 تصير 20، و41.500 تصير 41.5 — السطر لا يحتمل أكثر */
  function shortNum(v) {
    var n = Number(v);
    if (!isFinite(n)) return '';
    return String(Math.round(n * 1000) / 1000);
  }

  function pendLine(item) {
    var r = item.record || {};
    var km = (r.kmFrom === r.kmTo || r.kmTo == null)
      ? shortNum(r.kmFrom)
      : shortNum(r.kmFrom) + ' ← ' + shortNum(r.kmTo);
    var when = String(r.capturedAt || '').slice(11, 16);
    return {
      head: (r.assetType || '') + ' · ' + t('kmUnit') + ' ' + km,
      sub: t('roadNo') + ' ' + (r.roadNo || '') + ' · ' + (r.condition || '') + ' · ' + when,
      src: item.photoB64 ? 'data:' + (item.photoType || 'image/jpeg') + ';base64,' + item.photoB64 : '',
    };
  }

  function paintPendList(items) {
    var box = $('pendList');
    items = items || [];
    if (!items.length) {
      box.innerHTML = '<p class="pend-none">' + t('pendEmpty') + '</p>';
      $('pendAllBtn').disabled = true;
      return;
    }
    $('pendAllBtn').disabled = false;
    box.innerHTML = '';
    items.forEach(function (item) {
      var L = pendLine(item);
      var el = document.createElement('div');
      el.className = 'pend-item';
      el.setAttribute('data-id', item.recordId);

      var img = document.createElement('img');
      img.className = 'pend-thumb';
      img.alt = '';
      if (L.src) img.src = L.src;
      el.appendChild(img);

      var body = document.createElement('div');
      body.className = 'pend-body';
      var h = document.createElement('div');
      h.className = 'pend-head';
      h.textContent = L.head;
      var s = document.createElement('div');
      s.className = 'pend-sub';
      s.textContent = L.sub;
      body.appendChild(h);
      body.appendChild(s);
      el.appendChild(body);

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pend-one';
      btn.textContent = t('pendRetryOne');
      btn.addEventListener('click', function () { sendOne(item, el, btn); });
      el.appendChild(btn);

      box.appendChild(el);
    });
  }

  /* السجل المنتظر يحمل صورته بأسماء حقوله القديمة. وما انتظر من قبل التحديث
     ليس معه نسخة جدول، فيبنيها السيرفر من رابط الأصل. */
  function queuedPhoto(item) {
    return { b64: item.photoB64, type: item.photoType, thumb: item.photoThumbB64 || '' };
  }

  function sendOne(item, el, btn) {
    btn.disabled = true;
    el.classList.add('sending');
    postRecord(item.record, queuedPhoto(item), item.code).then(function () {
      el.classList.remove('sending');
      el.classList.add('done');
      toast(t('pendOneSent'), 'ok');
      return queueDel(item.recordId);
    }).then(function () {
      refreshQueueChip();
    }).catch(function (e) {
      el.classList.remove('sending');
      btn.disabled = false;
      if (e && e.revoked) lockOut();
      else toast(t('pendOneFail'), 'queued');
    });
  }

  function openPendSheet() {
    $('pendSheet').classList.remove('is-hidden');
    queueAll().then(paintPendList).catch(function () { paintPendList([]); });
  }
  function closePendSheet() {
    $('pendSheet').classList.add('is-hidden');
  }

  /* تحذير قبل أن تمتلئ ذاكرة الهاتف ويبدأ المتصفح في حذف السجلات */
  function checkStorage() {
    if (!navigator.storage || !navigator.storage.estimate) return;
    navigator.storage.estimate().then(function (est) {
      if (!est || !est.quota) return;
      if (est.usage / est.quota > 0.85) toast(t('storageLow'), 'queued', 6000);
    }).catch(function () {});
  }

  /* ------------------------------------------------------------
     المسودة — لأن iOS يغلق التطبيق في الخلفية بلا إنذار،
     خاصةً عند فتح الكاميرا. نحفظ ما يكتبه المهندس أولاً بأول.
     ------------------------------------------------------------ */
  var draftTimer = null;

  function snapshot() {
    return {
      roadNo: $('roadNo').value,
      direction: state.direction,
      assetType: state.assetType,
      assetTypeOther: $('assetTypeOther').value,
      kmFrom: $('kmFrom').value,
      kmTo: $('kmTo').value,
      lat: $('lat').value,
      lng: $('lng').value,
      accuracy: state.accuracy,
      condition: state.condition,
      notes: $('notes').value,
      photoB64: state.photoB64,
      photoName: state.photoName,
      photoType: state.photoType,
      photoSize: state.photoSize,
      photoOrigSize: state.photoOrigSize,
    };
  }

  function isEmptyDraft(d) {
    return !d || (!d.kmFrom && !d.kmTo && !d.notes && !d.photoB64 && !d.condition && !d.lat);
  }

  function saveDraft(immediate) {
    clearTimeout(draftTimer);
    var run = function () {
      var d = snapshot();
      if (isEmptyDraft(d)) return clearDraft();
      idbRun('readwrite', function (s) { return s.put(d, 'current'); }, DRAFT).catch(function () {});
    };
    if (immediate) run(); else draftTimer = setTimeout(run, 400);
  }
  function clearDraft() {
    return idbRun('readwrite', function (s) { return s.delete('current'); }, DRAFT).catch(function () {});
  }
  function loadDraft() {
    return idbRun('readonly', function (s) { return s.get('current'); }, DRAFT).catch(function () { return null; });
  }

  /* ------------------------------------------------------------
     الاتصال بالسيرفر
     ------------------------------------------------------------ */
  /* نرسل بنوع محتوى text/plain عن قصد: بذلك يعتبره المتصفح طلباً بسيطاً
     فلا يرسل طلب OPTIONS تمهيدياً — وApps Script لا يردّ على OPTIONS. */
  function postJson(payload) {
    return fetch(CFG.ENDPOINT, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = JSON.parse(txt); } catch (e) {}
        if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
        if (!data) throw new Error('bad response');
        return data;
      });
    });
  }

  /* authorCode: رمز من سجّل الأصل فعلاً.
     السجل المنتظر يحمل رمز صاحبه، فلو سجّل خروجاً ودخل زميله على الهاتف
     نفسه رُفع السجل باسم صاحبه الحقيقي لا باسم من يستخدم الجهاز الآن. */
  function postRecord(rec, img, authorCode) {
    var a = getAuth();
    var photo = { base64: img.b64, name: rec.photoName, mimeType: img.type || rec.photoType };
    if (img.thumb) photo.thumbBase64 = img.thumb;   // صورة الجدول الفعلية
    return postJson({
      action: 'record',
      code: authorCode || (a ? a.code : ''),
      record: rec,
      photo: photo,
    }).then(function (data) {
      if (!data.ok) {
        var err = new Error(data.error || 'rejected');
        err.revoked = !!data.revoked;
        throw err;
      }
      touchAuth();
      return data;
    });
  }

  /* ------------------------------------------------------------
     بوابة الدخول
     ------------------------------------------------------------ */
  /* الجلسة تبقى شهراً كاملاً على الهاتف، وتتجدّد مع كل اتصال ناجح.
     فلا يُطالَب المهندس بالرمز إلا إن غاب شهراً كاملاً، أو أوقفه المسؤول. */
  var SESSION_DAYS = 30;

  function getAuth() {
    var a = null;
    try { a = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) { return null; }
    if (!a || !a.code) return null;
    if (a.at && (Date.now() - a.at) > SESSION_DAYS * 86400000) {
      dropAuth();
      return null;
    }
    return a;
  }
  function setAuth(a) {
    a.at = Date.now();
    try { localStorage.setItem(AUTH_KEY, JSON.stringify(a)); } catch (e) {}
  }
  /* تجديد صامت: أي نداء ناجح للخادم يعني أن المهندس ما زال يعمل */
  function touchAuth() {
    var a = null;
    try { a = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) { return; }
    if (!a) return;
    a.at = Date.now();
    try { localStorage.setItem(AUTH_KEY, JSON.stringify(a)); } catch (e) {}
  }

  /* نطلب من المتصفح تثبيت التخزين. بدونه يمسح iOS بيانات الموقع بعد أيام
     من عدم الاستخدام، فتضيع الجلسة ومعها السجلات المنتظرة. */
  function keepStorage() {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
  }
  function dropAuth() {
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
  }

  function openGate() {
    document.body.classList.add('locked');
    $('gate').classList.remove('is-hidden');
  }
  function closeGate() {
    document.body.classList.remove('locked');
    $('gate').classList.add('is-hidden');
  }

  function paintWhoami() {
    var a = getAuth();
    $('whoami').textContent = a && a.name ? t('gateWelcome') + a.name : '';
  }

  function endpointReady() {
    return CFG.ENDPOINT && CFG.ENDPOINT.indexOf('http') === 0;
  }

  /**
   * تنظيف خفيف للرمز قبل إرساله.
   *
   * عن قصد لا نحذف الشرطات هنا: التنظيف الكامل شغل السيرفر، وهو يطبّقه
   * على الطرفين. لو حذفناها في التطبيق ارتبط عمله بنسخة سيرفر بعينها،
   * وكسر الدخول مع أي نشر أقدم. نكتفي بما لا يراه المستخدم أصلاً:
   * الأرقام العربية، والمحارف الخفية التي يجرّها اللصق، والمسافات.
   */
  function normCode(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[​-‏‪-‮﻿]/g, '')
      .trim()
      .toUpperCase();
  }

  function showGateView(which) {
    ['viewCode', 'viewRequest', 'viewPending'].forEach(function (id) {
      $(id).classList.toggle('is-hidden', id !== which);
    });
  }

  /* الطلب المعلّق: رمز صدر للمهندس لكن المسؤول لم يوافق عليه بعد */
  function getPending() {
    try { return JSON.parse(localStorage.getItem(PEND_KEY) || 'null'); } catch (e) { return null; }
  }
  function setPendingReq(p) {
    try { localStorage.setItem(PEND_KEY, JSON.stringify(p)); } catch (e) {}
  }
  function dropPending() {
    try { localStorage.removeItem(PEND_KEY); } catch (e) {}
  }

  function paintPendingCode() {
    var p = getPending();
    if (p) $('pendCode').textContent = t('pendYourCode') + p.code;
  }

  function showPendingView() {
    paintPendingCode();
    showGateView('viewPending');
    openGate();
  }

  function enterApp(code, name) {
    setAuth({ code: code, name: name || '' });
    dropPending();
    keepStorage();
    paintWhoami();
    closeGate();
    startHeartbeat();
    startGpsWatch(true);
    flushQueue(true);
  }

  /* نسخة الخادم التي يتوقّعها هذا التطبيق.
     إن كان المنشور أقدم فحقول السجل تُكتب في أعمدة خاطئة بصمت — وهذا حدث
     فعلاً. فنُظهر تحذيراً صريحاً بدل أن تمرّ بيانات مغلوطة إلى الجدول. */
  var NEEDS_SERVER = 6;

  function checkServerVersion(data) {
    var v = Number(data && data.version) || 0;
    $('serverWarn').classList.toggle('is-hidden', v >= NEEDS_SERVER);
    if (v < NEEDS_SERVER) $('serverWarn').textContent = t('serverOld');
  }

  /* يعيد 'ok' أو 'pending' أو 'bad'؛ ويرمي استثناءً عند انقطاع الشبكة */
  function authenticate(code) {
    return postJson({ action: 'auth', code: code }).then(function (data) {
      checkServerVersion(data);
      if (data.ok) { enterApp(code, data.name); return 'ok'; }
      if (data.pending) {
        setPendingReq({ code: code, name: data.name || '' });
        showPendingView();
        return 'pending';
      }
      return 'bad';
    });
  }

  function submitGate() {
    var code = normCode($('gateCode').value);
    var btn = $('gateBtn'), err = $('gateErr');
    err.textContent = '';
    if (!code) return;
    if (!endpointReady()) { err.textContent = t('gateNoEndpoint'); return; }

    btn.disabled = true;
    btn.textContent = t('gateChecking');

    authenticate(code).then(function (r) {
      btn.disabled = false;
      btn.textContent = t('gateBtn');
      if (r === 'ok') $('gateCode').value = '';
      else if (r === 'bad') err.textContent = t('gateBad');
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = t('gateBtn');
      err.textContent = t('gateOffline');
    });
  }

  /* طلب صلاحية: يصل إلى المسؤول ولا يفتح شيئاً حتى يوافق */
  function submitRequest() {
    var name = ($('reqName').value || '').trim();
    var phone = ($('reqPhone').value || '').trim();
    var btn = $('reqBtn'), err = $('reqErr');
    err.textContent = '';
    if (name.length < 3) { err.textContent = t('reqShort'); return; }
    if (!endpointReady()) { err.textContent = t('gateNoEndpoint'); return; }

    btn.disabled = true;
    btn.textContent = t('reqSending');

    postJson({ action: 'request', name: name, phone: phone }).then(function (data) {
      btn.disabled = false;
      btn.textContent = t('reqSend');
      if (!data.ok) { err.textContent = data.error || t('gateBad'); return; }
      setPendingReq({ code: data.code, name: name });
      showPendingView();
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = t('reqSend');
      err.textContent = t('gateOffline');
    });
  }

  function checkPending() {
    var pend = getPending();
    if (!pend) { showGateView('viewCode'); return; }
    var btn = $('pendBtn'), err = $('pendErr');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = t('pendChecking');

    authenticate(pend.code).then(function (r) {
      btn.disabled = false;
      btn.textContent = t('pendCheck');
      if (r === 'pending') err.textContent = t('pendStill');
      else if (r === 'bad') {
        dropPending();
        showGateView('viewCode');
        $('gateErr').textContent = t('gateBad');
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = t('pendCheck');
      err.textContent = t('gateOffline');
    });
  }

  /* ------------------------------------------------------------
     نبضة الاتصال
     تُحدِّث خانة «آخر ظهور» في الجدول، فيَظهر المهندس متصلاً للمسؤول.
     لا تُرسل إلا والتطبيق مفتوح أمام المستخدم فعلاً، حتى لا تستهلك
     بطارية ولا باقة بيانات وهو في جيبه.
     ------------------------------------------------------------ */
  var PING_EVERY_MS = 4 * 60 * 1000;
  var pingTimer = null;

  function ping() {
    var a = getAuth();
    if (!a || !navigator.onLine || document.hidden) return;
    postJson({ action: 'ping', code: a.code }).then(function (data) {
      if (data && data.revoked) { lockOut(); return; }
      // من دخل من قبل لا يمرّ على authenticate، فنفحص نسخة الخادم هنا أيضاً
      verifyServer();
      touchAuth();
    }).catch(function () {});
  }

  /* يسأل الخادم عن نسخته مباشرة — doGet يرجّعها دون أي رمز */
  var serverChecked = false;
  function verifyServer() {
    if (serverChecked || !endpointReady() || !navigator.onLine) return;
    serverChecked = true;
    fetch(CFG.ENDPOINT, { method: 'GET', mode: 'cors', redirect: 'follow' })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        var d = null;
        try { d = JSON.parse(txt); } catch (e) { return; }
        checkServerVersion(d);
      })
      .catch(function () { serverChecked = false; });
  }

  function startHeartbeat() {
    clearInterval(pingTimer);
    pingTimer = setInterval(ping, PING_EVERY_MS);
    ping();
  }

  /* ------------------------------------------------------------
     تسجيل الخروج
     لا نحذف من الطابور شيئاً: السجلات المنتظرة تبقى بصورها ورمز صاحبها،
     فترتفع باسمه هو حتى لو دخل زميل آخر على الهاتف نفسه.
     ------------------------------------------------------------ */
  function askLogout() {
    queueAll().then(function (items) {
      var n = (items || []).length;
      var note = $('confirmNote');
      note.textContent = n ? t('logoutPending', { n: n }) : '';
      note.classList.toggle('is-hidden', n === 0);
      $('confirmBox').classList.remove('is-hidden');
    }).catch(function () {
      $('confirmNote').classList.add('is-hidden');
      $('confirmBox').classList.remove('is-hidden');
    });
  }

  function closeConfirm() {
    $('confirmBox').classList.add('is-hidden');
  }

  function doLogout() {
    closeConfirm();
    clearInterval(pingTimer);
    dropAuth();
    paintWhoami();
    clearPhoto();
    clearDraft();
    closePendSheet();
    showGateView('viewCode');
    $('gateErr').textContent = '';
    $('gateCode').value = '';
    openGate();
    toast(t('loggedOut'), 'ok');
  }

  /* تُستدعى عندما يرفض السيرفر الرمز: نعيد قفل التطبيق
     ولا نحذف أي سجل من الطابور. */
  function lockOut() {
    clearInterval(pingTimer);
    dropAuth();
    paintWhoami();
    showGateView('viewCode');
    openGate();
    $('gateErr').textContent = t('revoked');
  }

  /* ------------------------------------------------------------
     الموقع
     ------------------------------------------------------------ */
  /* حالة المراقبة — واحدة للتطبيق كله، لا نشغّل اثنتين في وقت واحد */
  var gps = { watchId: null, timer: null, best: null, manual: false };

  function gpsStop() {
    if (gps.watchId !== null) {
      try { navigator.geolocation.clearWatch(gps.watchId); } catch (e) {}
      gps.watchId = null;
    }
    if (gps.timer) { clearTimeout(gps.timer); gps.timer = null; }
  }

  /* يُستدعى عند بدء سجل جديد: ننسى قراءة الأصل السابق */
  function gpsReset() {
    gpsStop();
    gps.best = null;
    gps.manual = false;
  }

  function paintGps(stillTuning) {
    var btn = $('gpsBtn'), txt = $('gpsBtnText'), status = $('gpsStatus');
    if (!gps.best) return;

    btn.classList.remove('locating');
    btn.classList.add('located');
    btn.disabled = false;
    txt.textContent = t('gpsDone');

    var acc = Math.round(gps.best.accuracy);
    if (stillTuning) {
      status.className = 'gps-status';
      status.textContent = t('gpsReadyTuning', { n: acc });
    } else if (acc > (CFG.GPS_WARN_ACCURACY_M || 30)) {
      status.className = 'gps-status warn';
      status.textContent = t('gpsAccWarn', { n: acc });
    } else {
      status.className = 'gps-status ok';
      status.textContent = t('gpsAcc', { n: acc });
    }
  }

  /**
   * يراقب الموقع ويملأ الخانات بأول قراءة فوراً، ثم يستمر في التحسين.
   *
   * القراءة الأولى التي يعطيها الهاتف تأتي من الشبكة ودقتها عشرات الأمتار،
   * ثم تتحسّن حتى يمسك القمر الصناعي. الانتظار حتى الدقة المطلوبة قبل إظهار
   * أي شيء يجعل الاستخدام بطيئاً جداً — فنُظهر الأول فوراً ونُحدِّثه بالأدق.
   *
   * auto = استُدعيت وحدها لا بضغطة: عندها تفشل في صمت (إذن مرفوض مثلاً)
   *        حتى لا تظهر رسائل لم يطلبها أحد.
   */
  function startGpsWatch(auto) {
    var btn = $('gpsBtn'), txt = $('gpsBtnText'), status = $('gpsStatus');

    if (!navigator.geolocation) {
      if (!auto) { status.className = 'gps-status warn'; status.textContent = t('gpsUnsupported'); }
      return;
    }
    if (!window.isSecureContext) {
      if (!auto) { status.className = 'gps-status warn'; status.textContent = t('gpsInsecure'); }
      return;
    }
    if (auto && CFG.GPS_AUTO === false) return;
    if (gps.watchId !== null) return;             // مراقبة شغالة بالفعل
    if (auto && gps.manual) return;               // كتب الإحداثي بيده — لا نزاحمه

    var target = Number(CFG.GPS_TARGET_ACCURACY_M || 10);
    var maxWait = Number(CFG.GPS_MAX_WAIT_S || 20) * 1000;

    if (!auto) {
      // ضغط الزر = «هات موقعي الآن» لا «حسّن ما عندك». ننسى القراءة المحفوظة،
      // وإلا ظلّ ينتظر قراءة أدق منها ولم يكتب شيئاً — خصوصاً بعد إدخال يدوي.
      gps.manual = false;
      gps.best = null;
      btn.classList.add('locating');
      txt.textContent = t('gpsBusy');
      status.className = 'gps-status';
      status.textContent = t('gpsHold');
    }

    function apply(stillTuning) {
      if (!gps.best || gps.manual) return;
      $('lat').value = gps.best.latitude.toFixed(6);
      $('lng').value = gps.best.longitude.toFixed(6);
      state.accuracy = gps.best.accuracy;
      clearError('loc');
      saveDraft();
      paintGps(stillTuning);
    }

    function onReading(pos) {
      var c = pos.coords;
      if (!gps.best || c.accuracy < gps.best.accuracy) {
        gps.best = { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy };
        var reached = gps.best.accuracy <= target;
        apply(!reached);                           // الأولى تظهر فوراً وكل أدق يحدّثها
        if (reached) gpsStop();
      }
    }

    function onFail(err) {
      gpsStop();
      if (gps.best) { paintGps(false); return; }   // معنا قراءة صالحة بالفعل
      if (auto) return;                            // تشغيل تلقائي: اصمت
      btn.classList.remove('locating');
      btn.disabled = false;
      txt.textContent = t('gpsBtn');
      status.className = 'gps-status warn';
      status.textContent = err.code === 1 ? t('gpsDenied')
                         : err.code === 3 ? t('gpsTimeout')
                         : t('gpsFail');
    }

    gps.watchId = navigator.geolocation.watchPosition(onReading, onFail, {
      enableHighAccuracy: true,
      timeout: maxWait,
      maximumAge: 0,
    });

    // تنتهي مدة التحسين: نتوقف ونُبقي أفضل ما وصلنا إليه
    gps.timer = setTimeout(function () {
      gpsStop();
      if (gps.best) paintGps(false);
      else if (!auto) {
        btn.classList.remove('locating');
        btn.disabled = false;
        txt.textContent = t('gpsBtn');
        status.className = 'gps-status warn';
        status.textContent = t('gpsTimeout');
      }
    }, maxWait);
  }

  function takeLocation() { startGpsWatch(false); }

  /* ------------------------------------------------------------
     الصورة
     نصغّرها لحظة الاختيار — فتُحفظ في المسودة صغيرة ويرى المهندس حجمها
     الحقيقي، لا 3-4 م.ب كما التقطها الهاتف —
     ونطبع البيانات عليها لحظة الحفظ (حتى تحمل الإحداثيات النهائية).
     ------------------------------------------------------------ */
  function onPhotoPicked(file) {
    if (!file) return;
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);

    state.photoUrl = URL.createObjectURL(file);
    $('photoImg').src = state.photoUrl;
    $('photoInfo').textContent = t('photoBusy');
    $('photoPreview').classList.remove('is-hidden');
    clearError('photo');

    var pick = ++photoSeq;      // صورة ثانية قبل أن تنتهي الأولى: الأخيرة تكسب
    state.photoName = file.name || 'photo.jpg';
    state.photoFile = file;
    state.photoOrigSize = file.size;
    state.photoB64 = '';

    var busy = shrinkPhoto(file).then(function (small) {
      if (small) return { b64: small.b64, size: small.size, type: 'image/jpeg' };
      return blobToBase64(file).then(function (b64) {
        return { b64: b64, size: file.size, type: file.type || 'image/jpeg' };
      });
    }).then(function (r) {
      if (pick !== photoSeq) return;
      state.photoB64 = r.b64; state.photoSize = r.size; state.photoType = r.type;
      $('photoInfo').textContent = photoSizeLabel();
      saveDraft(true);
    }).catch(function () {
      if (pick !== photoSeq) return;
      $('photoInfo').textContent = t('photoFail');
      state.photoB64 = ''; state.photoFile = null;
    }).then(function () {
      if (state.photoBusy === busy) state.photoBusy = null;
    });
    state.photoBusy = busy;
  }

  /* «صُغّرت من 3.4 MB إلى 420 KB» — بكلمات لا بسهم: الأرقام لاتينية والسطر
     عربي، فالسهم بينهما ينقلب في العرض ويوحي بالعكس */
  function photoSizeLabel() {
    var from = state.photoOrigSize, to = state.photoSize;
    if (from && to && from > to * 1.1) return t('photoShrunk', { from: human(from), to: human(to) });
    return human(to);
  }

  /* تصغير بلا ختم إلى PHOTO_MAX_EDGE_PX. يرجّع null إن لم يلزم أو لم يمكن،
     فتبقى الصورة كما هي — لا تُفقد صورة بسبب متصفح قديم. */
  function shrinkPhoto(blob) {
    var max = Number(CFG.PHOTO_MAX_EDGE_PX || 0);
    if (!max || !window.createImageBitmap || !document.createElement('canvas').toBlob) return Promise.resolve(null);
    return createImageBitmap(blob).then(function (bmp) {
      var longEdge = Math.max(bmp.width, bmp.height);
      if (longEdge <= max) { if (bmp.close) bmp.close(); return null; }
      var s = max / longEdge;
      var cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * s);
      cv.height = Math.round(bmp.height * s);
      var ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      if (bmp.close) bmp.close();
      return canvasToJpeg(cv, 0.92);
    }).catch(function () { return null; });
  }

  function clearPhoto() {
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
    photoSeq++;                 // تصغير جارٍ لصورة أُزيلت لا يعيدها
    state.photoB64 = ''; state.photoName = ''; state.photoType = '';
    state.photoSize = 0; state.photoOrigSize = 0; state.photoFile = null;
    state.photoBusy = null; state.photoUrl = '';
    $('photoImg').removeAttribute('src');
    $('photoPreview').classList.add('is-hidden');
    $('photoCamera').value = '';
    $('photoGallery').value = '';
  }

  /* الختم: شريط أسفل الصورة فيه التاريخ والوقت والإحداثيات والطريق والكيلومتر.
     كُتب بأرقام وحروف لاتينية عمداً حتى يقرأه أي شخص مهما كانت لغته،
     ولتفادي انقلاب اتجاه الأرقام داخل نص عربي. */
  function drawStamp(ctx, w, h, rec) {
    var when = String(rec.capturedAt || '');
    var lines = [
      when.slice(0, 10) + '   ' + when.slice(11, 16) + '   UTC' + when.slice(19),
      // الدقة لا تُطبع: تظهر في التطبيق فقط، ولا تذهب إلى الجدول ولا إلى الصورة
      'LAT ' + Number(rec.lat).toFixed(6) + '    LNG ' + Number(rec.lng).toFixed(6),
      // الختم لاتيني ليقرأه أي جنسية، فنترجم الاتجاه بدل كتابته بالعربية
      'RD ' + rec.roadNo + (rec.direction === 'عكسي' ? '  OPP' : rec.direction ? '  MAIN' : '') +
        '    KM ' + Number(rec.kmFrom).toFixed(3) +
        (Number(rec.kmTo) !== Number(rec.kmFrom) ? ' > ' + Number(rec.kmTo).toFixed(3) : ''),
    ];

    var fs = Math.max(13, Math.round(w / 40));
    var pad = Math.round(fs * 0.7);
    var lineH = Math.round(fs * 1.5);
    var boxH = lineH * lines.length + pad * 2;
    var top = h - boxH;

    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.fillRect(0, top, w, boxH);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, top, w, Math.max(2, Math.round(fs * 0.14)));

    ctx.font = '700 ' + fs + 'px Tajawal, Segoe UI, Tahoma, sans-serif';
    ctx.fillStyle = '#ffffff';
    for (var i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], pad, top + pad + i * lineH);
    }
    ctx.restore();
  }

  function canvasToJpeg(cv, quality) {
    return new Promise(function (resolve) {
      cv.toBlob(function (out) {
        if (!out) return resolve(null);
        blobToBase64(out).then(function (b64) { resolve({ b64: b64, size: out.size }); })
          .catch(function () { resolve(null); });
      }, 'image/jpeg', quality);
    });
  }

  /* نسخة صغيرة تُدمج في الجدول صورةً فعلية تنزل مع Excel.
     تُصنع من الصورة المختومة فتحمل الختم نفسه. فشلها لا يوقف شيئاً:
     السيرفر يبني الصورة من رابط الأصل. */
  function sheetCopy(cv) {
    var edge = Number(CFG.PHOTO_SHEET_EDGE_PX || 0);
    if (!edge) return Promise.resolve('');
    var s = Math.min(1, edge / Math.max(cv.width, cv.height));
    var sc = document.createElement('canvas');
    sc.width = Math.max(1, Math.round(cv.width * s));
    sc.height = Math.max(1, Math.round(cv.height * s));
    var c = sc.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(cv, 0, 0, sc.width, sc.height);
    return canvasToJpeg(sc, 0.85).then(function (r) { return r ? r.b64 : ''; });
  }

  /* تصغير + ختم + نسخة الجدول. يرجّع base64 جاهزاً للإرسال.
     المصدر الملف الأصلي إن بقي في الذاكرة: يُصغَّر ويُختم بضغطة JPEG واحدة،
     فلا تُضغط الصورة مرتين. وبعد إغلاق التطبيق واستعادة المسودة: من المصغّرة. */
  function renderPhoto(rec) {
    var max = Number(CFG.PHOTO_MAX_EDGE_PX || 0);
    var stamp = CFG.PHOTO_STAMP !== false;
    var plain = { b64: state.photoB64, type: state.photoType, size: state.photoSize, thumb: '' };

    if (!max && !stamp && !Number(CFG.PHOTO_SHEET_EDGE_PX || 0)) return Promise.resolve(plain);
    if (!window.createImageBitmap || !document.createElement('canvas').toBlob) return Promise.resolve(plain);

    var src = state.photoFile || b64ToBlob(state.photoB64, state.photoType);
    return createImageBitmap(src).then(function (bmp) {
      var w = bmp.width, h = bmp.height;
      if (max) {
        var longEdge = Math.max(w, h);
        if (longEdge > max) { var s = max / longEdge; w = Math.round(w * s); h = Math.round(h * s); }
      }
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      if (stamp) drawStamp(ctx, w, h, rec);

      return canvasToJpeg(cv, 0.92).then(function (main) {
        if (!main) return plain;
        return sheetCopy(cv).catch(function () { return ''; }).then(function (thumb) {
          return { b64: main.b64, type: 'image/jpeg', size: main.size, w: w, h: h, thumb: thumb };
        });
      });
    }).catch(function () { return plain; });
  }

  /* ------------------------------------------------------------
     التحقق من البيانات
     ------------------------------------------------------------ */
  function normalizeDigits(s) {
    if (!s) return '';
    return String(s)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/٫/g, '.')
      .replace(/٬/g, '')
      .replace(/,/g, '.')
      .trim();
  }

  function showError(key, msg) {
    var el = $('err-' + key);
    if (!el) return;
    el.textContent = msg;
    var card = el.closest('.card');
    if (card) card.classList.add('invalid');
  }
  function clearError(key) {
    var el = $('err-' + key);
    if (!el) return;
    el.textContent = '';
    var card = el.closest('.card');
    if (card) card.classList.remove('invalid');
  }
  function clearAllErrors() {
    ['roadNo', 'direction', 'assetType', 'km', 'loc', 'condition', 'photo'].forEach(clearError);
  }

  function collectAndValidate() {
    clearAllErrors();
    var bad = null;

    var roadNo = $('roadNo').value.trim();
    if (!roadNo) { showError('roadNo', t('errRoad')); bad = bad || 'roadNo'; }

    if (!state.direction) { showError('direction', t('errDirection')); bad = bad || 'direction'; }

    var assetType = state.assetType;
    if (assetType === 'أخرى') assetType = $('assetTypeOther').value.trim();
    if (!assetType) { showError('assetType', t('errAsset')); bad = bad || 'assetType'; }

    /* «من» و«إلى» رقمان فقط، بلا أي شرط بينهما: الثاني قد يكون أصغر أو أكبر
       أو مساوياً. المهندس يعرف طريقه أكثر من أي قاعدة نكتبها هنا. */
    var fromRaw = normalizeDigits($('kmFrom').value);
    var toRaw = normalizeDigits($('kmTo').value);
    var kmFrom = parseFloat(fromRaw);
    var kmTo = parseFloat(toRaw);

    if (fromRaw === '' || toRaw === '' || isNaN(kmFrom) || isNaN(kmTo)) {
      showError('km', t('errKmNum')); bad = bad || 'km';
    }

    var lat = parseFloat(normalizeDigits($('lat').value));
    var lng = parseFloat(normalizeDigits($('lng').value));
    if (isNaN(lat) || isNaN(lng)) { showError('loc', t('errLoc')); bad = bad || 'loc'; }
    else if (lat < -90 || lat > 90 || lng < -180 || lng > 180) { showError('loc', t('errLocRange')); bad = bad || 'loc'; }

    if (!state.condition) { showError('condition', t('errCond')); bad = bad || 'condition'; }
    if (!state.photoB64) { showError('photo', t('errPhoto')); bad = bad || 'photo'; }

    if (bad) {
      var card = $('err-' + bad) && $('err-' + bad).closest('.card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }

    return {
      recordId: uuid(),
      capturedAt: localIso(new Date()),
      roadNo: roadNo,
      direction: state.direction,
      assetType: assetType,
      kmFrom: kmFrom,
      kmTo: kmTo,
      condition: state.condition,
      notes: $('notes').value.trim(),
      lat: lat,
      lng: lng,
      // دقة الموقع لا تُرسَل أصلاً: تظهر في التطبيق فقط
      photoName: state.photoName,
      photoType: state.photoType || 'image/jpeg',
      photoSize: state.photoSize,
      photoW: state.photoW || 0,     // منهما يحسب السيرفر ارتفاع الصف
      photoH: state.photoH || 0,
    };
  }

  /* ------------------------------------------------------------
     تفريغ الطابور
     ------------------------------------------------------------ */
  /* flushPromise لا flushing فقط: لو ضغط المهندس «ارفع الكل» بينما رفع
     تلقائي شغّال، لا نرفض ضغطته بل نُرجع له العملية الجارية نفسها فينتظرها.
     بغير ذلك يرجع الوعد فوراً فيظلّ الزر معطّلاً على «جارٍ الرفع…» واللوح
     مفتوحاً — وهو ما رآه الفحص فعلاً. */
  var flushing = false;
  var flushPromise = null;

  function flushQueue(silent) {
    if (flushing) return flushPromise || Promise.resolve(0);
    if (!navigator.onLine || !getAuth()) return Promise.resolve(0);
    flushing = true;
    var sent = 0, locked = false;

    flushPromise = queueAll().then(function (items) {
      var chain = Promise.resolve();
      (items || []).forEach(function (item) {
        chain = chain.then(function () {
          if (locked) return null;
          return postRecord(item.record, queuedPhoto(item), item.code)
            .then(function () { sent++; return queueDel(item.recordId); })
            .catch(function (e) { if (e && e.revoked) locked = true; });
        });
      });
      return chain;
    }).then(function () {
      return refreshQueueChip();
    }).then(function (left) {
      flushing = false;
      flushPromise = null;
      if (locked) { lockOut(); return sent; }
      if (sent > 0 && !silent) {
        toast(left ? t('okFlushedLeft', { n: sent, left: left }) : t('okFlushed', { n: sent }), 'ok');
      }
      return sent;
    }).catch(function () { flushing = false; flushPromise = null; return 0; });

    return flushPromise;
  }

  /* ------------------------------------------------------------
     العدّاد وإعادة تهيئة النموذج
     ------------------------------------------------------------ */
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function bumpCounter() {
    var c = { day: todayKey(), n: 0 };
    try { c = JSON.parse(localStorage.getItem(COUNT_KEY) || 'null') || c; } catch (e) {}
    if (c.day !== todayKey()) c = { day: todayKey(), n: 0 };
    c.n++;
    try { localStorage.setItem(COUNT_KEY, JSON.stringify(c)); } catch (e) {}
    paintCounter();
  }
  function paintCounter() {
    var c = null;
    try { c = JSON.parse(localStorage.getItem(COUNT_KEY) || 'null'); } catch (e) {}
    var n = (c && c.day === todayKey()) ? c.n : 0;
    $('counter').textContent = n === 0 ? t('counterNone') : t('counterSome', { n: n });
  }

  function resetFormKeepSticky() {
    $('kmFrom').value = '';
    $('kmTo').value = '';
    $('notes').value = '';
    clearPhoto();
    clearDraft();
    state.condition = '';
    selectChip($('conditions'), '');
    clearAllErrors();

    // الأصل التالي موقعه جديد: ننسى قراءة السابق ونبدأ نمسك الموقع من الآن،
    // فبينما يكتب رقم الكيلومتر يكون الجهاز جاهزاً.
    gpsReset();
    $('gpsBtn').classList.remove('located');
    $('gpsBtnText').textContent = t('gpsBtn');
    $('gpsStatus').textContent = t('gpsStale');
    $('gpsStatus').className = 'gps-status warn';
    startGpsWatch(true);

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ------------------------------------------------------------
     الحفظ
     ------------------------------------------------------------ */
  function onSubmit(ev) {
    ev.preventDefault();

    // الصورة ما زالت تُصغَّر: ننتظرها بدل أن نقول «أضف صورة» وهي ظاهرة أمامه
    if (state.photoBusy) {
      var btnWait = $('saveBtn');
      btnWait.disabled = true;
      state.photoBusy.then(function () { btnWait.disabled = false; onSubmit(ev); });
      return;
    }

    if (!CFG.ENDPOINT || CFG.ENDPOINT.indexOf('http') !== 0) {
      toast(t('noEndpoint'), 'error', 5000);
      return;
    }
    var me = getAuth();
    if (!me) { openGate(); return; }
    var author = me.code;        // يُحفظ مع السجل فيُرفع باسم صاحبه مهما تغيّر المستخدم

    var rec = collectAndValidate();
    if (!rec) return;

    var btn = $('saveBtn');
    btn.disabled = true;
    btn.classList.add('sending');
    btn.textContent = t('stamping');

    saveSticky({ roadNo: rec.roadNo, direction: state.direction, assetType: state.assetType });

    function finish(msg, kind) {
      btn.disabled = false;
      btn.classList.remove('sending');
      btn.textContent = t('save');
      toast(msg, kind, 3600);
      bumpCounter();
      resetFormKeepSticky();
      refreshQueueChip();
    }

    // نطبع البيانات على الصورة أولاً، ثم نرسل أو نضع في الطابور.
    // الترتيب مهم: السجل المنتظر يجب أن يكون مختوماً بالفعل.
    renderPhoto(rec).then(function (img) {
      rec.photoSize = img.size || rec.photoSize;
      if (img.w && img.h) { rec.photoW = img.w; rec.photoH = img.h; }
      btn.textContent = t('saving');

      return postRecord(rec, img).then(function (res) {
        clearDraft();
        finish(t('okSaved', { n: res.row || '' }), 'ok');
      }).catch(function (err) {
        if (err && err.revoked) {
          btn.disabled = false;
          btn.classList.remove('sending');
          btn.textContent = t('save');
          return queuePut({
            recordId: rec.recordId, record: rec, code: author,
            photoB64: img.b64, photoType: img.type, photoThumbB64: img.thumb || '', queuedAt: Date.now(),
          }).then(function () { refreshQueueChip(); lockOut(); });
        }
        // لا اتصال: نحفظ السجل مختوماً ونرسله تلقائياً لاحقاً
        return queuePut({
          recordId: rec.recordId, record: rec, code: author,
          photoB64: img.b64, photoType: img.type, photoThumbB64: img.thumb || '', queuedAt: Date.now(),
        }).then(function () { return clearDraft(); })
          .then(function () { finish(t('okQueued'), 'queued'); checkStorage(); })
          .catch(function () {
            btn.disabled = false;
            btn.classList.remove('sending');
            btn.textContent = t('save');
            toast(t('saveFail', { e: (err && err.message) || '' }), 'error', 6000);
          });
      });
    });
  }

  /* ------------------------------------------------------------
     استعادة المسودة
     ------------------------------------------------------------ */
  function restoreDraft() {
    return loadDraft().then(function (d) {
      if (isEmptyDraft(d)) return false;

      $('roadNo').value = d.roadNo || '';
      if (d.direction) { state.direction = d.direction; selectChip($('directions'), d.direction); }
      if (d.assetType) { state.assetType = d.assetType; selectChip($('assetTypes'), d.assetType); }
      $('assetTypeOther').value = d.assetTypeOther || '';
      $('assetTypeOther').classList.toggle('is-hidden', d.assetType !== 'أخرى');
      $('kmFrom').value = d.kmFrom || d.km || '';   // d.km من مسودة نسخة أقدم
      $('kmTo').value = d.kmTo || '';
      $('lat').value = d.lat || '';
      $('lng').value = d.lng || '';
      state.accuracy = d.accuracy;
      if (d.condition) { state.condition = d.condition; selectChip($('conditions'), d.condition); }
      $('notes').value = d.notes || '';

      if (d.photoB64) {
        state.photoB64 = d.photoB64;
        state.photoName = d.photoName || 'photo.jpg';
        state.photoType = d.photoType || 'image/jpeg';
        state.photoSize = d.photoSize || 0;
        state.photoOrigSize = d.photoOrigSize || 0;
        $('photoImg').src = 'data:' + state.photoType + ';base64,' + d.photoB64;
        $('photoInfo').textContent = photoSizeLabel();
        $('photoPreview').classList.remove('is-hidden');
      }
      return true;
    }).catch(function () { return false; });
  }

  /* ------------------------------------------------------------
     التشغيل
     ------------------------------------------------------------ */
  function init() {
    var saved = 'ar';
    try { saved = localStorage.getItem(LANG_KEY) || 'ar'; } catch (e) {}

    var sticky = loadSticky();
    if (sticky.roadNo) $('roadNo').value = sticky.roadNo;
    if (sticky.direction) state.direction = sticky.direction;
    if (sticky.assetType) state.assetType = sticky.assetType;

    applyLang(saved);

    // البوابة: من دخل مرة واحدة يفتح له التطبيق مباشرة حتى بلا شبكة،
    // والتحقق يتكرر عند كل إرسال — فالإيقاف يسري فوراً.
    if (getAuth()) {
      closeGate();
      keepStorage();
      startHeartbeat();
      startGpsWatch(true);     // يمسك الموقع من أول ثانية بدل ما تستناه بعدين
    } else if (getPending()) {
      showPendingView();
      checkPending();          // ربما وافق المسؤول منذ آخر فتح
    } else {
      showGateView('viewCode');
      openGate();
    }

    $('gateBtn').addEventListener('click', submitGate);
    $('reqBtn').addEventListener('click', submitRequest);
    $('pendBtn').addEventListener('click', checkPending);
    $('toRequest').addEventListener('click', function () {
      $('gateErr').textContent = '';
      showGateView('viewRequest');
      $('reqName').focus();
    });
    $('toCode').addEventListener('click', function () { showGateView('viewCode'); });
    $('toCode2').addEventListener('click', function () { showGateView('viewCode'); });
    $('reqPhone').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitRequest(); }
    });
    $('gateCode').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitGate(); }
    });
    $('gateLang').addEventListener('click', function () { applyLang(lang === 'ar' ? 'en' : 'ar'); });
    $('langBtn').addEventListener('click', function () { applyLang(lang === 'ar' ? 'en' : 'ar'); });

    $('logoutBtn').addEventListener('click', askLogout);
    $('confirmNo').addEventListener('click', closeConfirm);
    $('confirmYes').addEventListener('click', doLogout);
    $('confirmBox').addEventListener('click', function (e) {
      if (e.target === $('confirmBox')) closeConfirm();   // الضغط خارج الصندوق = لا
    });

    $('gpsBtn').addEventListener('click', takeLocation);
    $('cameraBtn').addEventListener('click', function () { $('photoCamera').click(); });
    $('galleryBtn').addEventListener('click', function () { $('photoGallery').click(); });
    $('photoCamera').addEventListener('change', function (e) { onPhotoPicked(e.target.files[0]); });
    $('photoGallery').addEventListener('change', function (e) { onPhotoPicked(e.target.files[0]); });
    $('photoRemove').addEventListener('click', function () { clearPhoto(); saveDraft(true); });
    $('assetForm').addEventListener('submit', onSubmit);

    // الضغط على العدّاد يفتح القائمة بدل محاولة صامتة لا يرى المهندس نتيجتها
    $('queueChip').addEventListener('click', openPendSheet);
    $('pendWarnBtn').addEventListener('click', openPendSheet);
    $('pendCloseBtn').addEventListener('click', closePendSheet);
    $('pendSheet').addEventListener('click', function (e) {
      if (e.target === $('pendSheet')) closePendSheet();
    });
    $('pendAllBtn').addEventListener('click', function () {
      if (!navigator.onLine) { toast(t('queueOffline'), 'queued'); return; }
      var b = $('pendAllBtn');
      b.disabled = true;
      b.textContent = t('pendSending');

      // الزر يعود إلى حاله في كل الأحوال — نجاحاً أو فشلاً
      var done = function () {
        b.disabled = false;
        b.textContent = t('pendSendAll');
      };

      flushQueue(false)
        .then(queueAll)
        .then(function (items) {
          done();
          paintPendList(items);
          if (!items || !items.length) closePendSheet();
        })
        .catch(done);
    });

    ['roadNo', 'kmFrom', 'kmTo', 'lat', 'lng', 'notes', 'assetTypeOther'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        if (id === 'lat' || id === 'lng') {
          clearError('loc');
          // كتب الإحداثي بيده: نوقف التحديث في الخلفية فوراً حتى لا نمسح كلامه
          gps.manual = true;
          gpsStop();
          $('gpsStatus').className = 'gps-status';
          $('gpsStatus').textContent = t('gpsManual');
        }
        else if (id === 'kmFrom' || id === 'kmTo') clearError('km');
        else if (id === 'assetTypeOther') clearError('assetType');
        else if (id !== 'notes') clearError(id);
        saveDraft();
      });
    });

    window.addEventListener('online', function () { flushQueue(false); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { ping(); flushQueue(true); }
    });

    // محاولة دورية: في الطرق النائية الشبكة بترجع لثوانٍ من غير ما يتولّد
    // حدث online، فما ينفعش نستنى الأحداث وحدها.
    var everyMs = Math.max(1, Number(CFG.RETRY_EVERY_MIN || 2)) * 60 * 1000;
    setInterval(function () {
      if (document.hidden || !navigator.onLine) return;
      queueAll().then(function (items) {
        if (items && items.length) flushQueue(true);
      }).catch(function () {});
    }, everyMs);

    refreshQueueChip().then(function (n) {
      if (n > 0) { flushQueue(true); checkStorage(); }
    });
    restoreDraft().then(function (had) { if (had) toast(t('draftBack'), 'queued', 4500); });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
