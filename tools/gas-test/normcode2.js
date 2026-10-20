// العقد الجديد: التطبيق ينظّف الخفي فقط، والسيرفر ينظّف الباقي.
// المهم أن ما يخرج من التطبيق ثم يمرّ على السيرفر = الرمز المخزَّن.
const fs = require('fs');
function extract(file) {
  const src = fs.readFileSync(file, 'utf8');
  const i = src.indexOf('function normCode(');
  let depth = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) { j = k; break; } }
  }
  return eval('(' + src.slice(i, j + 1).replace('function normCode', 'function') + ')');
}
const srv = extract('D:/RoadAssets/apps-script/Code.gs');
const cli = extract('D:/RoadAssets/web/app.js');
const adm = extract('D:/RoadAssets/web/admin.js');

const STORED = 'TEST-CODE';
const want = srv(STORED);
let pass = 0, fail = 0;
const ok = (c, l, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + l + (x ? '  → ' + x : '')); c ? pass++ : fail++; };

console.log('الرمز في الشيت: ' + STORED + '   (السيرفر يقارنه كـ "' + want + '")\n');
console.log('=== مع السيرفر الجديد (ينظّف الطرفين) ===');
[['كما هو','TEST-CODE'],['حروف صغيرة','test-code'],['أرقام عربية','TEST-CODE'.replace(/A/g,'A')],
 ['شرطة طويلة','TEST\u2013CODE'],['مسافة بدل شرطة','TEST CODE'],['بدون شرطة','TESTCODE'],
 ['مسافة زائدة',' TEST-CODE '],['محرف خفي','\u200FTEST-CODE\u200F']].forEach(([l,inp]) => {
  ok(srv(cli(inp)) === want, l, cli(inp));
});

console.log('\n=== مع السيرفر القديم (مقارنة حرفية) ===');
const legacy = v => String(v).trim().toUpperCase();
[['كما هو','TEST-CODE'],['حروف صغيرة','test-code'],['مسافة زائدة',' TEST-CODE '],
 ['محرف خفي','\u200FTEST-CODE\u200F']].forEach(([l,inp]) => {
  ok(legacy(cli(inp)) === legacy(STORED), l, cli(inp));
});

console.log('\n=== صفحة الإدارة تتصرف مثل التطبيق ===');
['TEST-CODE','test-code',' TEST-CODE '].forEach(inp => ok(adm(inp) === cli(inp), JSON.stringify(inp)));

console.log('\n=== ويُرفض ما يجب رفضه ===');
[['رمز آخر','ZZZZ-ZZZZ'],['فارغ','   ']].forEach(([l,inp]) => ok(srv(cli(inp)) !== want, l));

console.log('\n' + pass + ' نجح، ' + fail + ' فشل');
process.exit(fail ? 1 : 0);
