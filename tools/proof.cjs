// Proof that the built site works, taken without ever showing a window.
//
//   <Klick>/node_modules/electron/dist/electron.exe tools/proof.cjs [jobs]
//
// jobs (comma separated, default all): shots, first, calm, hero, dial, links,
// weight, checks. Everything runs in offscreen Electron windows against
// tools/serve.mjs; the only input is synthetic events sent to that page.
// Results go to proof/ (not published).

'use strict';
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const docs = path.join(root, 'docs');
const out = path.join(root, 'proof');
const PORT = 4179;
const URL0 = `http://127.0.0.1:${PORT}/cadence/`;
const want = new Set((process.argv.find(a => /^[a-z,]+$/.test(a) && !a.includes('.')) || 'links,weight,first,shots,calm,hero,dial,checks').split(','));
const report = { when: new Date().toISOString() };

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('force-color-profile', 'srgb');
app.disableHardwareAcceleration();
// One window closes before the next opens; that is not the end of the run.
app.on('window-all-closed', () => {});

const wait = ms => new Promise(r => setTimeout(r, ms));
const T0 = Date.now();
const log = (...a) => process.env.PROOF_LOG && console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
/** A step that may not hang the run: it fails after `ms`. */
const within = (ms, what, promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms} ms`)), ms))]);
const mkdir = d => (fs.mkdirSync(d, { recursive: true }), d);

async function open({ width, height, theme = 'dark', reduce = false, mobile = width < 600, cpu = 1, net = null }) {
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true }
  });
  win.webContents.setFrameRate(60);
  const dbg = win.webContents.debugger;
  log('window', width, height, theme);
  // The page's renderer has to exist before the debugger can talk to it.
  await win.loadURL('about:blank');
  dbg.attach('1.3');
  const send = (m, p = {}) => within(30000, m, dbg.sendCommand(m, p));
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
  log('emulated');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  if (cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpu });
  if (net) await send('Network.emulateNetworkConditions', { offline: false, ...net });
  const requests = new Map();
  dbg.on('message', (_e, method, p) => {
    if (method === 'Network.responseReceived') requests.set(p.requestId, { url: p.response.url, status: p.response.status, type: p.type, mime: p.response.mimeType, bytes: 0, t: p.timestamp });
    if (method === 'Network.loadingFinished' && requests.has(p.requestId)) requests.get(p.requestId).bytes = p.encodedDataLength;
  });
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) errors.push(message);
  });
  return { win, send, requests, errors, js: code => win.webContents.executeJavaScript(code, true) };
}

async function load(p, url = URL0) {
  log('load', url);
  await within(20000, 'loading the page', p.win.loadURL(url));
  log('loaded');
  await within(8000, 'fonts', p.js('document.fonts.ready.then(() => true)'));
  log('fonts ready');
}

/** Scroll the whole page so every section assembles and every lazy picture loads, then go back to the top. */
async function walk(p) {
  const h = await p.js('document.documentElement.scrollHeight');
  const vh = await p.js('innerHeight');
  for (let y = 0; y <= h; y += Math.round(vh * 0.6)) {
    await p.js(`scrollTo({ top: ${y}, behavior: 'instant' })`);
    await wait(260);
  }
  await wait(900);
  await p.js(`Promise.all(Array.from(document.images).filter(i => !i.closest('template')).map(i => i.decode().catch(() => null))).then(() => true)`);
  await p.js(`scrollTo({ top: 0, behavior: 'instant' })`);
  await wait(500);
}

async function fullPage(p, file) {
  const h = await p.js('Math.ceil(document.documentElement.scrollHeight)');
  const w = await p.js('document.documentElement.clientWidth');
  log('full page', file, w, h);
  const shot = await within(60000, 'a full-page capture', p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } }));
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  // A small copy to look at.
  const img = nativeImage.createFromPath(file);
  const small = img.resize({ width: Math.min(720, w), quality: 'best' });
  fs.writeFileSync(file.replace(/\.png$/, '.view.jpg'), small.toJPEG(82));
  return { w, h };
}

async function viewport(p, file) {
  log('capture', file);
  const shot = await within(20000, 'a capture', p.send('Page.captureScreenshot', { format: 'png' }));
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
}

/* ───────────── Layout checks: overflow, clipped text, names ───────────── */

const CHECK = `(() => {
  const vw = document.documentElement.clientWidth;
  const out = { pageOverflow: document.documentElement.scrollWidth - vw, wide: [], clipped: [], unnamed: [], noAlt: [] };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('template, noscript, svg, .fx-odo-digit, .fx-sr, .ins-dial-host')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    if (r.right > vw + 0.5 || r.left < -0.5) {
      if (!el.closest('.glint')) out.wide.push((el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
    const hasText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
    if (hasText && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) && /hidden|clip/.test(cs.overflowX + cs.overflowY)) {
      out.clipped.push((el.className || el.tagName) + ': ' + el.textContent.trim().slice(0, 40));
    }
  }
  for (const el of document.querySelectorAll('a, button, [role=radio], input')) {
    const name = (el.getAttribute('aria-label') || el.textContent || el.title || '').trim();
    if (!name && !el.closest('.ins-dial-host')) out.unnamed.push(el.outerHTML.slice(0, 80));
  }
  for (const img of document.images) if (!img.hasAttribute('alt')) out.noAlt.push(img.src);
  out.headings = Array.from(document.querySelectorAll('h1, h2, h3')).map(h => h.tagName + ' ' + h.textContent.trim().slice(0, 50));
  return out;
})()`;

/** WCAG contrast of the main text styles against the surface they sit on (flat colours; gradients use their base). */
const CONTRAST = `(() => {
  const parse = c => { const m = c.match(/[\\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 0]; };
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const mix = (top, under) => { const a = top[3] ?? 1; return [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a)); };
  const surface = el => {
    const stack = [];
    for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if ((c[3] ?? 1) > 0) stack.push(c); if ((c[3] ?? 1) >= 1) break; }
    let base = parse(getComputedStyle(document.body).backgroundColor);
    for (const c of stack.reverse()) base = mix(c, base);
    return base;
  };
  const pick = ['.hero h1', '.lede', '.fine', '.spec-txt', '.nav a', '.section-lede', '.ro-label', '.ro-fig', '.keys li', '.feature-copy p', '.card p', '.look-note', '.seg button', '.seg button[aria-checked=true]', '.compact-card p', '.orbs figcaption', '.foot', '.btn', '.btn-primary', 'kbd', '.ruler-labels span'];
  return pick.map(sel => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const fg = parse(getComputedStyle(el).color);
    const bg = surface(el);
    const f = mix(fg, bg);
    const L1 = lum(f), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    return { sel, ratio: Math.round(ratio * 100) / 100, size: getComputedStyle(el).fontSize };
  });
})()`;

/* ───────────── Jobs ───────────── */

const SIZES = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
  { width: 2560, height: 1440 }
];

async function shots() {
  const dir = mkdir(path.join(out, 'shots'));
  report.shots = [];
  report.layout = {};
  for (const s of SIZES) {
    for (const theme of ['dark', 'light']) {
      const p = await open({ ...s, theme });
      await load(p);
      await wait(2400);
      await walk(p);
      const file = path.join(dir, `page-${s.width}-${theme}.png`);
      const size = await fullPage(p, file);
      const check = await p.js(CHECK);
      report.layout[`${s.width}-${theme}`] = { ...check, errors: p.errors };
      if (theme === 'dark' || s.width === 1440) report[`contrast-${s.width}-${theme}`] = await p.js(CONTRAST);
      report.shots.push({ file, ...size, theme, conditions: `offscreen Electron ${process.versions.electron}, viewport ${s.width}x${s.height} @1x, prefers-color-scheme ${theme}, motion on, page walked top to bottom then back` });
      p.win.destroy();
    }
  }
}

async function first() {
  const dir = mkdir(path.join(out, 'first'));
  report.first = [];
  for (const s of SIZES) {
    for (const theme of ['dark', 'light']) {
      const p = await open({ ...s, theme });
      await load(p);
      await wait(2600);
      const file = path.join(dir, `first-${s.width}-${theme}.png`);
      await viewport(p, file);
      report.first.push(file);
      p.win.destroy();
    }
  }
}

async function calm() {
  const dir = mkdir(path.join(out, 'calm'));
  const p = await open({ width: 1440, height: 900, reduce: true });
  await load(p);
  await wait(400);
  // Reduced motion: nothing waits for a scroll; the page is whole at once.
  const hidden = await p.js(`Array.from(document.querySelectorAll('[data-reveal], [data-enter]')).filter(e => getComputedStyle(e).opacity !== '1').length`);
  const running = await p.js(`document.getAnimations().filter(a => a.playState === 'running').length`);
  const file = path.join(dir, 'page-1440-dark-reduced.png');
  await fullPage(p, file);
  await wait(800);
  const autoplay = await p.js(`(() => { const v = document.querySelector('.launch-video'); return !!v && !v.paused; })()`);
  report.calm = { file, hiddenAtOnce: hidden, runningAnimations: running, videoPlaying: autoplay };
  p.win.destroy();
}

/**
 * Real frames as the page paints them: every paint of the offscreen window is
 * kept (small), then one frame is chosen per `every` ms, counted from the
 * first frame that has content (or from the action, with `fromAct`).
 */
async function paintStrip(p, ms, every, act, { fromAct = false } = {}) {
  const all = [];
  let t0 = 0;
  const onPaint = (_e, _dirty, image) => {
    if (!t0) return;
    all.push({ t: performance.now() - t0, img: image.resize({ width: 720, quality: 'good' }) });
  };
  p.win.webContents.on('paint', onPaint);
  t0 = performance.now();
  await act?.();
  await wait(ms + 400);
  p.win.webContents.off('paint', onPaint);
  // The first frame with content: one that is not a single flat colour.
  const flat = img => {
    const b = img.toBitmap();
    for (let i = 4; i < b.length; i += 4 * 97) if (Math.abs(b[i] - b[0]) > 6 || Math.abs(b[i + 1] - b[1]) > 6) return false;
    return true;
  };
  const start = fromAct ? 0 : (all.find(f => !flat(f.img))?.t ?? 0);
  const frames = [];
  for (let t = start; t <= start + ms; t += every) {
    // The frame on screen at time t: the last paint at or before it.
    let pick = null;
    for (const f of all) if (f.t <= t + 1) pick = f;
    if (pick) frames.push({ t: Math.round(t - start), img: pick.img });
  }
  return frames;
}

function writeStrip(frames, dir, name, cols = 4) {
  mkdir(dir);
  frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `${name}-${String(i).padStart(2, '0')}-${String(f.t).padStart(4, '0')}ms.jpg`), f.img.toJPEG(85)));
  // One sheet with every frame, for a glance.
  const { width: fw, height: fh } = frames[0].img.getSize();
  const rows = Math.ceil(frames.length / cols);
  const sheet = Buffer.alloc(fw * cols * fh * rows * 4);
  frames.forEach((f, i) => {
    const bmp = f.img.toBitmap();
    const ox = (i % cols) * fw;
    const oy = Math.floor(i / cols) * fh;
    for (let y = 0; y < fh; y++) bmp.copy(sheet, ((oy + y) * fw * cols + ox) * 4, y * fw * 4, (y + 1) * fw * 4);
  });
  const img = nativeImage.createFromBitmap(sheet, { width: fw * cols, height: fh * rows });
  const file = path.join(dir, `${name}-sheet.jpg`);
  fs.writeFileSync(file, img.toJPEG(80));
  return file;
}

/** A good home connection: 40 ms away, 20 Mbit/s down. Served locally the page is complete before its first frame. */
const HOME = { latency: 40, downloadThroughput: (20 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 };

async function hero() {
  const p = await open({ width: 1440, height: 900, net: HOME });
  const frames = await paintStrip(p, 1650, 150, () => p.win.loadURL(URL0));
  const sheet = writeStrip(frames, path.join(out, 'hero'), 'hero');
  const after = await p.js(`document.getAnimations().filter(a => a.playState === 'running').length`);
  await wait(1500);
  const rest = await p.js(`document.getAnimations().filter(a => a.playState === 'running').length`);
  report.hero = { sheet, conditions: 'offscreen, 1440x900, network 40 ms and 20 Mbit/s, cache off; frames every 150 ms from the first frame with content', frames: frames.map(f => f.t), runningAt2100ms: after, runningAt3600ms: rest };
  p.win.destroy();
}

async function dial() {
  const p = await open({ width: 1440, height: 900 });
  await load(p);
  await wait(1500);
  await p.js(`(() => { const r = document.getElementById('dial').getBoundingClientRect(); scrollTo({ top: scrollY + r.top + r.height / 2 - innerHeight / 2, behavior: 'instant' }); })()`);
  for (let i = 0; i < 40 && (await p.js(`document.getElementById('live-dial').dataset.state`)) !== 'live'; i++) await wait(100);
  await wait(1200);
  const box = await p.js(`(() => { const r = document.querySelector('#live-dial .ins-dial-host').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; })()`);
  const before = await p.js(`document.querySelector('#live-dial [role=slider]')?.getAttribute('aria-valuetext')`);
  const wc = p.win.webContents;
  const at = a => ({ x: Math.round(box.x + Math.cos(a) * box.r * 0.55), y: Math.round(box.y + Math.sin(a) * box.r * 0.55) });
  const frames = await paintStrip(p, 1650, 150, async () => {
    // A quarter turn clockwise from nine o'clock to twelve, in 30 steps over 0.6 s; then let go.
    let a = Math.PI;
    let pt = at(a);
    wc.sendInputEvent({ type: 'mouseMove', ...pt });
    wc.sendInputEvent({ type: 'mouseDown', ...pt, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 30; i++) {
      await wait(20);
      a = Math.PI + (Math.PI / 2) * (i / 30);
      pt = at(a);
      wc.sendInputEvent({ type: 'mouseMove', ...pt, button: 'left', modifiers: ['leftButtonDown'] });
    }
    wc.sendInputEvent({ type: 'mouseUp', ...pt, button: 'left', clickCount: 1 });
  }, { fromAct: true });
  const sheet = writeStrip(frames, path.join(out, 'dial'), 'dial');
  await wait(600);
  const read = await p.js(`({ cps: document.querySelector('#ro-cps .fx-sr').textContent, every: document.getElementById('ro-iv').textContent, minute: document.querySelector('#ro-cpm .fx-sr').textContent, zone: document.getElementById('ro-zone').textContent, label: document.querySelector('#live-dial [role=slider]')?.getAttribute('aria-valuetext') })`);
  // The keyboard: focus the dial, Page Up twice, End, Home.
  const keys = [];
  await p.js(`document.querySelector('#live-dial [role=slider]').focus()`);
  for (const k of ['PageUp', 'PageUp', 'Up', 'End', 'Home']) {
    wc.sendInputEvent({ type: 'keyDown', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k });
    await wait(250);
    keys.push([k, await p.js(`document.querySelector('#live-dial [role=slider]').getAttribute('aria-valuetext') + ' / ' + document.getElementById('ro-zone').textContent`)]);
  }
  // The wheel over the dial, not yet taken in hand, scrolls the page: the pointer leaves, focus leaves, the pointer comes back.
  const W = { x: Math.round(box.x + Math.cos(2.36) * box.r * 0.75), y: Math.round(box.y + Math.sin(2.36) * box.r * 0.75) };
  const mouse = (type, pt, extra = {}) => p.send('Input.dispatchMouseEvent', { type, ...pt, ...extra });
  await mouse('mouseMoved', { x: Math.max(4, Math.round(box.x - box.r - 60)), y: W.y });
  await p.js(`document.activeElement.blur()`);
  await p.js(`window.__wheel = []; addEventListener('wheel', e => { window.__wheel.push(String(e.target.className)); setTimeout(() => window.__wheel.push('prevented ' + e.defaultPrevented), 0); }, { capture: true, passive: true })`);
  const y0 = await p.js('scrollY');
  await mouse('mouseMoved', W);
  await mouse('mouseWheel', W, { deltaX: 0, deltaY: 240 });
  await wait(800);
  const y1 = await p.js('scrollY');
  const wheelLog = await p.js('window.__wheel.slice()');
  await p.js(`scrollTo({ top: ${y0}, behavior: 'instant' })`);
  await wait(300);
  // Taken in hand (pressed on its scale), the same wheel turns the dial a detent and the page stays.
  const c0 = await p.js(`document.querySelector('#live-dial [role=slider]').getAttribute('aria-valuetext')`);
  await mouse('mousePressed', W, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', W, { button: 'left', clickCount: 1 });
  await wait(300);
  const c1 = await p.js(`document.querySelector('#live-dial [role=slider]').getAttribute('aria-valuetext')`);
  const ry = await p.js('scrollY');
  await mouse('mouseWheel', W, { deltaX: 0, deltaY: -120 });
  await wait(700);
  const c2 = await p.js(`document.querySelector('#live-dial [role=slider]').getAttribute('aria-valuetext')`);
  const ry1 = await p.js('scrollY');
  report.dial = { sheet, frames: frames.map(f => f.t), before, after: read, keys, wheelBeforePress: { pageScrolled: y1 !== y0, y0, y1, wheelLog }, wheelAfterPress: { pageScrolled: ry1 !== ry, beforePress: c0, afterPress: c1, afterWheel: c2 }, errors: p.errors };
  p.win.destroy();
}

/* ───────────── Links and weight ───────────── */

function links() {
  const res = { local: 0, missing: [], anchors: [], external: new Set() };
  for (const file of ['index.html', '404.html']) {
    const html = fs.readFileSync(path.join(docs, file), 'utf8');
    const ids = new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), m => m[1]));
    const refs = [];
    for (const m of html.matchAll(/\s(?:href|src|data-src|poster)="([^"]+)"/g)) refs.push(m[1]);
    for (const m of html.matchAll(/\s(?:srcset|imagesrcset)="([^"]+)"/g)) for (const part of m[1].split(',')) refs.push(part.trim().split(/\s+/)[0]);
    for (const ref of refs) {
      if (/^https?:/.test(ref)) {
        res.external.add(ref);
        continue;
      }
      if (ref.startsWith('#')) {
        if (ref.length > 1 && !ids.has(ref.slice(1))) res.anchors.push(`${file} ${ref}`);
        continue;
      }
      if (/^(mailto|data):/.test(ref)) continue;
      const rel = ref.startsWith('/cadence/') ? ref.slice('/cadence/'.length) : ref;
      const target = path.join(docs, rel.split('#')[0].split('?')[0] || 'index.html');
      res.local++;
      if (!fs.existsSync(target)) res.missing.push(`${file} ${ref}`);
    }
  }
  // url() references inside the stylesheet, and the manifest's icons.
  for (const css of fs.readdirSync(docs).filter(f => /^site-.*\.css$/.test(f))) {
    for (const m of fs.readFileSync(path.join(docs, css), 'utf8').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      if (m[1].startsWith('data:')) continue;
      res.local++;
      if (!fs.existsSync(path.join(docs, m[1]))) res.missing.push(`${css} ${m[1]}`);
    }
  }
  for (const icon of JSON.parse(fs.readFileSync(path.join(docs, 'site.webmanifest'), 'utf8')).icons) {
    res.local++;
    if (!fs.existsSync(path.join(docs, icon.src))) res.missing.push(`site.webmanifest ${icon.src}`);
  }
  report.links = { ...res, external: [...res.external] };
}

const SLOW4G = { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

async function measure(label, opts) {
  const p = await open({ width: 1440, height: 900, ...opts });
  const t = Date.now();
  await p.win.loadURL(URL0);
  const loadMs = Date.now() - t;
  await wait(opts.net ? 4000 : 2500);
  const paint = await p.js(`new Promise(res => {
    const out = {};
    for (const e of performance.getEntriesByType('paint')) out[e.name] = Math.round(e.startTime);
    new PerformanceObserver(list => { const l = list.getEntries().pop(); out.lcp = Math.round(l.startTime); out.lcpEl = l.element ? (l.element.tagName + '.' + l.element.className) : l.url; res(out); }).observe({ type: 'largest-contentful-paint', buffered: true });
    setTimeout(() => res(out), 500);
  })`);
  const nav = await p.js(`(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; })()`);
  const firstLoad = [...p.requests.values()].filter(r => r.bytes > 0);
  const firstBytes = firstLoad.reduce((a, r) => a + r.bytes, 0);
  let all = null;
  if (!opts.net && opts.cpu === 1) {
    await walk(p);
    await p.js(`(() => { const r = document.getElementById('dial').getBoundingClientRect(); scrollTo({ top: scrollY + r.top, behavior: 'instant' }); })()`);
    await wait(1500);
    await p.js(`(() => { const v = document.querySelector('.launch-video'); v.scrollIntoView({ block: 'center' }); })()`);
    await wait(3500);
    all = [...p.requests.values()].filter(r => r.bytes > 0).map(r => ({ file: r.url.replace(URL0, ''), type: r.type, bytes: r.bytes }));
  }
  const res = { label, ...paint, ...nav, navigateMs: loadMs, firstLoadBytes: firstBytes, firstLoad: firstLoad.map(r => ({ file: r.url.replace(URL0, ''), bytes: r.bytes })), errors: p.errors };
  if (all) res.everything = { bytes: all.reduce((a, r) => a + r.bytes, 0), files: all };
  p.win.destroy();
  return res;
}

async function weight() {
  report.timing = [];
  report.timing.push(await measure('unthrottled, cache off', { cpu: 1 }));
  report.timing.push(await measure('CPU 4x slower, cache off', { cpu: 4 }));
  report.timing.push(await measure('CPU 4x slower, Slow 4G (150 ms, 1.6 Mbit/s), cache off', { cpu: 4, net: SLOW4G }));
  // On disk, by kind.
  const sizes = {};
  const walkDir = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walkDir(f);
      else {
        const kind = path.extname(f).slice(1) || e.name;
        sizes[kind] = (sizes[kind] || 0) + fs.statSync(f).size;
      }
    }
  };
  walkDir(docs);
  report.disk = sizes;
}

async function checks() {
  // The 404 page answers an unknown address, styled and linked home.
  const p = await open({ width: 1440, height: 900 });
  await p.win.loadURL(URL0 + 'no/such/page');
  await wait(800);
  const nf = await p.js(`({ title: document.title, css: getComputedStyle(document.body).backgroundColor, home: document.querySelector('.lost a')?.getAttribute('href'), fonts: document.fonts.status })`);
  await viewport(p, path.join(mkdir(path.join(out, 'shots')), '404-1440-dark.png'));
  report.notFound = { ...nf, errors: p.errors };
  p.win.destroy();
  // Keyboard: the tab order from the top.
  const k = await open({ width: 1440, height: 900 });
  await load(k);
  await wait(500);
  const order = [];
  for (let i = 0; i < 16; i++) {
    k.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    k.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await wait(60);
    order.push(await k.js(`(() => { const a = document.activeElement; return a.tagName + ' ' + (a.getAttribute('aria-label') || a.textContent.trim().slice(0, 30)); })()`));
  }
  report.tabOrder = order;
  // The looks switcher by keyboard: focus the chosen look, arrow right twice (Liquid Crystal), and see the picture change.
  await k.js(`(() => { const r = document.getElementById('looks').getBoundingClientRect(); scrollTo({ top: scrollY + r.top, behavior: 'instant' }); })()`);
  await wait(900);
  await k.js(`document.querySelector('.seg [aria-checked=true]').focus()`);
  for (const key of ['Right', 'Right']) {
    k.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key });
    k.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key });
    await wait(150);
  }
  await wait(1200);
  report.looks = await k.js(`({ checked: document.querySelector('.seg [aria-checked=true]').textContent, focused: document.activeElement.textContent, note: document.querySelector('.look-note').textContent, shown: Array.from(document.querySelectorAll('.look-frame img.is-on')).map(i => i.dataset.img + ' ' + getComputedStyle(i).opacity) })`);
  await viewport(k, path.join(mkdir(path.join(out, 'shots')), 'looks-liquid-1440-dark.png'));
  // The theme button.
  const t0 = await k.js('document.documentElement.dataset.theme');
  await k.js(`document.querySelector('.theme').click()`);
  await wait(300);
  report.theme = { before: t0, after: await k.js('document.documentElement.dataset.theme'), label: await k.js(`document.querySelector('.theme').getAttribute('aria-label')`), dialCanvasLight: await k.js(`getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim()`) };
  // The launch video: in view it loads and plays once.
  await k.js(`(() => { const v = document.querySelector('.launch-video'); const r = v.getBoundingClientRect(); scrollTo({ top: scrollY + r.top - 100, behavior: 'instant' }); })()`);
  await wait(2500);
  report.launch = await k.js(`(() => { const v = document.querySelector('.launch-video'); return { src: v.currentSrc.split('/').pop(), played: v.played.length ? v.played.end(0) : 0, shown: v.classList.contains('is-on'), button: document.querySelector('#launch-play span').textContent }; })()`);
  k.win.destroy();
}

app.whenReady().then(async () => {
  const { serve } = await import(pathToFileURL(path.join(root, 'tools', 'serve.mjs')).href);
  log('ready');
  const server = await serve(PORT);
  log('serving');
  mkdir(out);
  try {
    if (want.has('links')) links();
    if (want.has('weight')) await weight();
    if (want.has('first')) await first();
    if (want.has('shots')) await shots();
    if (want.has('calm')) await calm();
    if (want.has('hero')) await hero();
    if (want.has('dial')) await dial();
    if (want.has('checks')) await checks();
  } catch (err) {
    report.failure = String(err && err.stack || err);
  }
  const file = path.join(out, `report-${[...want].join('-')}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(file);
  server.close();
  app.exit(0);
});
