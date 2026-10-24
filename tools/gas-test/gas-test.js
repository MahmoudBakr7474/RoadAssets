const fs = require('fs'), vm = require('vm');
const { makeEnv } = require('./gas-mock.js');

const log = [];
const { env, book, mails } = makeEnv(log);
const ctx = vm.createContext(Object.assign({ console }, env));
vm.runInContext(fs.readFileSync('D:/RoadAssets/apps-script/Code.gs', 'utf8'), ctx, { filename: 'Code.gs' });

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

// الأرقام مختارة لتطابق Excel: عرض 17 حرفاً ≈ 124px، ارتفاع 60pt = 80px
ok(COLW === 124, 'عرض العمود 124 بكسل (= 17 في Excel)', COLW + 'px');
ok(ROWH === 80, 'ارتفاع الصف 80 بكسل (= 60 نقطة في Excel)', ROWH + 'px');

// الصورة تدخل الخانة كاملةً بلا تشويه، طولية كانت أو عرضية
const fit = (iw, ih) => {
  let W = 0, H = 0;
  vm.runInContext('fitImage', ctx)({
    getInherentWidth: () => iw, getInherentHeight: () => ih,
    setWidth: v => { W = v; }, setHeight: v => { H = v; },
  });
  return { W, H };
};
const port = fit(3024, 4032), land = fit(4032, 3024);
ok(port.W <= innerW && port.H <= innerH, 'الطولية جوّه الخانة', port.W + '×' + port.H);
ok(land.W <= innerW && land.H <= innerH, 'والعرضية كمان', land.W + '×' + land.H);
ok(Math.abs(port.W / port.H - 3024 / 4032) < 0.02, 'ونسبة الطولية محفوظة');
ok(Math.abs(land.W / land.H - 4032 / 3024) < 0.02, 'ونسبة العرضية محفوظة');

// الصورة المرسلة فعلاً بمقاس.
// نمحي المقاس اللي ظبطته applySheetLayout عشان نتأكد إن الكتابة نفسها
// بتصحّح العمود — مالك الشيت مش مطلوب منه يشغّل setup بإيده بعد كل نشر.
const sized = Object.assign({}, rec, { recordId: 'test-sized', photoW: 3024, photoH: 4032 });
delete recs.colWidths[colOf('صورة')];
const rs = post({ action: 'record', code: ENG, record: sized,
  photo: { base64: Buffer.from('x').toString('base64'), mimeType: 'image/jpeg' } });
ok(rs.ok === true, 'سجل بمقاس اتكتب', 'صف ' + rs.row);

// والمقاس ده بيوصل للشيت فعلاً: ارتفاع الصف وعرض العمود
ok(recs.rowHeights[rs.row] === ROWH, 'ارتفاع الصف اتظبط عند الكتابة',
   recs.rowHeights[rs.row] + 'px');
ok(recs.colWidths[colOf('صورة')] === COLW, 'وعرض العمود بيتصحّح من غير setup',
   recs.colWidths[colOf('صورة')] + 'px');

// صفوف قديمة بأطوال النسخة السابقة: أول سجل جديد لازم يوحّدهم
recs.rowHeights[2] = 416;
recs.rowHeights[3] = 234;
const fixer = Object.assign({}, rec, { recordId: 'test-fixer' });
post({ action: 'record', code: ENG, record: fixer,
  photo: { base64: Buffer.from('x').toString('base64'), mimeType: 'image/jpeg' } });
ok(recs.rowHeights[2] === ROWH && recs.rowHeights[3] === ROWH,
   'والصفوف القديمة بتتوحّد من غير setup كمان',
   recs.rowHeights[2] + 'px / ' + recs.rowHeights[3] + 'px');
ok(recs.rowHeights[1] === 46, 'وصف العناوين بيفضل 46', recs.rowHeights[1] + 'px');

// ولمّا يبقى المقاس مظبوط، مافيش شغل زيادة مع كل سجل
let heightWrites = 0;
const realSetRowHeights = recs.setRowHeights.bind(recs);
recs.setRowHeights = (r, n, h) => { heightWrites++; return realSetRowHeights(r, n, h); };
post({ action: 'record', code: ENG, record: Object.assign({}, rec, { recordId: 'test-noop' }),
  photo: { base64: Buffer.from('x').toString('base64'), mimeType: 'image/jpeg' } });
recs.setRowHeights = realSetRowHeights;
ok(heightWrites === 0, 'ومابيعيدش توحيد الجدول كله على الفاضي', heightWrites + ' مرة');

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
