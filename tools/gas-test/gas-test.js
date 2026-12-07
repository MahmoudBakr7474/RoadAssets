const fs = require('fs'), vm = require('vm');
const { makeEnv } = require('./gas-mock.js');

const log = [];
const { env, book, mails } = makeEnv(log);
const ctx = vm.createContext(Object.assign({ console }, env));
vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });

const call = (fn, ...a) => vm.runInContext(fn, ctx).apply(null, a);
const post = (obj) => {
  const r = vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify(obj) } });
  return JSON.parse(r.getContent());
};

let pass = 0, fail = 0;
const ok = (c, label, extra) => {
  console.log((c ? '  ✓ ' : '  ✗ ') + label + (extra ? '  → ' + extra : ''));
  c ? pass++ : fail++;
};

console.log('=== 1) setup ===');
try {
  call('setup');
  ok(true, 'اشتغلت من غير أخطاء');
} catch (e) { ok(false, 'setup رمت استثناء', e.message); }

const line = log.find(l => l.indexOf('رمز دخول المدير') === 0);
ok(!!line, 'طبعت رمز المدير', line);
const ADMIN = line ? line.split(':')[1].trim() : '';
ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ADMIN), 'الرمز 12 حرفاً بثلاث مجموعات', ADMIN);

const users = book.getSheetByName('المستخدمون');
const recs = book.getSheetByName('الأصول');
ok(!!users, 'تبويب المستخدمون اتعمل');
ok(!!recs, 'تبويب الأصول اتعمل');
ok(users.getRange(1,1).getValue() === 'الاسم (Name)', 'عناوين المستخدمين');
ok(users.getRange(2,8).getValue() === 'مدير', 'دور أول صف = مدير', users.getRange(2,8).getValue());

console.log('');
console.log('=== 1ب) ترقية جدول قديم فيه صفوف بالفعل ===');
// نحاكي الوضع الحقيقي: عناوين قديمة + صفوف تجريبية، ثم نشغّل setup
recs.getRange(1, 1, 1, 6).setValues([['م (No.)', 'التاريخ والوقت (Date & Time)',
  'المهندس (Engineer)', 'رقم الطريق (Road No.)', 'نوع الأصل (Asset Type)',
  'العلامة الكيلومترية (KM)']]);
recs.getRange(2, 1).setValue(1);
recs.getRange(2, 6).setValue(42.3);
ok(recs.getRange(1, 6).getValue() === 'العلامة الكيلومترية (KM)', 'رجّعنا العناوين القديمة');
ok(recs.getLastRow() >= 2, 'وفيه صف بيانات — زي جدوله بالظبط');

call('setup');
ok(recs.getRange(1, 3).getValue() === 'المهندس المسؤول (Engineer)', 'العنوان اتصحّح رغم وجود صفوف',
   recs.getRange(1, 3).getValue());
// نقرأ المواضع من HEADERS نفسها بدل أرقام ثابتة تتعطّل مع كل عمود جديد
const HDRS = vm.runInContext('HEADERS', ctx);
const at = (name) => HDRS.findIndex(h => h.indexOf(name) === 0) + 1;
ok(recs.getRange(1, at('من كم')).getValue() === 'من كم (KM From)', 'عمود «من كم» اتكتب',
   'عمود ' + at('من كم'));
ok(recs.getRange(1, at('إلى كم')).getValue() === 'إلى كم (KM To)', 'عمود «إلى كم» اتكتب');
ok(recs.getRange(1, at('الاتجاه')).getValue() === 'الاتجاه (Direction)', 'وعمود الاتجاه كمان');
ok(log.some(l => l.indexOf('تنبيه:') === 0), 'نبّه على الصفوف القديمة',
   (log.find(l => l.indexOf('تنبيه:') === 0) || '').slice(0, 60));

// ننظّف الصف التجريبي قبل باقي الاختبارات
recs.data.length = 1;
recs.last = 1;

console.log('');
console.log('=== 2) setup مرة تانية (ما تخربش) ===');
const before = users.getLastRow();
try { call('setup'); ok(users.getLastRow() === before, 'ما كرّرتش صف المدير'); }
catch (e) { ok(false, 'رمت استثناء', e.message); }

console.log('');
console.log('=== 3) تسجيل الدخول ===');
let r = post({ action: 'auth', code: ADMIN });
ok(r.ok === true, 'رمز المدير مقبول', JSON.stringify(r));
ok(r.isAdmin === true, 'معلَّم كمدير');

r = post({ action: 'auth', code: 'ZZZZ-ZZZZ' });
ok(r.ok === false && r.revoked, 'رمز غلط مرفوض', r.error);

r = post({ action: 'auth', code: ADMIN.toLowerCase().replace(/-/g, ' ') });
ok(r.ok === true, 'نفس الرمز بحروف صغيرة ومسافات');

const arabicDigits = ADMIN.replace(/[0-9]/g, d => String.fromCharCode(0x0660 + Number(d)));
r = post({ action: 'auth', code: arabicDigits });
ok(r.ok === true, 'نفس الرمز بأرقام عربية', arabicDigits);

console.log('');
console.log('=== 4) أوامر المدير ===');
r = post({ action: 'adminList', code: ADMIN });
ok(r.ok === true && Array.isArray(r.users), 'adminList', r.ok ? r.users.length + ' مستخدم' : r.error);

r = post({ action: 'adminCreate', code: ADMIN, name: 'م. أحمد سمير', phone: '01005551234' });
ok(r.ok === true && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.code || ''), 'إنشاء مهندس', r.code);
const ENG = r.code;

r = post({ action: 'auth', code: ENG });
ok(r.ok === true && !r.isAdmin, 'المهندس يدخل التطبيق وليس مديراً');

r = post({ action: 'adminList', code: ENG });
ok(r.ok === false, 'المهندس ممنوع من أوامر الإدارة', r.error);

r = post({ action: 'adminStatus', code: ADMIN, target: ENG, status: 'موقوف' });
ok(r.ok === true, 'إيقاف المهندس');
r = post({ action: 'auth', code: ENG });
ok(r.ok === false && r.revoked, 'الموقوف لا يدخل', r.error);

r = post({ action: 'adminStatus', code: ADMIN, target: ENG, status: 'مفعّل' });
r = post({ action: 'auth', code: ENG });
ok(r.ok === true, 'التفعيل يرجّعه');

r = post({ action: 'adminStatus', code: ADMIN, target: ADMIN, status: 'موقوف' });
ok(r.ok === false, 'لا يمكن إيقاف المدير', r.error);

console.log('');
console.log('=== 5) طلب صلاحية ===');
r = post({ action: 'request', name: 'اب' });
ok(r.ok === false, 'اسم قصير مرفوض', r.error);

r = post({ action: 'request', name: 'م. محمود عبد العزيز', phone: '01119998888' });
ok(r.ok === true && r.pending === true && r.code, 'الطلب اتسجّل معلّقاً', r.code);
const PEND = r.code;
ok(mails.length === 1, 'إيميل تنبيه للمدير', mails[0] && mails[0].subj);

r = post({ action: 'auth', code: PEND });
ok(r.ok === false && r.pending === true, 'المعلّق لا يدخل', r.error);

r = post({ action: 'request', name: 'م. محمود عبد العزيز' });
ok(r.code === PEND, 'الطلب المكرر يرجّع نفس الرمز');

r = post({ action: 'adminStatus', code: ADMIN, target: PEND, status: 'مفعّل' });
r = post({ action: 'auth', code: PEND });
ok(r.ok === true, 'بعد الموافقة يدخل');

console.log('');
console.log('=== 6) تسجيل أصل ===');
const HDR = vm.runInContext('HEADERS', ctx);
const colOf = (name) => HDR.findIndex(h => h.indexOf(name) === 0) + 1;

const rec = {
  recordId: 'test-1', capturedAt: new Date().toISOString(), roadNo: '75',
  direction: 'عكسي',
  assetType: 'تجمع رمال', kmFrom: 5, kmTo: 9, condition: 'عيب رئيسي',
  notes: '=SUM(1+1) اختبار', lat: 30.04442, lng: 31.235712, accuracy: 8,
  photoName: 'p.jpg', photoType: 'image/jpeg', photoSize: 1000,
};
r = post({ action: 'record', code: ENG, record: rec, photo: { base64: Buffer.from('x').toString('base64'), mimeType: 'image/jpeg' } });
ok(r.ok === true && r.row > 1, 'السجل اتكتب', 'صف ' + r.row);
ok(recs.getRange(r.row, colOf('المهندس المسؤول')).getValue() === 'م. أحمد سمير', 'المهندس المسؤول');
ok(colOf('الاتجاه') === colOf('رقم الطريق') + 1 && colOf('نوع الأصل') === colOf('الاتجاه') + 1,
   'عمود الاتجاه بين رقم الطريق ونوع الأصل', 'عمود ' + colOf('الاتجاه'));
ok(recs.getRange(r.row, colOf('الاتجاه')).getValue() === 'عكسي', 'الاتجاه اتكتب');
ok(recs.getRange(r.row, colOf('نوع الأصل')).getValue() === 'تجمع رمال', 'نوع الأصل الجديد');
ok(recs.getRange(r.row, colOf('من كم')).getValue() === 5, 'من كم');
ok(recs.getRange(r.row, colOf('إلى كم')).getValue() === 9, 'إلى كم');
ok(recs.getRange(r.row, colOf('الحالة')).getValue() === 'عيب رئيسي', 'الحالة');
ok(HDR.every(h => h.indexOf('دقة الموقع') !== 0), 'عمود دقة الموقع اتشال');
ok(HDR.every(h => h.indexOf('معاينة') !== 0), 'عمود المعاينة اتشال');
ok(!!recs.getRange(r.row, colOf('صورة')).getValue() ||
   recs.images.some(i => i.c === colOf('صورة')), 'الصورة في عمود «صورة»');
ok(String(recs.getRange(r.row, colOf('رابط الصورة')).getValue()).indexOf('افتح الصورة') === 0,
   'رابط الصورة فيه اللينك', recs.getRange(r.row, colOf('رابط الصورة')).getValue());
ok(colOf('معرّف السجل') === HDR.length, 'معرّف السجل آخر عمود', 'عمود ' + colOf('معرّف السجل'));
ok(String(recs.getRange(r.row, HDR.length).getValue()) === rec.recordId, 'ومعاه المعرّف فعلاً');

console.log('');
console.log('=== 6ب) مقاس خانة الصورة ===');
const COLW = vm.runInContext('PHOTO_COL_WIDTH', ctx);
const ROWH = vm.runInContext('PHOTO_ROW_HEIGHT', ctx);
const innerW = vm.runInContext('photoInnerWidth', ctx)();
const innerH = vm.runInContext('photoInnerHeight', ctx)();
const setMark = vm.runInContext('setLayoutMark', ctx);
const getMark = vm.runInContext('getLayoutMark', ctx);
const COL_LINK = colOf('رابط الصورة');
const COL_PHOTO = colOf('صورة');

// 6ب إلى 6هـ: صيغة IMAGE — الطريقة القديمة، تبقى متاحة بـ PHOTO_REAL_IMAGE = false
vm.runInContext('PHOTO_REAL_IMAGE = false', ctx);
setMark(recs, 'photoMode', '');

// الأرقام مختارة لتطابق Excel: عرض 17 حرفاً ≈ 124px، ارتفاع 60pt = 80px
ok(COLW === 124, 'عرض العمود 124 بكسل (= 17 في Excel)', COLW + 'px');
ok(ROWH === 80, 'ارتفاع الصف 80 بكسل (= 60 نقطة في Excel)', ROWH + 'px');

// جوهر الموضوع: صورة طولية وصورة عرضية لازم ينتهيا لنفس الشيء بالظبط
const shoot = (id, w, h) => {
  const r = Object.assign({}, rec, { recordId: id, photoW: w, photoH: h });
  const res = post({ action: 'record', code: ENG, record: r,
    photo: { base64: Buffer.from(id).toString('base64'), mimeType: 'image/jpeg' } });
  return { row: res.row, cell: recs.getRange(res.row, COL_PHOTO).getValue(), id: res.photoId };
};
const portrait = shoot('shot-portrait', 3024, 4032);
const landscape = shoot('shot-landscape', 4032, 3024);

const shape = s => String(s).replace(/FAKEDRIVEID\d+/, '<ID>');
ok(shape(portrait.cell) === shape(landscape.cell),
   'الطولية والعرضية بنفس المحتوى بالظبط', shape(portrait.cell));
ok(/^=IMAGE\("https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]+", 2\)$/.test(portrait.cell),
   'الصيغة صح والوضع 2 = مَدّ الصورة لتملأ الخانة');
ok(!!portrait.id && portrait.id !== landscape.id,
   'ورد التسجيل بيحمل معرّف الصورة', portrait.id);

// الصورة العائمة (الاحتياطي) لازم تدّي نفس المقاس للاتنين كمان
const size = (iw, ih) => {
  let W = 0, H = 0;
  vm.runInContext('sizeImage', ctx)({
    getInherentWidth: () => iw, getInherentHeight: () => ih,
    setWidth: v => { W = v; return this; }, setHeight: v => { H = v; return this; },
  });
  return W + '×' + H;
};
ok(size(3024, 4032) === innerW + '×' + innerH && size(4032, 3024) === innerW + '×' + innerH,
   'والعائمة كمان: مقاس واحد مهما كانت أبعاد الصورة', size(3024, 4032));

// المقاس بيوصل للشيت فعلاً
ok(recs.rowHeights[portrait.row] === ROWH, 'ارتفاع الصف اتظبط عند الكتابة',
   recs.rowHeights[portrait.row] + 'px');
ok(recs.colWidths[COL_PHOTO] === COLW, 'وعرض العمود بيتصحّح من غير setup',
   recs.colWidths[COL_PHOTO] + 'px');

console.log('');
console.log('=== 6ج) الاحتياطي لما الصيغة ترفض ===');

/* فاصل وسائط الصيغة بيتبع لغة الجدول — وقعنا في ده قبل كده مع HYPERLINK.
   بنكتشفه بصيغة حسابية نتيجتها معروفة فوراً، مش بصورة ممكن تفضل «بتحمّل». */
setMark(recs, 'photoMode', ''); setMark(recs, 'formulaSep', '');
recs.formulaSep = ';';
const semi = shoot('shot-semi', 3024, 4032);
ok(String(semi.cell).indexOf('"; 2)') > -1, 'جدول بلغة الفاصلة المنقوطة: الصيغة اتظبطت عليه',
   shape(semi.cell));
ok(getMark(recs, 'formulaSep') === ';', 'والفاصل اتخزّن فمابنجرّبش تاني');
ok(recs.getLastRow() === semi.row,
   'وتجربة الفاصل مامدّتش نطاق الجدول — وإلا اتكتب السجل اللي بعده في صف شارد',
   'آخر صف ' + recs.getLastRow());

setMark(recs, 'photoMode', ''); setMark(recs, 'formulaSep', '');
recs.formulaSep = ',';
recs.formulaFail = 99;                      // الورقة بترفض أي صيغة خالص
const floated = shoot('shot-float', 3024, 4032);
recs.formulaFail = 0;
const fimg = recs.getImages().filter(i => i.r === floated.row)[0];
ok(!!fimg, 'الصيغة فشلت فنزلنا للصورة العائمة');
ok(fimg && fimg.w === innerW && fimg.h === innerH, 'وبمقاس الخانة بالظبط',
   fimg ? fimg.w + '×' + fimg.h : '—');
ok(!!fimg && fimg.src === 'https://lh3.googleusercontent.com/d/' + floated.id + '=s800',
   'ومن رابط Google المصغّر لا الأصل — insertImage بيرفض أي صورة فوق مليون بكسل',
   fimg && String(fimg.src.name || fimg.src));
ok(getMark(recs, 'photoMode') === 'float', 'والطريقة دي اتخزّنت');

// الطريقة المخزّنة بتتستخدم على طول من غير فحص (الفحص فيه flush وهو بطيء)
let flushes = 0;
const realFlush = env.SpreadsheetApp.flush;
env.SpreadsheetApp.flush = () => { flushes++; };
shoot('shot-cached', 3024, 4032);
env.SpreadsheetApp.flush = realFlush;
ok(flushes === 0, 'والسجل اللي بعده مابيفحصش تاني', flushes + ' فحص');

setMark(recs, 'photoMode', ''); setMark(recs, 'formulaSep', '');

console.log('');
console.log('=== 6د) إصلاح الصور القديمة ===');

// صف قديم: رابط في مكانه، وصورة عائمة طافية فوق الخانة، ومفيش صيغة
const oldRow = recs.getLastRow() + 1;
recs.getRange(oldRow, 1).setValue(oldRow - 1);
recs.getRange(oldRow, COL_LINK).setRichTextValue(
  env.SpreadsheetApp.newRichTextValue().setText('افتح الصورة الأصلية')
    .setLinkUrl('https://drive.google.com/file/d/FAKEDRIVEID99999/view').build());
recs.getRange(oldRow, COL_PHOTO).setValue('');
recs.insertImage({ name: 'قديمة' }, COL_PHOTO, oldRow);
recs.rowHeights[oldRow] = 416;

// صف تاني بلا صورة خالص — لازم يتعدّى من غير ما يوقع الإصلاح
const bareRow = oldRow + 1;
recs.getRange(bareRow, 1).setValue(bareRow - 1);

setMark(recs, 'photoLayout', '3');          // الجدول أقدم من الكود
shoot('shot-migrate', 3024, 4032);

ok(/^=IMAGE\("https:\/\/lh3\.googleusercontent\.com\/d\/FAKEDRIVEID99999", 2\)$/
   .test(recs.getRange(oldRow, COL_PHOTO).getValue()),
   'الصف القديم اتصلّح من رابطه من غير ما نرفع الصورة تاني');
ok(recs.getImages().filter(i => i.r === oldRow).length === 0,
   'والصورة العائمة القديمة اتمسحت — وإلا فضلت طافية فوق الجديدة');
ok(recs.rowHeights[oldRow] === ROWH, 'وارتفاع الصف اتوحّد', recs.rowHeights[oldRow] + 'px');
ok(recs.getRange(bareRow, COL_PHOTO).getValue() === '', 'والصف اللي مالوش صورة اتعدّى');
ok(getMark(recs, 'photoLayout') === String(vm.runInContext('LAYOUT_VERSION', ctx)),
   'والعلامة اتحدّثت فالإصلاح مابيتكررش');

let rebuilds = 0;
const realRebuild = vm.runInContext('rebuildPhotoCells', ctx);
vm.runInContext('rebuildPhotoCells = function (sh) { __count(); return __real(sh); }', ctx);
ctx.__count = () => { rebuilds++; };
ctx.__real = realRebuild;
shoot('shot-after-migrate', 3024, 4032);
ok(rebuilds === 0, 'والسجل اللي بعده مابيعيدش بناء الجدول', rebuilds + ' مرة');
vm.runInContext('rebuildPhotoCells = __real', ctx);

console.log('');
console.log('=== 6هـ) الأشكال التانية ===');

const url = vm.runInContext('photoSourceUrl', ctx);
const order = vm.runInContext('photoModeOrder', ctx);
const setFit = v => vm.runInContext('PHOTO_FIT = "' + v + '"', ctx);

setFit('crop');
ok(url('ABC') === 'https://lh3.googleusercontent.com/d/ABC=w248-h160-c',
   'القصّ: المقاس في آخر الرابط', url('ABC'));
ok(order()[0] === 'cell', 'وبيستخدم الصورة داخل الخلية', order().join(' ← '));

setFit('fit');
ok(size(3024, 4032) === '56×74' && size(4032, 3024) === '99×74',
   'الاحتواء: السلوك القديم — النسبة محفوظة والعرض متفاوت', size(3024, 4032));

setFit('stretch');
ok(url('ABC') === 'https://lh3.googleusercontent.com/d/ABC', 'والمدّ بالرابط المجرّد');
vm.runInContext('PHOTO_IN_CELL = false', ctx);
ok(order().length === 1 && order()[0] === 'float',
   'ولو الصور خاصة تماماً: العائمة وحدها', order().join(' ← '));
vm.runInContext('PHOTO_IN_CELL = true', ctx);

console.log('');
console.log('=== 6ز) صورة فعلية تنزل مع Excel ===');

vm.runInContext('PHOTO_REAL_IMAGE = true', ctx);
ok(order().join() === 'float', 'الإعداد الافتراضي: صورة عائمة فعلية وحدها', order().join(' ← '));

// جدول قديم: الطريقة المحفوظة فيه صيغة IMAGE — لازم ماتتستخدمش تاني
setMark(recs, 'photoMode', 'formula');
const THUMB = Buffer.from('small-stamped-800px').toString('base64');
const real = (id, extra) => {
  const r = Object.assign({}, rec, { recordId: id });
  const res = post({ action: 'record', code: ENG, record: r,
    photo: Object.assign({ base64: Buffer.from('big-' + id).toString('base64'), mimeType: 'image/jpeg' }, extra) });
  return { row: res.row, id: res.photoId, cell: recs.getRange(res.row, COL_PHOTO).getValue(),
    imgs: recs.getImages().filter(i => i.r === res.row && i.c === COL_PHOTO) };
};

const withThumb = real('real-thumb', { thumbBase64: THUMB });
ok(withThumb.cell === '', 'الخانة مافيهاش صيغة IMAGE — Excel مش هيشوف #NAME?', String(withThumb.cell));
ok(withThumb.imgs.length === 1, 'فيها صورة فعلية واحدة', withThumb.imgs.length + ' صورة');
const wt = withThumb.imgs[0] || {};
ok(!!wt.src && Buffer.isBuffer(wt.src.bytes) && wt.src.bytes.toString('base64') === THUMB,
   'من النسخة الصغيرة اللي بعتها الموبايل — مش الأصل', wt.src && wt.src.name);
ok(wt.w === innerW && wt.h === innerH, 'بمقاس الخانة بالظبط', wt.w + '×' + wt.h);
ok(getMark(recs, 'photoMode') === 'float', 'والطريقة المحفوظة بقت العائمة', getMark(recs, 'photoMode'));

const noThumb = real('real-no-thumb');
ok(noThumb.imgs.length === 1 && noThumb.imgs[0].src === 'https://lh3.googleusercontent.com/d/' + noThumb.id + '=s800',
   'موبايل بنسخة قديمة مابيبعتش الصغيرة: من رابط Google بأطول ضلع 800',
   noThumb.imgs[0] && String(noThumb.imgs[0].src));

recs.rejectImage = (src) => typeof src === 'string';     // الرابط مش متاح (ملف مش متشارك)
const noUrl = real('real-no-url');
recs.rejectImage = null;
ok(noUrl.imgs.length === 1 && !!noUrl.imgs[0].src.thumb, 'والرابط اترفض: مصغّرة Drive',
   noUrl.imgs[0] && String(noUrl.imgs[0].src.name || noUrl.imgs[0].src));

recs.rejectImage = () => true;                            // كل المصادر اترفضت
const none = real('real-none', { thumbBase64: THUMB });
recs.rejectImage = null;
ok(none.imgs.length === 0 && /افتح الرابط المجاور/.test(none.cell),
   'ولو كله اترفض: السجل بيتكتب، والخانة بتشاور على الرابط', String(none.cell));
setMark(recs, 'photoError', '');

// الصفوف القديمة بصيغة IMAGE بتتحوّل لصور فعلية لوحدها بعد النشر
const formulaRow = recs.getLastRow() + 1;
recs.getRange(formulaRow, 1).setValue(formulaRow - 1);
recs.getRange(formulaRow, COL_LINK).setRichTextValue(
  env.SpreadsheetApp.newRichTextValue().setText('افتح الصورة الأصلية')
    .setLinkUrl('https://drive.google.com/file/d/FAKEDRIVEID77777/view').build());
recs.getRange(formulaRow, COL_PHOTO).setFormula('=IMAGE("https://lh3.googleusercontent.com/d/FAKEDRIVEID77777", 2)');
setMark(recs, 'photoLayout', '10');                       // الجدول على شكل النسخة اللي قبل
real('real-migrate', { thumbBase64: THUMB });
const migrated = recs.getImages().filter(i => i.r === formulaRow && i.c === COL_PHOTO);
ok(recs.getRange(formulaRow, COL_PHOTO).getValue() === '', 'الصف القديم: الصيغة اتشالت',
   String(recs.getRange(formulaRow, COL_PHOTO).getValue()));
ok(migrated.length === 1 && migrated[0].src === 'https://lh3.googleusercontent.com/d/FAKEDRIVEID77777=s800',
   'ومكانها صورة فعلية من رابط الأصل — من غير ما نرفع حاجة تاني',
   migrated[0] && String(migrated[0].src));
const LV = String(vm.runInContext('LAYOUT_VERSION', ctx));
ok(getMark(recs, 'photoLayout') === LV, 'والعلامة اتحدّثت فالتحويل مابيتكررش', getMark(recs, 'photoLayout'));

// من غير ما حد يسجّل: فتح رابط /exec بعد النشر بيحوّل الجدول — ده اللي اتنسى أول مرة
const doGet = (q) => JSON.parse(vm.runInContext('doGet', ctx)({ parameter: q || {} }).getContent());
const formulaRow2 = recs.getLastRow() + 1;
recs.getRange(formulaRow2, 1).setValue(formulaRow2 - 1);
recs.getRange(formulaRow2, COL_LINK).setRichTextValue(
  env.SpreadsheetApp.newRichTextValue().setText('افتح الصورة الأصلية')
    .setLinkUrl('https://drive.google.com/file/d/FAKEDRIVEID66666/view').build());
recs.getRange(formulaRow2, COL_PHOTO).setFormula('=IMAGE("https://lh3.googleusercontent.com/d/FAKEDRIVEID66666", 2)');
setMark(recs, 'photoLayout', '10');

env.lockBusy = true;                                      // سجل بيتكتب دلوقتي
let g = doGet({ diag: '1' });
env.lockBusy = false;
ok(g.ok === true && g.layout === '10/' + LV && g.photos.formulas === 1,
   'وسجل شغّال ماسك القفل: doGet مابيستناش ولا بيلمس الجدول', g.layout + '، صيغ ' + g.photos.formulas);

g = doGet({ diag: '1' });
ok(g.layout === LV + '/' + LV, 'doGet لوحده حوّل الجدول بعد النشر', g.layout);
ok(recs.getRange(formulaRow2, COL_PHOTO).getValue() === '' &&
   recs.getImages().some(i => i.r === formulaRow2 && i.src === 'https://lh3.googleusercontent.com/d/FAKEDRIVEID66666=s800'),
   'والصف اللي كان صيغة بقى صورة فعلية');
ok(g.photos && g.photos.formulas === 0 && g.photos.images > 0,
   'والجرد بيقول: صفر صيغ', JSON.stringify(g.photos));
ok(doGet().photos === undefined, 'والجرد بس لما يتطلب — doGet بيتنادى مع كل دخول للتطبيق');

// حجم آخر صورة في Drive: الدليل إن الموبايل بيصغّر فعلاً
const big = Buffer.alloc(420 * 1024, 7).toString('base64');
real('real-size', { base64: big, thumbBase64: THUMB });
g = doGet({ diag: '1' });
ok(g.photos.lastPhotoKB === 420, 'الجرد بيقول حجم آخر صورة في Drive', g.photos.lastPhotoKB + ' ك.ب');

console.log('');
console.log('=== 6ح) عمود المسافة، ومعرّف السجل مخفي ===');

// يحلّ مراجع R1C1 النسبية من مكان الخانة ويحسب الصيغة — فنعرف أين تشير فعلاً
const evalDist = (sh, row, col) => {
  const f = String(sh.getRange(row, col).getValue());
  if (!/^=ABS\(/.test(f)) return { f, v: NaN };
  const expr = f.slice(1).replace(/R\[(-?\d+)\]C\[(-?\d+)\]/g,
    (_, a, b) => '(' + Number(sh.getRange(row + Number(a), col + Number(b)).getValue()) + ')');
  return { f, v: Function('return ' + expr.replace('ABS', 'Math.abs'))() };
};
const COL_DIST = vm.runInContext('COL_DIST', ctx);
const COL_RECID = vm.runInContext('COL_RECID', ctx);

ok(HDR[COL_DIST - 2].indexOf('إلى كم') === 0 && HDR[COL_DIST - 1] === 'المسافة (Distance)' &&
   HDR[COL_DIST].indexOf('الحالة') === 0, 'المسافة بين «إلى كم» و«الحالة»', HDR.slice(COL_DIST - 2, COL_DIST + 1).join(' | '));

const rev = post({ action: 'record', code: ENG,
  record: Object.assign({}, rec, { recordId: 'dist-rev', kmFrom: 100.5, kmTo: 58.9, condition: 'سليم' }),
  photo: { base64: '', mimeType: 'image/jpeg' } });
const d1 = evalDist(recs, rev.row, COL_DIST);
ok(d1.v.toFixed(3) === '41.600', 'من 100.500 إلى 58.900: المسافة 41.600 من غير سالب', d1.f + ' = ' + d1.v);
ok(recs.getRange(1, COL_DIST - 2).getValue().indexOf('من كم') === 0 &&
   recs.getRange(1, COL_DIST - 1).getValue().indexOf('إلى كم') === 0,
   'والصيغة بتشاور على «من» و«إلى» بالظبط');
const fwd = post({ action: 'record', code: ENG,
  record: Object.assign({}, rec, { recordId: 'dist-fwd', kmFrom: 59.5, kmTo: 100.5 }),
  photo: { base64: '', mimeType: 'image/jpeg' } });
ok(evalDist(recs, fwd.row, COL_DIST).v.toFixed(3) === '41.000', 'ومن الصغير للكبير: 41.000');
ok(recs.getRange(rev.row, colOf('الحالة')).getValue() === 'سليم', 'الحالة في عمودها الجديد تحت عنوانها');
ok(recs.getRange(rev.row, colOf('ملاحظات')).getValue() === rec.notes, 'والملاحظات كمان');
ok(String(recs.getRange(rev.row, COL_RECID).getValue()) === 'dist-rev', 'المعرّف لسه بيتكتب');
ok(!!(recs.hiddenCols && recs.hiddenCols[COL_RECID]), 'وعمود «معرّف السجل» مخفي');
ok(post({ action: 'record', code: ENG, record: Object.assign({}, rec, { recordId: 'dist-rev' }),
  photo: { base64: '', mimeType: 'image/jpeg' } }).duplicate === true, 'ومنع التكرار شغّال من العمود المخفي');

// ---- جدول حقيقي بالترتيب القديم (16 عموداً) فيه صفوف: الترقية تُدرج عموداً فعلاً ----
const CODE_GS = fs.readFileSync(require('path').join(__dirname, '..', '..', 'apps-script', 'Code.gs'), 'utf8');
const OLD_HDR = HDR.filter((h) => h !== 'المسافة (Distance)');
function oldSheetWorld() {
  const L = [];
  const W = makeEnv(L);
  const C = vm.createContext(Object.assign({ console }, W.env));
  vm.runInContext(CODE_GS, C, { filename: 'Code.gs' });
  vm.runInContext('setup', C)();
  const admin = L.find(l => l.indexOf('رمز دخول المدير') === 0).split(':')[1].trim();
  const sh = W.book.getSheetByName('الأصول');
  sh.getRange(1, 1, 1, OLD_HDR.length).setValues([OLD_HDR]);
  sh.getRange(1, OLD_HDR.length + 1).setValue('');
  sh.hiddenCols = {};
  const put = (row, km1, km2, cond, id) => {
    sh.getRange(row, 1, 1, 12).setValues([[row - 1, new Date(), 'م. قديم', '75', 'رئيسي', 'سياج',
      km1, km2, cond, 'ملاحظة ' + row, 25.3, 50.4]]);
    sh.getRange(row, 13).setRichTextValue(W.env.SpreadsheetApp.newRichTextValue()
      .setText('افتح الخريطة').setLinkUrl('https://www.google.com/maps?q=' + row).build());
    sh.insertImage('https://lh3.googleusercontent.com/d/OLDPHOTO' + row + '=s800', 14, row);
    sh.getRange(row, 15).setRichTextValue(W.env.SpreadsheetApp.newRichTextValue()
      .setText('افتح الصورة الأصلية').setLinkUrl('https://drive.google.com/file/d/OLDPHOTO000000' + row + '/view').build());
    sh.getRange(row, 16).setValue(id);
  };
  put(2, 100.5, 58.9, 'سليم', 'old-2');
  put(3, 59.5, 100.5, 'عيب ثانوي', 'old-3');
  vm.runInContext('setLayoutMark', C)(sh, 'photoLayout', '11');
  return {
    sh, admin,
    get: (q) => JSON.parse(vm.runInContext('doGet', C)({ parameter: q || {} }).getContent()),
    post: (o) => JSON.parse(vm.runInContext('doPost', C)({ postData: { contents: JSON.stringify(o) } }).getContent()),
  };
}

let w = oldSheetWorld();
g = w.get({ diag: '1' });
ok(w.sh.inserted === 1, 'جدول قديم فيه صفوف: اتدرج عمود واحد فعلاً', (w.sh.inserted || 0) + ' عمود');
ok(HDR.every((h, i) => w.sh.getRange(1, i + 1).getValue() === h), 'والعناوين كلها بالترتيب الجديد');
ok(w.sh.getRange(2, colOf('الحالة')).getValue() === 'سليم' && w.sh.getRange(3, colOf('الحالة')).getValue() === 'عيب ثانوي',
   'الحالة القديمة اتزحزحت تحت عنوانها — مش تحت «المسافة»', w.sh.getRange(2, colOf('الحالة')).getValue());
ok(w.sh.getRange(2, colOf('ملاحظات')).getValue() === 'ملاحظة 2' && w.sh.getRange(2, colOf('خط الطول')).getValue() === 50.4,
   'والملاحظات وخط الطول في أماكنهم');
ok(/maps\?q=2$/.test(w.sh.links['2:' + colOf('الخريطة')] || '') &&
   /OLDPHOTO0000002/.test(w.sh.links['2:' + colOf('رابط الصورة')] || ''),
   'ورابطي الخريطة والصورة اتزحزحوا معاهم');
ok(String(w.sh.getRange(2, COL_RECID).getValue()) === 'old-2' && !!w.sh.hiddenCols[COL_RECID],
   'والمعرّف في آخر عمود ومخفي');
ok(evalDist(w.sh, 2, COL_DIST).v.toFixed(3) === '41.600' && evalDist(w.sh, 3, COL_DIST).v.toFixed(3) === '41.000',
   'والمسافة اتحسبت للصفوف القديمة', evalDist(w.sh, 2, COL_DIST).v + ' و' + evalDist(w.sh, 3, COL_DIST).v);
const imgsAt = (col) => w.sh.getImages().filter(i => i.c === col).length;
ok(imgsAt(colOf('صورة')) === 2 && w.sh.getImages().length === 2,
   'والصور العائمة اتبنت في عمود الصورة الجديد بس', 'صورة: ' + imgsAt(colOf('صورة')) + '، الكل: ' + w.sh.getImages().length);
ok(g.layout === LV + '/' + LV && g.photos.formulas === 0 && g.photos.images === 2, 'والجرد سليم', g.layout + ' ' + JSON.stringify(g.photos));
w.get({ diag: '1' });
ok(w.sh.inserted === 1, 'ومرة تانية ما بتدرجش عمود تاني', w.sh.inserted + ' عمود');
const dupOld = w.post({ action: 'record', code: w.admin, record: Object.assign({}, rec, { recordId: 'old-2' }),
  photo: { base64: '', mimeType: 'image/jpeg' } });
ok(dupOld.duplicate === true && dupOld.row === 2, 'ومنع التكرار لاقى معرّف الصف القديم', JSON.stringify(dupOld));

// سجل يوصل قبل أي doGet والجدول لسه قديم: يتكتب صح ومايزحزحش نفسه
w = oldSheetWorld();
const early = w.post({ action: 'record', code: w.admin,
  record: Object.assign({}, rec, { recordId: 'early-1', kmFrom: 10, kmTo: 12.5, condition: 'عيب رئيسي' }),
  photo: { base64: '', mimeType: 'image/jpeg' } });
ok(early.ok === true && w.sh.inserted === 1, 'أول سجل بعد النشر: الجدول اتحدّث قبله', JSON.stringify(early));
ok(w.sh.getRange(early.row, colOf('الحالة')).getValue() === 'عيب رئيسي' &&
   evalDist(w.sh, early.row, COL_DIST).v.toFixed(3) === '2.500', 'والسجل نفسه في أعمدته الصح',
   w.sh.getRange(early.row, colOf('الحالة')).getValue() + ' / ' + evalDist(w.sh, early.row, COL_DIST).v);
ok(w.sh.getRange(2, colOf('الحالة')).getValue() === 'سليم', 'والصفوف القديمة سليمة');

console.log('');
console.log('=== 6و) حالات السجل ===');

// نقطة واحدة: من = إلى
const pt = Object.assign({}, rec, { recordId: 'test-2', kmFrom: 12.5, kmTo: 12.5, assetType: 'جسر' });
const rp = post({ action: 'record', code: ENG, record: pt, photo: { base64: '', mimeType: 'image/jpeg' } });
ok(rp.ok === true && recs.getRange(rp.row, colOf('من كم')).getValue() === 12.5 &&
   recs.getRange(rp.row, colOf('إلى كم')).getValue() === 12.5, 'أصل نقطي: من = إلى');

// سجل قديم من طابور هاتف لم يُحدَّث بعد (km وحدها)
const legacy = Object.assign({}, rec, { recordId: 'test-3', km: 33.75 });
delete legacy.kmFrom; delete legacy.kmTo;
const rl = post({ action: 'record', code: ENG, record: legacy, photo: { base64: '', mimeType: 'image/jpeg' } });
ok(rl.ok === true && recs.getRange(rl.row, colOf('من كم')).getValue() === 33.75 &&
   recs.getRange(rl.row, colOf('إلى كم')).getValue() === 33.75, 'سجل بنسخة قديمة (km وحدها) لسه بيتقبل');

const dup = post({ action: 'record', code: ENG, record: rec, photo: { base64: '', mimeType: 'image/jpeg' } });
ok(dup.ok === true && dup.duplicate === true && dup.row === r.row, 'نفس السجل ما يتكتبش مرتين');

console.log('');
console.log('=== 7) showCodes / fillMissingCodes / doGet ===');
try { call('showCodes'); ok(true, 'showCodes اشتغلت'); } catch (e) { ok(false, 'showCodes', e.message); }
const codesMsg = log.filter(l => l.indexOf('رموز الدخول') === 0).pop();
ok(!!codesMsg && codesMsg.indexOf(ADMIN) > -1, 'showCodes بتعرض رمز المدير');

users.getRange(users.getLastRow() + 1, 1).setValue('م. كريم فؤاد');
try { call('fillMissingCodes'); ok(true, 'fillMissingCodes اشتغلت'); } catch (e) { ok(false, 'fillMissingCodes', e.message); }
const added = log.filter(l => l.indexOf('رموز جديدة') === 0).pop();
ok(!!added && added.indexOf('كريم') > -1, 'ولّدت رمزاً للاسم الجديد');

try {
  const g = JSON.parse(vm.runInContext('doGet', ctx)().getContent());
  ok(g.ok === true, 'doGet', JSON.stringify(g));
} catch (e) { ok(false, 'doGet', e.message); }

console.log('');
console.log(pass + ' نجح، ' + fail + ' فشل');
process.exit(fail ? 1 : 0);
