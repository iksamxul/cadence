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
const want = new Set((process.argv.find(a => /^[a-z,]+$/.test(a) && !a.includes('.')) || 'links,weight,first,shots,calm,hero,film,scroll,checks').split(','));
// Software GL by default: an offscreen window shows a WebGL canvas in its captures only without the GPU.
// --gpu turns the GPU on for timing runs (scroll), where nothing is captured.
const GPU = process.argv.includes('--gpu');
const report = { when: new Date().toISOString() };

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('force-color-profile', 'srgb');
if (!GPU) app.disableHardwareAcceleration();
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
  // A hidden window never has focus, and an unfocused page fires no focus events: act as if it had it.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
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
  // Only pictures that are laid out: a lazy picture in a hidden figure (the film's posters, while the film runs) never loads, and its decode() never settles.
  await within(15000, 'decoding the pictures', p.js(`Promise.all(Array.from(document.images).filter(i => !i.closest('template') && i.getClientRects().length).map(i => i.decode().catch(() => null))).then(() => true)`));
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
  const pick = ['.ch-0 h1', '.lede', '.fine', '.eyebrow', '.nav a', '.ch-copy h2', '.ch-copy p:not(.eyebrow)', '.ch-note', '.section-lede', '.card p', '.foot', '.btn', '.btn-primary', 'kbd', '.hud-lb', '.hud-vl', '.hud-k', '.hud-v'];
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

/** On the held stage, every chapter's words fit below the bar, above the ruler, inside the screen. */
const FIT = `(() => {
  const out = [];
  const stage = document.querySelector('.film-stage');
  if (!stage || getComputedStyle(stage).position !== 'sticky') return out;
  const s = stage.getBoundingClientRect();
  const bar = document.querySelector('.bar-in').getBoundingClientRect().bottom - s.top;
  const ruler = document.querySelector('.hud-ruler');
  const floor = ruler ? ruler.getBoundingClientRect().top - s.top - 24 : s.height;
  for (const el of stage.querySelectorAll('.ch-copy')) {
    const r = el.getBoundingClientRect();
    const t = getComputedStyle(el).transform;
    // Measured without the film's own offsets: the layout box.
    const dy = t && t !== 'none' ? new DOMMatrix(t).m42 : 0;
    const top = r.top - dy - s.top, bottom = r.bottom - dy - s.top;
    if (top < bar - 1 || bottom > floor + 1 || r.left < s.left - 1 || r.right > s.right + 1) out.push(el.closest('.chapter').id + ' ' + Math.round(top) + '..' + Math.round(bottom) + ' of ' + Math.round(s.height) + ' (bar ' + Math.round(bar) + ', ruler ' + Math.round(floor) + ')');
  }
  return out;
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
      const check = await p.js(CHECK);
      // The fit of every chapter's words on the held stage.
      await p.js(`scrollTo({ top: innerHeight, behavior: 'instant' })`);
      await wait(300);
      const fit = new Set(await p.js(FIT));
      report.layout[`${s.width}-${theme}`] = { ...check, stageFit: [...fit], errors: p.errors };
      if (theme === 'dark' || s.width === 1440) report[`contrast-${s.width}-${theme}`] = await p.js(CONTRAST);
      if (theme === 'dark' && s.width >= 1440) {
        // The scroll story, a frame every 60% of a screen.
        await p.js(`scrollTo({ top: 0, behavior: 'instant' })`);
        await wait(600);
        const h = await p.js('document.documentElement.scrollHeight');
        const frames = [];
        for (let y = 0; y < h; y += Math.round(s.height * 0.6)) {
          await p.js(`scrollTo({ top: ${y}, behavior: 'instant' })`);
          await wait(700);
          const shot = await p.send('Page.captureScreenshot', { format: 'png' });
          frames.push({ t: y, img: nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64')).resize({ width: 480, quality: 'good' }) });
        }
        report.shots.push({ file: writeStrip(frames, path.join(out, 'story'), `story-${s.width}-dark`, 6), frames: frames.length, theme, conditions: `offscreen, viewport ${s.width}x${s.height}, motion on, one frame every 60% of a screen` });
      }
      p.win.destroy();
      if (theme === 'dark' && s.width >= 1440) {
        // The whole page in one picture: the still page that reduced motion gets, every beat in the flow.
        const q = await open({ ...s, theme, reduce: true });
        await load(q);
        await wait(1200);
        await walk(q);
        const file = path.join(dir, `page-${s.width}-${theme}.png`);
        const size = await fullPage(q, file);
        report.shots.push({ file, ...size, theme, conditions: `offscreen Electron ${process.versions.electron}, viewport ${s.width}x${s.height} @1x, prefers-color-scheme ${theme}, reduced motion: the still page` });
        q.win.destroy();
      }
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
  const hidden = await p.js(`Array.from(document.querySelectorAll('[data-reveal], .chapter, .ch-copy, .ch-fig')).filter(e => getComputedStyle(e).opacity !== '1' || getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).display === 'none').length`);
  const held = await p.js(`Array.from(document.querySelectorAll('.film-stage')).filter(s => getComputedStyle(s).position === 'sticky').length`);
  await walk(p);
  // The still story: every chapter shows its poster (the finished drawing, not the ghost) and its words.
  const posters = await p.js(`Array.from(document.querySelectorAll('.chapter')).map(li => { const i = li.querySelector('.ch-img'); return li.id + ' ' + (i && i.complete && i.naturalWidth ? i.currentSrc.split('/').pop() : 'none'); })`);
  const canvas = await p.js(`(() => { const c = document.querySelector('.film-canvas'); return c ? (c.getClientRects().length ? 'shown' : 'not shown') + ', ' + c.width + ' px wide' : 'none'; })()`);
  const check = await p.js(CHECK);
  const running = await p.js(`document.getAnimations().filter(a => a.playState === 'running').length`);
  const file = path.join(dir, 'page-1440-dark-reduced.png');
  await fullPage(p, file);
  await wait(800);
  const autoplay = await p.js(`(() => { const v = document.querySelector('.launch-video'); return !!v && !v.paused; })()`);
  report.calm = { file, hiddenAtOnce: hidden, heldScenes: held, posters, canvas, runningAnimations: running, videoPlaying: autoplay, layout: { pageOverflow: check.pageOverflow, wide: check.wide, clipped: check.clipped } };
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

/** The film by its links: the hero's second button, a bar link and focus all move the film to their chapter. */
async function film() {
  const p = await open({ width: 1440, height: 900 });
  await load(p);
  for (let i = 0; i < 60 && !(await p.js('!!window.__film && __film.ready()')); i++) {
    if (i === 5) await p.js('window.__film && __film.preload()');
    await wait(100);
  }
  const at = async () => p.js(`({ P: Math.round(__film.P() * 100) / 100, on: document.querySelector('.chapter.is-on')?.id, focused: document.activeElement.tagName + ' ' + document.activeElement.textContent.trim().slice(0, 40), moving: __film.moving() })`);
  const res = { start: await at() };
  await p.js(`document.querySelector('.ch-0 a[href="#assembly"]').click()`);
  await wait(2600);
  res.seeHowItIsBuilt = await at();
  await p.js(`document.querySelector('.nav a[href="#looks"]').click()`);
  await wait(2600);
  res.navLooks = await at();
  await viewport(p, path.join(mkdir(path.join(out, 'shots')), 'film-looks-1440-dark.png'));
  await p.js(`document.querySelector('#download .btn-primary').focus()`);
  await wait(2600);
  res.focusDownload = await at();
  res.glass = await p.js(`(() => { const b = document.querySelector('.bar-in'); return { liquid: document.documentElement.classList.contains('glass-liquid'), lens: b.dataset.lgLens || null, filter: getComputedStyle(b).backdropFilter }; })()`);
  res.errors = p.errors;
  report.film = res;
  p.win.destroy();
}

/* ───────────── The scroll scenes: no layout shift, nothing running at rest, smooth under a 4x slower CPU ───────────── */

async function scroll() {
  const res = {};
  for (const cpu of [1, 4]) {
    const p = await open({ width: 1440, height: 900, cpu });
    // Counted from the first byte: layout shifts, long animation frames, and every frame the page asks for.
    await p.send('Page.enable');
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__cls = 0; window.__shifts = []; window.__loaf = []; window.__raf = 0;
      new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push(Math.round(e.startTime) + ' ' + e.value.toFixed(4)); } }).observe({ type: 'layout-shift', buffered: true });
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push(Math.round(e.duration)); }).observe({ type: 'long-animation-frame', buffered: true }); } catch {}
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => { window.__raf++; return raf(cb); };
    ` });
    await load(p);
    await wait(3000);
    const h = await p.js('document.documentElement.scrollHeight');
    // A steady scroll down the page with the wheel, 100 px every 16 ms, frames timed in the page.
    await p.js(`window.__frames = []; (function tick(t) { window.__frames.push(t); if (!window.__stop) requestAnimationFrame(tick); })(performance.now()); window.__loaf.length = 0; true`);
    const t0 = Date.now();
    for (let y = 0; y < h; y += 100) {
      await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 450, deltaX: 0, deltaY: 100 });
      await wait(16);
    }
    const ms = Date.now() - t0;
    await p.js('window.__stop = true; true');
    const frames = await p.js(`(() => { const f = window.__frames.slice(); const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]); d.sort((a, b) => a - b); const q = x => Math.round(d[Math.min(d.length - 1, Math.floor(d.length * x))] * 10) / 10; return { n: d.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), over25ms: d.filter(x => x > 25).length, over50ms: d.filter(x => x > 50).length }; })()`);
    const loaf = await p.js('window.__loaf.slice()');
    // At rest: stopped at the top of each scene and between, nothing asks for frames and no animation runs.
    const rest = [];
    for (const id of ['top', 'calibration', 'studio', 'looks', 'download', 'safety']) {
      await p.js(`(() => { const i = window.__film ? __film.indexOf('${id}') : -1; if (i >= 0) return __film.go(i, 0.55, false); const r = document.getElementById('${id}').getBoundingClientRect(); scrollTo({ top: scrollY + r.top, behavior: 'instant' }); })()`);
      await wait(2000);
      const r0 = await p.js('window.__raf');
      await wait(1000);
      const r1 = await p.js('window.__raf');
      rest.push({ at: id, framesAskedInOneSecond: r1 - r0, running: await p.js(`document.getAnimations().filter(a => a.playState === 'running').map(a => a.effect?.target?.className || '?')`), moving: await p.js('window.__film ? __film.moving() : null') });
    }
    res[`cpu${cpu}x`] = { gpu: GPU, scrollPx: h, scrollMs: ms, frames, longAnimationFrames: { count: loaf.length, over50ms: loaf.filter(x => x > 50).length, max: loaf.length ? Math.max(...loaf) : 0 }, cls: Math.round((await p.js('window.__cls')) * 10000) / 10000, shifts: await p.js('window.__shifts.slice(0, 10)'), rest, errors: p.errors };
    p.win.destroy();
  }
  report.scroll = res;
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
    await p.js(`(() => { const r = document.getElementById('studio').getBoundingClientRect(); scrollTo({ top: scrollY + r.top, behavior: 'instant' }); })()`);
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
  for (let i = 0; i < 18; i++) {
    k.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    k.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await wait(60);
    order.push(await k.js(`(() => { const a = document.activeElement; return a.tagName + ' ' + (a.getAttribute('aria-label') || a.textContent.trim().slice(0, 30)); })()`));
  }
  report.tabOrder = order;
  // The theme button.
  const t0 = await k.js('document.documentElement.dataset.theme');
  await k.js(`document.querySelector('.theme').click()`);
  await wait(300);
  report.theme = { before: t0, after: await k.js('document.documentElement.dataset.theme'), label: await k.js(`document.querySelector('.theme').getAttribute('aria-label')`), canvasLight: await k.js(`getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim()`), filmStaysDark: await k.js(`document.getElementById('film').dataset.theme`) };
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
    if (want.has('film')) await film();
    if (want.has('scroll')) await scroll();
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
