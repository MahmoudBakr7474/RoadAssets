/**
 * ============================================================
 *  حصر أصول الطرق — السيرفر (Google Apps Script)
 *
 *  يستقبل السجل من الهاتف، ويتحقق من صلاحية المستخدم،
 *  ثم يحفظ الصورة في Drive ويضيف صفاً في الجدول والصورة داخله.
 *
 *  التركيب: افتح الجدول ثم Extensions ثم Apps Script والصق هذا الكود.
 *  ============================================================
 */

// ---------------- الإعدادات ----------------

/**
 * معرّف الجدول. اتركه فارغاً ما دام الكود ملصقاً داخل الجدول نفسه
 * (Extensions ← Apps Script) — فهو يصل إليه تلقائياً.
 * املأه فقط إن نقلت الكود إلى مشروع Apps Script مستقل.
 * المعرّف تجده في رابط الجدول بين /d/ و /edit
 */
var SPREADSHEET_ID = '';

/** اسم تبويب السجلات */
var SHEET_NAME = 'الأصول';

/** اسم تبويب الصلاحيات — منه تمنح الوصول وتوقفه */
var USERS_SHEET = 'المستخدمون';

/** مجلد الصور في Drive (يُنشأ تلقائياً أول مرة) */
var PHOTO_FOLDER = 'صور أصول الطرق';

/**
 * رقم نسخة الخادم. يرتفع كلما تغيّر شكل البيانات.
 * التطبيق يقرؤه عند الدخول، فإن وجد الخادم أقدم منه نبّه فوراً — بدل أن
 * تُكتب الحقول في أعمدة خاطئة بصمت كما حدث قبل.
 */
var SERVER_VERSION = 8;

/**
 * نسخة شكل الجدول. ترتفع مع أي تغيير في الأعمدة أو المقاسات أو شكل الصور.
 * تُخزَّن داخل الورقة نفسها، فأول سجل بعد النشر يرى أن الجدول أقدم فيصلحه.
 * بذلك لا يحتاج المالك أن يفتح المحرّر ويشغّل setup بعد كل نشر.
 */
var LAYOUT_VERSION = 12;

/**
 * مقاس خانة الصورة — ثابت لكل الصفوف.
 *
 * الأرقام مختارة لتطابق ما ضبطه المالك في Excel بعد التصدير:
 *   عرض العمود 17 حرفاً  ≈ 124 بكسل   (17 × 7 + 5 بخط Calibri 11)
 *   ارتفاع الصف 60 نقطة  =  80 بكسل   (60 × 96 ÷ 72)
 *
 * جوجل شيت يقيس بالبكسل وExcel بالحروف والنقاط، ومن هنا التحويل.
 */
var PHOTO_COL_WIDTH = 124;
var PHOTO_ROW_HEIGHT = 80;

/**
 * شكل الصورة داخل الخانة. الأصل في Drive لا يتأثر بأيٍّ من هذه:
 *
 *   'stretch' — تُمَدّ لتملأ الخانة. كل الصور بمقاس واحد تماماً، لكن النِّسَب
 *               تتشوّه: صورة طولية 3:4 داخلة في خانة 1.55:1 يتضاعف عرضها.
 *               هذا ما كان يفعله ماكرو Excel القديم: AddPicture بعرض الخلية
 *               وارتفاعها.
 *   'crop'    — تُقَصّ من الأطراف: مقاس واحد ونِسَب سليمة، لكن حوافّ الصورة
 *               تغيب عن المعاينة.
 *   'fit'     — تدخل كاملةً محافظةً على نسبتها، فيتفاوت عرضها بين الصفوف.
 *
 * التبديل بينها كلمة واحدة ثم نشر — لا شيء غيرها يتغيّر.
 */
var PHOTO_FIT = 'stretch';

/**
 * صورة فعلية في عمود «صورة» — لا صيغة IMAGE.
 *
 * الجدول يُنزَّل Excel، وExcel لا يفهم صيغة IMAGE التي تشير إلى Google: يظهر
 * ‎#NAME?‎ أو ‎#BLOCKED!‎ مكان الصورة. والصورة «داخل الخلية» لا تنزل معه بثبات.
 * أما الصورة العائمة فوق الخانة بمقاسها فهي جزء من الملف نفسه، فتنزل معه في
 * Excel وPDF.
 *
 * ثمنها أنها لا تتحرك مع الفرز والتصفية داخل Google Sheets.
 * اجعلها false للرجوع إلى صيغة IMAGE: تتحرك مع الفرز، ولا تنزل مع Excel.
 */
var PHOTO_REAL_IMAGE = true;

/**
 * أطول ضلع للصورة المدمجة في الجدول، بالبكسل. الأصل في Drive لا يتأثر.
 *
 * 800 تكفي لتكبير الصورة والنظر فيها، وتُبقي ملف Excel خفيفاً (نحو 100 ك.ب
 * للصورة). وGoogle يرفض الصورة العائمة فوق مليون بكسل، و800×600 أقل من نصفها.
 * التطبيق يرسل هذه النسخة جاهزة (PHOTO_SHEET_EDGE_PX في config.js)، وهذا الرقم
 * للصفوف القديمة وللهواتف التي لم تتحدّث بعد.
 */
var PHOTO_EMBED_EDGE = 800;

/**
 * مشاركة ملفات الصور على «أي شخص لديه الرابط».
 *
 * صيغة IMAGE تحتاجها لتعرض الصورة، والصورة الفعلية تحتاجها لتُبنى من رابط
 * Google في الصفوف القديمة. الرابط معرّف عشوائي طويل غير مفهرس ولا يمكن
 * تخمينه، والجدول نفسه يبقى خاصاً.
 *
 * اجعلها false إن أردت أن تبقى الصور خاصة تماماً: تبقى الصورة الفعلية من
 * نسخة الهاتف، وتنزل الصفوف القديمة إلى مصغّرة Drive الصغيرة.
 */
var PHOTO_IN_CELL = true;

/**
 * اجعلها true إذا أردت أن يفتح رابط الصورة لأي شخص يملكه
 * (مفيد إذا كان المكتب يفتح الجدول من حساب Google آخر).
 * ملاحظة: PHOTO_IN_CELL يفعّل المشاركة ضمناً.
 */
var MAKE_PHOTOS_LINK_SHARED = false;

/** القيم المقبولة في عمود الحالة بتبويب المستخدمين */
var STATUS_ACTIVE = 'مفعّل';
var STATUS_OFF = 'موقوف';
var STATUS_PENDING = 'قيد الموافقة';

/** الأدوار: المدير وحده يفتح صفحة /admin ويصدر الأكواد ويوقفها */
var ROLE_ADMIN = 'مدير';
var ROLE_ENG = 'مهندس';

/** بريد المسؤول لتنبيهه بطلبات الصلاحية. اتركه فارغاً ليذهب إلى صاحب الجدول. */
var NOTIFY_EMAIL = '';

/** أقصى عدد طلبات معلّقة في وقت واحد — يمنع إغراق الجدول بطلبات عبثية */
var MAX_PENDING = 20;

// ---------------- أعمدة الجدول ----------------

var HEADERS = [
  'م (No.)',
  'التاريخ والوقت (Date & Time)',
  'المهندس المسؤول (Engineer)',
  'رقم الطريق (Road No.)',
  'الاتجاه (Direction)',
  'نوع الأصل (Asset Type)',
  'من كم (KM From)',
  'إلى كم (KM To)',
  'المسافة (Distance)',
  'الحالة (Condition)',
  'ملاحظات (Notes)',
  'خط العرض (Latitude)',
  'خط الطول (Longitude)',
  'الخريطة (Map)',
  'صورة (Photo)',
  'رابط الصورة (Photo Link)',
  'معرّف السجل (Record ID)'
];

// أرقام الأعمدة كلها هنا — لا أرقام ثابتة في باقي الملف، فعمود جديد سطر واحد
var COL_KM_FROM = 7;
var COL_KM_TO = 8;
var COL_DIST = 9;       // |إلى − من|: صيغة، فتتصحّح وحدها إن صُحّح الكيلومتر في الجدول
var COL_COND = 10;
var COL_NOTES = 11;
var COL_LAT = 12;
var COL_LNG = 13;
var COL_MAP = 14;
var COL_PHOTO = 15;     // الصورة نفسها، كبيرة وواضحة
var COL_LINK = 16;      // يفتح الأصل بدقته الكاملة في Drive
var COL_RECID = 17;     // مخفي: يقرؤه الخادم ليمنع تكرار السجل، ولا يحتاجه أحد بعينه

var COL_WIDTHS = [45, 145, 120, 95, 85, 110, 85, 85, 85, 95, 200, 105, 105, 95, PHOTO_COL_WIDTH, 140, 90];
var TEXT_COLS = [3, 4, 5, 6, COL_COND, COL_NOTES, COL_RECID];

/**
 * المسافة بلا سالب: الطريق قد يُقاس من الكيلومتر الأكبر إلى الأصغر.
 * R1C1 نسبية لعمودي «من» و«إلى» في الصف نفسه، وبلا فواصل بين وسائط —
 * فلا تتأثر بلغة الجدول كما تأثرت HYPERLINK. وABS تنزل في Excel كما هي.
 */
var DIST_FORMULA = '=ABS(R[0]C[-1]-R[0]C[-2])';

var USER_HEADERS = [
  'الاسم (Name)',
  'رمز الدخول (Access Code)',
  'الحالة (Status)',
  'آخر ظهور (Last Seen)',
  'عدد السجلات (Records)',
  'الاتصال (Online)',
  'الهاتف (Phone)',
  'الدور (Role)'
];

/** خلال كم دقيقة من آخر ظهور يُعتبر المستخدم متصلاً */
var ONLINE_WINDOW_MIN = 6;

/** الجدول الذي نعمل عليه — مربوطاً كان أو بالمعرّف */
function book() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var active = SpreadsheetApp.getActive();
  if (!active) {
    throw new Error('الكود غير مرتبط بجدول. املأ SPREADSHEET_ID في أعلى الملف.');
  }
  return active;
}

// ---------------- نقاط الدخول ----------------

/**
 * للتأكد من أن النشر يعمل: افتح رابط /exec في المتصفح.
 * ‎?diag=1‎ يضيف جرداً لعمود الصورة — منه تعرف أداة النشر أن التحويل اكتمل.
 */
function doGet(e) {
  // الجدول مرّة واحدة: هذه الدالة تُستدعى مع كل دخول للتطبيق
  var sh = getSheet();

  // الجدول أقدم من الكود: يُصلَح هنا أيضاً لا مع أول سجل وحده. أداة النشر
  // تفتح هذا الرابط بعد كل نشر، فيتحوّل الجدول فوراً — بلا انتظار مهندس يسجّل
  // ولا مالك يضغط القائمة. وقبلها نزّل المالك Excel فوجد الصيغة القديمة كما هي.
  if (getLayoutMark(sh, 'photoLayout') !== String(LAYOUT_VERSION)) upgradeLayoutNow(sh);

  var out = {
    ok: true,
    service: 'حصر أصول الطرق',
    version: SERVER_VERSION,
    sheet: SHEET_NAME,
    rows: Math.max(0, sh.getLastRow() - 1),
    // الطريقة التي نجحت في عرض الصور: بها نعرف — دون فتح الجدول — إن كنا
    // على الصيغة (تتحرك مع الفرز) أم هبطنا للصورة العائمة
    photoFit: PHOTO_FIT,
    photoMode: getLayoutMark(sh, 'photoMode'),
    photoError: getLayoutMark(sh, 'photoError'),
    layout: getLayoutMark(sh, 'photoLayout') + '/' + LAYOUT_VERSION
  };
  if (e && e.parameter && e.parameter.diag) out.photos = photoCensus(sh);
  return json(out);
}

/** أقصى وقت يصرفه doGet على تحويل الجدول — الطلب التالي يُكمل من حيث وقف */
var DOGET_REBUILD_BUDGET_MS = 20 * 1000;

/**
 * تحويل الجدول من doGet. القفل نفسه الذي يأخذه السجل، فلا يتسابقان على
 * الصفوف؛ وإن كان سجل يُكتب الآن فهو يُصلح الجدول بنفسه، فلا ننتظره.
 */
function upgradeLayoutNow(sheet) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    if (getLayoutMark(sheet, 'photoLayout') === String(LAYOUT_VERSION)) return;
    upgradeLayout(sheet, DOGET_REBUILD_BUDGET_MS);
  } catch (err) {
  } finally {
    lock.releaseLock();
  }
}

/**
 * ما في عمود الصورة: صور فعلية، وصيغ، ونص احتياطي، وخانات فارغة.
 * وحجم آخر صورة في Drive — منه يُعرف أن الهاتف يصغّر الصور فعلاً.
 */
function photoCensus(sheet) {
  var c = { images: 0, formulas: 0, text: 0, empty: 0, lastPhotoKB: 0 };
  var last = sheet.getLastRow();
  if (last < 2) return c;
  var withImage = {};
  var imgs = sheet.getImages();
  for (var i = 0; i < imgs.length; i++) {
    var a = imgs[i].getAnchorCell();
    if (a.getColumn() === COL_PHOTO) withImage[a.getRow()] = true;
  }
  var cells = sheet.getRange(2, COL_PHOTO, last - 1, 1);
  var formulas = cells.getFormulas(), values = cells.getValues();
  for (var r = 0; r < formulas.length; r++) {
    if (withImage[r + 2]) c.images++;
    else if (formulas[r][0]) c.formulas++;
    else if (String(values[r][0])) c.text++;
    else c.empty++;
  }
  try {
    var links = sheet.getRange(2, COL_LINK, last - 1, 1).getRichTextValues();
    for (var k = links.length - 1; k >= 0; k--) {
      var id = driveIdFromUrl(links[k][0] ? links[k][0].getLinkUrl() : '');
      if (!id) continue;
      c.lastPhotoKB = Math.round(DriveApp.getFileById(id).getSize() / 1024);
      break;
    }
  } catch (e) {}
  return c;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return json({ ok: false, error: 'السيرفر مشغول — أعد المحاولة' });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ ok: false, error: 'لا توجد بيانات في الطلب' });
    }

    var payload = JSON.parse(e.postData.contents);

    // طلب صلاحية جديد — لا يحتاج رمزاً، ولا يمنح وصولاً حتى يوافق المسؤول
    if (payload.action === 'request') return handleRequest(payload);

    var user = findUser(payload.code);

    // التحقق يتكرر مع كل طلب، فالإيقاف يسري فوراً
    if (!user) {
      return json({ ok: false, revoked: true, error: 'رمز غير صحيح' });
    }
    if (user.pending) {
      return json({ ok: false, pending: true, name: user.name, error: 'طلبك قيد مراجعة المسؤول' });
    }
    if (!user.active) {
      return json({ ok: false, revoked: true, error: 'صلاحيتك موقوفة' });
    }

    // أوامر صفحة المدير — لا يفتحها إلا من دوره «مدير»
    if (payload.action && payload.action.indexOf('admin') === 0) {
      if (!user.isAdmin) {
        return json({ ok: false, error: 'هذه الصفحة للمدير وحده' });
      }
      touchUser(user, 0);
      if (payload.action === 'adminList')   return adminList();
      if (payload.action === 'adminCreate') return adminCreate(payload);
      if (payload.action === 'adminStatus') return adminStatus(payload);
      return json({ ok: false, error: 'أمر غير معروف' });
    }

    if (payload.action === 'auth') {
      touchUser(user, 0);
      return json({ ok: true, name: user.name, isAdmin: !!user.isAdmin, version: SERVER_VERSION });
    }

    // نبضة يرسلها التطبيق كل بضع دقائق وهو مفتوح،
    // لتُحدَّث خانة «آخر ظهور» فيَظهر المهندس متصلاً في الجدول.
    if (payload.action === 'ping') {
      touchUser(user, 0);
      return json({ ok: true });
    }

    var rec = payload.record || {};
    if (!rec.recordId) return json({ ok: false, error: 'السجل بلا معرّف' });

    var sheet = getSheet();
    // قبل أي قراءة أو كتابة: سجل بالترتيب الجديد في جدول بالقديم يقع في أعمدة
    // خاطئة، والبحث عن التكرار يقرأ عموداً غير عمود المعرّف
    ensureColumns(sheet);

    // إذا وصل السجل نفسه مرتين (إعادة محاولة مثلاً) لا نكرّره
    var existing = findRecordRow(sheet, rec.recordId);
    if (existing > 0) return json({ ok: true, row: existing, duplicate: true });

    var row = sheet.getLastRow() + 1;
    var photoId = writeRecord(sheet, row, rec, payload.photo, user.name);
    touchUser(user, 1);

    return json({ ok: true, row: row, photoId: photoId || '' });

  } catch (err) {
    return json({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * يسجّل طلب صلاحية في الجدول بحالة «قيد الموافقة».
 * يُنشأ الرمز فوراً ويُحفظ على هاتف الطالب، لكنه لا يفتح شيئاً
 * حتى يحوّل المسؤول الحالة إلى «مفعّل» — فالموافقة بيده وحده.
 */
function handleRequest(payload) {
  var name = String(payload.name || '').trim();
  var phone = String(payload.phone || '').trim();
  if (name.length < 3) return json({ ok: false, error: 'اكتب اسمك كاملاً' });

  var sh = getUsersSheet();
  var last = sh.getLastRow();
  var pending = 0;

  if (last >= 2) {
    var rows = sh.getRange(2, 1, last - 1, 3).getValues();
    for (var i = 0; i < rows.length; i++) {
      var st = String(rows[i][2] || '').trim();
      if (st === STATUS_PENDING) pending++;
      // طلب مكرر بنفس الاسم: نعيد الرمز نفسه بدل إنشاء صف جديد
      if (st === STATUS_PENDING && String(rows[i][0] || '').trim() === name) {
        return json({ ok: true, pending: true, code: String(rows[i][1] || '').trim(), name: name });
      }
    }
  }
  if (pending >= MAX_PENDING) {
    return json({ ok: false, error: 'هناك طلبات كثيرة قيد المراجعة — راجع المسؤول' });
  }

  var code = makeCode();
  var row = Math.max(last, 1) + 1;
  sh.getRange(row, 1, 1, 5).setValues([[name, code, STATUS_PENDING, '', 0]]);
  sh.getRange(row, 7).setValue(phone);
  setOnlineFormula(sh, row);
  notifyAdmin(name, phone, code);

  return json({ ok: true, pending: true, code: code, name: name });
}

// ---------------- أوامر المدير ----------------

/** كل المستخدمين بحالاتهم وأكوادهم — تُعرض في صفحة /admin */
function adminList() {
  var sh = getUsersSheet();
  var last = sh.getLastRow();
  var out = [];
  if (last >= 2) {
    var rows = sh.getRange(2, 1, last - 1, 8).getValues();
    for (var i = 0; i < rows.length; i++) {
      var name = String(rows[i][0] || '').trim();
      var code = String(rows[i][1] || '').trim();
      if (!name && !code) continue;
      var seen = rows[i][3];
      out.push({
        name: name,
        code: code,
        status: String(rows[i][2] || '').trim() || STATUS_ACTIVE,
        lastSeen: (seen instanceof Date) ? Utilities.formatDate(seen, 'Africa/Cairo', 'yyyy-MM-dd HH:mm') : '',
        online: (seen instanceof Date) && (new Date().getTime() - seen.getTime()) / 60000 <= ONLINE_WINDOW_MIN,
        records: Number(rows[i][4]) || 0,
        phone: String(rows[i][6] || '').trim(),
        role: String(rows[i][7] || '').trim() || ROLE_ENG
      });
    }
  }
  return json({ ok: true, users: out, sheetUrl: book().getUrl() });
}

/** إنشاء حساب مهندس جديد مفعَّل مباشرة */
function adminCreate(payload) {
  var name = String(payload.name || '').trim();
  var phone = String(payload.phone || '').trim();
  if (name.length < 3) return json({ ok: false, error: 'اكتب الاسم كاملاً' });

  var sh = getUsersSheet();
  var code = makeCode(2);
  var row = Math.max(sh.getLastRow(), 1) + 1;
  sh.getRange(row, 1, 1, 5).setValues([[name, code, STATUS_ACTIVE, '', 0]]);
  sh.getRange(row, 7).setValue(phone);
  sh.getRange(row, 8).setValue(ROLE_ENG);
  setOnlineFormula(sh, row);

  return json({ ok: true, name: name, code: code, phone: phone });
}

/** إيقاف مهندس أو تفعيله أو الموافقة على طلبه */
function adminStatus(payload) {
  var target = normCode(payload.target);
  var status = String(payload.status || '').trim();
  if (!target) return json({ ok: false, error: 'لم يُحدَّد المستخدم' });
  if (status !== STATUS_ACTIVE && status !== STATUS_OFF && status !== STATUS_PENDING) {
    return json({ ok: false, error: 'حالة غير معروفة' });
  }

  var u = findUser(target);
  if (!u) return json({ ok: false, error: 'المستخدم غير موجود' });
  if (u.isAdmin && status !== STATUS_ACTIVE) {
    return json({ ok: false, error: 'لا يمكن إيقاف حساب المدير' });
  }

  u.sheet.getRange(u.row, 3).setValue(status);
  return json({ ok: true, name: u.name, status: status });
}

/** تنبيه المسؤول بالبريد عند ورود طلب جديد */
function notifyAdmin(name, phone, code) {
  try {
    var to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
    if (!to) return;
    var NL = String.fromCharCode(10);
    var body = [
      'الاسم: ' + name,
      'الهاتف: ' + (phone || '-'),
      'الرمز المبدئي: ' + code,
      '',
      'للموافقة: افتح الجدول، تبويب «' + USERS_SHEET + '»، وحوّل الحالة إلى «' + STATUS_ACTIVE + '».',
      book().getUrl()
    ].join(NL);
    MailApp.sendEmail(to, 'طلب صلاحية جديد — حصر أصول الطرق', body);
  } catch (e) {}
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------- الصلاحيات ----------------

function getUsersSheet() {
  var ss = book();
  var sh = ss.getSheetByName(USERS_SHEET);
  if (!sh) sh = ss.insertSheet(USERS_SHEET);
  if (sh.getLastRow() === 0) initUsersSheet(sh);
  return sh;
}

function initUsersSheet(sh) {
  sh.setRightToLeft(true);
  sh.getRange(1, 1, 1, USER_HEADERS.length)
    .setValues([USER_HEADERS])
    .setFontWeight('bold')
    .setBackground('#1a1f71')
    .setFontColor('#ffffff')
    .setVerticalAlignment('middle')
    .setWrap(true);
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 46);
  var widths = [190, 160, 110, 150, 120, 120, 130, 100];
  for (var i = 0; i < widths.length; i++) sh.setColumnWidth(i + 1, widths[i]);

  // عمودا الاسم والرمز نصّ عادي
  sh.getRange(2, 1, sh.getMaxRows() - 1, 2).setNumberFormat('@');

  // قائمة منسدلة لعمود الحالة حتى لا يُكتب خطأً
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList([STATUS_ACTIVE, STATUS_PENDING, STATUS_OFF], true)
    .setAllowInvalid(false)
    .build();
  sh.getRange(2, 3, sh.getMaxRows() - 1, 1).setDataValidation(rule);

  var range = sh.getRange(2, 3, sh.getMaxRows() - 1, 1);
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(STATUS_ACTIVE)
      .setBackground('#dcfce7').setFontColor('#166534').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(STATUS_PENDING)
      .setBackground('#fef9c3').setFontColor('#854d0e').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(STATUS_OFF)
      .setBackground('#fee2e2').setFontColor('#991b1b').setRanges([range]).build()
  ]);
}

/**
 * توحيد شكل الرمز قبل المقارنة.
 *
 * بدون هذا يفشل الدخول من هاتف آخر لأسباب لا ذنب للمهندس فيها:
 * الكيبورد العربي يكتب ٧ بدل 7، وiOS يحوّل الشرطة - إلى شرطة طويلة –،
 * واللصق يجرّ مسافة أو محرفاً خفياً معه. فنُسقط كل ما ليس حرفاً أو رقماً
 * لاتينياً من الطرفين: المكتوب في الهاتف والمخزّن في الجدول.
 */
function normCode(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
    .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** يبحث عن الرمز ويعيد بياناته، أو null إذا لم يوجد */
function findUser(code) {
  var want = normCode(code);
  if (!want) return null;
  var sh = getUsersSheet();
  var last = sh.getLastRow();
  if (last < 2) return null;

  var rows = sh.getRange(2, 1, last - 1, 8).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (normCode(rows[i][1]) !== want) continue;
    var status = String(rows[i][2] || '').trim();
    return {
      row: i + 2,
      name: String(rows[i][0] || '').trim() || 'بدون اسم',
      status: status,
      pending: status === STATUS_PENDING,
      active: status === STATUS_ACTIVE,
      isAdmin: String(rows[i][7] || '').trim() === ROLE_ADMIN,
      sheet: sh
    };
  }
  return null;
}

/** يسجّل آخر دخول ويزيد عدّاد السجلات */
function touchUser(user, addRecords) {
  try {
    user.sheet.getRange(user.row, 4).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
    setOnlineFormula(user.sheet, user.row);
    if (addRecords) {
      var cur = Number(user.sheet.getRange(user.row, 5).getValue()) || 0;
      user.sheet.getRange(user.row, 5).setValue(cur + addRecords);
    }
  } catch (e) {}
}

/**
 * صيغة تحسب حالة الاتصال من «آخر ظهور».
 * اخترناها صيغة لا قيمة يكتبها السيرفر، لأن السيرفر لا يعرف متى
 * يُغلق المهندس التطبيق — فلن تتحول الحالة إلى «غير متصل» أبداً.
 * الصيغة تحسب الفرق الزمني بنفسها فتصدق في الحالتين.
 */
function setOnlineFormula(sh, row) {
  try {
    sh.getRange(row, 6).setFormula(
      '=IF($D' + row + '="","",IF((NOW()-$D' + row + ')*1440<=' + ONLINE_WINDOW_MIN +
      ',"✅ متصل","⚫ غير متصل"))'
    );
  } catch (e) {}
}

/** رمز من ٨ خانات بدون الحروف والأرقام المتشابهة (0/O و 1/I) */
function makeCode(groups) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var n = (groups || 2) * 4;
  var out = '';
  for (var i = 0; i < n; i++) {
    out += abc.charAt(Math.floor(Math.random() * abc.length));
    if (i % 4 === 3 && i !== n - 1) out += '-';
  }
  return out;
}

// ---------------- جدول السجلات ----------------

function getSheet() {
  var ss = book();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) initSheet(sheet);
  return sheet;
}

function initSheet(sheet) {
  applySheetLayout(sheet);
}

/**
 * يكتب عناوين تبويب السجلات وتنسيقه.
 *
 * مفصولة عن initSheet عن قصد: initSheet لا تُستدعى إلا والتبويب فارغ تماماً،
 * فلو تغيّرت الأعمدة بعد أن صار في الجدول صفوف لظلّت العناوين القديمة مكانها
 * إلى الأبد. setup تستدعي هذه مباشرة فتُحدِّث جدولاً قائماً.
 */
function applySheetLayout(sheet) {
  var ss = sheet.getParent();
  ss.setSpreadsheetTimeZone('Africa/Cairo');
  sheet.setRightToLeft(true);

  sheet.getRange(1, 1, 1, HEADERS.length)
    .setValues([HEADERS])
    .setFontWeight('bold')
    .setBackground('#1a1f71')
    .setFontColor('#ffffff')
    .setVerticalAlignment('middle')
    .setWrap(true);

  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 46);

  for (var i = 0; i < COL_WIDTHS.length; i++) sheet.setColumnWidth(i + 1, COL_WIDTHS[i]);

  // توحيد ارتفاع الصفوف القائمة مع الجديد — وإلا بقيت صفوف قديمة بمقاس آخر
  var dataRows = sheet.getLastRow() - 1;
  if (dataRows > 0) sheet.setRowHeights(2, dataRows, PHOTO_ROW_HEIGHT);

  // مهم للأمان: تثبيت الأعمدة النصية كنصّ.
  // لولا ذلك لَتحوّلت ملاحظة تبدأ بعلامة = إلى معادلة تُنفَّذ.
  for (var c = 0; c < TEXT_COLS.length; c++) {
    sheet.getRange(2, TEXT_COLS[c], sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  }

  // المسافة رقم من أول صف إلى آخر الورقة: لو ورث العمود المُدرَج تنسيق «نص»
  // من جاره لبقيت الصيغة نصاً مكتوباً لا تُحسب
  sheet.getRange(2, COL_DIST, sheet.getMaxRows() - 1, 1).setNumberFormat('0.000');

  // المعرّف مخفي لا محذوف: منه يعرف الخادم أن السجل وصل قبلاً فلا يكرّره
  sheet.hideColumns(COL_RECID);

  var condRange = sheet.getRange(2, COL_COND, sheet.getMaxRows() - 1, 1);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('سليم')
      .setBackground('#dcfce7').setFontColor('#166534').setRanges([condRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('عيب ثانوي')
      .setBackground('#ffedd5').setFontColor('#9a3412').setRanges([condRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('عيب رئيسي')
      .setBackground('#fee2e2').setFontColor('#991b1b').setRanges([condRange]).build()
  ]);
}

/**
 * الجدول القائم بترتيب أعمدة أقدم: يُدرَج العمود الناقص فعلاً، فتنزاح البيانات
 * معه وتبقى كل قيمة تحت عنوانها. كتابة العناوين الجديدة وحدها فوق صفوف قديمة
 * تضع كل حقل تحت العنوان الذي قبله بصمت — وهذا حدث قبلاً.
 * وجوجل يعدّل وحده المراجع المباشرة إلى هذا التبويب في التبويبات الأخرى.
 *
 * تُستدعى تحت القفل دائماً، فلا يُدرَج العمود مرتين.
 */
function ensureColumns(sheet) {
  if (sheet.getLastRow() === 0) return;                      // فارغ: العناوين تُكتب كاملة
  var h = String(sheet.getRange(1, COL_DIST).getValue() || '');
  if (h === HEADERS[COL_DIST - 1]) return;                    // على الترتيب الحالي
  // قبل «المسافة» كان العمود 9 «الحالة». شكل غير هذا لا نعرفه، فلا نلمسه
  if (h.indexOf('الحالة') !== 0) return;
  sheet.insertColumnAfter(COL_DIST - 1);
  sheet.getRange(1, COL_DIST).setValue(HEADERS[COL_DIST - 1]);
  var last = sheet.getLastRow();
  if (last >= 2) {
    sheet.getRange(2, COL_DIST, last - 1, 1).setNumberFormat('0.000').setFormulaR1C1(DIST_FORMULA);
  }
}

function findRecordRow(sheet, recordId) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var ids = sheet.getRange(2, COL_RECID, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(recordId)) return i + 2;
  }
  return 0;
}

/** رابط داخل خانة بدون صيغة HYPERLINK.
 *  السبب: فاصل وسائط الصيغة يتغيّر حسب لغة الحساب،
 *  كما أن RichText ينزل في ملف Excel كرابط حقيقي. */
function setLink(range, text, url) {
  range.setRichTextValue(
    SpreadsheetApp.newRichTextValue().setText(text).setLinkUrl(url).build()
  );
}

// ---------------- كتابة السجل ----------------

function writeRecord(sheet, row, rec, photo, engineer) {
  var when = rec.capturedAt ? new Date(rec.capturedAt) : new Date();
  if (isNaN(when.getTime())) when = new Date();

  // يقبل kmFrom/kmTo، ويقبل km وحدها من نسخة تطبيق أقدم ما زالت في طابور هاتف
  var kmFrom = (rec.kmFrom === '' || rec.kmFrom == null) ? rec.km : rec.kmFrom;
  var kmTo = (rec.kmTo === '' || rec.kmTo == null) ? kmFrom : rec.kmTo;

  sheet.getRange(row, 1, 1, COL_KM_TO).setValues([[
    row - 1,
    when,
    engineer || '',
    rec.roadNo || '',
    rec.direction || '',
    rec.assetType || '',
    (kmFrom === '' || kmFrom == null) ? '' : Number(kmFrom),
    (kmTo === '' || kmTo == null) ? '' : Number(kmTo)
  ]]);
  sheet.getRange(row, COL_DIST).setNumberFormat('0.000').setFormulaR1C1(DIST_FORMULA);
  sheet.getRange(row, COL_COND, 1, COL_LNG - COL_COND + 1).setValues([[
    rec.condition || '',
    rec.notes || '',
    rec.lat === '' ? '' : Number(rec.lat),
    rec.lng === '' ? '' : Number(rec.lng)
  ]]);

  sheet.getRange(row, 2).setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange(row, COL_KM_FROM, 1, COL_DIST - COL_KM_FROM + 1).setNumberFormat('0.000');
  sheet.getRange(row, COL_LAT, 1, 2).setNumberFormat('0.000000');
  sheet.getRange(row, COL_NOTES).setWrap(true);
  sheet.getRange(row, COL_RECID).setValue(rec.recordId);
  sheet.getRange(row, 1, 1, HEADERS.length).setVerticalAlignment('middle');

  if (isFinite(rec.lat) && isFinite(rec.lng) && rec.lat !== '' && rec.lng !== '') {
    var mapUrl = 'https://www.google.com/maps?q=' + rec.lat + ',' + rec.lng;
    setLink(sheet.getRange(row, COL_MAP), 'افتح الخريطة', mapUrl);
  }

  ensurePhotoLayout(sheet, row);

  // يرجّع معرّف الصورة في Drive — به تتحقّق أداة الفحص من الرابط دون فتح الجدول
  return (photo && photo.base64) ? attachPhoto(sheet, row, rec, photo) : '';
}

// ---------------- شكل الجدول وصيانته ----------------

/**
 * علامة مخفية داخل الورقة: نسخة الشكل، والطريقة التي نجحت في عرض الصور.
 *
 * بيانات مطوّر (Developer Metadata) لا تظهر للمالك ولا تأخذ عموداً. فائدتها
 * أن أول سجل بعد أي نشر يكتشف أن الجدول أقدم من الكود فيصلحه وحده — بدل أن
 * يبقى على شكله القديم حتى يفتح المالك المحرّر ويشغّل setup بيده.
 */
function getLayoutMark(sheet, key) {
  try {
    var all = sheet.getDeveloperMetadata();
    for (var i = 0; i < all.length; i++) {
      if (all[i].getKey() === key) return String(all[i].getValue() || '');
    }
  } catch (e) {}
  return '';
}

function setLayoutMark(sheet, key, value) {
  try {
    var all = sheet.getDeveloperMetadata();
    for (var i = 0; i < all.length; i++) {
      if (all[i].getKey() === key) { all[i].setValue(String(value)); return; }
    }
    sheet.addDeveloperMetadata(key, String(value));
  } catch (e) {}
}

/** أقصى وقت تستغرقه إعادة بناء الصور في المرّة الواحدة */
var PHOTO_REBUILD_BUDGET_MS = 90 * 1000;

/**
 * يضبط شكل الجدول ومقاس الصف، ويصلح الجدول كله مرّة واحدة بعد كل نشر.
 *
 * الشكل زينة لا تستحق أن تُفشل تسجيل أصل في الميدان، فكل شيء هنا داخل try.
 */
function ensurePhotoLayout(sheet, row) {
  try {
    sheet.setRowHeight(row, PHOTO_ROW_HEIGHT);
    sheet.setColumnWidth(COL_PHOTO, PHOTO_COL_WIDTH);

    if (getLayoutMark(sheet, 'photoLayout') === String(LAYOUT_VERSION)) return;
    upgradeLayout(sheet, PHOTO_REBUILD_BUDGET_MS);
  } catch (e) {}
}

function upgradeLayout(sheet, budgetMs) {
  ensureColumns(sheet);
  applySheetLayout(sheet);
  if (rebuildPhotoCells(sheet, budgetMs)) {
    setLayoutMark(sheet, 'photoLayout', LAYOUT_VERSION);
    setLayoutMark(sheet, 'photoError', '');   // خطأ نسخة قديمة لا يضلّل بعد نجاحها
  }
}

/** يستخرج معرّف ملف Drive من رابطه */
function driveIdFromUrl(url) {
  var s = String(url || '');
  var m = s.match(/\/d\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  m = s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  return m ? m[1] : '';
}

/**
 * يعيد بناء صور العمود كله بالشكل الحالي، معتمداً على رابط الأصل المحفوظ
 * في العمود المجاور — فلا يحتاج أن تُرفع الصور من جديد.
 *
 * يرجّع true إن أتمّ الجدول، وfalse إن بلغ حدّ الوقت فتوقّف ليُكمل السجلُ
 * التالي من حيث وقف (الأب سكريبت يقطع التنفيذ عند ست دقائق).
 */
function rebuildPhotoCells(sheet, budgetMs) {
  var budget = budgetMs || PHOTO_REBUILD_BUDGET_MS;
  var last = sheet.getLastRow();
  if (last < 2) return true;

  var links = sheet.getRange(2, COL_LINK, last - 1, 1).getRichTextValues();

  // الصور العائمة القديمة تطفو فوق الخانة ولا تُستبدل بالكتابة فيها،
  // فنفهرسها بالصف لنزيلها أولاً
  var byRow = {};
  try {
    var floats = sheet.getImages();
    for (var j = 0; j < floats.length; j++) {
      var r = floats[j].getAnchorCell().getRow();
      (byRow[r] = byRow[r] || []).push(floats[j]);
    }
  } catch (e) {}

  var started = Date.now();

  for (var i = 0; i < links.length; i++) {
    var row = i + 2;
    var id = driveIdFromUrl(links[i][0] ? links[i][0].getLinkUrl() : '');
    if (!id) continue;          // صف بلا صورة — لا شأن لنا به

    var old = byRow[row] || [];
    for (var k = 0; k < old.length; k++) { try { old[k].remove(); } catch (e) {} }

    sheet.getRange(row, COL_PHOTO).clearContent();
    setPhotoCell(sheet, row, id, 'صورة الصف ' + (row - 1));

    if (Date.now() - started > budget) return false;
  }
  return true;
}

/** يعيد ضبط مقاس كل الصور — يُشغَّل من قائمة الجدول لا من المحرّر */
function fixPhotoSizes() {
  var sheet = getSheet();
  setLayoutMark(sheet, 'photoMode', '');      // نعيد اختيار الطريقة من أولها
  var done = rebuildPhotoCells(sheet);
  setLayoutMark(sheet, 'photoLayout', done ? LAYOUT_VERSION : '');
  try {
    SpreadsheetApp.getUi().alert(done
      ? 'تم ضبط مقاس كل الصور.'
      : 'ضبطنا جزءاً من الصور — شغّل الأمر مرة أخرى لإكمال الباقي.');
  } catch (e) {}
  return done;
}

// ---------------- الصورة ----------------

/** المساحة المتاحة للصورة داخل الخانة، بعد هامش بسيط */
function photoInnerWidth()  { return PHOTO_COL_WIDTH - 6; }
function photoInnerHeight() { return PHOTO_ROW_HEIGHT - 6; }

/**
 * الرابط الذي يقرأ منه جوجل الصورة.
 * في وضع القصّ نُلحق به المقاس المطلوب: جوجل يرجّع الصورة مقصوصة به تماماً،
 * بضعف مقاس الخانة لتبقى واضحة على الشاشات عالية الكثافة.
 */
function photoSourceUrl(fileId) {
  var url = 'https://lh3.googleusercontent.com/d/' + fileId;
  if (PHOTO_FIT === 'crop') {
    url += '=w' + (PHOTO_COL_WIDTH * 2) + '-h' + (PHOTO_ROW_HEIGHT * 2) + '-c';
  }
  return url;
}

/**
 * الطرق الممكنة لوضع الصورة، مرتّبة من الأفضل إلى الاحتياطي:
 *
 *   formula / formulaSemi — صيغة IMAGE بوضعها الثاني: تَمُدّ الصورة لتملأ
 *     الخانة متجاهلةً نسبتها. نسختان لأن فاصل وسائط الصيغة يتبع لغة الجدول،
 *     وقد وقعنا في هذا قبلاً مع HYPERLINK.
 *   cell — صورة داخل الخلية: تحافظ على النسبة دائماً، فتصلح للقصّ والاحتواء
 *     لا للمدّ.
 *   float — صورة عائمة بمقاس الخانة بالضبط: صورة فعلية تنزل مع Excel وPDF،
 *     لكنها لا تتحرك مع الفرز والتصفية. وهي ما كان ماكرو Excel القديم يفعله.
 */
function photoModeOrder() {
  if (PHOTO_REAL_IMAGE || !PHOTO_IN_CELL) return ['float'];
  if (PHOTO_FIT === 'stretch') return ['formula', 'float'];
  return ['cell', 'float'];
}

/**
 * الفاصل الذي تقبله صيغ هذا الجدول — فاصلة أم فاصلة منقوطة، تبعاً للغته.
 *
 * نكتشفه بصيغة حسابية بسيطة لا بصورة: نتيجتها تُعرف فوراً، بينما الصورة قد
 * تبقى «قيد التحميل» ثوانيَ فتبدو كأنها فشلت. هذا بالضبط ما أوقعنا سابقاً.
 * النتيجة تُحفظ في الورقة فلا تتكرّر التجربة.
 */
function formulaSeparator(sheet) {
  var saved = getLayoutMark(sheet, 'formulaSep');
  if (saved) return saved;

  var sep = ',';
  try {
    var probe = sheet.getRange(1, HEADERS.length + 2);
    probe.setFormula('=SUM(1,2)');
    SpreadsheetApp.flush();
    if (Number(probe.getValue()) !== 3) sep = ';';
    probe.clearContent();
  } catch (e) { sep = ';'; }

  setLayoutMark(sheet, 'formulaSep', sep);
  return sep;
}

/** يضع الصورة بطريقة بعينها. يرجّع true إن لم ترفضها الورقة */
var lastPhotoError = '';

function putPhoto(sheet, row, fileId, alt, mode, blob) {
  var cell = sheet.getRange(row, COL_PHOTO);
  try {
    if (mode === 'formula') {
      cell.setFormula('=IMAGE("' + photoSourceUrl(fileId) + '"' +
        formulaSeparator(sheet) + ' 2)');
      return true;
    }
    if (mode === 'cell') {
      cell.setValue(
        SpreadsheetApp.newCellImage()
          .setSourceUrl(photoSourceUrl(fileId))
          .setAltTextTitle(alt)
          .setAltTextDescription('افتح الصورة الأصلية من العمود المجاور')
          .build()
      );
      return true;
    }
    if (mode === 'float') {
      sizeImage(insertRealImage(sheet, row, fileId, blob));
      return true;
    }
  } catch (e) { lastPhotoError = mode + ' → ' + String(e && e.message ? e.message : e); }
  return false;
}

/**
 * الصورة العائمة من أصغر مصدر يصلح. الأصل لا يصلح أبداً: insertImage يرفض
 * ما فوق مليون بكسل أو ميجابايتين، وصورة الهاتف أضعاف ذلك.
 *
 *   (1) النسخة الصغيرة التي جهّزها الهاتف، بالختم نفسه — بلا شبكة ولا انتظار
 *   (2) رابط Google للصورة مصغّرة إلى PHOTO_EMBED_EDGE — للصفوف القديمة،
 *       وللهاتف الذي لم يتحدّث بعد. يحتاج مشاركة الملف بالرابط
 *   (3) مصغّرة Drive — صغيرة جداً، لكنها لا تحتاج مشاركة
 */
function insertRealImage(sheet, row, fileId, small) {
  var sources = [];
  if (small) sources.push(function () { return small; });
  if (fileId) {
    sources.push(function () { return embedUrl(fileId); });
    sources.push(function () { return DriveApp.getFileById(fileId).getThumbnail(); });
  }
  var err = null;
  for (var i = 0; i < sources.length; i++) {
    try {
      var src = sources[i]();
      if (src) return sheet.insertImage(src, COL_PHOTO, row);
    } catch (e) { err = e; }
  }
  throw err || new Error('لا مصدر للصورة');
}

/** رابط Google للصورة بأطول ضلع PHOTO_EMBED_EDGE */
function embedUrl(fileId) {
  return 'https://lh3.googleusercontent.com/d/' + fileId + '=s' + PHOTO_EMBED_EDGE;
}

/**
 * الصيغة قد تُكتب بنجاح ثم تعرض ‎#ERROR!‎ — وهذا لا يرمي استثناءً، فلا تكشفه
 * إلا قراءة الخانة بعد حساب الورقة.
 */
function photoCellBroken(sheet, row) {
  try {
    SpreadsheetApp.flush();
    var v = String(sheet.getRange(row, COL_PHOTO).getValue() || '');
    /* ‎#N/A‎ تعني «قيد التحميل» في أغلب الأحوال، والصورة تظهر بعد ثانية.
       الخطأ الحقيقي الذي يستحق النزول للاحتياطي هو ‎#ERROR!‎ وحده. */
    return v.indexOf('#ERROR') === 0;
  } catch (e) { return false; }
}

/**
 * يكتب الصورة في خانتها، ويحفظ الطريقة التي نجحت حتى لا نفحص مع كل سجل:
 * الفحص يحتاج flush وهو بطيء، والمهندس في الميدان ينتظر.
 */
function setPhotoCell(sheet, row, fileId, alt, blob) {
  var order = photoModeOrder();
  var saved = getLayoutMark(sheet, 'photoMode');
  // المحفوظة قد تكون من إعداد سابق: صيغة IMAGE لا تُكتب بعد التحوّل للصورة الفعلية
  if (saved && order.indexOf(saved) >= 0 && putPhoto(sheet, row, fileId, alt, saved, blob)) return saved;

  for (var i = 0; i < order.length; i++) {
    if (!putPhoto(sheet, row, fileId, alt, order[i], blob)) continue;
    if (order[i] === 'float' || !photoCellBroken(sheet, row)) {
      setLayoutMark(sheet, 'photoMode', order[i]);
      return order[i];
    }
    sheet.getRange(row, COL_PHOTO).clearContent();   // فشلت، ننظّف قبل التالية
  }

  setLayoutMark(sheet, 'photoError', lastPhotoError || 'الصيغة كُتبت ثم أعطت خطأ');
  sheet.getRange(row, COL_PHOTO)
    .setValue('افتح الرابط المجاور ←')
    .setFontColor('#9a3412')
    .setWrap(true);
  return '';
}

function attachPhoto(sheet, row, rec, photo) {
  var bytes = Utilities.base64Decode(photo.base64);
  var blob = Utilities.newBlob(bytes, photo.mimeType || 'image/jpeg', buildPhotoName(rec, photo));

  // (1) الأصل بدقته الكاملة في Drive، مرتَّباً في مجلد لكل طريق.
  //     لا يمسّه أيٌّ من أشكال العرض: المقاس في الجدول وحده.
  var folder = getFolder(PHOTO_FOLDER, DriveApp.getRootFolder());
  var roadFolder = getFolder('طريق ' + (rec.roadNo || 'غير محدد'), folder);
  var file = roadFolder.createFile(blob);

  if (PHOTO_IN_CELL || MAKE_PHOTOS_LINK_SHARED) {
    // صيغة IMAGE والصفوف القديمة تحتاج رابطاً يستطيع Google الوصول إليه
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  }

  /* (2) الرابط في العمود المجاور لا في خانة الصورة: خلية فيها صورة لا تقبل
         أن تكون رابطاً في الوقت نفسه — قيد في Google Sheets. */
  setLink(sheet.getRange(row, COL_LINK), 'افتح الصورة الأصلية', file.getUrl());

  // (3) الصورة في خانتها — من النسخة الصغيرة التي أرسلها الهاتف إن وُجدت
  var small = photo.thumbBase64
    ? Utilities.newBlob(Utilities.base64Decode(photo.thumbBase64), 'image/jpeg',
        'sheet-' + buildPhotoName(rec, photo))
    : null;
  setPhotoCell(sheet, row, file.getId(), buildPhotoName(rec, photo), small);

  return file.getId();
}

/**
 * مقاس الصورة العائمة.
 * في المدّ والقصّ تملأ الخانة بالضبط فتتساوى كل الصفوف (القصّ لا يتاح لصورة
 * عائمة، فتُمَدّ مثلها)، وفي الاحتواء تدخل كاملةً محافظةً على نسبتها.
 */
function sizeImage(img) {
  var w = photoInnerWidth(), h = photoInnerHeight();

  if (PHOTO_FIT !== 'fit') { img.setWidth(w); img.setHeight(h); return; }

  var iw = img.getInherentWidth(), ih = img.getInherentHeight();
  if (!iw || !ih) return;
  var scale = Math.min(w / iw, h / ih);
  if (!(scale > 0) || !isFinite(scale)) return;
  img.setWidth(Math.max(1, Math.round(iw * scale)));
  img.setHeight(Math.max(1, Math.round(ih * scale)));
}

/** اسم واضح للملف: الطريق والكيلومتر والنوع والوقت */
function buildPhotoName(rec, photo) {
  var ext = (photo.mimeType === 'image/png') ? 'png' : 'jpg';
  var stamp = Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyyMMdd-HHmmss');
  var km = (rec.km === '' || rec.km == null) ? '' : rec.km;
  return ['طريق' + (rec.roadNo || ''), 'كم' + km, (rec.assetType || 'أصل'), stamp]
    .join('_').replace(/[\\/:*?"<>|]/g, '-') + '.' + ext;
}

function getFolder(name, parent) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

// ---------------- أدوات تُشغَّل من الجدول ----------------

/** قائمة تظهر في شريط الجدول */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('حصر الأصول')
    .addItem('توليد رموز للمستخدمين الجدد', 'fillMissingCodes')
    .addItem('عرض رموز الدخول', 'showCodes')
    .addItem('إصلاح مقاس الصور', 'fixPhotoSizes')
    .addItem('تجهيز الجداول', 'setup')
    .addToUi();
}

/**
 * اكتب اسم المهندس في تبويب «المستخدمون» ثم شغّل هذا الأمر:
 * يولّد رمزاً لكل اسم بلا رمز، ويجعل حالته «مفعّل».
 */
function fillMissingCodes() {
  var sh = getUsersSheet();
  var last = sh.getLastRow();
  var added = [];

  for (var r = 2; r <= Math.max(last, 2); r++) {
    var name = String(sh.getRange(r, 1).getValue() || '').trim();
    var code = String(sh.getRange(r, 2).getValue() || '').trim();
    if (!name) continue;
    if (!code) {
      code = makeCode();
      sh.getRange(r, 2).setValue(code);
      added.push(name + '  ←  ' + code);
    }
    if (!String(sh.getRange(r, 3).getValue() || '').trim()) {
      sh.getRange(r, 3).setValue(STATUS_ACTIVE);
    }
    setOnlineFormula(sh, r);
  }

  var msg = added.length
    ? 'رموز جديدة:\n\n' + added.join('\n') + '\n\nسلّم كل مهندس رمزه.'
    : 'لا يوجد اسم بلا رمز. أضف الاسم في العمود الأول ثم أعد التشغيل.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

/**
 * شغّل هذه الدالة مرة واحدة من المحرّر (Run) لتجهيز التبويبين
 * والموافقة على الأذونات، وستحصل على أول رمز دخول باسمك.
 */
function setup() {
  var sheet = getSheet();
  var users = getUsersSheet();

  // ترقية تبويب السجلات: تُكتب العناوين والتنسيق حتى لو كان فيه صفوف بالفعل
  ensureColumns(sheet);
  applySheetLayout(sheet);
  var oldRows = Math.max(0, sheet.getLastRow() - 1);
  if (oldRows > 0) {
    Logger.log('تنبيه: في التبويب ' + oldRows + ' صفاً سُجّلت بترتيب أعمدة قديم. ' +
               'امسحها (من الصف 2 إلى أسفل) حتى لا تختلط بالأعمدة الجديدة.');
  }

  // ترقية أي جدول أُنشئ بنسخة أقدم: تصحيح العناوين وكتابة صيغ الاتصال
  users.getRange(1, 1, 1, USER_HEADERS.length)
    .setValues([USER_HEADERS])
    .setFontWeight('bold').setBackground('#1a1f71').setFontColor('#ffffff')
    .setVerticalAlignment('middle').setWrap(true);
  users.setColumnWidth(6, 120);

  if (users.getLastRow() < 2) {
    var code = makeCode(3);                    // رمز المدير أطول: يفتح صفحة الإدارة
    users.getRange(2, 1, 1, 5).setValues([['المدير', code, STATUS_ACTIVE, '', 0]]);
    users.getRange(2, 8).setValue(ROLE_ADMIN);
    Logger.log('رمز دخول المدير: ' + code);
  }

  // قائمة الأدوار
  users.getRange(2, 8, users.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList([ROLE_ADMIN, ROLE_ENG], true).setAllowInvalid(false).build()
  );

  // أول صف هو المدير إن لم يُحدَّد دوره — وإلا لن يفتح أحد صفحة الإدارة
  if (!String(users.getRange(2, 8).getValue() || '').trim()) {
    users.getRange(2, 8).setValue(ROLE_ADMIN);
  }

  for (var r = 2; r <= users.getLastRow(); r++) {
    if (!String(users.getRange(r, 1).getValue() || '').trim()) continue;
    // المطابقة صارت صارمة: حالة فارغة تعني منعاً، فنملأها بالقديم «مفعّل»
    if (!String(users.getRange(r, 3).getValue() || '').trim()) {
      users.getRange(r, 3).setValue(STATUS_ACTIVE);
    }
    if (!String(users.getRange(r, 8).getValue() || '').trim()) {
      users.getRange(r, 8).setValue(ROLE_ENG);
    }
    setOnlineFormula(users, r);
  }

  Logger.log('صفحة الإدارة: أضف /admin إلى رابط الموقع.');

  var folder = getFolder(PHOTO_FOLDER, DriveApp.getRootFolder());
  Logger.log('تبويب السجلات: ' + sheet.getName());
  Logger.log('تبويب الصلاحيات: ' + users.getName());
  Logger.log('مجلد الصور: ' + folder.getUrl());
  Logger.log('رمز الدخول موجود في تبويب «' + USERS_SHEET + '».');
}

/**
 * يعرض كل الرموز وأصحابها وحالاتهم.
 * شغّلها من المحرّر (Run) في أي وقت — لا تحتاج إعادة نشر.
 */
function showCodes() {
  var sh = getUsersSheet();
  var last = sh.getLastRow();
  if (last < 2) {
    var m = 'لا يوجد أي مستخدم بعد.\n\nاكتب اسماً في العمود الأول بتبويب «' +
            USERS_SHEET + '» ثم شغّل fillMissingCodes،\nأو شغّل setup للحصول على أول رمز.';
    try { SpreadsheetApp.getUi().alert(m); } catch (e) {}
    Logger.log(m);
    return;
  }

  var rows = sh.getRange(2, 1, last - 1, 3).getValues();
  var lines = [];
  for (var i = 0; i < rows.length; i++) {
    var name = String(rows[i][0] || '').trim();
    var code = String(rows[i][1] || '').trim();
    if (!name && !code) continue;
    var status = String(rows[i][2] || '').trim() || STATUS_ACTIVE;
    lines.push('[' + status + '] ' + (name || 'بدون اسم') + '   ←   ' + (code || 'بلا رمز'));
  }

  var msg = 'رموز الدخول:\n\n' + lines.join('\n');
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
  Logger.log(msg);
}
