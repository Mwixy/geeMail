# geeMail

Debian/Ubuntu için Türkçe masaüstü e-posta istemcisi. Gmail'e çok benzeyen bir arayüzle **herhangi bir IMAP/SMTP hesabına** bağlanır: Gmail, Outlook/Hotmail, Yandex, Yahoo, iCloud, Zoho, GMX, Mail.ru veya kendi alan adınızdaki posta sunucusu.

## Özellikler

- Gmail tarzı arayüz: Oluştur düğmesi, kenar çubuğu, kategori sekmeleri (Birincil / Tanıtımlar / Sosyal / Güncellemeler), fareyle üzerine gelince çıkan işlem düğmeleri, sayfalama ("6.684 satırdan 1–50 arası")
- Birden çok hesap ve hesaplar arası geçiş
- Okuma, yanıtlama, tümünü yanıtlama, yönlendirme (eklerle birlikte)
- Zengin metinli yazma penceresi: biçimlendirme, bağlantı, emoji, ekler, Cc/Bcc, alıcı çipleri ve otomatik tamamlama, imza
- Kapatılan iletiler Taslaklar klasörüne kaydedilir
- Arşivleme, silme, spam bildirme, yıldızlama, okundu/okunmadı, klasöre taşıma (sürükle-bırak dahil)
- Arama: Eki olan, Son 7 gün, Benden, Okunmamış filtreleri; Gmail hesaplarında Gmail arama sözdizimi (`from:`, `has:attachment` …)
- Yeni posta bildirimleri (IMAP IDLE)
- Açık / Koyu / Sistem teması, üç yoğunluk seçeneği
- Gmail klavye kısayolları (`c`, `r`, `a`, `f`, `e`, `#`, `j`/`k`, `/`, `?` …)
- `mailto:` bağlantıları için varsayılan e-posta uygulaması olabilir
- Şifreler sistem anahtarlığıyla (libsecret / GNOME Keyring / KWallet) şifrelenerek saklanır

## Kurulum (Debian / Ubuntu)

```bash
sudo apt install ./dist/geemail_1.0.0_amd64.deb
```

Ya da kurulum gerektirmeden:

```bash
chmod +x dist/geeMail-1.0.0.AppImage
./dist/geeMail-1.0.0.AppImage
```

## Hesap ekleme notları

| Sağlayıcı | Gerekli olan |
|---|---|
| Gmail | 2 Adımlı Doğrulama açık olmalı; myaccount.google.com/apppasswords adresinden **uygulama şifresi** oluşturun |
| Yahoo | Hesap Güvenliği bölümünden uygulama şifresi |
| iCloud | appleid.apple.com adresinden uygulamaya özel şifre |
| Yandex | Yandex ID → uygulama şifresi, posta ayarlarında IMAP açık |
| Outlook/Hotmail | IMAP açık olmalı. Microsoft bazı kişisel hesaplarda şifreyle girişi kapattığı için bağlanılamayabilir |
| Diğer | "Gelişmiş ayarlar" bölümünden IMAP/SMTP sunucu, port ve güvenlik türü |

## Kaynaktan derleme

Debian/Ubuntu üzerinde (Node.js 18+):

```bash
npm install
npm start          # geliştirme modunda çalıştır
npm run icon       # logo.svg'den simgeleri yeniden üret
npm run dist       # dist/ içine .deb ve .AppImage üret
npm run dist:deb   # yalnızca .deb
```

Arayüzü tarayıcıda sahte verilerle denemek için proje kökünü herhangi bir statik sunucuyla sunup `src/renderer/index.html` adresini açabilirsiniz (`window.api` yoksa `mock.js` devreye girer).

## Proje yapısı

```
src/main.js          Electron ana süreci, hesap deposu, IPC
src/mail.js          IMAP (imapflow) / SMTP (nodemailer) / MIME (mailparser) arka ucu
src/preload.js       Arayüze açılan güvenli API
src/renderer/        Arayüz (HTML/CSS/JS)
scripts/make-icon.js Simge üretici
```

Hesap bilgileri `~/.config/geeMail/accounts.json` dosyasında saklanır.

> geeMail bağımsız bir projedir; Google veya Gmail ile bir ilişkisi yoktur.
