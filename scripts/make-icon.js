// logo.svg dosyasından Linux simgeleri (PNG) üretir: `npm run icon`
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const svg = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'logo.svg'), 'utf8');
const out = path.join(__dirname, '..', 'build', 'icons');
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', '<svg width="512" height="512" ')}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  for (const s of sizes) {
    fs.writeFileSync(path.join(out, `${s}x${s}.png`), img.resize({ width: s, height: s, quality: 'best' }).toPNG());
  }
  console.log('Simgeler oluşturuldu:', out);
  app.quit();
});
