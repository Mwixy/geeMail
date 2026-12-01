'use strict';
/* Tarayıcıda (Electron dışında) arayüzü denemek için sahte veri katmanı.
   Electron içinde preload.js gerçek window.api'yi tanımladığı için bu dosya hiçbir şey yapmaz. */
(function () {
  if (window.api) return;
  const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
  const now = Date.now();
  const H = 3600e3; const D = 86400e3;
  const acc = { id: 'demo', name: 'Deniz Yılmaz', email: 'deniz@ornek.com.tr', color: '#1a73e8', gmail: false,
    imap: { host: 'imap.ornek.com.tr', port: 993, secure: true }, smtp: { host: 'smtp.ornek.com.tr', port: 465, secure: true } };
  const accounts = [acc];
  const folders = [
    { path: 'INBOX', name: 'INBOX', delimiter: '/', specialUse: '\\Inbox', unseen: 0, messages: 0 },
    { path: 'Sent', name: 'Sent', delimiter: '/', specialUse: '\\Sent', unseen: 0, messages: 2 },
    { path: 'Drafts', name: 'Drafts', delimiter: '/', specialUse: '\\Drafts', unseen: 0, messages: 1 },
    { path: 'Archive', name: 'Archive', delimiter: '/', specialUse: '\\Archive', unseen: 0, messages: 0 },
    { path: 'Junk', name: 'Junk', delimiter: '/', specialUse: '\\Junk', unseen: 3, messages: 3 },
    { path: 'Trash', name: 'Trash', delimiter: '/', specialUse: '\\Trash', unseen: 0, messages: 0 },
    { path: 'İş', name: 'İş', delimiter: '/', specialUse: null, unseen: 1, messages: 4 },
    { path: 'Faturalar', name: 'Faturalar', delimiter: '/', specialUse: null, unseen: 0, messages: 7 },
  ];
  const seed = [
    ['Ayşe Demir', 'ayse.demir@firma.com.tr', 'Haftalık toplantı notları', 'Merhaba Deniz, bugünkü toplantının notlarını ekte bulabilirsin. Perşembeye kadar geri dönüş yaparsan sevinirim.', 0.3, false, true, 'primary', true],
    ['Kargo Takip', 'noreply@kargotakip.com.tr', 'Gönderiniz dağıtıma çıktı', 'Sayın müşterimiz, 4815162342 numaralı gönderiniz bugün dağıtıma çıkmıştır. Tahmini teslimat 18:00 - 21:00 arası.', 1.2, false, false, 'updates'],
    ['Mehmet Kaya', 'mehmet.kaya@gmail.com', 'Hafta sonu planı', 'Selam! Cumartesi kahvaltıya ne dersin? Moda tarafında yeni bir yer açılmış, deneyelim mi?', 2.5, false, false, 'primary'],
    ['LinkedIn', 'messages-noreply@linkedin.com', 'Profiliniz bu hafta 23 kez görüntülendi', 'Ağınızdaki kişiler profilinize göz atıyor. Kimlerin baktığını görün.', 3, false, false, 'social'],
    ['Teknoloji Mağazası', 'kampanya@teknomagaza.com', 'Efsane Kasım indirimleri son gün!', 'Seçili ürünlerde %40\'a varan indirim fırsatını kaçırmayın. Kargo bedava!', 5, false, false, 'promotions'],
    ['Banka Bildirim', 'bildirim@bankam.com.tr', 'Kredi kartı ekstreniz hazır', 'Kasım dönemi ekstreniz oluşturulmuştur. Son ödeme tarihi: 10 Aralık.', 9, true, false, 'updates'],
    ['Zeynep Arslan', 'zeynep@tasarimstudyo.com', 'Re: Logo revizyonları', 'Son halini çok beğendim, sadece renk tonunu biraz daha koyulaştırabilir miyiz? Gerisi harika görünüyor.', 26, true, true, 'primary', true],
    ['Instagram', 'no-reply@mail.instagram.com', 'deniz_y, 3 yeni bildiriminiz var', 'Gönderinizi beğenenler ve yeni takipçileriniz var.', 30, true, false, 'social'],
    ['Belediye E-Bülten', 'bulten@belediye.bel.tr', 'Aralık ayı kültür etkinlikleri', 'Konserler, tiyatro gösterileri ve sergilerle dolu bir ay sizi bekliyor.', 50, true, false, 'promotions'],
    ['Can Öztürk', 'can.ozturk@firma.com.tr', 'Bütçe tablosu güncellendi', 'Q4 bütçe tablosunu güncelledim, ortak klasörde. Bir göz atabilir misin?', 75, true, false, 'primary'],
    ['GitHub', 'noreply@github.com', '[geemail] Yeni bir çekme isteği açıldı', 'Arayüzde karanlık tema desteği eklendi. İncelemeniz bekleniyor.', 100, true, true, 'updates'],
    ['Elif Şahin', 'elif.sahin@universite.edu.tr', 'Seminer daveti', 'Önümüzdeki hafta yapılacak yapay zeka seminerine konuşmacı olarak katılmak ister misiniz?', 130, true, false, 'primary'],
    ['Yemek Sepeti Kampanya', 'firsat@yemekfirsat.com', 'Bu akşama özel %25 indirim kodu', 'Kodunuz: AKSAM25. Sadece bugün geçerli!', 160, true, false, 'promotions'],
    ['Twitter', 'info@x.com', 'Gündemdekiler: Bu hafta neler oldu?', 'Takip ettiğiniz konulardaki en popüler gönderiler.', 200, true, false, 'social'],
    ['Burak Çelik', 'burak@ajans.com', 'Teklif dosyası', 'Konuştuğumuz projenin teklif dosyasını ekte gönderiyorum. Sorularınız için buradayım.', 260, true, false, 'primary', true],
  ];
  let uid = 100;
  const inbox = seed.map(([name, address, subject, body, hours, seen, flagged, category, attachment]) => ({
    uid: uid++, subject, from: { name, address }, to: [{ name: acc.name, address: acc.email }], date: new Date(now - hours * H).toISOString(),
    seen, flagged, draft: false, answered: false, attachment: !!attachment, size: 1200, category, _body: body,
  })).reverse();
  // ekstra eski iletiler
  for (let i = 0; i < 40; i++) {
    inbox.unshift({ uid: 10 + i, subject: `Bülten #${40 - i}: Haftanın özeti`, from: { name: 'Haber Bülteni', address: 'bulten@haberler.com' }, to: [], date: new Date(now - (20 + (40 - i) * 3) * D).toISOString(),
      seen: true, flagged: false, draft: false, attachment: false, size: 900, category: 'promotions', _body: 'Bu haftanın öne çıkan haberleri ve gelişmeleri.' });
  }
  const box = {
    INBOX: inbox,
    Sent: [{ uid: 5, subject: 'Toplantı saati', from: { name: acc.name, address: acc.email }, to: [{ name: 'Ayşe Demir', address: 'ayse.demir@firma.com.tr' }], date: new Date(now - 2 * D).toISOString(), seen: true, flagged: false, attachment: false, _body: 'Saat 14:00 uygun mu?' },
      { uid: 6, subject: 'Re: Logo revizyonları', from: { name: acc.name, address: acc.email }, to: [{ name: 'Zeynep Arslan', address: 'zeynep@tasarimstudyo.com' }], date: new Date(now - 3 * D).toISOString(), seen: true, flagged: false, attachment: false, _body: 'Tabii, hemen bakıyorum.' }],
    Drafts: [{ uid: 7, subject: 'Tatil planı', from: { name: acc.name, address: acc.email }, to: [{ name: '', address: 'mehmet.kaya@gmail.com' }], date: new Date(now - 5 * H).toISOString(), seen: true, draft: true, flagged: false, attachment: false, _body: 'Ağustosta Kaş\'a gitmeye ne dersin?' }],
    Junk: [1, 2, 3].map((i) => ({ uid: 300 + i, subject: `Tebrikler! ${i}. ödülü kazandınız`, from: { name: 'Ödül Merkezi', address: 'odul@kazan-kazan.biz' }, to: [], date: new Date(now - i * D).toISOString(), seen: false, flagged: false, attachment: false, _body: 'Hemen tıklayın...' })),
    Trash: [], Archive: [], 'İş': [], Faturalar: [],
  };
  const recount = () => folders.forEach((f) => { const l = box[f.path] || []; f.messages = l.length; f.unseen = l.filter((m) => !m.seen).length; });
  const target = (t) => ({ archive: 'Archive', trash: 'Trash', junk: 'Junk', inbox: 'INBOX' }[t] || t);
  const strip = ({ _body, ...m }) => m;
  window.api = {
    accounts: async () => ({ accounts, current: accounts[0]?.id }),
    guess: async (email) => { const d = (email.split('@')[1] || ''); return d === 'gmail.com' ? { imap: { host: 'imap.gmail.com', port: 993, secure: true }, smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, autoSent: true, known: true } : { imap: { host: 'imap.' + d, port: 993, secure: true }, smtp: { host: 'smtp.' + d, port: 465, secure: true }, known: false }; },
    addAccount: async (i) => { await wait(900); if (i.password.length < 4) throw new Error('IMAP: Kimlik doğrulama başarısız. E-posta adresinizi ve şifrenizi kontrol edin.'); const a = { ...i, id: 'a' + Date.now(), color: '#188038' }; delete a.password; accounts.push(a); return a; },
    removeAccount: async (id) => { accounts.splice(accounts.findIndex((a) => a.id === id), 1); return true; },
    selectAccount: async () => true,
    folders: async () => { await wait(); recount(); return JSON.parse(JSON.stringify(folders)); },
    list: async (id, path, { page = 0, pageSize = 50, query } = {}) => {
      await wait(250);
      let l = [...(box[path] || [])].sort((a, b) => new Date(b.date) - new Date(a.date));
      if (query) {
        if (query.text) { const q = query.text.toLocaleLowerCase('tr'); l = l.filter((m) => (m.subject + m.from.name + m.from.address + m._body).toLocaleLowerCase('tr').includes(q)); }
        if (query.flagged) l = l.filter((m) => m.flagged);
        if (query.unread) l = l.filter((m) => !m.seen);
        if (query.hasAttachment) l = l.filter((m) => m.attachment);
        if (query.sinceDays) l = l.filter((m) => now - new Date(m.date) < query.sinceDays * D);
      }
      return { total: l.length, messages: l.slice(page * pageSize, page * pageSize + pageSize).map(strip) };
    },
    snippets: async (id, path, uids) => { await wait(400); const o = {}; (box[path] || []).forEach((m) => { if (uids.includes(m.uid)) o[m.uid] = m._body; }); return o; },
    get: async (id, path, u) => {
      await wait(200);
      const m = (box[path] || []).find((x) => x.uid === u); m.seen = true;
      return { ...strip(m), path, cc: [], bcc: [], replyTo: [], messageId: `<${u}@ornek>`, references: [], listId: m.category === 'promotions' ? 'bulten.liste' : '', mailedBy: m.from.address.split('@')[1],
        html: `<div style="font-family:Arial;font-size:14px;line-height:1.5"><p>${m._body}</p><p>Saygılarımla,<br>${m.from.name}</p></div>`, text: m._body,
        attachments: m.attachment ? [{ index: 0, filename: 'dosya.pdf', size: 245760, contentType: 'application/pdf' }] : [] };
    },
    flag: async (id, path, uids, flag, on) => { (box[path] || []).forEach((m) => { if (uids.includes(m.uid)) { if (flag === '\\Seen') m.seen = on; if (flag === '\\Flagged') m.flagged = on; } }); return true; },
    move: async (id, path, uids, t) => { const dest = target(t); if (path === 'Trash' && t === 'trash') { box.Trash = box.Trash.filter((m) => !uids.includes(m.uid)); return 'deleted'; } const mv = box[path].filter((m) => uids.includes(m.uid)); box[path] = box[path].filter((m) => !uids.includes(m.uid)); (box[dest] ||= []).push(...mv); return 'moved'; },
    remove: async (id, path, uids) => { box[path] = box[path].filter((m) => !uids.includes(m.uid)); return true; },
    markAllRead: async (id, path) => { box[path].forEach((m) => { m.seen = true; }); return true; },
    send: async (id, msg) => { await wait(800); box.Sent.push({ uid: uid++, subject: msg.subject, from: { name: acc.name, address: acc.email }, to: msg.to.map((a) => ({ name: '', address: a })), date: new Date().toISOString(), seen: true, flagged: false, attachment: !!msg.files.length, _body: msg.text }); return true; },
    saveDraft: async (id, msg) => { box.Drafts.push({ uid: uid++, subject: msg.subject, from: { name: acc.name, address: acc.email }, to: msg.to.map((a) => ({ name: '', address: a })), date: new Date().toISOString(), seen: true, draft: true, flagged: false, attachment: false, _body: msg.text }); return true; },
    original: async () => { alert('Orijinal ileti (yalnızca uygulamada)'); return true; },
    saveAttachment: async () => { alert('Ek kaydedme yalnızca uygulamada çalışır.'); return true; },
    pickFiles: async () => [{ path: '/tmp/ornek.pdf', filename: 'ornek.pdf', size: 523000 }],
    openExternal: async (u) => { window.open(u, '_blank'); },
    print: async () => window.print(),
    on: () => {},
  };
})();
