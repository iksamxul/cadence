// Turns the PNG captures of Cadence into the site's images: cropped, resized
// and encoded as WebP by Chromium itself, the launch sequence's frames into an
// H.264 video, and the Open Graph card. Runs in Electron, hidden (offscreen,
// muted); it reads captures and writes files, nothing else.
//
//   <electron.exe> tools/encode.cjs [only-these-names,comma-separated]
//
// CAPTURES points at the folder of captures (default: the Klick repository's
// lab/site/shots next to this one). Jobs are in tools/assets.json; the sizes
// and bytes of what was written go to src/images.json for the HTML build.

const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});

const root = path.resolve(__dirname, '..');
const jobs = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets.json'), 'utf8'));
const captures = path.resolve(process.env.CAPTURES || path.join(root, '..', '..', 'Klick', 'lab', 'site', 'shots'));
const outDir = path.join(root, 'docs', 'img');
const manifestFile = path.join(root, 'src', 'images.json');
const only = (process.argv.find(a => /^[a-z0-9,-]+$/.test(a) && !a.endsWith('.cjs')) || '').split(',').filter(Boolean);
const want = name => !only.length || only.includes(name);

fs.mkdirSync(outDir, { recursive: true });
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};

async function page(width = 800, height = 600) {
  const win = new BrowserWindow({ width, height, show: false, frame: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><meta charset="utf-8"><body style="margin:0;background:transparent">'));
  return win;
}

/** Encodes a PNG (as a data URL) to WebP or JPEG in the page and returns the bytes. */
async function encode(win, dataUrl, type, quality) {
  const b64 = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image(); img.src = ${JSON.stringify(dataUrl)}; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, ${JSON.stringify(type)}, ${quality}));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  })()`);
  return Buffer.from(b64, 'base64');
}

function load(rel) {
  const file = path.join(captures, rel);
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error(`no capture at ${file}`);
  return img;
}

async function images(win) {
  for (const job of jobs.images) {
    if (!want(job.name)) continue;
    let img = load(job.src);
    const scale = job.scale || 1;
    if (job.crop) {
      const [x, y, w, h] = job.crop.map(v => Math.round(v * scale));
      img = img.crop({ x, y, width: w, height: h });
    }
    const natural = img.getSize();
    const widths = [...new Set((job.widths || [natural.width]).map(w => Math.min(w, natural.width)))].sort((a, b) => a - b);
    const files = [];
    for (const w of widths) {
      const h = Math.round((natural.height * w) / natural.width);
      const sized = w === natural.width ? img : img.resize({ width: w, height: h, quality: 'best' });
      const type = job.type || 'image/webp';
      const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
      const bytes = type === 'image/png' ? sized.toPNG() : await encode(win, sized.toDataURL(), type, job.q ?? 0.84);
      const name = `${job.name}-${w}.${ext}`;
      fs.writeFileSync(path.join(outDir, name), bytes);
      files.push({ w, h, file: `img/${name}`, bytes: bytes.length });
    }
    manifest[job.name] = { w: natural.width, h: natural.height, css: job.css || null, files, src: job.src, crop: job.crop || null, scale };
    console.log('image', job.name, files.map(f => `${f.w}w ${(f.bytes / 1024).toFixed(1)} KiB`).join(', '));
  }
}

/** Plays the frames onto a canvas at their own rate and records it with Chromium's MediaRecorder. */
async function videos() {
  for (const job of jobs.videos || []) {
    if (!want(job.name)) continue;
    const dir = path.join(captures, job.frames);
    const frames = fs.readdirSync(dir).filter(f => /^f\d+\.png$/.test(f)).sort();
    const first = load(path.join(job.frames, frames[0])).getSize();
    const w = Math.min(job.width || first.width, first.width);
    const h = Math.round((first.height * w) / first.width) & ~1;
    const win = await page(w, h);
    const urls = frames.map(f => {
      const im = load(path.join(job.frames, f));
      return (w === first.width ? im : im.resize({ width: w, height: h, quality: 'best' })).toDataURL();
    });
    for (let i = 0; i < (job.hold || 0); i++) urls.push(urls[urls.length - 1]);
    const b64 = await win.webContents.executeJavaScript(`(async () => {
      const urls = ${JSON.stringify(urls)};
      const bitmaps = [];
      for (const u of urls) { const im = new Image(); im.src = u; await im.decode(); bitmaps.push(await createImageBitmap(im)); }
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; document.body.append(c);
      const g = c.getContext('2d');
      g.drawImage(bitmaps[0], 0, 0);
      // Chromium's recorder gives back nothing for its first two or so seconds in a hidden window, so a
      // throwaway take warms it up first. The stream samples the canvas at the frame rate (one driven by
      // requestFrame records nothing here).
      for (let warm = 0; warm < 2; warm++) {
        const ws = c.captureStream(${job.fps || 30});
        const wr = new MediaRecorder(ws, { mimeType: ${JSON.stringify(job.mime || 'video/mp4;codecs=avc1.640028')} });
        const wd = new Promise(r => (wr.onstop = r));
        wr.start(250);
        for (let i = 0; i < 30; i++) { g.drawImage(bitmaps[i % bitmaps.length], 0, 0); await new Promise(r => setTimeout(r, 33)); }
        wr.requestData(); wr.stop(); await wd;
        ws.getTracks().forEach(t => t.stop());
      }
      g.drawImage(bitmaps[0], 0, 0);
      const stream = c.captureStream(${job.fps || 30});
      const rec = new MediaRecorder(stream, { mimeType: ${JSON.stringify(job.mime || 'video/mp4;codecs=avc1.640028')}, videoBitsPerSecond: ${job.bitrate || 3000000} });
      const chunks = [];
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      const done = new Promise(r => (rec.onstop = r));
      rec.start(250);
      const step = 1000 / ${job.fps || 30};
      const t0 = performance.now();
      for (let i = 0; i < bitmaps.length; i++) {
        g.drawImage(bitmaps[i], 0, 0);
        const next = t0 + (i + 1) * step;
        await new Promise(r => setTimeout(r, Math.max(0, next - performance.now())));
      }
      rec.requestData();
      rec.stop();
      await done;
      const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(s);
    })()`);
    win.destroy();
    const bytes = Buffer.from(b64, 'base64');
    const ext = (job.mime || 'mp4').includes('webm') ? 'webm' : 'mp4';
    const name = `${job.name}-${w}.${ext}`;
    fs.writeFileSync(path.join(outDir, name), bytes);
    manifest[job.name] = { w, h, fps: job.fps || 30, frames: urls.length, ms: Math.round((urls.length * 1000) / (job.fps || 30)), file: `img/${name}`, bytes: bytes.length, mime: ext === 'mp4' ? 'video/mp4' : 'video/webm' };
    console.log('video', job.name, `${w}x${h}`, urls.length, 'frames', (bytes.length / 1024).toFixed(1), 'KiB');
  }
}

/** The Open Graph card: a real capture of the Studio beside the name, drawn as a page and captured. */
async function og() {
  const job = jobs.og;
  if (!job || !want('og')) return;
  const { width, height } = job;
  const win = new BrowserWindow({ width, height, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const shot = load(job.src).toDataURL();
  const font = f => 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'docs', 'fonts', f)).toString('base64');
  const html = `<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: Geist; src: url(${font('Geist-Latin.woff2')}) format('woff2'); font-weight: 100 900; }
    html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #07090d; }
    .shot { position: absolute; left: ${job.shotX}px; top: ${job.shotY}px; width: ${job.shotW}px; border-radius: 14px;
      box-shadow: 0 0 0 1px rgba(120, 214, 255, 0.22), 0 30px 80px rgba(0, 0, 0, 0.6); }
    .name { position: absolute; left: 64px; top: 64px; font: 600 64px/1 Geist; color: #eef4fa; letter-spacing: 0; }
    .line { position: absolute; left: 64px; top: 148px; width: 420px; font: 400 26px/1.35 Geist; color: #97a6ba; }
    svg { position: absolute; left: 64px; top: ${height - 112}px; }
  </style>
  <img class="shot" src="${shot}">
  <div class="name">Cadence</div>
  <div class="line">${job.line}</div>
  <svg width="48" height="48" viewBox="2.5 2.5 19 19"><path d="M3.5 3.5h10.5l6.5 6.5H10Z" fill="#179fd4"/><path d="M3.5 3.5L10 10v10.5L3.5 14Z" fill="#6d48d1"/><path d="M16.2 13l3.2 3.2-3.2 3.2-3.2-3.2Z" fill="#eef4fa"/></svg>`;
  const tmp = path.join(require('node:os').tmpdir(), `cadence-og-${process.pid}.html`);
  fs.writeFileSync(tmp, html);
  await win.loadFile(tmp);
  fs.rmSync(tmp, { force: true });
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => document.querySelector("img").decode()).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))');
  await new Promise(r => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  win.destroy();
  const sized = image.getSize().width === width ? image : image.resize({ width, height, quality: 'best' });
  const bytes = sized.toJPEG(88);
  fs.writeFileSync(path.join(root, 'docs', 'og.jpg'), bytes);
  manifest.og = { w: width, h: height, file: 'og.jpg', bytes: bytes.length, src: job.src };
  console.log('og', `${width}x${height}`, (bytes.length / 1024).toFixed(1), 'KiB');
}

/** Favicons from the emblem's own geometry (scripts/make-icons.cjs in the product draws the same tile). */
async function icons() {
  if (!want('icons')) return;
  const svg = fs.readFileSync(path.join(root, 'src', 'favicon.svg'), 'utf8');
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
    const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
    const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><body style="margin:0;background:#07090d;overflow:hidden">${sized}</body>`));
    await new Promise(r => setTimeout(r, 200));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    win.destroy();
    fs.writeFileSync(path.join(root, 'docs', name), image.resize({ width: size, height: size, quality: 'best' }).toPNG());
    console.log('icon', name);
  }
}

app.whenReady().then(async () => {
  let code = 0;
  try {
    const win = await page();
    await images(win);
    win.destroy();
    await videos();
    await og();
    await icons();
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + '\n');
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    code = 1;
  }
  app.exit(code);
});
