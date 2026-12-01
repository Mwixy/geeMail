'use strict';
// geeMail — IMAP/SMTP arka ucu
const { ImapFlow } = require('imapflow');
const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');
const { simpleParser } = require('mailparser');

// ---------------------------------------------------------------------------
// Bilinen sağlayıcılar
// ---------------------------------------------------------------------------
const P = (imap, smtp, extra = {}) => ({ imap, smtp, ...extra });
const ssl = (host, port = 993) => ({ host, port, secure: true });
const starttls = (host, port = 587) => ({ host, port, secure: false });

const GMAIL = P(ssl('imap.gmail.com'), ssl('smtp.gmail.com', 465), { autoSent: true, gmail: true });
const OUTLOOK = P(ssl('outlook.office365.com'), starttls('smtp.office365.com'), { autoSent: true });
const YAHOO = P(ssl('imap.mail.yahoo.com'), ssl('smtp.mail.yahoo.com', 465));
const YANDEX = P(ssl('imap.yandex.com'), ssl('smtp.yandex.com', 465));
const ICLOUD = P(ssl('imap.mail.me.com'), starttls('smtp.mail.me.com'));
const AOL = P(ssl('imap.aol.com'), ssl('smtp.aol.com', 465));
const ZOHO = P(ssl('imap.zoho.com'), ssl('smtp.zoho.com', 465));
const GMX = P(ssl('imap.gmx.com'), ssl('mail.gmx.com', 465));
const MAILRU = P(ssl('imap.mail.ru'), ssl('smtp.mail.ru', 465));

const PRESETS = {
  'gmail.com': GMAIL, 'googlemail.com': GMAIL,
  'outlook.com': OUTLOOK, 'hotmail.com': OUTLOOK, 'live.com': OUTLOOK, 'msn.com': OUTLOOK, 'outlook.com.tr': OUTLOOK, 'hotmail.com.tr': OUTLOOK,
  'yahoo.com': YAHOO, 'yahoo.com.tr': YAHOO, 'ymail.com': YAHOO,
  'yandex.com': YANDEX, 'yandex.com.tr': YANDEX, 'yandex.ru': YANDEX, 'ya.ru': YANDEX,
  'icloud.com': ICLOUD, 'me.com': ICLOUD, 'mac.com': ICLOUD,
  'aol.com': AOL, 'zoho.com': ZOHO, 'zohomail.com': ZOHO,
  'gmx.com': GMX, 'gmx.net': GMX, 'mail.ru': MAILRU,
};

function guessSettings(email) {
  const domain = String(email || '').split('@')[1]?.toLowerCase().trim() || '';
  const p = PRESETS[domain];
  if (p) return JSON.parse(JSON.stringify({ ...p, known: true }));
  return { imap: ssl(`imap.${domain}`), smtp: ssl(`smtp.${domain}`, 465), known: false };
}

// ---------------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------------
const SOCIAL = ['facebook', 'facebookmail', 'instagram', 'twitter', 'x.com', 'linkedin', 'tiktok', 'discord', 'reddit',
  'pinterest', 'snapchat', 'youtube', 'twitch', 'whatsapp', 'telegram', 'quora', 'tumblr', 'mastodon', 'threads.net', 'meetup'];
const UPDATES = ['noreply', 'no-reply', 'donotreply', 'do-not-reply', 'notification', 'notifications', 'alert', 'alerts',
  'security', 'account', 'accounts', 'billing', 'invoice', 'receipt', 'support', 'info@', 'updates', 'mailer-daemon', 'calendar'];

function categorize(fromAddr, rawHeaders) {
  const a = (fromAddr || '').toLowerCase();
  const domain = a.split('@')[1] || '';
  if (SOCIAL.some((s) => domain.includes(s))) return 'social';
  const h = (rawHeaders || '').toLowerCase();
  const isList = h.includes('list-unsubscribe') || /precedence:\s*(bulk|list)/.test(h);
  if (UPDATES.some((s) => a.includes(s))) return 'updates';
  if (isList) return 'promotions';
  return 'primary';
}

function hasAttachment(node) {
  if (!node) return false;
  if (node.disposition === 'attachment') return true;
  if (node.disposition === 'inline' && node.type && !node.type.startsWith('text/') && node.dispositionParameters?.filename) return true;
  return (node.childNodes || []).some(hasAttachment);
}

function addr(list) {
  return (list || []).map((x) => ({ name: x.name || '', address: x.address || '' }));
}

function parsedAddr(v) {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr.flatMap((g) => g.value || []).map((x) => ({ name: x.name || '', address: x.address || '' }));
}

function snippetFrom(parsed) {
  let t = parsed.text || '';
  if (!t && parsed.html) t = parsed.html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return t.replace(/&nbsp;/g, ' ').replace(/[​-‍﻿͏­]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
}

function friendlyError(err) {
  const m = String(err?.responseText || err?.response || err?.message || err || '');
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|535|LOGIN failed|Username and Password not accepted/i.test(m)) {
    return 'Kimlik doğrulama başarısız. E-posta adresinizi ve şifrenizi kontrol edin. (Gmail, Yahoo ve iCloud için normal şifre yerine "uygulama şifresi" gerekir.)';
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(m) || err?.code === 'ENOTFOUND') return 'Sunucu bulunamadı. Sunucu adresini kontrol edin veya internet bağlantınızı doğrulayın.';
  if (/ECONNREFUSED/.test(m)) return 'Sunucu bağlantıyı reddetti. Bağlantı noktasını (port) kontrol edin.';
  if (/ETIMEDOUT|timeout/i.test(m)) return 'Sunucuya bağlanırken zaman aşımı oluştu.';
  if (/certificate|SSL|TLS|wrong version/i.test(m)) return 'Güvenli bağlantı (SSL/TLS) kurulamadı. Güvenlik ayarını ve port numarasını kontrol edin.';
  return m || 'Bilinmeyen bir hata oluştu.';
}

// ---------------------------------------------------------------------------
// Hesap oturumu
// ---------------------------------------------------------------------------
class Session {
  constructor(account, password, emit, cache) {
    this.acc = account;
    this.disk = cache || null; // MailCache (isteğe bağlı)
    this._prefetching = false;
    this.password = password;
    this.emit = emit || (() => {});
    this._client = null;
    this._connecting = null;
    this._folders = null;
    this.cache = new Map(); // `${path}:${uid}` -> parsed message
  }

  imapOptions() {
    const i = this.acc.imap;
    return {
      host: i.host, port: Number(i.port), secure: !!i.secure,
      auth: { user: i.user || this.acc.email, pass: this.password },
      logger: false, emitLogs: false,
      tls: { rejectUnauthorized: !this.acc.allowInsecure },
      socketTimeout: 5 * 60 * 1000,
    };
  }

  smtpTransport() {
    const s = this.acc.smtp;
    return nodemailer.createTransport({
      host: s.host, port: Number(s.port), secure: !!s.secure,
      auth: { user: s.user || this.acc.email, pass: this.password },
      tls: { rejectUnauthorized: !this.acc.allowInsecure },
      connectionTimeout: 20000,
    });
  }

  async client() {
    if (this._client && this._client.usable) return this._client;
    if (this._connecting) return this._connecting;
    this._connecting = (async () => {
      const c = new ImapFlow(this.imapOptions());
      c.on('error', () => { /* yeniden bağlanılacak */ });
      c.on('close', () => { if (this._client === c) this._client = null; });
      c.on('exists', (d) => this.emit('exists', { accountId: this.acc.id, path: d.path, count: d.count, prevCount: d.prevCount }));
      await c.connect();
      this._client = c;
      return c;
    })();
    try { return await this._connecting; } finally { this._connecting = null; }
  }

  async close() {
    try { await this._client?.logout(); } catch { /* yok say */ }
    this._client = null;
  }

  async withBox(path, fn) {
    const c = await this.client();
    const lock = await c.getMailboxLock(path);
    try { return await fn(c); } finally { lock.release(); }
  }

  async test() {
    const c = new ImapFlow(this.imapOptions());
    c.on('error', () => {});
    try {
      await c.connect();
      await c.logout();
    } catch (e) {
      throw new Error('IMAP: ' + friendlyError(e));
    }
    try {
      await this.smtpTransport().verify();
    } catch (e) {
      throw new Error('SMTP: ' + friendlyError(e));
    }
  }

  // ----- Klasörler -----
  async folders(force) {
    const c = await this.client();
    const list = await c.list({ statusQuery: { unseen: true, messages: true } });
    this._folders = list
      .filter((f) => !f.flags?.has('\\Noselect') && !f.flags?.has('\\NonExistent'))
      .map((f) => ({
        path: f.path,
        name: f.name,
        delimiter: f.delimiter,
        specialUse: f.path.toUpperCase() === 'INBOX' ? '\\Inbox' : (f.specialUse || null),
        unseen: f.status?.unseen ?? 0,
        messages: f.status?.messages ?? 0,
      }));
    this.disk?.putFolders(this._folders);
    return this._folders;
  }

  async special(use) {
    if (!this._folders) await this.folders();
    return this._folders.find((f) => f.specialUse === use)?.path || null;
  }

  // ----- Liste -----
  buildSearch(q) {
    const me = this.acc.email;
    if (this.acc.gmail) {
      const parts = [];
      if (q.text) parts.push(q.text);
      if (q.hasAttachment) parts.push('has:attachment');
      if (q.unread) parts.push('is:unread');
      if (q.flagged) parts.push('is:starred');
      if (q.fromMe) parts.push('from:me');
      if (q.sinceDays) parts.push(`newer_than:${q.sinceDays}d`);
      return { gmraw: parts.join(' ') || 'in:anywhere' };
    }
    const crit = {};
    if (q.text) crit.text = q.text;
    if (q.unread) crit.seen = false;
    if (q.flagged) crit.flagged = true;
    if (q.fromMe) crit.from = me;
    if (q.sinceDays) crit.since = new Date(Date.now() - q.sinceDays * 86400000);
    if (q.hasAttachment) crit.header = { 'content-type': 'multipart/mixed' };
    if (!Object.keys(crit).length) crit.all = true;
    return crit;
  }

  async list(path, { page = 0, pageSize = 50, query = null } = {}) {
    const plain = !(query && Object.values(query).some(Boolean));
    const res = await this.withBox(path, async (c) => {
      this.disk?.checkValidity(path, c.mailbox.uidValidity);
      let total = c.mailbox.exists || 0;
      let range;
      let byUid = false;
      if (query && Object.values(query).some(Boolean)) {
        const uids = ((await c.search(this.buildSearch(query), { uid: true })) || []).sort((a, b) => b - a);
        total = uids.length;
        const slice = uids.slice(page * pageSize, page * pageSize + pageSize);
        if (!slice.length) return { total, messages: [] };
        range = slice.join(',');
        byUid = true;
      } else {
        if (!total) return { total: 0, messages: [] };
        const end = total - page * pageSize;
        if (end < 1) return { total, messages: [] };
        const start = Math.max(1, end - pageSize + 1);
        range = `${start}:${end}`;
      }
      const messages = [];
      for await (const m of c.fetch(range, {
        uid: true, flags: true, envelope: true, internalDate: true, size: true, bodyStructure: true,
        headers: ['list-unsubscribe', 'precedence'],
      }, { uid: byUid })) {
        const env = m.envelope || {};
        const from = addr(env.from)[0] || { name: '', address: '' };
        messages.push({
          uid: m.uid,
          seq: m.seq,
          subject: env.subject || '',
          from,
          to: addr(env.to),
          date: (env.date || m.internalDate || new Date()).toISOString?.() || String(env.date || m.internalDate),
          seen: m.flags?.has('\\Seen') || false,
          flagged: m.flags?.has('\\Flagged') || false,
          draft: m.flags?.has('\\Draft') || false,
          answered: m.flags?.has('\\Answered') || false,
          attachment: hasAttachment(m.bodyStructure),
          size: m.size,
          category: categorize(from.address, m.headers?.toString()),
        });
      }
      messages.sort((a, b) => new Date(b.date) - new Date(a.date) || b.uid - a.uid);
      return { total, messages };
    });
    if (plain && page === 0 && this.disk) {
      this.disk.putList(path, res);
      setTimeout(() => this.prefetchRecent('INBOX'), 300);
    }
    return res;
  }

  // Önbellekten anında gösterilecek veriler (sunucuya bağlanmadan)
  cached(path) {
    if (!this.disk) return null;
    const list = this.disk.getList(path);
    return {
      folders: this.disk.getFolders(),
      list,
      snippets: list ? this.disk.getSnippets(path, list.messages.map((m) => m.uid)) : {},
    };
  }

  // Gelen kutusundaki en yeni iletileri arka planda diske indirir (en fazla 100 ileti / 250 MB).
  async prefetchRecent(path) {
    if (!this.disk || this._prefetching) return;
    this._prefetching = true;
    try {
      const recent = await this.withBox(path, async (c) => {
        this.disk.checkValidity(path, c.mailbox.uidValidity);
        const total = c.mailbox.exists || 0;
        if (!total) return [];
        const out = [];
        for await (const m of c.fetch(`${Math.max(1, total - this.disk.maxCount + 1)}:${total}`, { uid: true, size: true, internalDate: true })) {
          out.push({ uid: m.uid, size: m.size || 0, date: m.internalDate || new Date() });
        }
        return out.sort((a, b) => new Date(b.date) - new Date(a.date));
      });
      const todo = recent.filter((m) => !this.disk.has(path, m.uid) && this.disk.wouldKeep(m.date, m.size));
      for (let i = 0; i < todo.length; i += 5) {
        const batch = todo.slice(i, i + 5);
        // Küçük gruplar: kilit her grup sonrası bırakılır, kullanıcının işlemleri beklemez.
        await this.withBox(path, async (c) => {
          for await (const m of c.fetch(batch.map((b) => b.uid).join(','), { uid: true, source: true }, { uid: true })) {
            const meta = batch.find((b) => b.uid === m.uid);
            if (m.source) this.disk.put(path, m.uid, meta?.date, m.source);
          }
        });
        await new Promise((r) => setTimeout(r, 40));
      }
    } catch { /* bağlantı yoksa sonra yeniden denenir */ } finally { this._prefetching = false; }
  }

  async snippets(path, uids) {
    if (!uids?.length) return {};
    const out = this.disk ? this.disk.getSnippets(path, uids) : {};
    const missing = uids.filter((u) => out[u] === undefined);
    if (!missing.length) return out;
    return this.withBox(path, async (c) => {
      for await (const m of c.fetch(missing.join(','), { uid: true, source: { start: 0, maxLength: 16000 } }, { uid: true })) {
        try {
          const parsed = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
          out[m.uid] = snippetFrom(parsed);
        } catch { out[m.uid] = ''; }
        this.disk?.putSnippet(path, m.uid, out[m.uid]);
      }
      return out;
    });
  }

  // ----- Tek ileti -----
  async get(path, uid) {
    const hit = this.disk?.getSource(path, uid);
    if (hit) {
      // Önbellekten anında aç; okundu işaretini arka planda sunucuya gönder.
      const meta = this.disk.getList(path)?.messages.find((x) => x.uid === Number(uid));
      if (!meta || !meta.seen) this.flag(path, [uid], '\\Seen', true).catch(() => {});
      return this.build(path, { uid: Number(uid), flags: new Set(meta?.flagged ? ['\\Flagged'] : []), internalDate: meta ? new Date(meta.date) : null }, hit);
    }
    return this.withBox(path, async (c) => {
      const m = await c.fetchOne(String(uid), { uid: true, source: true, flags: true, envelope: true, internalDate: true }, { uid: true });
      if (!m) throw new Error('İleti bulunamadı.');
      if (!m.flags?.has('\\Seen')) {
        try { await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); } catch { /* yok say */ }
        this.disk?.patchFlags(path, [m.uid], '\\Seen', true);
      }
      if (this.disk && this.disk.wouldKeep(m.internalDate || new Date(), m.source.length)) this.disk.put(path, m.uid, m.internalDate, m.source);
      return this.build(path, m, m.source);
    });
  }

  async build(path, m, source) {
      const uid = m.uid;
      const parsed = await simpleParser(source);
      let html = parsed.html || parsed.textAsHtml || '';
      const inlineIdx = new Set();
      (parsed.attachments || []).forEach((a, i) => {
        if (a.contentId) {
          const cid = a.contentId.replace(/^<|>$/g, '');
          const re = new RegExp(`cid:${cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi');
          if (re.test(html)) {
            html = html.replace(re, `data:${a.contentType};base64,${a.content.toString('base64')}`);
            inlineIdx.add(i);
          }
        }
      });
      const key = `${path}:${uid}`;
      this.cache.set(key, parsed);
      if (this.cache.size > 30) this.cache.delete(this.cache.keys().next().value);
      const hdr = (n) => { const v = parsed.headers.get(n); return v ? (typeof v === 'string' ? v : (v.text || v.value || JSON.stringify(v))) : ''; };
      return {
        uid: m.uid,
        path,
        subject: parsed.subject || '',
        from: parsedAddr(parsed.from)[0] || { name: '', address: '' },
        to: parsedAddr(parsed.to),
        cc: parsedAddr(parsed.cc),
        bcc: parsedAddr(parsed.bcc),
        replyTo: parsedAddr(parsed.replyTo),
        date: (parsed.date || m.internalDate || new Date()).toISOString(),
        messageId: parsed.messageId || '',
        references: [].concat(parsed.references || []),
        listId: hdr('list-id'),
        mailedBy: (hdr('return-path') || '').replace(/.*@|>.*/g, ''),
        html,
        text: parsed.text || '',
        flagged: m.flags?.has('\\Flagged') || false,
        attachments: (parsed.attachments || []).map((a, i) => ({
          index: i, filename: a.filename || `ek-${i + 1}`, size: a.size, contentType: a.contentType,
        })).filter((a) => !inlineIdx.has(a.index)),
      };
  }

  async attachment(path, uid, index) {
    let parsed = this.cache.get(`${path}:${uid}`);
    if (!parsed) { await this.get(path, uid); parsed = this.cache.get(`${path}:${uid}`); }
    const a = parsed?.attachments?.[index];
    if (!a) throw new Error('Ek bulunamadı.');
    return { filename: a.filename || `ek-${index + 1}`, content: a.content, contentType: a.contentType };
  }

  async original(path, uid) {
    return this.withBox(path, async (c) => {
      const m = await c.fetchOne(String(uid), { source: true }, { uid: true });
      return m?.source?.toString('utf8') || '';
    });
  }

  // ----- İşlemler -----
  async flag(path, uids, flag, on) {
    return this.withBox(path, async (c) => {
      const set = uids.join(',');
      if (on) await c.messageFlagsAdd(set, [flag], { uid: true });
      else await c.messageFlagsRemove(set, [flag], { uid: true });
      this.disk?.patchFlags(path, uids, flag, on);
      return true;
    });
  }

  async resolveTarget(target) {
    if (target === 'inbox') return 'INBOX';
    const map = { archive: this.acc.gmail ? '\\All' : '\\Archive', trash: '\\Trash', junk: '\\Junk' };
    if (map[target]) {
      let p = await this.special(map[target]);
      if (!p && target === 'archive') {
        const c = await this.client();
        const name = 'Archive';
        try { await c.mailboxCreate(name); } catch { /* zaten var olabilir */ }
        this._folders = null;
        p = name;
      }
      if (!p && target === 'trash') return null;
      if (!p && target === 'junk') throw new Error('Spam klasörü bulunamadı.');
      return p;
    }
    return target; // açık klasör yolu
  }

  async move(path, uids, target) {
    const dest = await this.resolveTarget(target);
    return this.withBox(path, async (c) => {
      const set = uids.join(',');
      if (!dest || dest === path) {
        // Çöp kutusundayken veya çöp klasörü yoksa: kalıcı sil
        if (target === 'trash') { await c.messageDelete(set, { uid: true }); this.disk?.remove(path, uids); return 'deleted'; }
        return 'noop';
      }
      await c.messageMove(set, dest, { uid: true });
      this.disk?.remove(path, uids);
      return 'moved';
    });
  }

  async remove(path, uids) {
    return this.withBox(path, async (c) => { await c.messageDelete(uids.join(','), { uid: true }); this.disk?.remove(path, uids); return true; });
  }

  async markAllRead(path) {
    return this.withBox(path, async (c) => { await c.messageFlagsAdd({ seen: false }, ['\\Seen']); return true; });
  }

  // ----- Gönderme -----
  async buildRaw(msg, extraAttachments = []) {
    const from = { name: this.acc.name || '', address: this.acc.email };
    const opts = {
      from,
      to: msg.to, cc: msg.cc || undefined, bcc: msg.bcc || undefined,
      subject: msg.subject || '',
      html: msg.html,
      text: msg.text,
      inReplyTo: msg.inReplyTo || undefined,
      references: msg.references?.length ? msg.references : undefined,
      attachments: [...(msg.attachments || []), ...extraAttachments],
      headers: { 'X-Mailer': 'geeMail 1.0' },
    };
    const composer = new MailComposer(opts);
    const node = composer.compile();
    node.keepBcc = true;
    const raw = await node.build();
    const env = node.getEnvelope();
    return { raw, env };
  }

  async forwardAttachments(fwd) {
    if (!fwd) return [];
    let parsed = this.cache.get(`${fwd.path}:${fwd.uid}`);
    if (!parsed) { await this.get(fwd.path, fwd.uid); parsed = this.cache.get(`${fwd.path}:${fwd.uid}`); }
    return (parsed?.attachments || []).filter((a) => !a.related).map((a) => ({
      filename: a.filename, content: a.content, contentType: a.contentType,
    }));
  }

  async send(msg) {
    const extra = await this.forwardAttachments(msg.forwardOf);
    const { raw, env } = await this.buildRaw(msg, extra);
    if (!env.to?.length) throw new Error('En az bir alıcı belirtmelisiniz.');
    try {
      await this.smtpTransport().sendMail({ envelope: env, raw });
    } catch (e) {
      throw new Error(friendlyError(e));
    }
    if (!this.acc.autoSent) {
      const sent = await this.special('\\Sent');
      if (sent) { try { const c = await this.client(); await c.append(sent, raw, ['\\Seen']); } catch { /* yok say */ } }
    }
    if (msg.replyTo?.uid && msg.replyTo?.path) {
      try { await this.flag(msg.replyTo.path, [msg.replyTo.uid], '\\Answered', true); } catch { /* yok say */ }
    }
    if (msg.draftUid && msg.draftPath) {
      try { await this.remove(msg.draftPath, [msg.draftUid]); } catch { /* yok say */ }
    }
    return true;
  }

  async saveDraft(msg) {
    const drafts = await this.special('\\Drafts');
    if (!drafts) throw new Error('Taslaklar klasörü bulunamadı.');
    const { raw } = await this.buildRaw({ ...msg, to: msg.to || undefined });
    const c = await this.client();
    await c.append(drafts, raw, ['\\Draft', '\\Seen']);
    if (msg.draftUid && msg.draftPath) {
      try { await this.remove(msg.draftPath, [msg.draftUid]); } catch { /* yok say */ }
    }
    return true;
  }
}

module.exports = { Session, guessSettings, friendlyError };
