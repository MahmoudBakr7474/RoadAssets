#!/usr/bin/env node
// clasp مزيّف لاختبار tools/apps-script-ci.js دون Google.
// الحالة في ملف FAKE_STATE:
//   { deployments: [{deploymentId, versionNumber, description}],
//     versions: { "<n>": {"Code": "...", "appsscript": "..."} },
//     head: {...}, calls: [] }
// FAKE_FAIL=<نص>        كل أمر يفشل بهذا النص على stderr (مثل invalid_grant)
// FAKE_NO_UPDATE=1      update-deployment ينشئ نسخة ولا يحرّك النشر إليها
// FAKE_LIST_LAG=<n>     بعد update-deployment تبقى القائمة على النسخة القديمة n مرة،
//                       كما رأيناها من Google في أول نشر حقيقي
'use strict';
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const stateFile = process.env.FAKE_STATE;
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));

// الأعلام العامة كما يمررها السكربت: --auth <file> --json <command> ...
const ai = argv.indexOf('--auth');
const auth = ai >= 0 ? argv[ai + 1] : null;
const rest = argv.filter((a, i) => !(i === ai || i === ai + 1) && a !== '--json');
const cmd = rest[0];
state.calls.push(rest.join(' '));
// يسجّل أن ملف الاعتماد وصل وكان مقروءاً، ليتأكد الاختبار من مروره
state.authSeen = auth && fs.existsSync(auth) ? fs.readFileSync(auth, 'utf8') : null;
save();

if (process.env.FAKE_FAIL) { console.error(process.env.FAKE_FAIL); process.exit(1); }

const out = (v) => console.log(JSON.stringify(v, null, 2));
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

function writeFiles(dir, files) {
  for (const stem of Object.keys(files)) {
    const name = stem === 'appsscript' ? 'appsscript.json' : stem + '.js'; // كما يسحب clasp 3
    fs.writeFileSync(path.join(dir, name), files[stem]);
  }
}
function readLocal(dir) {
  const files = {};
  for (const n of fs.readdirSync(dir)) {
    if (n.startsWith('.')) continue;
    files[path.parse(n).name] = fs.readFileSync(path.join(dir, n), 'utf8');
  }
  return files;
}

switch (cmd) {
  case 'list-deployments': {
    let list = state.deployments;
    if (state.lag && state.lag.left > 0) {
      state.lag.left--;
      save();
      list = list.map((d) => d.deploymentId === state.lag.id ? Object.assign({}, d, { versionNumber: state.lag.old }) : d);
    }
    out(list);
    break;
  }
  case 'pull': {
    const v = opt('--versionNumber');
    const files = v ? state.versions[v] : state.head;
    if (!files) { console.error('Version not found: ' + v); process.exit(1); }
    writeFiles(process.cwd(), files);
    out({ pulledFiles: Object.keys(files), deletedFiles: [] });
    break;
  }
  case 'push':
    if (!rest.includes('--force')) { console.error('would prompt for manifest overwrite'); process.exit(1); }
    state.head = readLocal(process.cwd());
    save();
    out(Object.keys(state.head));
    break;
  case 'update-deployment': {
    const id = rest[1];
    const d = state.deployments.find((x) => x.deploymentId === id);
    if (!d) { console.error('Deployment not found'); process.exit(1); }
    const n = Math.max(0, ...Object.keys(state.versions).map(Number)) + 1;
    state.versions[n] = Object.assign({}, state.head);
    const desc = opt('--description') || '';
    if (process.env.FAKE_LIST_LAG) state.lag = { id, old: d.versionNumber, left: Number(process.env.FAKE_LIST_LAG) };
    if (!process.env.FAKE_NO_UPDATE) { d.versionNumber = n; d.description = desc; }
    save();
    out({ deploymentId: id, versionNumber: n, description: desc });
    break;
  }
  default:
    console.error('fake clasp: unknown command ' + cmd);
    process.exit(1);
}
