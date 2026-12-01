'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, Notification, Menu, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
// Posta kitaplıkları (imapflow, mailparser, nodemailer) pencere açıldıktan sonra yüklenir: açılış hızlanır.
let mailMod = null;
const mail = () => mailMod || (mailMod = require('./mail'));
const Session = function (...a) { return new (mail().Session)(...a); };
const guessSettings = (...a) => mail().guessSettings(...a);
const friendlyError = (...a) => mail().friendlyError(...a);
let MailCache = null;
const caches = new Map();
function cacheFor(id) {
  if (!MailCache) ({ MailCache } = require('./cache'));
  if (!caches.has(id)) caches.set(id, new MailCache(path.join(app.getPath('userData'), 'cache', id)));
  return caches.get(id);
}

app.setName('geeMail');
const STORE = () => path.join(app.getPath('userData'), 'accounts.json');

// ---------------------------------------------------------------------------
// Hesap deposu (şifreler sistem anahtarlığıyla şifrelenir)
// ---------------------------------------------------------------------------
function loadStore() {
  try { return JSON.parse(fs.readFileSync(STORE(), 'utf8')); } catch { return { accounts: [], current: null }; }
}
function saveStore(s) {
  fs.mkdirSync(path.dirname(STORE()), { recursive: true });
  fs.writeFileSync(STORE(), JSON.stringify(s, null, 2), { mode: 0o600 });
}
function encrypt(pw) {
  if (safeStorage.isEncryptionAvailable()) return { enc: 'safe', data: safeStorage.encryptString(pw).toString('base64') };
  return { enc: 'plain', data: Buffer.from(pw, 'utf8').toString('base64') };
}
function decrypt(p) {
  if (!p) return '';
  if (p.enc === 'safe') return safeStorage.decryptString(Buffer.from(p.data, 'base64'));
  return Buffer.from(p.data, 'base64').toString('utf8');
}
const publicAcc = (a) => { const { password, ...rest } = a; return rest; };

let store;
const sessions = new Map();
let win;

function emit(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }

function onExists(d) {
  emit('mail:exists', d);
  if (d.path === 'INBOX' && d.count > (d.prevCount || 0) && !win?.isFocused() && Notification.isSupported()) {
    const acc = store.accounts.find((a) => a.id === d.accountId);
    new Notification({ title: 'geeMail', body: `${acc?.email || ''} hesabına yeni posta geldi`, icon: iconPath() }).show();
  }
}

function session(id) {
  if (sessions.has(id)) return sessions.get(id);
  const acc = store.accounts.find((a) => a.id === id);
  if (!acc) throw new Error('Hesap bulunamadı.');
  const s = new Session(acc, decrypt(acc.password), onExists, cacheFor(id));
  sessions.set(id, s);
  return s;
}

function iconPath() { return path.join(__dirname, '..', 'build', 'icons', '512x512.png'); }

// IPC sarmalayıcısı: hataları kullanıcı dostu metne çevirir
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (e) {
      return { ok: false, error: e?.message?.startsWith('IMAP:') || e?.message?.startsWith('SMTP:') ? e.message : friendlyError(e) };
    }
  });
}

handle('accounts:list', () => ({ accounts: store.accounts.map(publicAcc), current: store.current }));
handle('accounts:guess', (email) => guessSettings(email));
handle('accounts:add', async (input) => {
  const g = guessSettings(input.email);
  const acc = {
    id: crypto.randomUUID(),
    name: input.name || input.email.split('@')[0],
    email: input.email.trim(),
    imap: { ...input.imap, user: input.imap.user || input.email.trim() },
    smtp: { ...input.smtp, user: input.smtp.user || input.email.trim() },
    gmail: input.imap.host === 'imap.gmail.com' || !!g.gmail,
    autoSent: input.autoSent ?? !!g.autoSent,
    allowInsecure: !!input.allowInsecure,
    color: ['#1a73e8', '#e8710a', '#188038', '#a142f4', '#d93025', '#12b5cb', '#f538a0'][store.accounts.length % 7],
  };
  const s = new Session(acc, input.password, onExists, cacheFor(acc.id));
  await s.test();
  acc.password = encrypt(input.password);
  store.accounts.push(acc);
  store.current = acc.id;
  saveStore(store);
  sessions.set(acc.id, s);
  return publicAcc(acc);
});
handle('accounts:remove', async (id) => {
  await sessions.get(id)?.close();
  sessions.delete(id);
  cacheFor(id).clear(); caches.delete(id);
  store.accounts = store.accounts.filter((a) => a.id !== id);
  if (store.current === id) store.current = store.accounts[0]?.id || null;
  saveStore(store);
  return true;
});
handle('accounts:select', (id) => { store.current = id; saveStore(store); return true; });

handle('mail:folders', (id) => session(id).folders());
handle('mail:list', (id, p, opts) => session(id).list(p, opts));
handle('mail:cached', (id, p) => session(id).cached(p));
handle('mail:snippets', (id, p, uids) => session(id).snippets(p, uids));
handle('mail:get', (id, p, uid) => session(id).get(p, uid));
handle('mail:flag', (id, p, uids, flag, on) => session(id).flag(p, uids, flag, on));
handle('mail:move', (id, p, uids, target) => session(id).move(p, uids, target));
handle('mail:delete', (id, p, uids) => session(id).remove(p, uids));
handle('mail:markAllRead', (id, p) => session(id).markAllRead(p));
handle('mail:draft', (id, msg) => session(id).saveDraft(withFiles(msg)));
handle('mail:send', (id, msg) => session(id).send(withFiles(msg)));
handle('mail:original', async (id, p, uid) => {
  const src = await session(id).original(p, uid);
  const w = new BrowserWindow({ width: 900, height: 700, title: 'Orijinal ileti', autoHideMenuBar: true, icon: iconPath(), webPreferences: { sandbox: true, javascript: false } });
  w.loadURL('data:text/plain;charset=utf-8,' + encodeURIComponent(src));
  return true;
});
handle('mail:saveAttachment', async (id, p, uid, index) => {
  const a = await session(id).attachment(p, uid, index);
  const r = await dialog.showSaveDialog(win, { title: 'Eki kaydet', defaultPath: path.join(app.getPath('downloads'), a.filename), buttonLabel: 'Kaydet' });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, a.content);
  shell.showItemInFolder(r.filePath);
  return true;
});
handle('dialog:pickFiles', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Dosya ekle', properties: ['openFile', 'multiSelections'], buttonLabel: 'Ekle' });
  if (r.canceled) return [];
  return r.filePaths.map((f) => ({ path: f, filename: path.basename(f), size: fs.statSync(f).size }));
});
handle('app:openExternal', (url) => {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  return true;
});
handle('app:print', () => { win.webContents.print({}); return true; });
handle('app:theme', (t) => { nativeTheme.themeSource = t; return true; });

function withFiles(msg) {
  const attachments = (msg.files || []).map((f) => ({ filename: f.filename, path: f.path }));
  return { ...msg, attachments };
}

// ---------------------------------------------------------------------------
// Pencere
// ---------------------------------------------------------------------------
function mailtoFrom(argv) { return argv.find((a) => /^mailto:/i.test(a)) || null; }

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    title: 'geeMail', icon: iconPath(), autoHideMenuBar: true, backgroundColor: '#f6f8fc', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.webContents.session.setSpellCheckerLanguages(['tr', 'en-US']);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    const m = mailtoFrom(process.argv);
    if (m) emit('compose:mailto', m);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.on('context-menu', (_e, p) => {
    const items = [];
    if (p.misspelledWord) {
      p.dictionarySuggestions.slice(0, 5).forEach((s) => items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) }));
      if (items.length) items.push({ type: 'separator' });
    }
    if (p.isEditable) items.push({ role: 'cut', label: 'Kes' }, { role: 'copy', label: 'Kopyala' }, { role: 'paste', label: 'Yapıştır' }, { role: 'selectAll', label: 'Tümünü seç' });
    else if (p.selectionText) items.push({ role: 'copy', label: 'Kopyala' });
    if (p.linkURL) items.push({ label: 'Bağlantıyı kopyala', click: () => require('electron').clipboard.writeText(p.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    const m = mailtoFrom(argv);
    if (m) emit('compose:mailto', m);
  });
  app.whenReady().then(() => {
    store = loadStore();
    Menu.setApplicationMenu(null);
    createWindow();
    setTimeout(() => mail(), 1500); // arka planda önceden yükle
  });
  app.on('window-all-closed', async () => {
    for (const c of caches.values()) c.flush();
    for (const s of sessions.values()) await s.close();
    app.quit();
  });
}
