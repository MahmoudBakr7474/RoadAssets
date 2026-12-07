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
    setFormula(f) {
      // الورقة قد تقبل الصيغة ثم تعرض خطأ — نحاكي ذلك ليُختبر الاحتياطي
      if (this.sh.formulaFail > 0) { this.sh.formulaFail--; return this.setValue('#ERROR!'); }
      // جدول بلغة تستخدم الفاصلة المنقوطة يرفض الفاصلة
      const sep = this.sh.formulaSep || ',';
      const m = String(f).match(/^=SUM\(1(.)2\)$/);
      if (m) return this.setValue(m[1] === sep ? 3 : '#ERROR!');
      if (String(f).indexOf('"' + sep) === -1 && /^=IMAGE/.test(f)) return this.setValue('#ERROR!');
      return this.setValue(f);
    }
    getFormula() { const v = this.getValue(); return String(v).charAt(0) === '=' ? v : ''; }
    getFormulas() { return this.getValues().map(r => r.map(v => String(v).charAt(0) === '=' ? v : '')); }
    // R1C1: تُخزَّن كما هي، والاختبار يحلّ مراجعها النسبية ليتأكد أين تشير
    setFormulaR1C1(f) {
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) {
        const { row, idx } = this._cell(i, j); row[idx] = f;
      }
      this.sh._touch(this.r + this.nr - 1);
      return this;
    }
    getFormulaR1C1() { return this.getFormula(); }
    clearContent() { return this.setValue(''); }
    setRichTextValue(v) {
      this.sh.links[this.r + ':' + this.c] = (v && v.url) || '';
      return this.setValue(v && v.text ? v.text : '');
    }
    getRichTextValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const r = [];
        for (let j = 0; j < this.nc; j++) {
          const url = this.sh.links[(this.r + i) + ':' + (this.c + j)] || '';
          r.push({ getLinkUrl: () => url });
        }
        out.push(r);
      }
      return out;
    }
    setDataValidation() { return this; }
    setNumberFormat() { return this; }
    setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
    setVerticalAlignment() { return this; } setWrap() { return this; } setHorizontalAlignment() { return this; }
    setFontSize() { return this; } setBorder() { return this; } clearDataValidations() { return this; }
  }

  class Sheet {
    constructor(name, parent) { this.name = name; this.parent = parent; this.data = []; this.images = []; this.last = 0; this.rowHeights = {}; this.colWidths = {};
      this.links = {}; this.meta = []; this.formulaFail = 0; }
    _touch(r) { if (r > this.last) this.last = r; }
    getName() { return this.name; }
    getParent() { return this.parent; }
    getLastRow() { return this.last; }
    getMaxRows() { return Math.max(1000, this.last + 50); }
    getMaxColumns() { return 26; }
    getRange(r, c, nr, nc) { return new Rng(this, r, c, nr, nc); }
    setRightToLeft() { return this; } setFrozenRows() { return this; }
    setRowHeight(r, h) { this.rowHeights[r] = h; return this; }
    getRowHeight(r) { return this.rowHeights[r] || 21; }
    setRowHeights(r, n, h) { for (var i = 0; i < n; i++) this.rowHeights[r + i] = h; return this; }
    setColumnWidth(c, w) { this.colWidths[c] = w; return this; }
    // إدراج عمود يُزيح خانات كل صف والروابط والعروض. الصور العائمة تُترك مكانها
    // عمداً — لا نعرف هل تُزيحها Google — فيُختبر أن الكود يصلحها في الحالتين
    insertColumnAfter(c) {
      this.data.forEach(row => { if (row && row.length > c) row.splice(c, 0, undefined); });
      const links = {};
      Object.keys(this.links).forEach(k => {
        const [r, col] = k.split(':').map(Number);
        links[r + ':' + (col > c ? col + 1 : col)] = this.links[k];
      });
      this.links = links;
      const widths = {};
      Object.keys(this.colWidths).forEach(k => { const col = Number(k); widths[col > c ? col + 1 : col] = this.colWidths[k]; });
      this.colWidths = widths;
      this.inserted = (this.inserted || 0) + 1;
      return this;
    }
    hideColumns(c) { (this.hiddenCols = this.hiddenCols || {})[c] = true; return this; }
    setConditionalFormatRules() { return this; } getConditionalFormatRules() { return []; }
    addDeveloperMetadata(key, value) {
      this.meta.push({ key, value: String(value), getKey() { return this.key; },
        getValue() { return this.value; }, setValue(v) { this.value = String(v); return this; } });
      return this;
    }
    getDeveloperMetadata() { return this.meta.slice(); }
    insertImage(blob, c, r) {
      const sh = this;
      // ورقة ترفض مصدراً بعينه، كما يرفض Google رابطاً لا يصل إليه أو صورة كبيرة
      if (this.rejectImage && this.rejectImage(blob)) throw new Error('image rejected');
      const img = {
        c, r, w: 0, h: 0, src: blob,
        getInherentWidth: () => (blob && blob.iw) || 2016,
        getInherentHeight: () => (blob && blob.ih) || 1512,
        setWidth(v) { this.w = v; return this; },
        setHeight(v) { this.h = v; return this; },
        getAnchorCell: () => ({ getRow: () => r, getColumn: () => c }),
        remove() { sh.images = sh.images.filter(x => x !== this); return this; },
      };
      this.images.push(img);
      return img;
    }
    getImages() { return this.images.slice(); }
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
  const files = {};
  let fileSeq = 0;

  const env = {
    SpreadsheetApp: {
      getActive: () => book,
      openById: () => book,
      newDataValidation: () => chain({ build: () => ({}) }),
      newConditionalFormatRule: () => chain({ build: () => ({}) }),
      newRichTextValue: () => { const o = { text: '', url: '' }; return chain({ setText(t) { o.text = t; return this; }, setLinkUrl(u) { o.url = u; return this; }, build: () => o }); },
      newCellImage: () => { const o = { kind: 'cellImage', url: '', alt: '' }; return chain({ setSourceUrl(u) { o.url = u; return this; }, setAltTextTitle(t) { o.alt = t; return this; }, setAltTextDescription() { return this; }, build: () => o }); },
      flush: () => {},
      getUi: () => { throw new Error('no ui'); },
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => !env.lockBusy, releaseLock: () => {} }) },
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
      getFileById: (id) => ({ getBlob: () => files[id] || { name: id },
        getSize: () => (files[id] && files[id].bytes ? files[id].bytes.length : 0),
        getThumbnail: () => ({ name: 'thumb-' + id, thumb: true }) }),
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
      createFile: (blob) => {
        const id = 'FAKEDRIVEID' + String(++fileSeq).padStart(5, '0');
        files[id] = blob;
        return chain({ getUrl: () => 'https://drive.google.com/file/d/' + id + '/view',
          getId: () => id, setSharing: () => {} });
      },
      getUrl: () => 'https://drive.google.com/drive/folders/FAKE',
      getName: () => name,
    };
    return f;
  }

  return { env, book, mails };
}
module.exports = { makeEnv };
