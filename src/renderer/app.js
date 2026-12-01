'use strict';
/* geeMail — arayüz mantığı */
/* global api — preload.js (veya tarayıcıda mock.js) tarafından window.api olarak tanımlanır */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, cls = '') => `<span class="ms ${cls}">${n}</span>`;
const nf = (n) => Number(n || 0).toLocaleString('tr-TR');

// ---------------------------------------------------------------------------
// Ayarlar (yerel)
// ---------------------------------------------------------------------------
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* yok say */ } }
const settings = Object.assign({ density: 'default', theme: 'system', tabs: true, pageSize: 50, collapsed: false, signature: '' }, lsGet('settings', {}));
function saveSettings() { lsSet('settings', settings); applySettings(); }

function applySettings() {
  const root = document.documentElement;
  root.classList.remove('density-comfortable', 'density-compact');
  if (settings.density !== 'default') root.classList.add('density-' + settings.density);
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  $('#app').classList.toggle('collapsed', !!settings.collapsed);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings);

// ---------------------------------------------------------------------------
// Durum
// ---------------------------------------------------------------------------
const S = {
  accounts: [], acc: null, folders: [], folder: 'INBOX', listPath: 'INBOX',
  page: 0, total: 0, messages: [], snippets: {}, selected: new Set(), focusIdx: -1,
  tab: 'primary', view: 'list', msg: null, msgMeta: null,
  query: null, loading: false, listToken: 0, moreOpen: lsGet('moreOpen', false),
};

const SPECIAL = {
  '\\Inbox': { name: 'Gelen Kutusu', icon: 'inbox', order: 0, unread: true },
  '\\Flagged': { name: 'Yıldızlı', icon: 'star', order: 1 },
  '\\Sent': { name: 'Gönderilmiş Postalar', icon: 'send', order: 3 },
  '\\Drafts': { name: 'Taslaklar', icon: 'draft', order: 4, total: true },
  '\\Important': { name: 'Önemli', icon: 'label_important', order: 10, more: true },
  '\\Archive': { name: 'Arşiv', icon: 'archive', order: 11, more: true },
  '\\All': { name: 'Tüm Postalar', icon: 'stacked_email', order: 12, more: true },
  '\\Junk': { name: 'Spam', icon: 'report', order: 13, more: true, unread: true },
  '\\Trash': { name: 'Çöp Kutusu', icon: 'delete', order: 14, more: true },
};
const STARRED_VIRTUAL = '__starred';
const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const COLORS = ['#1a73e8', '#e8710a', '#188038', '#a142f4', '#d93025', '#12b5cb', '#f538a0', '#7b1fa2', '#5f6368', '#b06000', '#0b8043', '#3949ab'];
const TABS = [
  { id: 'primary', name: 'Birincil', icon: 'inbox' },
  { id: 'promotions', name: 'Tanıtımlar', icon: 'sell', badge: 'green' },
  { id: 'social', name: 'Sosyal', icon: 'group', badge: 'blue' },
  { id: 'updates', name: 'Güncellemeler', icon: 'info', badge: 'orange' },
];

function colorFor(s) { let h = 0; for (const c of String(s || '?')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; }
function initial(name, email) { const s = (name || email || '?').replace(/["'<]/g, '').trim(); return esc((s[0] || '?').toLocaleUpperCase('tr-TR')); }
function avatar(name, email, size = 40, color) {
  return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px;background:${color || colorFor(email || name)}">${initial(name, email)}</span>`;
}
function displayName(a) { return a?.name || a?.address || '(bilinmiyor)'; }
function isMe(address) { return S.accounts.some((a) => a.email.toLowerCase() === String(address || '').toLowerCase()); }

function listDate(d) {
  const dt = new Date(d); const now = new Date();
  if (isNaN(dt)) return '';
  if (dt.toDateString() === now.toDateString()) return dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (dt.getFullYear() === now.getFullYear()) return `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
  return dt.toLocaleDateString('tr-TR');
}
function relTime(d) {
  const diff = (Date.now() - new Date(d)) / 1000;
  if (diff < 3600) return `${Math.max(0, Math.floor(diff / 60))} dakika önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} saat önce`;
  if (diff < 86400 * 31) return `${Math.floor(diff / 86400)} gün önce`;
  return '';
}
function fullDate(d) {
  const dt = new Date(d); const now = new Date();
  const time = dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  let s;
  if (dt.toDateString() === now.toDateString()) s = time;
  else if (dt.getFullYear() === now.getFullYear()) s = `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${time}`;
  else s = `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()} ${time}`;
  const r = relTime(d);
  return r ? `${s} (${r})` : s;
}
function longDate(d) {
  const dt = new Date(d);
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()} ${dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
}
function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

// ---------------------------------------------------------------------------
// Kişiler (otomatik tamamlama için)
// ---------------------------------------------------------------------------
const contacts = new Map(Object.entries(lsGet('contacts', {})));
let contactsDirty = false;
function remember(a) {
  if (!a?.address || isMe(a.address)) return;
  const k = a.address.toLowerCase();
  const prev = contacts.get(k);
  contacts.set(k, { name: a.name || prev?.name || '', address: a.address, n: (prev?.n || 0) + 1 });
  contactsDirty = true;
}
setInterval(() => {
  if (!contactsDirty) return;
  contactsDirty = false;
  const top = [...contacts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 2000);
  lsSet('contacts', Object.fromEntries(top));
}, 10000);

// ---------------------------------------------------------------------------
// Bildirim çubuğu & menüler
// ---------------------------------------------------------------------------
let snackTimer;
function snack(text, action) {
  const el = $('#snackbar');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<span class="act">${esc(action.label)}</span>` : ''}<button class="icon-btn xs" title="Kapat">${ic('close')}</button>`;
  el.classList.remove('hidden');
  if (action) el.querySelector('.act').onclick = () => { el.classList.add('hidden'); action.run(); };
  el.querySelector('button').onclick = () => el.classList.add('hidden');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => el.classList.add('hidden'), action ? 8000 : 5000);
}

function closeMenus() { $$('.menu, .acct-pop').forEach((m) => m.remove()); }
function menu(anchor, items, { align = 'left' } = {}) {
  closeMenus();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it, i) => {
    if (it === '-') return '<div class="msep"></div>';
    if (it.header) return `<div class="mh">${esc(it.header)}</div>`;
    return `<div class="mi ${it.icon ? '' : 'noicon'}" data-i="${i}">${it.icon ? ic(it.icon) : ''}<span>${esc(it.label)}</span></div>`;
  }).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth; const mh = m.offsetHeight;
  let left = align === 'right' ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, innerWidth - mw - 8));
  let top = r.bottom + 4;
  if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  m.style.left = left + 'px'; m.style.top = top + 'px';
  m.addEventListener('click', (e) => {
    const mi = e.target.closest('.mi'); if (!mi) return;
    e.stopPropagation(); closeMenus(); items[+mi.dataset.i].run?.();
  });
  setTimeout(() => document.addEventListener('mousedown', function h(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', h); } }), 0);
  return m;
}

function dialog(title, bodyHtml, buttons, onDismiss) {
  const sc = document.createElement('div');
  sc.className = 'scrim';
  sc.innerHTML = `<div class="dialog"><h2>${esc(title)}</h2><div class="db">${bodyHtml}</div><div class="actions">${buttons.map((b, i) => `<button class="btn ${b.kind || 'text'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
  $('#overlay').appendChild(sc);
  const close = () => sc.remove();
  sc.addEventListener('mousedown', (e) => { if (e.target === sc) { close(); onDismiss?.(); } });
  $$('.actions button', sc).forEach((b) => b.onclick = async () => { const r = await buttons[+b.dataset.i].run?.(sc); if (r !== false) close(); });
  return sc;
}
function confirmDialog(title, text, okLabel = 'Tamam') {
  return new Promise((res) => dialog(title, `<p style="color:var(--text-2);line-height:20px;margin:0">${esc(text)}</p>`, [
    { label: 'İptal', run: () => res(false) }, { label: okLabel, kind: 'filled', run: () => res(true) },
  ], () => res(false)));
}

// ---------------------------------------------------------------------------
// Klasör yardımcıları
// ---------------------------------------------------------------------------
function folderBy(use) { return S.folders.find((f) => f.specialUse === use); }
function folderInfo(path) {
  if (path === STARRED_VIRTUAL) return { name: 'Yıldızlı', icon: 'star' };
  const f = S.folders.find((x) => x.path === path);
  if (!f) return { name: path, icon: 'label' };
  const sp = SPECIAL[f.specialUse];
  return { name: sp?.name || f.path.split(f.delimiter || '/').pop(), icon: sp?.icon || 'label', folder: f };
}
function currentUse() { return S.folders.find((f) => f.path === S.folder)?.specialUse || null; }
function listTarget() {
  let path = S.folder; let query = S.query ? { ...S.query } : null;
  if (S.folder === STARRED_VIRTUAL) { path = 'INBOX'; query = { ...(query || {}), flagged: true }; }
  if (S.query && S.acc?.gmail) { path = folderBy('\\All')?.path || path; }
  return { path, query };
}
function showTabs() { return settings.tabs && S.folder === 'INBOX' && !S.query; }

// ---------------------------------------------------------------------------
// Kenar çubuğu
// ---------------------------------------------------------------------------
function renderSidebar() {
  const sb = $('#sidebar');
  if (!S.acc) { sb.innerHTML = ''; return; }
  const specials = S.folders.filter((f) => SPECIAL[f.specialUse]).sort((a, b) => SPECIAL[a.specialUse].order - SPECIAL[b.specialUse].order);
  const seen = new Set();
  const uniq = specials.filter((f) => (seen.has(f.specialUse) ? false : seen.add(f.specialUse)));
  const items = [];
  for (const f of uniq) items.push({ path: f.path, ...SPECIAL[f.specialUse], f });
  if (!folderBy('\\Flagged')) items.push({ path: STARRED_VIRTUAL, ...SPECIAL['\\Flagged'], f: null });
  items.sort((a, b) => a.order - b.order);
  const main = items.filter((i) => !i.more);
  const more = items.filter((i) => i.more);
  const labels = S.folders.filter((f) => !f.specialUse || !SPECIAL[f.specialUse]).filter((f) => !/^\[(Gmail|Google Mail)\]$/i.test(f.path));
  labels.sort((a, b) => a.path.localeCompare(b.path, 'tr'));

  const navItem = (it) => {
    const f = it.f;
    const cnt = f ? (it.total ? f.messages : (it.unread || !it.total ? f.unseen : 0)) : 0;
    const showCnt = f && cnt > 0 && (it.unread || it.total || f.specialUse === '\\Inbox' || !f.specialUse);
    const bold = f && f.unseen > 0 && (it.unread || !f.specialUse || it.total);
    return `<div class="nav-item ${S.folder === it.path && !S.query ? 'active' : ''} ${bold ? 'bold' : ''}" data-path="${esc(it.path)}" title="${esc(it.name)}">
      ${ic(it.icon)}<span class="label">${esc(it.name)}</span>${showCnt ? `<span class="count">${nf(cnt)}</span>` : ''}</div>`;
  };
  const labelItem = (f) => {
    const depth = (f.path.split(f.delimiter || '/').length - 1);
    const name = f.path.split(f.delimiter || '/').pop();
    return `<div class="nav-item ${S.folder === f.path && !S.query ? 'active' : ''} ${f.unseen ? 'bold' : ''}" data-path="${esc(f.path)}" title="${esc(f.path)}" style="padding-left:${26 + depth * 16}px">
      <span class="ms fill" style="color:${colorFor(f.path)}">label</span><span class="label">${esc(name)}</span>${f.unseen ? `<span class="count">${nf(f.unseen)}</span>` : ''}</div>`;
  };

  sb.innerHTML = `
    <button class="compose-btn" id="composeBtn" title="Oluştur">${ic('edit', 'lg')}<span>Oluştur</span></button>
    ${main.map(navItem).join('')}
    ${more.length ? `<div class="nav-item" id="moreToggle">${ic(S.moreOpen ? 'expand_less' : 'expand_more')}<span class="label">${S.moreOpen ? 'Daha az' : 'Diğer'}</span></div>` : ''}
    ${S.moreOpen ? more.map(navItem).join('') : ''}
    <div class="nav-section"><span>Etiketler</span><button class="icon-btn sm" id="newLabel" title="Yeni etiket oluştur">${ic('add')}</button></div>
    ${labels.map(labelItem).join('') || ''}
  `;
  $('#composeBtn').onclick = () => openCompose();
  const mt = $('#moreToggle');
  if (mt) mt.onclick = () => { S.moreOpen = !S.moreOpen; lsSet('moreOpen', S.moreOpen); renderSidebar(); };
  $$('.nav-item[data-path]', sb).forEach((el) => {
    el.onclick = () => goFolder(el.dataset.path);
    el.ondragover = (e) => { e.preventDefault(); el.classList.add('drop-target'); };
    el.ondragleave = () => el.classList.remove('drop-target');
    el.ondrop = (e) => {
      e.preventDefault(); el.classList.remove('drop-target');
      const uids = JSON.parse(e.dataTransfer.getData('text/x-uids') || '[]');
      if (uids.length && el.dataset.path !== STARRED_VIRTUAL) moveMessages(uids, el.dataset.path);
    };
  });
  $('#newLabel').onclick = () => {
    snack('Yeni etiketler (klasörler) şu an için e-posta sağlayıcınızın web arayüzünden oluşturulabilir.');
  };
}

// ---------------------------------------------------------------------------
// Veri yükleme
// ---------------------------------------------------------------------------
async function loadFolders() {
  if (!S.acc) return;
  if (!(S.folders && S.folders.length) && api.cached) {
    // Önbellekteki klasörleri hemen göster, sunucu yanıtı gelince güncelle
    try { const c = await api.cached(S.acc.id, 'INBOX'); if (c?.folders?.length) { S.folders = c.folders; renderSidebar(); updateTitle(); } } catch { /* önbellek yok */ }
  }
  try {
    S.folders = await api.folders(S.acc.id);
    $('#offline').classList.add('hidden');
  } catch (e) {
    $('#offline').classList.remove('hidden');
    snack('Sunucuya bağlanılamadı: ' + e.message, { label: 'Tekrar dene', run: refreshAll });
  }
  renderSidebar();
  updateTitle();
}

function updateTitle() {
  const inbox = folderBy('\\Inbox');
  const fi = folderInfo(S.folder);
  const n = inbox?.unseen || 0;
  document.title = `${S.query ? 'Arama sonuçları' : fi.name}${S.folder === 'INBOX' && n ? ` (${nf(n)})` : ''} - ${S.acc?.email || ''} - geeMail`;
}

async function loadList({ keepSelection = false, silent = false } = {}) {
  if (!S.acc) return;
  const token = ++S.listToken;
  const tgt = listTarget();
  if (!silent && !S.messages.length && S.page === 0 && !tgt.query && api.cached) {
    // Önbellekten anında göster; ardından sunucudan sessizce yenile
    try {
      const c = await api.cached(S.acc.id, tgt.path);
      if (token === S.listToken && c?.list?.messages?.length) {
        S.total = c.list.total; S.messages = c.list.messages; S.listPath = tgt.path;
        for (const [uid, txt] of Object.entries(c.snippets || {})) S.snippets[snipKey(tgt.path, uid)] = txt;
        silent = true; S.loading = false;
        if (S.view === 'list') renderMain();
      }
    } catch { /* önbellek yok */ }
  }
  if (!silent) { S.loading = true; renderMain(); }
  try {
    const { path, query } = tgt;
    const r = await api.list(S.acc.id, path, { page: S.page, pageSize: settings.pageSize, query });
    if (token !== S.listToken) return;
    S.total = r.total; S.messages = r.messages; S.listPath = path;
    r.messages.forEach((m) => remember(m.from));
    if (!keepSelection) S.selected.clear();
    else S.selected = new Set([...S.selected].filter((u) => r.messages.some((m) => m.uid === u)));
  } catch (e) {
    if (token !== S.listToken) return;
    if (!silent) snack(e.message, { label: 'Tekrar dene', run: () => loadList() });
  }
  S.loading = false;
  if (S.view === 'list') renderMain();
  loadSnippets(token);
}

async function loadSnippets(token) {
  const path = S.listPath;
  const need = S.messages.filter((m) => S.snippets[snipKey(path, m.uid)] === undefined).map((m) => m.uid);
  if (!need.length) return;
  try {
    for (let i = 0; i < need.length; i += 25) {
      const r = await api.snippets(S.acc.id, path, need.slice(i, i + 25));
      for (const [uid, txt] of Object.entries(r)) S.snippets[snipKey(path, uid)] = txt;
      if (token !== S.listToken) return;
      for (const [uid, txt] of Object.entries(r)) {
        const el = document.querySelector(`.row[data-uid="${uid}"] .snippet`);
        if (el && txt) el.textContent = ' - ' + txt;
      }
    }
  } catch { /* önizleme isteğe bağlıdır */ }
}
function snipKey(path, uid) { return `${S.acc?.id}:${path}:${uid}`; }

async function refreshAll() {
  await loadFolders();
  if (S.view === 'list') await loadList({ keepSelection: true });
}

function goFolder(path) {
  S.folder = path; S.page = 0; S.query = null; S.view = 'list'; S.msg = null; S.focusIdx = -1; S.tab = 'primary';
  $('#searchInput').value = ''; $('#searchClear').classList.add('hidden');
  renderSidebar(); updateTitle();
  S.messages = []; S.total = 0;
  loadList();
}

// ---------------------------------------------------------------------------
// İleti listesi
// ---------------------------------------------------------------------------
function visibleMessages() {
  if (!showTabs()) return S.messages;
  return S.messages.filter((m) => (m.category || 'primary') === S.tab);
}

function renderMain() {
  if (S.view === 'message') return renderReader();
  const main = $('#main');
  const msgs = visibleMessages();
  const use = currentUse();
  const inSent = use === '\\Sent' || use === '\\Drafts';
  const sel = S.selected.size;
  const allSel = msgs.length && msgs.every((m) => S.selected.has(m.uid));
  const start = S.total ? S.page * settings.pageSize + 1 : 0;
  const end = Math.min(S.total, (S.page + 1) * settings.pageSize);

  let actions = '';
  if (sel) {
    const inTrash = use === '\\Trash'; const inSpam = use === '\\Junk';
    actions = `
      ${!inTrash && !inSpam ? `<button class="icon-btn" data-act="archive" title="Arşivle">${ic('archive')}</button>` : ''}
      ${inSpam ? `<button class="link-btn" data-act="notspam">Spam değil</button>` : `<button class="icon-btn" data-act="spam" title="Spam bildir">${ic('report')}</button>`}
      ${inTrash ? `<button class="link-btn" data-act="forever">Kalıcı olarak sil</button>` : `<button class="icon-btn" data-act="trash" title="Sil">${ic('delete')}</button>`}
      <span class="sep"></span>
      <button class="icon-btn" data-act="read" title="Okundu olarak işaretle">${ic('drafts')}</button>
      <button class="icon-btn" data-act="unread" title="Okunmadı olarak işaretle">${ic('mark_email_unread')}</button>
      <button class="icon-btn" data-act="moveto" title="Taşı">${ic('drive_file_move')}</button>
      <button class="icon-btn" data-act="more" title="Diğer">${ic('more_vert')}</button>`;
  } else {
    actions = `<button class="icon-btn" data-act="refresh" title="Yenile">${ic('refresh')}</button>
      <button class="icon-btn" data-act="more" title="Diğer">${ic('more_vert')}</button>`;
  }

  const tabsHtml = showTabs() ? `<div class="tabs">${TABS.map((t) => {
    const unread = S.messages.filter((m) => (m.category || 'primary') === t.id && !m.seen);
    const newCount = unread.length;
    const sub = t.id !== 'primary' && newCount ? unread.slice(0, 3).map((m) => displayName(m.from)).join(', ') : '';
    return `<div class="tab ${S.tab === t.id ? 'active' : ''}" data-tab="${t.id}">${ic(t.icon, S.tab === t.id ? 'fill' : '')}
      <div class="tt"><div class="tn">${t.name}${t.badge && newCount ? `<span class="badge ${t.badge}">${newCount} yeni</span>` : ''}</div>${sub ? `<div class="ts">${esc(sub)}</div>` : ''}</div></div>`;
  }).join('')}</div>` : '';

  const q = S.query;
  const chips = q ? `<div class="search-chips">
      <button class="fchip ${q.sinceDays ? 'on' : ''}" data-chip="time">${q.sinceDays ? esc(sinceLabel(q.sinceDays)) : 'Herhangi bir zaman'} ${ic('arrow_drop_down')}</button>
      <button class="fchip ${q.hasAttachment ? 'on' : ''}" data-chip="att">${q.hasAttachment ? ic('check') : ''}Eki olan</button>
      <button class="fchip ${q.fromMe ? 'on' : ''}" data-chip="me">${q.fromMe ? ic('check') : ''}Benden</button>
      <button class="fchip ${q.unread ? 'on' : ''}" data-chip="unread">${q.unread ? ic('check') : ''}Okunmamış</button>
      <button class="link-btn" data-chip="adv">Gelişmiş arama</button>
    </div>` : '';

  const rows = msgs.map((m, i) => {
    const sn = S.snippets[snipKey(S.listPath, m.uid)];
    const isNew = !m.seen && (Date.now() - new Date(m.date)) < 2 * 86400000 && S.folder === 'INBOX';
    const who = inSent ? `Alıcı: ${esc(m.to.map((t) => (t.name || t.address).split(' ')[0]).join(', ') || '(alıcı yok)')}` : esc(isMe(m.from.address) ? 'ben' : displayName(m.from));
    const fchip = S.query && m.folderPath ? '' : '';
    return `<div class="row ${m.seen ? '' : 'unread'} ${S.selected.has(m.uid) ? 'selected' : ''} ${S.focusIdx === i ? 'focused' : ''}" data-uid="${m.uid}" data-i="${i}" draggable="true">
      <span class="cbox-wrap" data-cb>${`<span class="cbox ${S.selected.has(m.uid) ? 'on' : ''}"></span>`}</span>
      <span class="star ${m.flagged ? 'on' : ''}" data-star title="${m.flagged ? 'Yıldızlı' : 'Yıldızsız'}">${ic('star')}</span>
      <span class="sender">${m.draft ? '<span class="draft">Taslak</span>' : `<span class="nm">${who}</span>`}${isNew ? '<span class="badge blue">Yeni</span>' : ''}</span>
      <span class="content">${fchip}<span class="subj-wrap"><span class="subj">${esc(m.subject || '(konu yok)')}</span><span class="snippet">${sn ? ' - ' + esc(sn) : ''}</span></span></span>
      ${m.attachment ? `<span class="attach">${ic('attach_file')}</span>` : ''}
      <span class="date" title="${esc(longDate(m.date))}">${esc(listDate(m.date))}</span>
      <span class="hover-actions">
        ${use === '\\Trash' ? `<button class="icon-btn" data-ha="forever" title="Kalıcı olarak sil">${ic('delete_forever')}</button>` : `
        ${use !== '\\Junk' ? `<button class="icon-btn" data-ha="archive" title="Arşivle">${ic('archive')}</button>` : ''}
        <button class="icon-btn" data-ha="trash" title="Sil">${ic('delete')}</button>`}
        <button class="icon-btn" data-ha="toggleRead" title="${m.seen ? 'Okunmadı olarak işaretle' : 'Okundu olarak işaretle'}">${ic(m.seen ? 'mark_email_unread' : 'drafts')}</button>
        <button class="icon-btn" data-ha="star" title="${m.flagged ? 'Yıldızı kaldır' : 'Yıldız ekle'}">${ic(m.flagged ? 'star' : 'star_outline', m.flagged ? 'fill' : '')}</button>
      </span>
    </div>`;
  }).join('');

  const fi = folderInfo(S.folder);
  const empty = !S.loading && !msgs.length ? `<div class="empty">${ic(S.query ? 'search_off' : fi.icon)}<div>${
    S.query ? 'Aramanızla eşleşen ileti yok.' : showTabs() && S.messages.length ? `${TABS.find((t) => t.id === S.tab).name} sekmesinde ileti yok.` : `${esc(fi.name)} klasöründe ileti yok.`}</div></div>` : '';

  main.innerHTML = `
    ${S.loading ? '<div class="loading-bar"></div>' : ''}
    ${chips}
    <div class="toolbar">
      <span class="select-all"><span class="cbox-wrap" id="selAll"><span class="cbox ${allSel ? 'on' : sel ? 'partial' : ''}"></span></span><button class="icon-btn caret" id="selMenu" title="Seç">${ic('arrow_drop_down')}</button></span>
      ${actions}
      <span class="spacer"></span>
      ${S.total ? `<span class="pager-text">${nf(S.total)} satırdan ${nf(start)}–${nf(end)} arası</span>` : ''}
      <button class="icon-btn" id="prevPage" title="Daha yeni" ${S.page === 0 ? 'disabled' : ''}>${ic('chevron_left')}</button>
      <button class="icon-btn" id="nextPage" title="Daha eski" ${end >= S.total ? 'disabled' : ''}>${ic('chevron_right')}</button>
      <button class="icon-btn" id="densityBtn" title="Görünüm yoğunluğu">${ic('view_agenda')}</button>
    </div>
    ${tabsHtml}
    <div class="list" id="list">${rows}${empty}${msgs.length ? `<div class="footer-note">${esc(S.acc.email)} · ${esc(S.acc.imap.host)} üzerinden bağlı</div>` : ''}</div>`;

  bindList(msgs);
}

function sinceLabel(d) { return ({ 1: 'Son 1 gün', 7: 'Son 7 gün', 30: 'Son 1 ay', 180: 'Son 6 ay', 365: 'Son 1 yıl' })[d] || `Son ${d} gün`; }

function bindList(msgs) {
  const main = $('#main');
  $('#selAll').onclick = () => {
    const all = msgs.length && msgs.every((m) => S.selected.has(m.uid));
    S.selected = all ? new Set() : new Set(msgs.map((m) => m.uid));
    renderMain();
  };
  $('#selMenu').onclick = (e) => menu(e.currentTarget, [
    { label: 'Tümü', run: () => { S.selected = new Set(msgs.map((m) => m.uid)); renderMain(); } },
    { label: 'Hiçbiri', run: () => { S.selected.clear(); renderMain(); } },
    { label: 'Okunmuş', run: () => { S.selected = new Set(msgs.filter((m) => m.seen).map((m) => m.uid)); renderMain(); } },
    { label: 'Okunmamış', run: () => { S.selected = new Set(msgs.filter((m) => !m.seen).map((m) => m.uid)); renderMain(); } },
    { label: 'Yıldızlı', run: () => { S.selected = new Set(msgs.filter((m) => m.flagged).map((m) => m.uid)); renderMain(); } },
    { label: 'Yıldızsız', run: () => { S.selected = new Set(msgs.filter((m) => !m.flagged).map((m) => m.uid)); renderMain(); } },
  ]);
  $('#prevPage').onclick = () => { if (S.page > 0) { S.page--; loadList(); } };
  $('#nextPage').onclick = () => { S.page++; loadList(); };
  $('#densityBtn').onclick = (e) => menu(e.currentTarget, [
    { header: 'Yoğunluk' },
    { label: (settings.density === 'default' ? '✓ ' : '   ') + 'Varsayılan', run: () => { settings.density = 'default'; saveSettings(); } },
    { label: (settings.density === 'comfortable' ? '✓ ' : '   ') + 'Rahat', run: () => { settings.density = 'comfortable'; saveSettings(); } },
    { label: (settings.density === 'compact' ? '✓ ' : '   ') + 'Sıkışık', run: () => { settings.density = 'compact'; saveSettings(); } },
  ], { align: 'right' });

  $$('[data-act]', main).forEach((b) => b.onclick = (e) => toolbarAction(b.dataset.act, e.currentTarget));
  $$('.tab', main).forEach((t) => t.onclick = () => { S.tab = t.dataset.tab; S.selected.clear(); S.focusIdx = -1; renderMain(); });
  $$('[data-chip]', main).forEach((c) => c.onclick = (e) => chipAction(c.dataset.chip, e.currentTarget));

  $$('.row', main).forEach((row) => {
    const uid = +row.dataset.uid;
    const m = msgs.find((x) => x.uid === uid);
    row.onclick = (e) => {
      if (e.target.closest('[data-cb]')) { e.stopPropagation(); toggleSel(uid, e.shiftKey, msgs); return; }
      if (e.target.closest('[data-star]')) { e.stopPropagation(); toggleStar([m]); return; }
      const ha = e.target.closest('[data-ha]');
      if (ha) { e.stopPropagation(); rowAction(ha.dataset.ha, m); return; }
      if (e.ctrlKey || e.metaKey) { toggleSel(uid, false, msgs); return; }
      openMessage(m);
    };
    row.ondragstart = (e) => {
      const uids = S.selected.has(uid) ? [...S.selected] : [uid];
      e.dataTransfer.setData('text/x-uids', JSON.stringify(uids));
      e.dataTransfer.effectAllowed = 'move';
    };
  });
}

let lastSel = null;
function toggleSel(uid, shift, msgs) {
  if (shift && lastSel != null) {
    const a = msgs.findIndex((m) => m.uid === lastSel); const b = msgs.findIndex((m) => m.uid === uid);
    const [s, e] = a < b ? [a, b] : [b, a];
    for (let i = s; i <= e; i++) S.selected.add(msgs[i].uid);
  } else if (S.selected.has(uid)) S.selected.delete(uid); else S.selected.add(uid);
  lastSel = uid;
  renderMain();
}

function selectedMsgs() { return S.messages.filter((m) => S.selected.has(m.uid)); }

async function toolbarAction(act, anchor) {
  const ms = selectedMsgs();
  switch (act) {
    case 'refresh': return refreshAll();
    case 'archive': return moveMessages(ms.map((m) => m.uid), 'archive');
    case 'trash': return moveMessages(ms.map((m) => m.uid), 'trash');
    case 'spam': return moveMessages(ms.map((m) => m.uid), 'junk');
    case 'notspam': return moveMessages(ms.map((m) => m.uid), 'inbox');
    case 'forever': return deleteForever(ms.map((m) => m.uid));
    case 'read': return setSeen(ms, true);
    case 'unread': return setSeen(ms, false);
    case 'moveto': return moveMenu(anchor, ms.map((m) => m.uid));
    case 'more':
      if (ms.length) {
        return menu(anchor, [
          { icon: 'star', label: 'Yıldız ekle', run: () => toggleStar(ms, true) },
          { icon: 'star_outline', label: 'Yıldızı kaldır', run: () => toggleStar(ms, false) },
        ]);
      }
      return menu(anchor, [
        { icon: 'done_all', label: 'Tümünü okundu olarak işaretle', run: markAllRead },
      ]);
  }
}

function moveMenu(anchor, uids, after) {
  const targets = S.folders.filter((f) => f.path !== S.listPath && f.specialUse !== '\\Flagged' && f.specialUse !== '\\All' && f.specialUse !== '\\Important' && f.specialUse !== '\\Drafts');
  menu(anchor, [{ header: 'Şuraya taşı:' }, ...targets.map((f) => {
    const fi = folderInfo(f.path);
    return { icon: fi.icon, label: f.specialUse ? fi.name : f.path, run: async () => { await moveMessages(uids, f.path); after?.(); } };
  })]);
}

function rowAction(a, m) {
  if (a === 'archive') return moveMessages([m.uid], 'archive');
  if (a === 'trash') return moveMessages([m.uid], 'trash');
  if (a === 'forever') return deleteForever([m.uid]);
  if (a === 'toggleRead') return setSeen([m], !m.seen);
  if (a === 'star') return toggleStar([m]);
}

async function chipAction(c, anchor) {
  const q = S.query || {};
  if (c === 'time') {
    return menu(anchor, [0, 1, 7, 30, 180, 365].map((d) => ({ label: d ? sinceLabel(d) : 'Herhangi bir zaman', run: () => { S.query = { ...q, sinceDays: d || null }; S.page = 0; loadList(); } })));
  }
  if (c === 'att') S.query = { ...q, hasAttachment: !q.hasAttachment };
  if (c === 'me') S.query = { ...q, fromMe: !q.fromMe };
  if (c === 'unread') S.query = { ...q, unread: !q.unread };
  if (c === 'adv') return openSearchPop(true);
  S.page = 0; loadList();
}

// ---------------------------------------------------------------------------
// İşlemler
// ---------------------------------------------------------------------------
const MOVE_TEXT = {
  archive: (n) => n > 1 ? `${n} ileti dizisi arşivlendi.` : 'İleti dizisi arşivlendi.',
  trash: (n) => n > 1 ? `${n} ileti dizisi çöp kutusuna taşındı.` : 'İleti dizisi çöp kutusuna taşındı.',
  junk: (n) => n > 1 ? `${n} ileti dizisi spam olarak bildirildi.` : 'İleti dizisi spam olarak bildirildi ve Spam klasörüne taşındı.',
  inbox: (n) => n > 1 ? `${n} ileti dizisi Gelen Kutusu'na taşındı.` : "İleti dizisi Gelen Kutusu'na taşındı.",
};
async function moveMessages(uids, target) {
  if (!uids.length) return;
  const path = S.listPath;
  S.messages = S.messages.filter((m) => !uids.includes(m.uid));
  uids.forEach((u) => S.selected.delete(u));
  S.total = Math.max(0, S.total - uids.length);
  if (S.view === 'message' && S.msg && uids.includes(S.msg.uid)) S.view = 'list';
  renderMain();
  try {
    const r = await api.move(S.acc.id, path, uids, target);
    const txt = MOVE_TEXT[target]?.(uids.length) || (r === 'deleted' ? 'İleti kalıcı olarak silindi.' : `${uids.length} ileti dizisi "${folderInfo(target).name}" klasörüne taşındı.`);
    snack(r === 'deleted' ? 'İleti kalıcı olarak silindi.' : txt);
  } catch (e) { snack(e.message); }
  loadFolders();
  loadList({ keepSelection: true, silent: true });
}
async function deleteForever(uids) {
  if (!uids.length) return;
  if (!(await confirmDialog('Kalıcı olarak silinsin mi?', `${uids.length} ileti kalıcı olarak silinecek. Bu işlem geri alınamaz.`, 'Kalıcı olarak sil'))) return;
  S.messages = S.messages.filter((m) => !uids.includes(m.uid));
  uids.forEach((u) => S.selected.delete(u));
  if (S.view === 'message') S.view = 'list';
  renderMain();
  try { await api.remove(S.acc.id, S.listPath, uids); snack(uids.length > 1 ? `${uids.length} ileti kalıcı olarak silindi.` : 'İleti kalıcı olarak silindi.'); } catch (e) { snack(e.message); }
  loadFolders();
}
async function setSeen(ms, seen) {
  if (!ms.length) return;
  ms.forEach((m) => { m.seen = seen; });
  renderMain();
  try { await api.flag(S.acc.id, S.listPath, ms.map((m) => m.uid), '\\Seen', seen); } catch (e) { snack(e.message); }
  if (S.view === 'list') snack(seen ? (ms.length > 1 ? `${ms.length} ileti dizisi okundu olarak işaretlendi.` : 'İleti dizisi okundu olarak işaretlendi.') : (ms.length > 1 ? `${ms.length} ileti dizisi okunmadı olarak işaretlendi.` : 'İleti dizisi okunmadı olarak işaretlendi.'));
  loadFolders();
}
async function toggleStar(ms, force) {
  if (!ms.length) return;
  const on = force ?? !ms[0].flagged;
  ms.forEach((m) => { m.flagged = on; });
  if (S.msg && ms.some((m) => m.uid === S.msg.uid)) S.msg.flagged = on;
  renderMain();
  try { await api.flag(S.acc.id, S.listPath, ms.map((m) => m.uid), '\\Flagged', on); } catch (e) { snack(e.message); }
}
async function markAllRead() {
  try { await api.markAllRead(S.acc.id, S.listPath); S.messages.forEach((m) => { m.seen = true; }); renderMain(); snack('Tüm iletiler okundu olarak işaretlendi.'); loadFolders(); } catch (e) { snack(e.message); }
}

// ---------------------------------------------------------------------------
// Okuma görünümü
// ---------------------------------------------------------------------------
async function openMessage(m) {
  if (currentUse() === '\\Drafts' || m.draft) return openDraft(m);
  S.view = 'message'; S.msgMeta = m; S.msg = null; S.focusIdx = visibleMessages().indexOf(m);
  renderReader();
  try {
    const full = await api.get(S.acc.id, S.listPath, m.uid);
    if (S.msgMeta !== m) return;
    S.msg = full;
    remember(full.from); full.to.forEach(remember); full.cc.forEach(remember);
    if (!m.seen) { m.seen = true; loadFolders(); }
    renderReader();
  } catch (e) {
    snack(e.message);
    S.view = 'list'; renderMain();
  }
}

function backToList() { S.view = 'list'; S.msg = null; S.msgMeta = null; renderMain(); }

function renderReader() {
  const main = $('#main');
  const meta = S.msgMeta; const m = S.msg;
  const vis = visibleMessages();
  const idx = vis.indexOf(meta);
  const absIdx = S.page * settings.pageSize + (idx >= 0 ? S.messages.indexOf(meta) : 0) + 1;
  const use = currentUse();
  const fi = folderInfo(S.folder);
  const chip = S.query ? '' : `<span class="folder-chip">${esc(fi.name)}${S.folder === 'INBOX' ? ` <span class="ms x" data-act="archive" title="Bu etiketi kaldır">close</span>` : ''}</span>`;

  main.innerHTML = `
    ${!m ? '<div class="loading-bar"></div>' : ''}
    <div class="toolbar">
      <button class="icon-btn" data-act="back" title="${esc(fi.name)} klasörüne dön">${ic('arrow_back')}</button>
      ${use !== '\\Trash' && use !== '\\Junk' ? `<button class="icon-btn" data-act="archive" title="Arşivle">${ic('archive')}</button>` : ''}
      ${use === '\\Junk' ? `<button class="link-btn" data-act="notspam">Spam değil</button>` : `<button class="icon-btn" data-act="spam" title="Spam bildir">${ic('report')}</button>`}
      ${use === '\\Trash' ? `<button class="link-btn" data-act="forever">Kalıcı olarak sil</button>` : `<button class="icon-btn" data-act="trash" title="Sil">${ic('delete')}</button>`}
      <span class="sep"></span>
      <button class="icon-btn" data-act="unread" title="Okunmadı olarak işaretle">${ic('mark_email_unread')}</button>
      <button class="icon-btn" data-act="moveto" title="Taşı">${ic('drive_file_move')}</button>
      <button class="icon-btn" data-act="more" title="Diğer">${ic('more_vert')}</button>
      <span class="spacer"></span>
      ${S.total ? `<span class="pager-text">${nf(S.total)} ileti dizisinden ${nf(absIdx)}.</span>` : ''}
      <button class="icon-btn" data-act="newer" title="Daha yeni" ${idx <= 0 ? 'disabled' : ''}>${ic('chevron_left')}</button>
      <button class="icon-btn" data-act="older" title="Daha eski" ${idx < 0 || idx >= vis.length - 1 ? 'disabled' : ''}>${ic('chevron_right')}</button>
    </div>
    <div class="reader" id="reader">
      <div class="reader-subject"><h1>${esc((m || meta).subject || '(konu yok)')}</h1>${chip}
        <span class="end"><button class="icon-btn" data-act="print" title="Tümünü yazdır">${ic('print')}</button><button class="icon-btn" data-act="original" title="Orijinali göster">${ic('open_in_new')}</button></span></div>
      ${m ? messageHtml(m) : `<div class="empty"><div class="spinner"></div></div>`}
    </div>`;

  $$('[data-act]', main).forEach((b) => b.onclick = (e) => { e.stopPropagation(); readerAction(b.dataset.act, e.currentTarget); });
  if (m) bindMessage(m);
}

function messageHtml(m) {
  const toMe = m.to.some((t) => isMe(t.address));
  const toText = toMe && m.to.length === 1 ? 'ben' : m.to.map((t) => isMe(t.address) ? 'ben' : (t.name || t.address)).join(', ');
  return `
    <div class="msg-head">
      ${avatar(m.from.name, m.from.address, 40)}
      <div class="who">
        <div class="line1"><span class="name">${esc(m.from.name || m.from.address)}</span><span class="email">&lt;${esc(m.from.address)}&gt;</span>
          ${m.listId ? '<span class="unsub" data-act="unsub">E-posta listesinden çık</span>' : ''}</div>
        <div class="to" id="toToggle">Alıcı: ${esc(toText || '(bilinmeyen alıcılar)')}${m.cc.length ? ', ' + esc(m.cc.map((c) => c.name || c.address).join(', ')) : ''} ${ic('arrow_drop_down')}</div>
      </div>
      <div class="meta">
        <span class="when" title="${esc(longDate(m.date))}">${esc(fullDate(m.date))}</span>
        ${m.attachments.length ? ic('attach_file') : ''}
        <button class="icon-btn" data-act="star" title="${m.flagged ? 'Yıldızlı' : 'Yıldızsız'}">${ic('star', m.flagged ? 'fill' : '')}</button>
        <button class="icon-btn" data-act="reply" title="Yanıtla">${ic('reply')}</button>
        <button class="icon-btn" data-act="msgmore" title="Diğer">${ic('more_vert')}</button>
      </div>
    </div>
    <div class="msg-body"><iframe id="bodyFrame" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe></div>
    ${m.attachments.length ? `<div class="attachments"><div class="lbl">${m.attachments.length} ek</div><div class="grid">${m.attachments.map((a) => `
      <div class="att" data-att="${a.index}" title="${esc(a.filename)} indirin">
        <div class="thumb">${ic(attIcon(a.contentType))}</div>
        <div class="info">${ic(attIcon(a.contentType))}<span class="n">${esc(a.filename)}</span><span>${fmtSize(a.size)}</span></div>
      </div>`).join('')}</div></div>` : ''}
    <div class="reply-actions">
      <button class="pill" data-act="reply">${ic('reply')}Yanıtla</button>
      ${m.to.length + m.cc.length > 1 ? `<button class="pill" data-act="replyall">${ic('reply_all')}Tümünü yanıtla</button>` : ''}
      <button class="pill" data-act="forward">${ic('forward')}Yönlendir</button>
    </div>`;
}

function attIcon(t = '') {
  if (t.startsWith('image/')) return 'image';
  if (t.includes('pdf')) return 'picture_as_pdf';
  if (t.startsWith('video/')) return 'movie';
  if (t.startsWith('audio/')) return 'audio_file';
  if (/zip|compressed|tar|rar|7z/.test(t)) return 'folder_zip';
  if (/sheet|excel|csv/.test(t)) return 'table_chart';
  if (/word|document|text/.test(t)) return 'description';
  return 'draft';
}

function bindMessage(m) {
  const frame = $('#bodyFrame');
  const isDark = document.documentElement.classList.contains('dark');
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">
    <style>html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;font-size:small;color:#222;background:#fff;word-wrap:break-word;overflow-wrap:anywhere;padding:4px}
    img{max-width:100%;height:auto}pre{white-space:pre-wrap}blockquote{margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex}table{max-width:100%}a{color:#1a0dab}</style>
    </head><body>${m.html || `<pre>${esc(m.text)}</pre>`}</body></html>`;
  void isDark;
  const fit = () => {
    try {
      const d = frame.contentDocument; if (!d) return;
      frame.style.height = Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight || 0) + 'px';
    } catch { /* yok say */ }
  };
  frame.onload = () => {
    fit();
    try {
      const d = frame.contentDocument;
      $$('img', d).forEach((img) => img.addEventListener('load', fit));
      d.addEventListener('click', (e) => {
        const a = e.target.closest('a[href]'); if (!a) return;
        const href = a.getAttribute('href') || '';
        if (/^mailto:/i.test(href)) { e.preventDefault(); openMailto(href); return; }
        if (/^https?:/i.test(href) && api.openExternal) { e.preventDefault(); api.openExternal(href); }
      });
      new ResizeObserver(fit).observe(d.body);
    } catch { /* yok say */ }
  };
  $('#toToggle').onclick = (e) => {
    e.stopPropagation();
    const ex = $('.details-pop'); if (ex) { ex.remove(); return; }
    const p = document.createElement('div');
    p.className = 'details-pop';
    const fmt = (l) => l.map((a) => a.name ? `${esc(a.name)} &lt;${esc(a.address)}&gt;` : esc(a.address)).join(', ');
    p.innerHTML = `<span class="k">gönderen:</span><span class="v"><b>${esc(m.from.name)}</b> &lt;${esc(m.from.address)}&gt;</span>
      ${m.replyTo.length ? `<span class="k">yanıt adresi:</span><span class="v">${fmt(m.replyTo)}</span>` : ''}
      <span class="k">alıcı:</span><span class="v">${fmt(m.to) || '—'}</span>
      ${m.cc.length ? `<span class="k">bilgi:</span><span class="v">${fmt(m.cc)}</span>` : ''}
      ${m.bcc.length ? `<span class="k">gizli:</span><span class="v">${fmt(m.bcc)}</span>` : ''}
      <span class="k">tarih:</span><span class="v">${esc(longDate(m.date))}</span>
      <span class="k">konu:</span><span class="v">${esc(m.subject)}</span>
      ${m.listId ? `<span class="k">posta listesi:</span><span class="v">${esc(m.listId)}</span>` : ''}
      ${m.mailedBy ? `<span class="k">gönderen alan:</span><span class="v">${esc(m.mailedBy)}</span>` : ''}
      <span class="k">güvenlik:</span><span class="v">${ic('lock')} ${S.acc.imap.secure ? 'Standart şifreleme (TLS)' : 'STARTTLS'}</span>`;
    e.currentTarget.appendChild(p);
    setTimeout(() => document.addEventListener('mousedown', function h(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', h); } }), 0);
  };
  $$('[data-att]').forEach((el) => el.onclick = async () => {
    try { await api.saveAttachment(S.acc.id, S.listPath, m.uid, +el.dataset.att); } catch (e) { snack(e.message); }
  });
}

async function readerAction(act, anchor) {
  const meta = S.msgMeta; const m = S.msg;
  const vis = visibleMessages(); const idx = vis.indexOf(meta);
  switch (act) {
    case 'back': return backToList();
    case 'archive': return moveMessages([meta.uid], 'archive');
    case 'trash': return moveMessages([meta.uid], 'trash');
    case 'spam': return moveMessages([meta.uid], 'junk');
    case 'notspam': return moveMessages([meta.uid], 'inbox');
    case 'forever': return deleteForever([meta.uid]);
    case 'unread': await setSeen([meta], false); return backToList();
    case 'moveto': return moveMenu(anchor, [meta.uid]);
    case 'star': return toggleStar([meta]);
    case 'newer': if (idx > 0) openMessage(vis[idx - 1]); return;
    case 'older': if (idx < vis.length - 1) openMessage(vis[idx + 1]); return;
    case 'print': return api.print ? api.print() : window.print();
    case 'original': return api.original(S.acc.id, S.listPath, meta.uid).catch((e) => snack(e.message));
    case 'reply': return m && replyTo(m, 'reply');
    case 'replyall': return m && replyTo(m, 'all');
    case 'forward': return m && replyTo(m, 'forward');
    case 'unsub': return snack('Abonelikten çıkmak için iletinin altındaki "abonelikten çık" bağlantısını kullanın.');
    case 'more':
    case 'msgmore':
      return menu(anchor, [
        { icon: 'reply', label: 'Yanıtla', run: () => replyTo(m, 'reply') },
        { icon: 'reply_all', label: 'Tümünü yanıtla', run: () => replyTo(m, 'all') },
        { icon: 'forward', label: 'Yönlendir', run: () => replyTo(m, 'forward') },
        '-',
        { icon: 'mark_email_unread', label: 'Okunmadı olarak işaretle', run: () => readerAction('unread') },
        { icon: meta.flagged ? 'star_outline' : 'star', label: meta.flagged ? 'Yıldızı kaldır' : 'Yıldız ekle', run: () => toggleStar([meta]) },
        { icon: 'print', label: 'Yazdır', run: () => readerAction('print') },
        { icon: 'code', label: 'Orijinali göster', run: () => readerAction('original') },
        '-',
        { icon: 'delete', label: 'Bu iletiyi sil', run: () => readerAction('trash') },
        { icon: 'report', label: 'Spam bildir', run: () => readerAction('spam') },
      ], { align: 'right' });
  }
}

// ---------------------------------------------------------------------------
// Oluştur
// ---------------------------------------------------------------------------
const composes = [];
let composeSeq = 0;

function parseAddrList(str) {
  return String(str || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}
function chipText(s) {
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim(), address: m[2].trim() } : { name: '', address: s.trim() };
}
const validEmail = (a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a);

function openMailto(href) {
  try {
    const u = new URL(href);
    const p = u.searchParams;
    openCompose({ to: decodeURIComponent(u.pathname).split(',').filter(Boolean), cc: parseAddrList(p.get('cc')), bcc: parseAddrList(p.get('bcc')), subject: p.get('subject') || '', html: esc(p.get('body') || '').replace(/\n/g, '<br>') });
  } catch { openCompose(); }
}

function quoteHeader(m) {
  const dt = new Date(m.date);
  const date = `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()} ${dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  return `${date} tarihinde ${esc(m.from.name || '')} &lt;${esc(m.from.address)}&gt; şunu yazdı:`;
}
function replyTo(m, mode) {
  const subjBase = (m.subject || '').replace(/^((re|ynt|fw|fwd|ilt|yön)\s*:\s*)+/i, '');
  const quoted = m.html || esc(m.text).replace(/\n/g, '<br>');
  const sig = settings.signature ? `<br><div class="sig">-- <br>${esc(settings.signature).replace(/\n/g, '<br>')}</div>` : '';
  if (mode === 'forward') {
    openCompose({
      subject: 'Fwd: ' + subjBase,
      html: `<br>${sig}<br><div class="quote">---------- Yönlendirilen ileti ---------<br>Kimden: <b>${esc(m.from.name)}</b> &lt;${esc(m.from.address)}&gt;<br>Tarih: ${esc(longDate(m.date))}<br>Konu: ${esc(m.subject)}<br>Kime: ${esc(m.to.map((t) => t.address).join(', '))}<br><br>${quoted}</div>`,
      forwardOf: m.attachments.length ? { path: m.path, uid: m.uid } : null,
      forwardFiles: m.attachments,
      focus: 'to',
    });
    return;
  }
  const rt = m.replyTo.length ? m.replyTo : [m.from];
  let to = rt.map((a) => a.name ? `${a.name} <${a.address}>` : a.address);
  let cc = [];
  if (isMe(m.from.address)) to = m.to.map((a) => a.address);
  if (mode === 'all') {
    const all = [...m.to, ...m.cc].filter((a) => !isMe(a.address) && !rt.some((r) => r.address === a.address));
    cc = all.map((a) => a.name ? `${a.name} <${a.address}>` : a.address);
  }
  openCompose({
    to, cc,
    subject: 'Re: ' + subjBase,
    html: `<br>${sig}<br><div class="quote">${quoteHeader(m)}<br><blockquote>${quoted}</blockquote></div>`,
    inReplyTo: m.messageId,
    references: [...(m.references || []), m.messageId].filter(Boolean),
    replyRef: { path: m.path, uid: m.uid },
    focus: 'body',
  });
}

async function openDraft(meta) {
  try {
    const d = await api.get(S.acc.id, S.listPath, meta.uid);
    openCompose({
      to: d.to.map((a) => a.address), cc: d.cc.map((a) => a.address), bcc: d.bcc.map((a) => a.address),
      subject: d.subject, html: d.html, draftUid: d.uid, draftPath: S.listPath,
    });
  } catch (e) { snack(e.message); }
}

function openCompose(init = {}) {
  if (!S.acc) return;
  if (composes.length >= 3) { snack('Aynı anda en fazla 3 ileti oluşturabilirsiniz.'); return; }
  const c = {
    id: ++composeSeq, from: S.acc.id, files: [], sent: false,
    inReplyTo: init.inReplyTo, references: init.references, replyRef: init.replyRef,
    forwardOf: init.forwardOf, draftUid: init.draftUid, draftPath: init.draftPath,
    rcpt: { to: [...(init.to || [])], cc: [...(init.cc || [])], bcc: [...(init.bcc || [])] },
  };
  composes.push(c);
  const el = document.createElement('div');
  el.className = 'compose';
  c.el = el;
  const showCc = c.rcpt.cc.length || c.rcpt.bcc.length;
  const sig = settings.signature && !init.html ? `<br><br><div class="sig">-- <br>${esc(settings.signature).replace(/\n/g, '<br>')}</div>` : '';
  el.innerHTML = `
    <div class="ch"><span class="t">${esc(init.subject || 'Yeni İleti')}</span>
      <button class="icon-btn" data-c="min" title="Simge durumuna küçült">${ic('minimize')}</button>
      <button class="icon-btn" data-c="max" title="Tam ekran">${ic('open_in_full')}</button>
      <button class="icon-btn" data-c="close" title="Kaydet ve kapat">${ic('close')}</button></div>
    <div class="cbody" style="display:flex;flex-direction:column;flex:1;min-height:0">
      <div class="field"><span class="lbl">Kimden</span><select data-f="from">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === S.acc.id ? 'selected' : ''}>${esc(a.name)} &lt;${esc(a.email)}&gt;</option>`).join('')}</select></div>
      <div class="field" data-r="to"><span class="lbl">Kime</span><div class="rcpt"><input type="text" spellcheck="false"></div>
        <span class="ccbcc ${showCc ? 'hidden' : ''}"><span data-c="cc">Cc</span> <span data-c="bcc">Bcc</span></span></div>
      <div class="field ${c.rcpt.cc.length ? '' : 'hidden'}" data-r="cc"><span class="lbl">Cc</span><div class="rcpt"><input type="text" spellcheck="false"></div></div>
      <div class="field ${c.rcpt.bcc.length ? '' : 'hidden'}" data-r="bcc"><span class="lbl">Bcc</span><div class="rcpt"><input type="text" spellcheck="false"></div></div>
      <div class="field"><input data-f="subject" type="text" placeholder="Konu" value="${esc(init.subject || '')}"></div>
      <div class="body" contenteditable="true" data-ph="" spellcheck="true">${init.html || sig}</div>
      <div class="files"></div>
      <div class="fmtbar hidden">
        <button class="icon-btn" data-x="undo" title="Geri al">${ic('undo')}</button>
        <button class="icon-btn" data-x="redo" title="Yinele">${ic('redo')}</button>
        <select data-x="fontName" title="Yazı tipi"><option value="Arial">Sans Serif</option><option value="Times New Roman">Serif</option><option value="Courier New">Sabit genişlik</option><option value="Verdana">Geniş</option></select>
        <select data-x="fontSize" title="Boyut"><option value="2">Küçük</option><option value="3" selected>Normal</option><option value="5">Büyük</option><option value="6">Çok büyük</option></select>
        <button class="icon-btn" data-x="bold" title="Kalın">${ic('format_bold')}</button>
        <button class="icon-btn" data-x="italic" title="İtalik">${ic('format_italic')}</button>
        <button class="icon-btn" data-x="underline" title="Altı çizili">${ic('format_underlined')}</button>
        <button class="icon-btn" data-x="justifyLeft" title="Hizala">${ic('format_align_left')}</button>
        <button class="icon-btn" data-x="insertOrderedList" title="Numaralı liste">${ic('format_list_numbered')}</button>
        <button class="icon-btn" data-x="insertUnorderedList" title="Madde işaretli liste">${ic('format_list_bulleted')}</button>
        <button class="icon-btn" data-x="indent" title="Girintiyi artır">${ic('format_indent_increase')}</button>
        <button class="icon-btn" data-x="outdent" title="Girintiyi azalt">${ic('format_indent_decrease')}</button>
        <button class="icon-btn" data-x="strikeThrough" title="Üstü çizili">${ic('strikethrough_s')}</button>
        <button class="icon-btn" data-x="removeFormat" title="Biçimlendirmeyi kaldır">${ic('format_clear')}</button>
      </div>
      <div class="cf">
        <span class="send-btn"><button class="main-b" data-c="send" title="Gönder (Ctrl+Enter)">Gönder</button><button class="drop-b" data-c="sendmenu" title="Diğer gönderme seçenekleri">${ic('arrow_drop_down')}</button></span>
        <button class="icon-btn" data-c="fmt" title="Biçimlendirme seçenekleri">${ic('text_format')}</button>
        <button class="icon-btn" data-c="attach" title="Dosya ekle">${ic('attach_file')}</button>
        <button class="icon-btn" data-c="link" title="Bağlantı ekle">${ic('link')}</button>
        <button class="icon-btn" data-c="emoji" title="Emoji ekle">${ic('mood')}</button>
        <button class="icon-btn" data-c="sig" title="İmza ekle">${ic('signature')}</button>
        <span class="grow"></span>
        <button class="icon-btn" data-c="discard" title="Taslağı sil">${ic('delete')}</button>
      </div>
    </div>`;
  $('#composeDock').appendChild(el);

  // Alıcı alanları
  for (const kind of ['to', 'cc', 'bcc']) setupRcpt(c, kind);
  if (init.forwardFiles?.length) {
    c.forwardFiles = init.forwardFiles;
    renderFiles(c);
  }

  const q = (s) => el.querySelector(s);
  const subj = q('[data-f="subject"]');
  subj.oninput = () => { q('.ch .t').textContent = subj.value || 'Yeni İleti'; };
  q('[data-f="from"]').onchange = (e) => { c.from = e.target.value; };
  const body = q('.body');
  el.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendCompose(c); }
    if (e.key === 'Escape') { e.stopPropagation(); closeCompose(c, true); }
    e.stopPropagation();
  });
  q('.ch').onclick = (e) => { if (!e.target.closest('button') && el.classList.contains('min')) el.classList.remove('min'); };
  el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const a = b.dataset.c;
    if (a === 'min') { el.classList.toggle('min'); if (el.classList.contains('max')) toggleMax(c); }
    if (a === 'max') toggleMax(c);
    if (a === 'close') closeCompose(c, true);
    if (a === 'discard') closeCompose(c, false);
    if (a === 'cc' || a === 'bcc') { q(`[data-r="${a}"]`).classList.remove('hidden'); b.remove(); q(`[data-r="${a}"] input`).focus(); if (!q('.ccbcc [data-c]')) q('.ccbcc').classList.add('hidden'); }
    if (a === 'send') sendCompose(c);
    if (a === 'sendmenu') menu(b, [{ icon: 'save', label: 'Taslak olarak kaydet', run: () => closeCompose(c, true) }]);
    if (a === 'fmt') q('.fmtbar').classList.toggle('hidden');
    if (a === 'attach') pickFiles(c);
    if (a === 'link') {
      const sel = window.getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0) : null;
      linkDialog((url, text) => {
        body.focus();
        if (range) { sel.removeAllRanges(); sel.addRange(range); }
        if (range && !range.collapsed) document.execCommand('createLink', false, url);
        else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(text || url)}</a>`);
      });
    }
    if (a === 'emoji') {
      const emojis = ['😀', '😂', '😊', '😍', '👍', '🙏', '🎉', '❤️', '😢', '😮', '🤔', '👏', '🔥', '✅', '📎', '📅'];
      const m = menu(b, []);
      m.innerHTML = `<div style="display:grid;grid-template-columns:repeat(8,32px);gap:2px;padding:4px 8px">${emojis.map((x) => `<button class="icon-btn xs" style="font-size:18px">${x}</button>`).join('')}</div>`;
      m.querySelectorAll('button').forEach((eb) => eb.onclick = () => { body.focus(); document.execCommand('insertText', false, eb.textContent); closeMenus(); });
    }
    if (a === 'sig') {
      if (!settings.signature) { snack('Hızlı ayarlar bölümünden bir imza tanımlayabilirsiniz.'); return; }
      body.focus(); document.execCommand('insertHTML', false, `<br><div class="sig">-- <br>${esc(settings.signature).replace(/\n/g, '<br>')}</div>`);
    }
  }));
  el.querySelectorAll('[data-x]').forEach((b) => {
    const cmd = b.dataset.x;
    if (b.tagName === 'SELECT') b.onchange = () => { body.focus(); document.execCommand(cmd, false, b.value); };
    else b.onmousedown = (e) => { e.preventDefault(); document.execCommand(cmd, false, null); };
  });
  body.addEventListener('dragover', (e) => e.preventDefault());

  if (init.focus === 'body') { body.focus(); const r = document.createRange(); r.setStart(body, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  else if (c.rcpt.to.length && init.focus !== 'to') subj.focus();
  else q('[data-r="to"] input').focus();
  return c;
}

function toggleMax(c) {
  c.el.classList.toggle('max');
  c.el.classList.remove('min');
  if (c.el.classList.contains('max')) {
    const bd = document.createElement('div'); bd.className = 'compose-backdrop'; bd.onclick = () => toggleMax(c);
    c.backdrop = bd; $('#composeDock').appendChild(bd);
  } else { c.backdrop?.remove(); c.backdrop = null; }
}

function linkDialog(done) {
  dialog('Bağlantı ekle', `<div class="tf"><input id="lnkText" type="text" placeholder=" "><label>Görüntülenecek metin</label></div>
    <div class="tf"><input id="lnkUrl" type="text" placeholder=" " value="https://"><label>Web adresi</label></div>`, [
    { label: 'İptal' },
    { label: 'Tamam', kind: 'filled', run: (sc) => { const u = $('#lnkUrl', sc).value.trim(); if (u && u !== 'https://') done(u, $('#lnkText', sc).value.trim()); } },
  ]);
  setTimeout(() => $('#lnkText')?.focus(), 0);
}

function setupRcpt(c, kind) {
  const wrap = c.el.querySelector(`[data-r="${kind}"] .rcpt`);
  const input = wrap.querySelector('input');
  let sug = null; let sugIdx = 0; let sugList = [];
  const render = () => {
    wrap.querySelectorAll('.rchip').forEach((x) => x.remove());
    c.rcpt[kind].forEach((s, i) => {
      const a = chipText(s);
      const ch = document.createElement('span');
      ch.className = 'rchip' + (validEmail(a.address) ? '' : ' bad');
      ch.title = a.address;
      ch.innerHTML = `${avatar(a.name, a.address, 20)}<span class="t">${esc(a.name || a.address)}</span><span class="ms x">close</span>`;
      ch.querySelector('.x').onclick = (e) => { e.stopPropagation(); c.rcpt[kind].splice(i, 1); render(); input.focus(); };
      wrap.insertBefore(ch, input);
    });
  };
  const commit = (text) => {
    parseAddrList(text ?? input.value).forEach((s) => c.rcpt[kind].push(s));
    input.value = ''; closeSug(); render();
  };
  const closeSug = () => { sug?.remove(); sug = null; };
  const showSug = () => {
    const v = input.value.trim().toLowerCase();
    closeSug();
    if (!v) return;
    sugList = [...contacts.values()].filter((x) => x.address.toLowerCase().includes(v) || (x.name || '').toLowerCase().includes(v))
      .sort((a, b) => b.n - a.n).slice(0, 6);
    if (!sugList.length) return;
    sugIdx = 0;
    sug = document.createElement('div');
    sug.className = 'suggest';
    sug.innerHTML = sugList.map((x, i) => `<div class="si ${i === 0 ? 'on' : ''}" data-i="${i}">${avatar(x.name, x.address, 32)}<div><div class="n">${esc(x.name || x.address)}</div><div class="e">${esc(x.address)}</div></div></div>`).join('');
    sug.onmousedown = (e) => { const si = e.target.closest('.si'); if (si) { e.preventDefault(); pick(+si.dataset.i); } };
    wrap.parentElement.appendChild(sug);
  };
  const pick = (i) => { const x = sugList[i]; if (!x) return; commit(x.name ? `${x.name} <${x.address}>` : x.address); };
  input.addEventListener('input', () => { if (/[,;]/.test(input.value)) commit(); else showSug(); });
  input.addEventListener('keydown', (e) => {
    if (sug && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + sugList.length) % sugList.length;
      sug.querySelectorAll('.si').forEach((x, i) => x.classList.toggle('on', i === sugIdx));
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (sug) { e.preventDefault(); pick(sugIdx); return; }
      if (input.value.trim()) { if (e.key === 'Enter') e.preventDefault(); commit(); }
    }
    if (e.key === 'Backspace' && !input.value && c.rcpt[kind].length) { c.rcpt[kind].pop(); render(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (input.value.trim()) commit(); closeSug(); }, 120));
  input.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text'); if (/[,;\n]/.test(t)) { e.preventDefault(); commit(t.replace(/\n/g, ',')); } });
  wrap.onclick = () => input.focus();
  c[`render_${kind}`] = render;
  render();
}

async function pickFiles(c) {
  try {
    const files = await api.pickFiles();
    const total = [...c.files, ...files].reduce((s, f) => s + f.size, 0);
    if (total > 25 * 1024 * 1024) snack('Uyarı: Ekler 25 MB sınırını aşıyor, bazı sunucular iletiyi reddedebilir.');
    c.files.push(...files);
    renderFiles(c);
  } catch (e) { snack(e.message); }
}
function renderFiles(c) {
  const box = c.el.querySelector('.files');
  const all = [...(c.forwardFiles || []).map((f) => ({ filename: f.filename, size: f.size, fwd: true })), ...c.files];
  box.innerHTML = all.map((f, i) => `<div class="file">${ic('attach_file')}<span class="n">${esc(f.filename)}</span><span class="s">(${fmtSize(f.size)})</span>
    ${f.fwd ? '' : `<button class="icon-btn xs" data-rm="${i - (c.forwardFiles?.length || 0)}" title="Kaldır">${ic('close')}</button>`}</div>`).join('');
  box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { c.files.splice(+b.dataset.rm, 1); renderFiles(c); });
}

function composeData(c) {
  const el = c.el;
  for (const k of ['to', 'cc', 'bcc']) { const inp = el.querySelector(`[data-r="${k}"] input`); if (inp.value.trim()) { parseAddrList(inp.value).forEach((s) => c.rcpt[k].push(s)); inp.value = ''; c[`render_${k}`](); } }
  const body = el.querySelector('.body');
  return {
    to: c.rcpt.to, cc: c.rcpt.cc, bcc: c.rcpt.bcc,
    subject: el.querySelector('[data-f="subject"]').value,
    html: `<div dir="ltr">${body.innerHTML}</div>`,
    text: body.innerText,
    files: c.files,
    inReplyTo: c.inReplyTo, references: c.references, replyTo: c.replyRef,
    forwardOf: c.forwardOf, draftUid: c.draftUid, draftPath: c.draftPath,
  };
}
function composeEmpty(c) {
  const d = composeData(c);
  const bodyText = d.text.replace(/\s|--/g, '').replace(settings.signature.replace(/\s/g, ''), '');
  return !d.to.length && !d.cc.length && !d.bcc.length && !d.subject.trim() && !bodyText && !d.files.length;
}

async function sendCompose(c) {
  const d = composeData(c);
  const all = [...d.to, ...d.cc, ...d.bcc].map((s) => chipText(s).address);
  if (!all.length) { dialog('Hata', '<p>Lütfen en az bir alıcı belirtin.</p>', [{ label: 'Tamam', kind: 'filled' }]); return; }
  const bad = all.filter((a) => !validEmail(a));
  if (bad.length) { dialog('Hata', `<p>"${esc(bad[0])}" adresi tanınmadı. Lütfen tüm adreslerin doğru biçimde yazıldığından emin olun.</p>`, [{ label: 'Tamam', kind: 'filled' }]); return; }
  if (!d.subject.trim() && !(await confirmDialog('Konu eklenmedi', 'Bu iletiyi konu satırı olmadan göndermek istiyor musunuz?', 'Gönder'))) return;
  const own = c.el.querySelector('.body').cloneNode(true);
  own.querySelectorAll('.quote, blockquote, .sig').forEach((x) => x.remove());
  if (/(^|[^\p{L}])(ekte|ekli|ekteki|eklenmiştir|attached|attachment)([^\p{L}]|$)/iu.test(own.innerText || own.textContent) && !d.files.length && !c.forwardFiles?.length) {
    if (!(await confirmDialog('Eki mi unuttunuz?', 'İletinizde bir ekten bahsediliyor ancak hiçbir dosya eklenmemiş. Yine de gönderilsin mi?', 'Yine de gönder'))) return;
  }
  removeCompose(c);
  snack('Gönderiliyor...');
  all.forEach((a) => remember({ address: a }));
  try {
    await api.send(c.from, d);
    snack('İleti gönderildi.');
    if (currentUse() === '\\Sent' || currentUse() === '\\Drafts') loadList({ silent: true });
  } catch (e) {
    snack('İleti gönderilemedi: ' + e.message, { label: 'Tekrar dene', run: () => { const nc = openCompose({ ...d, html: d.html }); nc && (nc.files = d.files, renderFiles(nc)); } });
  }
}

async function closeCompose(c, save) {
  const empty = composeEmpty(c);
  const d = composeData(c);
  removeCompose(c);
  if (save && !empty) {
    try { await api.saveDraft(c.from, d); snack('Taslak kaydedildi.'); if (currentUse() === '\\Drafts') loadList({ silent: true }); loadFolders(); } catch (e) { snack('Taslak kaydedilemedi: ' + e.message); }
  } else if (!save && c.draftUid) {
    try { await api.remove(c.from, c.draftPath, [c.draftUid]); snack('Taslak silindi.'); loadList({ silent: true }); } catch { /* yok say */ }
  } else if (!save && !empty) snack('Taslak silindi.');
}
function removeCompose(c) {
  c.backdrop?.remove();
  c.el.remove();
  composes.splice(composes.indexOf(c), 1);
}

// ---------------------------------------------------------------------------
// Arama
// ---------------------------------------------------------------------------
function recentSearches() { return lsGet('recentSearches', []); }
function addRecent(q) { if (!q) return; const r = recentSearches().filter((x) => x !== q); r.unshift(q); lsSet('recentSearches', r.slice(0, 8)); }

function runSearch(query) {
  S.query = query; S.page = 0; S.view = 'list'; S.msg = null; S.focusIdx = -1;
  if (query?.text) addRecent(query.text);
  $('#searchInput').value = query?.text || '';
  $('#searchClear').classList.toggle('hidden', !query);
  closeSearchPop();
  $('#searchInput').blur();
  renderSidebar(); updateTitle();
  loadList();
}

function closeSearchPop() { $('#searchPop').classList.add('hidden'); $('#searchForm').classList.remove('open'); }
function openSearchPop(adv = false) {
  const pop = $('#searchPop');
  const q = S.query || {};
  if (adv) {
    pop.innerHTML = `<div class="adv">
      <label>İçerdiği kelimeler</label><input id="advText" value="${esc(q.text || '')}">
      <label>Tarih aralığı</label><select id="advSince"><option value="">Herhangi bir zaman</option>${[1, 7, 30, 180, 365].map((d) => `<option value="${d}" ${q.sinceDays === d ? 'selected' : ''}>${sinceLabel(d)}</option>`).join('')}</select>
      <label></label><label class="check" style="margin:0"><input type="checkbox" id="advAtt" ${q.hasAttachment ? 'checked' : ''}>Eki olan</label>
      <label></label><label class="check" style="margin:0"><input type="checkbox" id="advUnread" ${q.unread ? 'checked' : ''}>Yalnızca okunmamış</label>
      <label></label><label class="check" style="margin:0"><input type="checkbox" id="advMe" ${q.fromMe ? 'checked' : ''}>Benden gönderilen</label>
      </div><div class="adv-actions"><button class="btn text" id="advCancel">İptal</button><button class="btn filled" id="advGo">Ara</button></div>`;
    $('#advGo').onclick = () => runSearch({
      text: $('#advText').value.trim(), sinceDays: +$('#advSince').value || null,
      hasAttachment: $('#advAtt').checked, unread: $('#advUnread').checked, fromMe: $('#advMe').checked,
    });
    $('#advCancel').onclick = closeSearchPop;
  } else {
    const rec = recentSearches();
    pop.innerHTML = `<div class="chips">
      <button class="fchip" data-q="att">Eki olan</button><button class="fchip" data-q="7">Son 7 gün</button><button class="fchip" data-q="me">Benden</button><button class="fchip" data-q="unread">Okunmamış</button></div>
      ${rec.map((r) => `<div class="recent" data-r="${esc(r)}">${ic('schedule')}<span>${esc(r)}</span></div>`).join('') || '<div class="recent" style="color:var(--text-3);cursor:default">Son aramalar burada görünür</div>'}`;
    $$('[data-q]', pop).forEach((b) => b.onmousedown = (e) => {
      e.preventDefault();
      const text = $('#searchInput').value.trim();
      const k = b.dataset.q;
      runSearch({ text, hasAttachment: k === 'att', sinceDays: k === '7' ? 7 : null, fromMe: k === 'me', unread: k === 'unread' });
    });
    $$('[data-r]', pop).forEach((r) => r.onmousedown = (e) => { e.preventDefault(); runSearch({ text: r.dataset.r }); });
  }
  pop.classList.remove('hidden');
  $('#searchForm').classList.add('open', 'focus');
}

function bindSearch() {
  const input = $('#searchInput'); const form = $('#searchForm');
  form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); runSearch(t ? { text: t } : null); if (!t) goFolder(S.folder); };
  input.onfocus = () => { form.classList.add('focus'); openSearchPop(false); };
  input.oninput = () => { $('#searchClear').classList.toggle('hidden', !input.value && !S.query); };
  $('#searchClear').onclick = () => { input.value = ''; goFolder(S.folder === STARRED_VIRTUAL ? S.folder : S.folder); };
  $('#searchOptions').onclick = (e) => { e.stopPropagation(); if ($('#searchPop').classList.contains('hidden')) openSearchPop(true); else closeSearchPop(); };
  document.addEventListener('mousedown', (e) => {
    if (!$('#searchWrap').contains(e.target)) { closeSearchPop(); form.classList.remove('focus'); }
  });
}

// ---------------------------------------------------------------------------
// Hesaplar
// ---------------------------------------------------------------------------
function renderAvatarBtn() {
  const a = S.acc;
  $('#avatarBtn').innerHTML = a ? avatar(a.name, a.email, 32, a.color) : ic('account_circle', 'lg');
  $('#avatarBtn').title = a ? `geeMail Hesabı\n${a.name}\n${a.email}` : 'Hesap';
}

function accountPopup() {
  closeMenus();
  const a = S.acc; if (!a) return;
  const p = document.createElement('div');
  p.className = 'acct-pop';
  const others = S.accounts.filter((x) => x.id !== a.id);
  p.innerHTML = `
    <div class="em">${esc(a.email)}<button class="icon-btn" data-x="close" title="Kapat">${ic('close')}</button></div>
    <div class="hello">${avatar(a.name, a.email, 80, a.color)}<div class="h">Merhaba, ${esc(a.name.split(' ')[0])}!</div>
      <div style="font-size:12px;color:var(--text-3);margin-top:6px">${esc(a.imap.host)} · ${esc(a.smtp.host)}</div></div>
    <div class="group">
      ${others.map((o) => `<div class="ai" data-sw="${o.id}">${avatar(o.name, o.email, 32, o.color)}<div><div class="n">${esc(o.name)}</div><div class="e">${esc(o.email)}</div></div></div>`).join('')}
      <div class="ai" data-x="add">${ic('person_add')}<div class="n">Başka bir hesap ekle</div></div>
      <div class="ai" data-x="remove">${ic('logout')}<div class="n">Bu hesabı kaldır</div></div>
    </div>
    <div class="foot">geeMail · Hesap bilgileri bu bilgisayarda şifreli olarak saklanır</div>`;
  document.body.appendChild(p);
  p.addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-sw]'); const x = e.target.closest('[data-x]');
    if (sw) { p.remove(); switchAccount(sw.dataset.sw); }
    if (!x) return;
    p.remove();
    if (x.dataset.x === 'add') showOnboard();
    if (x.dataset.x === 'remove') removeAccount(a);
  });
  setTimeout(() => document.addEventListener('mousedown', function h(e) { if (!p.contains(e.target) && !$('#avatarBtn').contains(e.target)) { p.remove(); document.removeEventListener('mousedown', h); } }), 0);
}

async function removeAccount(a) {
  if (!(await confirmDialog('Hesap kaldırılsın mı?', `${a.email} hesabı geeMail'den kaldırılacak. Sunucudaki iletileriniz silinmez.`, 'Kaldır'))) return;
  await api.removeAccount(a.id);
  await loadAccounts();
}

async function switchAccount(id) {
  const a = S.accounts.find((x) => x.id === id); if (!a) return;
  S.acc = a; S.folders = []; S.messages = []; S.snippets = {};
  await api.selectAccount(id);
  renderAvatarBtn();
  goFolder('INBOX');
  loadFolders();
  snack(`${a.email} hesabına geçildi.`);
}

async function loadAccounts() {
  const r = await api.accounts();
  S.accounts = r.accounts;
  S.acc = S.accounts.find((a) => a.id === r.current) || S.accounts[0] || null;
  renderAvatarBtn();
  if (!S.acc) { renderSidebar(); $('#main').innerHTML = ''; showOnboard(); return; }
  goFolder('INBOX');
  loadFolders();
}

const PROVIDER_HINTS = {
  'imap.gmail.com': 'Gmail için Google Hesabınızda 2 Adımlı Doğrulama\'yı açın, ardından <b>myaccount.google.com/apppasswords</b> adresinden bir <b>uygulama şifresi</b> oluşturup buraya yapıştırın. Gmail ayarlarında IMAP erişiminin açık olduğundan emin olun.',
  'outlook.office365.com': 'Outlook/Hotmail hesapları için hesabınızda IMAP erişimine izin verilmiş olmalıdır. İki adımlı doğrulama açıksa bir uygulama şifresi kullanın. Not: Microsoft bazı kişisel hesaplarda şifreyle IMAP girişini kapatmıştır.',
  'imap.mail.yahoo.com': 'Yahoo için Hesap Güvenliği bölümünden bir <b>uygulama şifresi</b> oluşturun ve normal şifreniz yerine onu kullanın.',
  'imap.mail.me.com': 'iCloud için <b>appleid.apple.com</b> adresinden uygulamaya özel bir şifre oluşturun.',
  'imap.yandex.com': 'Yandex için Yandex ID ayarlarından posta istemcileri için bir <b>uygulama şifresi</b> oluşturun ve posta ayarlarında IMAP\'ı etkinleştirin.',
};

function showOnboard() {
  $('.onboard')?.remove();
  const ob = document.createElement('div');
  ob.className = 'onboard';
  ob.innerHTML = `<form class="card" autocomplete="off">
    <div class="l">
      <img src="logo.svg" alt="">
      <h1>Hesap ekle</h1>
      <p>geeMail'i kullanmak için e-posta hesabınızı bağlayın. Gmail, Outlook, Yandex, Yahoo, iCloud ve IMAP/SMTP destekleyen tüm sağlayıcılar desteklenir.</p>
      <div class="hint" id="obHint">Çoğu sağlayıcı için sunucu ayarları otomatik olarak doldurulur. Kendi alan adınızı kullanıyorsanız "Gelişmiş ayarlar" bölümünden sunucu bilgilerini girebilirsiniz.</div>
    </div>
    <div class="r">
      <div id="obErr"></div>
      <div class="tf"><input id="obName" placeholder=" " required><label>Adınız (gönderen adı)</label></div>
      <div class="tf"><input id="obEmail" type="email" placeholder=" " required spellcheck="false"><label>E-posta adresi</label></div>
      <div class="tf"><input id="obPass" type="password" placeholder=" " required><label>Şifre veya uygulama şifresi</label>
        <button type="button" class="icon-btn pw-toggle" id="obEye" title="Şifreyi göster">${ic('visibility')}</button></div>
      <button type="button" class="adv-toggle" id="obAdvT">${ic('expand_more')}Gelişmiş ayarlar</button>
      <div class="adv-box hidden" id="obAdv">
        <h4>Gelen posta sunucusu (IMAP)</h4>
        <div class="row2">
          <div class="tf"><input id="imapHost" placeholder=" "><label>Sunucu</label></div>
          <div class="tf"><input id="imapPort" placeholder=" " inputmode="numeric"><label>Port</label></div>
          <div class="tf"><select id="imapSec"><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option></select><label>Güvenlik</label></div>
        </div>
        <div class="tf"><input id="imapUser" placeholder=" " spellcheck="false"><label>Kullanıcı adı (boşsa e-posta adresi)</label></div>
        <h4>Giden posta sunucusu (SMTP)</h4>
        <div class="row2">
          <div class="tf"><input id="smtpHost" placeholder=" "><label>Sunucu</label></div>
          <div class="tf"><input id="smtpPort" placeholder=" " inputmode="numeric"><label>Port</label></div>
          <div class="tf"><select id="smtpSec"><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option></select><label>Güvenlik</label></div>
        </div>
        <label class="check"><input type="checkbox" id="autoSent">Sunucu gönderilen iletileri otomatik olarak kaydediyor</label>
        <label class="check"><input type="checkbox" id="insecure">Geçersiz/kendinden imzalı sertifikalara izin ver (önerilmez)</label>
      </div>
      <div class="actions">
        ${S.accounts.length ? '<button type="button" class="btn text" id="obCancel">İptal</button>' : ''}
        <button type="submit" class="btn filled" id="obNext">İleri</button>
      </div>
    </div></form>`;
  document.body.appendChild(ob);
  const $o = (s) => ob.querySelector(s);
  let touchedAdv = false;
  const fill = async () => {
    const email = $o('#obEmail').value.trim();
    if (!email.includes('@') || touchedAdv) return;
    const g = await api.guess(email);
    $o('#imapHost').value = g.imap.host; $o('#imapPort').value = g.imap.port; $o('#imapSec').value = g.imap.secure ? 'ssl' : 'starttls';
    $o('#smtpHost').value = g.smtp.host; $o('#smtpPort').value = g.smtp.port; $o('#smtpSec').value = g.smtp.secure ? 'ssl' : 'starttls';
    $o('#autoSent').checked = !!g.autoSent;
    $o('#obHint').innerHTML = PROVIDER_HINTS[g.imap.host] || (g.known ? 'Sunucu ayarları otomatik olarak dolduruldu.' : `Sunucu ayarları tahmin edildi (<b>${esc(g.imap.host)}</b>). Bağlanamazsanız "Gelişmiş ayarlar" bölümünden doğru bilgileri girin.`);
    if (!$o('#obName').value) $o('#obName').value = email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\p{L}/gu, (c) => c.toLocaleUpperCase('tr-TR'));
  };
  $o('#obEmail').addEventListener('blur', fill);
  $o('#obEmail').addEventListener('input', () => { clearTimeout($o('#obEmail')._t); $o('#obEmail')._t = setTimeout(fill, 400); });
  $$('#obAdv input, #obAdv select', ob).forEach((i) => i.addEventListener('input', () => { if (i.id !== 'autoSent' && i.id !== 'insecure') touchedAdv = true; }));
  $o('#imapSec').onchange = () => { touchedAdv = true; $o('#imapPort').value = $o('#imapSec').value === 'ssl' ? 993 : 143; };
  $o('#smtpSec').onchange = () => { touchedAdv = true; $o('#smtpPort').value = $o('#smtpSec').value === 'ssl' ? 465 : 587; };
  $o('#obAdvT').onclick = () => { $o('#obAdv').classList.toggle('hidden'); $o('#obAdvT .ms').textContent = $o('#obAdv').classList.contains('hidden') ? 'expand_more' : 'expand_less'; };
  $o('#obEye').onclick = () => { const p = $o('#obPass'); p.type = p.type === 'password' ? 'text' : 'password'; $o('#obEye .ms').textContent = p.type === 'password' ? 'visibility' : 'visibility_off'; };
  if ($o('#obCancel')) $o('#obCancel').onclick = () => ob.remove();
  ob.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    await fill();
    const btn = $o('#obNext');
    btn.disabled = true; btn.textContent = 'Bağlanılıyor...';
    $o('#obErr').innerHTML = '';
    try {
      const acc = await api.addAccount({
        name: $o('#obName').value.trim(), email: $o('#obEmail').value.trim(), password: $o('#obPass').value,
        imap: { host: $o('#imapHost').value.trim(), port: +$o('#imapPort').value, secure: $o('#imapSec').value === 'ssl', user: $o('#imapUser').value.trim() },
        smtp: { host: $o('#smtpHost').value.trim(), port: +$o('#smtpPort').value, secure: $o('#smtpSec').value === 'ssl', user: $o('#imapUser').value.trim() },
        autoSent: $o('#autoSent').checked, allowInsecure: $o('#insecure').checked,
      });
      ob.remove();
      await loadAccounts();
      snack(`${acc.email} hesabı eklendi.`);
    } catch (err) {
      $o('#obErr').innerHTML = `<div class="err">${ic('error')}<span>${esc(err.message)}</span></div>`;
      if (/IMAP|SMTP|Sunucu|port/i.test(err.message)) { $o('#obAdv').classList.remove('hidden'); }
    }
    btn.disabled = false; btn.textContent = 'İleri';
  };
  setTimeout(() => $o('#obEmail').focus(), 50);
}

// ---------------------------------------------------------------------------
// Hızlı ayarlar
// ---------------------------------------------------------------------------
function toggleDrawer() {
  const d = $('#drawer');
  if (!d.classList.contains('hidden')) { d.classList.add('hidden'); return; }
  renderDrawer();
  d.classList.remove('hidden');
}
function renderDrawer() {
  const d = $('#drawer');
  const radio = (name, val, label, cur) => `<label class="opt"><input type="radio" name="${name}" value="${val}" ${cur === val ? 'checked' : ''}>${label}</label>`;
  d.innerHTML = `
    <div class="dh">Hızlı ayarlar<button class="icon-btn" id="drClose" title="Kapat">${ic('close')}</button></div>
    <div class="sec"><h5>Hesaplar</h5>
      ${S.accounts.map((a) => `<div class="acc">${avatar(a.name, a.email, 28, a.color)}<div class="t"><div>${esc(a.name)}</div><div class="e">${esc(a.email)}</div></div>
        <button class="icon-btn xs" data-rm="${a.id}" title="Hesabı kaldır">${ic('delete')}</button></div>`).join('')}
      <button class="btn outlined full-btn" id="drAdd">Hesap ekle</button></div>
    <div class="sec"><h5>Yoğunluk</h5>${radio('density', 'default', 'Varsayılan', settings.density)}${radio('density', 'comfortable', 'Rahat', settings.density)}${radio('density', 'compact', 'Sıkışık', settings.density)}</div>
    <div class="sec"><h5>Tema</h5>${radio('theme', 'system', 'Sistem varsayılanı', settings.theme)}${radio('theme', 'light', 'Açık', settings.theme)}${radio('theme', 'dark', 'Koyu', settings.theme)}</div>
    <div class="sec"><h5>Gelen kutusu türü</h5>${radio('tabs', 'on', 'Kategorili (sekmeler)', settings.tabs ? 'on' : 'off')}${radio('tabs', 'off', 'Varsayılan', settings.tabs ? 'on' : 'off')}</div>
    <div class="sec"><h5>Sayfa başına ileti</h5>${[25, 50, 100].map((n) => radio('pageSize', String(n), String(n), String(settings.pageSize))).join('')}</div>
    <div class="sec"><h5>İmza</h5><textarea id="drSig" rows="4" style="width:100%;border:1px solid var(--divider);border-radius:8px;padding:8px;background:transparent;resize:vertical" placeholder="Yeni iletilerin sonuna eklenecek imza">${esc(settings.signature)}</textarea></div>`;
  $('#drClose').onclick = () => d.classList.add('hidden');
  $('#drAdd').onclick = () => showOnboard();
  $$('[data-rm]', d).forEach((b) => b.onclick = async () => { const a = S.accounts.find((x) => x.id === b.dataset.rm); await removeAccount(a); renderDrawer(); });
  $$('input[type=radio]', d).forEach((r) => r.onchange = () => {
    if (r.name === 'tabs') settings.tabs = r.value === 'on';
    else if (r.name === 'pageSize') { settings.pageSize = +r.value; S.page = 0; }
    else settings[r.name] = r.value;
    saveSettings();
    if (r.name === 'theme' && api.setTheme) api.setTheme(r.value);
    if (r.name === 'pageSize') loadList(); else renderMain();
  });
  $('#drSig').oninput = (e) => { settings.signature = e.target.value; lsSet('settings', settings); };
}

function showHelp() {
  dialog('Klavye kısayolları', `<div class="shortcuts">
    <kbd>c</kbd><span>Yeni ileti oluştur</span>
    <kbd>/</kbd><span>Postalarda ara</span>
    <kbd>j</kbd> <span>Daha eski ileti</span>
    <kbd>k</kbd><span>Daha yeni ileti</span>
    <kbd>o</kbd> <span>İletiyi aç (Enter)</span>
    <kbd>u</kbd><span>Listeye dön</span>
    <kbd>r</kbd><span>Yanıtla</span>
    <kbd>a</kbd><span>Tümünü yanıtla</span>
    <kbd>f</kbd><span>Yönlendir</span>
    <kbd>e</kbd><span>Arşivle</span>
    <kbd>#</kbd><span>Sil</span>
    <kbd>!</kbd><span>Spam bildir</span>
    <kbd>s</kbd><span>Yıldız ekle/kaldır</span>
    <kbd>x</kbd><span>İletiyi seç</span>
    <kbd>Shift+I</kbd><span>Okundu olarak işaretle</span>
    <kbd>Shift+U</kbd><span>Okunmadı olarak işaretle</span>
    <kbd>Ctrl+Enter</kbd><span>Gönder</span>
    <kbd>?</kbd><span>Bu yardımı göster</span>
  </div><p style="color:var(--text-3);font-size:12px;margin-top:20px">geeMail 1.0 · IMAP/SMTP e-posta istemcisi</p>`, [{ label: 'Kapat', kind: 'filled' }]);
}

// ---------------------------------------------------------------------------
// Klavye
// ---------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.closest?.('input, textarea, select, [contenteditable="true"], .onboard, .scrim')) {
    if (e.key === 'Escape' && t.id === 'searchInput') { t.blur(); closeSearchPop(); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const vis = visibleMessages();
  const cur = S.view === 'message' ? S.msgMeta : vis[S.focusIdx];
  const k = e.key;
  if (k === 'c') { e.preventDefault(); openCompose(); }
  else if (k === '/') { e.preventDefault(); $('#searchInput').focus(); }
  else if (k === '?') showHelp();
  else if (k === 'Escape') { closeMenus(); if (S.view === 'message') backToList(); }
  else if (k === 'j' || k === 'k') {
    if (S.view === 'message') readerAction(k === 'j' ? 'older' : 'newer');
    else { S.focusIdx = Math.max(0, Math.min(vis.length - 1, S.focusIdx + (k === 'j' ? 1 : -1))); renderMain(); $('.row.focused')?.scrollIntoView({ block: 'nearest' }); }
  } else if ((k === 'o' || k === 'Enter') && S.view === 'list' && cur) openMessage(cur);
  else if (k === 'u' && S.view === 'message') backToList();
  else if (k === 'r' && S.msg) replyTo(S.msg, 'reply');
  else if (k === 'a' && S.msg) replyTo(S.msg, 'all');
  else if (k === 'f' && S.msg) replyTo(S.msg, 'forward');
  else if (k === 'x' && S.view === 'list' && cur) toggleSel(cur.uid, false, vis);
  else {
    const targets = S.selected.size ? selectedMsgs() : (cur ? [cur] : []);
    if (!targets.length) return;
    const uids = targets.map((m) => m.uid);
    if (k === 'e') moveMessages(uids, 'archive');
    else if (k === '#' || k === 'Delete') moveMessages(uids, 'trash');
    else if (k === '!') moveMessages(uids, 'junk');
    else if (k === 's') toggleStar(targets);
    else if (k === 'I') setSeen(targets, true);
    else if (k === 'U') setSeen(targets, false);
  }
});

// ---------------------------------------------------------------------------
// Başlat
// ---------------------------------------------------------------------------
function init() {
  applySettings();
  if (api.setTheme && settings.theme !== 'system') api.setTheme(settings.theme);
  $('#menuBtn').onclick = () => { settings.collapsed = !settings.collapsed; saveSettings(); };
  $('#brand').onclick = (e) => { e.preventDefault(); goFolder('INBOX'); };
  $('#settingsBtn').onclick = toggleDrawer;
  $('#helpBtn').onclick = showHelp;
  $('#avatarBtn').onclick = () => { if ($('.acct-pop')) closeMenus(); else accountPopup(); };
  bindSearch();
  api.on('mail:exists', (d) => {
    if (d.accountId !== S.acc?.id) return;
    loadFolders();
    if (S.view === 'list' && S.page === 0 && !S.selected.size) loadList({ keepSelection: true, silent: true });
  });
  api.on('compose:mailto', (href) => openMailto(href));
  setInterval(() => {
    if (!S.acc || document.hidden) return;
    loadFolders();
    if (S.view === 'list' && S.page === 0 && !S.selected.size && !$('.menu')) loadList({ keepSelection: true, silent: true });
  }, 60000);
  window.addEventListener('online', () => { $('#offline').classList.add('hidden'); refreshAll(); });
  window.addEventListener('offline', () => $('#offline').classList.remove('hidden'));
  loadAccounts().catch((e) => snack(e.message));
}
init();
