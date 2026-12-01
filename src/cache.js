'use strict';
// Disk önbelleği: hesap başına en yeni 100 iletinin ham kaynağı (en fazla 250 MB),
// ayrıca klasör listesi, ilk sayfa ileti listesi ve önizleme metinleri.
// Böylece uygulama açılır açılmaz gelen kutusu ve son iletiler sunucu beklenmeden gösterilir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_COUNT = 100;
const MAX_BYTES = 250 * 1024 * 1024;

class MailCache {
  constructor(dir, { maxCount = MAX_COUNT, maxBytes = MAX_BYTES } = {}) {
    this.dir = dir;
    this.msgDir = path.join(dir, 'messages');
    this.maxCount = maxCount;
    this.maxBytes = maxBytes;
    fs.mkdirSync(this.msgDir, { recursive: true });
    this.idx = this._read('index.json', { messages: {}, uidValidity: {} });
    this.meta = this._read('meta.json', { folders: null, lists: {}, snippets: {} });
    this._saveT = null;
  }

  _read(name, fallback) {
    try { return { ...fallback, ...JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')) }; } catch { return fallback; }
  }
  _write(name, data) {
    const f = path.join(this.dir, name);
    fs.writeFileSync(f + '.tmp', JSON.stringify(data));
    fs.renameSync(f + '.tmp', f);
  }
  save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.flush(), 400);
  }
  flush() {
    clearTimeout(this._saveT); this._saveT = null;
    try { this._write('index.json', this.idx); this._write('meta.json', this.meta); } catch { /* disk dolu olabilir */ }
  }

  key(box, uid) { return `${box}\u0000${uid}`; }
  _file(box, uid) { return path.join(this.msgDir, crypto.createHash('sha1').update(this.key(box, uid)).digest('hex') + '.eml'); }

  get totalBytes() { return Object.values(this.idx.messages).reduce((s, m) => s + m.size, 0); }
  get count() { return Object.keys(this.idx.messages).length; }

  // UIDVALIDITY değişirse o klasörün önbelleği geçersizdir.
  checkValidity(box, uidValidity) {
    if (uidValidity == null) return;
    const v = String(uidValidity);
    const old = this.idx.uidValidity[box];
    if (old && old !== v) {
      for (const [k, m] of Object.entries(this.idx.messages)) if (m.box === box) this._drop(k);
      delete this.meta.lists[box];
      for (const k of Object.keys(this.meta.snippets)) if (k.startsWith(box + '\u0000')) delete this.meta.snippets[k];
    }
    this.idx.uidValidity[box] = v;
    this.save();
  }

  has(box, uid) { return !!this.idx.messages[this.key(box, uid)]; }
  getSource(box, uid) {
    const k = this.key(box, uid); const m = this.idx.messages[k];
    if (!m) return null;
    try { const buf = fs.readFileSync(this._file(box, uid)); m.used = Date.now(); this.save(); return buf; } catch { this._drop(k); this.save(); return null; }
  }
  // Bu tarihte bir ileti önbelleğe girer mi? (en yeni 100 ve 250 MB sınırı içinde)
  wouldKeep(date, size) {
    if (size > this.maxBytes) return false;
    const list = Object.values(this.idx.messages);
    if (list.length < this.maxCount && this.totalBytes + size <= this.maxBytes) return true;
    const oldest = list.reduce((o, m) => (!o || m.date < o.date ? m : o), null);
    return !!oldest && new Date(date).getTime() > oldest.date;
  }
  put(box, uid, date, source) {
    if (!source || source.length > this.maxBytes) return false;
    const k = this.key(box, uid);
    try { fs.writeFileSync(this._file(box, uid), source); } catch { return false; }
    this.idx.messages[k] = { box, uid: Number(uid), date: new Date(date || Date.now()).getTime() || Date.now(), size: source.length, used: Date.now() };
    this.enforce();
    this.save();
    return this.has(box, uid);
  }
  // En yeni iletileri tut; sayı ve boyut sınırını aşanları (en eskiden başlayarak) sil.
  enforce() {
    const list = Object.entries(this.idx.messages).sort((a, b) => b[1].date - a[1].date);
    let bytes = 0; let n = 0;
    for (const [k, m] of list) {
      if (n < this.maxCount && bytes + m.size <= this.maxBytes) { n++; bytes += m.size; } else this._drop(k);
    }
  }
  _drop(k) {
    const m = this.idx.messages[k]; if (!m) return;
    try { fs.unlinkSync(this._file(m.box, m.uid)); } catch { /* zaten yok */ }
    delete this.idx.messages[k];
  }
  remove(box, uids) {
    for (const u of uids) { this._drop(this.key(box, u)); delete this.meta.snippets[this.key(box, u)]; }
    const l = this.meta.lists[box];
    if (l) { const set = new Set(uids.map(Number)); l.messages = l.messages.filter((m) => !set.has(m.uid)); l.total = Math.max(0, l.total - uids.length); }
    this.save();
  }

  // ----- liste / klasör / önizleme önbelleği -----
  putFolders(f) { this.meta.folders = f; this.save(); }
  getFolders() { return this.meta.folders; }
  putList(box, data) { this.meta.lists[box] = { total: data.total, messages: data.messages, at: Date.now() }; this.save(); }
  getList(box) { return this.meta.lists[box] || null; }
  patchFlags(box, uids, flag, on) {
    const l = this.meta.lists[box]; if (!l) return;
    const prop = { '\\Seen': 'seen', '\\Flagged': 'flagged', '\\Answered': 'answered' }[flag]; if (!prop) return;
    const set = new Set(uids.map(Number));
    l.messages.forEach((m) => { if (set.has(m.uid)) m[prop] = on; });
    this.save();
  }
  putSnippet(box, uid, text) {
    this.meta.snippets[this.key(box, uid)] = text;
    const keys = Object.keys(this.meta.snippets);
    if (keys.length > 1500) keys.slice(0, keys.length - 1500).forEach((k) => delete this.meta.snippets[k]);
    this.save();
  }
  getSnippets(box, uids) {
    const out = {};
    for (const u of uids) { const s = this.meta.snippets[this.key(box, u)]; if (s !== undefined) out[u] = s; }
    return out;
  }
  clear() {
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch { /* yok say */ }
  }
}

module.exports = { MailCache, MAX_COUNT, MAX_BYTES };
