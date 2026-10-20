/* ============================================================
   صفحة إدارة المستخدمين
   يفتحها المدير وحده برمزه. منها يُنشئ حسابات المهندسين،
   ويرسل لكل واحد رمزه، ويوقف من يشاء فوراً.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.CONFIG || {};
  var KEY = 'ra.admin';

  var STATUS_ACTIVE = 'مفعّل';
  var STATUS_OFF = 'موقوف';
  var STATUS_PENDING = 'قيد الموافقة';

  function $(id) { return document.getElementById(id); }

  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 3000);
  }

  /* نفس توحيد الرمز المستخدم في التطبيق والسيرفر */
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

  function post(payload) {
    payload.code = adminCode();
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
        if (!data) throw new Error('رد غير مفهوم من السيرفر');
        return data;
      });
    });
  }

  function adminCode() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function setAdminCode(c) { try { localStorage.setItem(KEY, c); } catch (e) {} }
  function dropAdminCode() { try { localStorage.removeItem(KEY); } catch (e) {} }

  function openGate() {
    document.body.classList.add('locked');
    $('gate').classList.remove('is-hidden');
  }
  function closeGate() {
    document.body.classList.remove('locked');
    $('gate').classList.add('is-hidden');
  }

  /* ------------------------------------------------------------
     الدخول
     ------------------------------------------------------------ */
  function login(silent) {
    var err = $('loginErr'), btn = $('loginBtn');
    if (!CFG.ENDPOINT || CFG.ENDPOINT.indexOf('http') !== 0) {
      err.textContent = 'لم يُضبط رابط Apps Script في ملف config.js بعد.';
      return;
    }
    if (!silent) {
      btn.disabled = true;
      btn.textContent = 'جارٍ التحقق…';
    }

    post({ action: 'adminList' }).then(function (data) {
      btn.disabled = false;
      btn.textContent = 'دخول';
      if (!data.ok) {
        dropAdminCode();
        openGate();
        if (!silent) err.textContent = data.error || 'رمز غير صحيح';
        return;
      }
      closeGate();
      render(data);
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = 'دخول';
      if (!silent) err.textContent = 'تعذّر الاتصال. تحقّق من الشبكة ثم أعد المحاولة.';
    });
  }

  function submitLogin() {
    var code = normCode($('adminCode').value);
    $('loginErr').textContent = '';
    if (!code) return;
    setAdminCode(code);
    login(false);
  }

  function refresh() {
    post({ action: 'adminList' }).then(function (data) {
      if (!data.ok) { dropAdminCode(); openGate(); return; }
      render(data);
    }).catch(function () { toast('تعذّر الاتصال', 'error'); });
  }

  /* ------------------------------------------------------------
     عرض المستخدمين
     ------------------------------------------------------------ */
  function statTile(n, label, cls) {
    return '<div class="stat ' + (cls || '') + '">' +
           '<div class="stat-n">' + n + '</div>' +
           '<div class="stat-l">' + label + '</div></div>';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function waLink(phone, name, code) {
    var digits = String(phone || '').replace(/[^0-9]/g, '');
    if (!digits) return '';
    if (digits.charAt(0) === '0') digits = '2' + digits;          // مفتاح مصر
    var nl = String.fromCharCode(10);
    var msg = 'رمز دخولك إلى تطبيق حصر أصول الطرق:' + nl + code + nl + nl +
              'افتح الرابط من Safari ثم أضفه إلى الشاشة الرئيسية:' + nl + location.origin + '/';
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(msg);
  }

  function userCard(u) {
    var isPending = u.status === STATUS_PENDING;
    var isOff = u.status === STATUS_OFF;
    var cls = 'user' + (isOff ? ' is-off' : '') + (isPending ? ' is-pending' : '');

    var meta = [];
    if (u.phone) meta.push(esc(u.phone));
    meta.push(u.records + ' سجل');
    meta.push(u.lastSeen ? ('آخر ظهور ' + u.lastSeen) : 'لم يدخل بعد');

    var badge = u.role === 'مدير' ? '<span class="user-badge">مدير</span>' : '';
    var wa = waLink(u.phone, u.name, u.code);

    var actions = '';
    if (isPending) {
      actions += '<button class="mini approve" data-act="activate" data-code="' + esc(u.code) + '">موافقة</button>';
      actions += '<button class="mini stop" data-act="stop" data-code="' + esc(u.code) + '">رفض</button>';
    } else if (isOff) {
      actions += '<button class="mini start" data-act="activate" data-code="' + esc(u.code) + '">تفعيل</button>';
    } else if (u.role !== 'مدير') {
      actions += '<button class="mini stop" data-act="stop" data-code="' + esc(u.code) + '">إيقاف</button>';
    }
    if (wa) actions += '<a class="mini wa" href="' + esc(wa) + '" target="_blank" rel="noopener">واتساب</a>';

    return '<div class="' + cls + '">' +
      '<span class="user-dot' + (u.online ? ' on' : '') + '"></span>' +
      '<div class="user-main">' +
        '<div class="user-name">' + esc(u.name) + badge + '</div>' +
        '<div class="user-meta">' + meta.join(' · ') + '</div>' +
      '</div>' +
      '<button class="user-code" data-act="copy" data-code="' + esc(u.code) + '">' + esc(u.code) + '</button>' +
      '<div class="user-actions">' + actions + '</div>' +
      '</div>';
  }

  function render(data) {
    var users = data.users || [];
    var online = 0, off = 0, pending = 0, records = 0;
    users.forEach(function (u) {
      if (u.online) online++;
      if (u.status === STATUS_OFF) off++;
      if (u.status === STATUS_PENDING) pending++;
      records += u.records || 0;
    });

    $('stats').innerHTML =
      statTile(users.length, 'مستخدم') +
      statTile(online, 'متصل الآن', 'good') +
      statTile(pending, 'طلب معلّق', pending ? 'warn' : '') +
      statTile(off, 'موقوف', off ? 'bad' : '') +
      statTile(records, 'إجمالي السجلات');

    var pend = users.filter(function (u) { return u.status === STATUS_PENDING; });
    var rest = users.filter(function (u) { return u.status !== STATUS_PENDING; });

    $('pendingWrap').innerHTML = pend.length
      ? '<p class="sec-hint pending-note">' + pend.length + ' طلب ينتظر موافقتك</p>'
      : '';

    var ordered = pend.concat(rest);
    $('usersWrap').innerHTML = ordered.length
      ? ordered.map(userCard).join('')
      : '<p class="muted">لا يوجد مستخدمون بعد. أضف أول مهندس من الأعلى.</p>';

    if (data.sheetUrl) $('sheetLink').href = data.sheetUrl;
  }

  /* ------------------------------------------------------------
     الأوامر
     ------------------------------------------------------------ */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(function () { toast('نُسخ الرمز ✓', 'ok'); })
        .catch(function () { toast(text); });
    } else {
      toast(text);
    }
  }

  function setStatus(target, status) {
    post({ action: 'adminStatus', target: target, status: status }).then(function (data) {
      if (!data.ok) { toast(data.error || 'تعذّر التنفيذ', 'error'); return; }
      toast(data.name + ' ← ' + status, 'ok');
      refresh();
    }).catch(function () { toast('تعذّر الاتصال', 'error'); });
  }

  function createUser() {
    var name = ($('newName').value || '').trim();
    var phone = ($('newPhone').value || '').trim();
    var btn = $('createBtn'), err = $('createErr');
    err.textContent = '';
    if (name.length < 3) { err.textContent = 'اكتب الاسم كاملاً'; return; }

    btn.disabled = true;
    btn.textContent = 'جارٍ الإنشاء…';

    post({ action: 'adminCreate', name: name, phone: phone }).then(function (data) {
      btn.disabled = false;
      btn.textContent = 'إنشاء حساب';
      if (!data.ok) { err.textContent = data.error || 'تعذّر الإنشاء'; return; }

      $('createdName').textContent = data.name;
      $('createdCode').textContent = data.code;
      $('copyBtn').setAttribute('data-code', data.code);

      var wa = waLink(data.phone, data.name, data.code);
      if (wa) { $('waBtn').href = wa; $('waBtn').classList.remove('is-hidden'); }
      else { $('waBtn').classList.add('is-hidden'); }

      $('createdBox').classList.remove('is-hidden');
      $('newName').value = '';
      $('newPhone').value = '';
      refresh();
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = 'إنشاء حساب';
      err.textContent = 'تعذّر الاتصال';
    });
  }

  /* ------------------------------------------------------------
     التشغيل
     ------------------------------------------------------------ */
  function init() {
    $('loginBtn').addEventListener('click', submitLogin);
    $('adminCode').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitLogin(); }
    });
    $('refreshBtn').addEventListener('click', refresh);
    $('logoutBtn').addEventListener('click', function () {
      dropAdminCode();
      $('adminCode').value = '';
      openGate();
    });
    $('createBtn').addEventListener('click', createUser);
    $('newPhone').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); createUser(); }
    });
    $('copyBtn').addEventListener('click', function () {
      copyText(this.getAttribute('data-code') || '');
    });

    // مستمع واحد يخدم كل البطاقات مهما أُعيد بناؤها
    document.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-act');
      var code = el.getAttribute('data-code');
      if (act === 'copy') copyText(code);
      else if (act === 'stop') setStatus(code, STATUS_OFF);
      else if (act === 'activate') setStatus(code, STATUS_ACTIVE);
    });

    if (adminCode()) login(true); else openGate();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
