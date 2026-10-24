// محاكي بسيط لبيئة Google Apps Script عشان نشغّل Code.gs هنا ونكتشف أخطاء التشغيل
function makeEnv(log) {
  const chain = (obj) => new Proxy(obj, {
    get(t, k) {
      if (k in t) return t[k];
      return () => chain(t);           // أي setter غير معرّف يرجّع نفسه
    }
  });

  class Rng {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 }); }
    _cell(i, j) {
      const row = this.sh.data[this.r - 1 + i] || (this.sh.data[this.r - 1 + i] = []);
      return { row, idx: this.c - 1 + j };
    }
    getValue() { const { row, idx } = this._cell(0, 0); return row[idx] === undefined ? '' : row[idx]; }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const r = [];
        for (let j = 0; j < this.nc; j++) { const { row, idx } = this._cell(i, j); r.push(row[idx] === undefined ? '' : row[idx]); }
        out.push(r);
      }
      return out;
    }
    setValue(v) { const { row, idx } = this._cell(0, 0); row[idx] = v; this.sh._touch(this.r); return this; }
    setValues(vs) {
      vs.forEach((rv, i) => rv.forEach((v, j) => { const { row, idx } = this._cell(i, j); row[idx] = v; }));
      this.sh._touch(this.r + vs.length - 1);
      return this;
    }
    setFormula(f) { return this.setValue(f); }
    setRichTextValue(v) { return this.setValue(v && v.text ? v.text : ''); }
    setDataValidation() { return this; }
    setNumberFormat() { return this; }
    setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
    setVerticalAlignment() { return this; } setWrap() { return this; } setHorizontalAlignment() { return this; }
    setFontSize() { return this; } setBorder() { return this; } clearDataValidations() { return this; }
  }

  class Sheet {
    constructor(name, parent) { this.name = name; this.parent = parent; this.data = []; this.images = []; this.last = 0; this.rowHeights = {}; this.colWidths = {}; }
    _touch(r) { if (r > this.last) this.last = r; }
    getName() { return this.name; }
    getParent() { return this.parent; }
    getLastRow() { return this.last; }
    getMaxRows() { return Math.max(1000, this.last + 50); }
    getRange(r, c, nr, nc) { return new Rng(this, r, c, nr, nc); }
    setRightToLeft() { return this; } setFrozenRows() { return this; }
    setRowHeight(r, h) { this.rowHeights[r] = h; return this; }
    getRowHeight(r) { return this.rowHeights[r] || 21; }
    setRowHeights(r, n, h) { for (var i = 0; i < n; i++) this.rowHeights[r + i] = h; return this; }
    setColumnWidth(c, w) { this.colWidths[c] = w; return this; }
    setConditionalFormatRules() { return this; } getConditionalFormatRules() { return []; }
    insertImage(blob, c, r) { this.images.push({ c, r }); return chain({ getInherentWidth: () => 2016, getInherentHeight: () => 1512 }); }
  }

  class Book {
    constructor() { this.sheets = []; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    insertSheet(n) { const s = new Sheet(n, this); this.sheets.push(s); return s; }
    setSpreadsheetTimeZone() { return this; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/FAKE/edit'; }
  }

  const book = new Book();
  const mails = [];

  const env = {
    SpreadsheetApp: {
      getActive: () => book,
      openById: () => book,
      newDataValidation: () => chain({ build: () => ({}) }),
      newConditionalFormatRule: () => chain({ build: () => ({}) }),
      newRichTextValue: () => { const o = { text: '' }; return chain({ setText(t) { o.text = t; return this; }, setLinkUrl() { return this; }, build: () => o }); },
      getUi: () => { throw new Error('no ui'); },
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (t) => ({ setMimeType: () => ({ _text: t, getContent: () => t }) }),
    },
    Utilities: {
      base64Decode: (b) => Buffer.from(b, 'base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name, getName: () => name }),
      formatDate: (d, tz, fmt) => '20261019-144411',
    },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
      getRootFolder: () => mkFolder('root'),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    MailApp: { sendEmail: (to, subj, body) => mails.push({ to, subj, body }) },
    Logger: { log: (m) => log.push(String(m)) },
  };

  function mkFolder(name) {
    const subs = {};
    const f = {
      getFoldersByName: (n) => ({ hasNext: () => !!subs[n], next: () => subs[n] }),
      createFolder: (n) => (subs[n] = mkFolder(n)),
      createFile: (blob) => chain({ getUrl: () => 'https://drive.google.com/file/d/FAKE/view', getId: () => 'FAKE', setSharing: () => {} }),
      getUrl: () => 'https://drive.google.com/drive/folders/FAKE',
      getName: () => name,
    };
    return f;
  }

  return { env, book, mails };
}
module.exports = { makeEnv };
