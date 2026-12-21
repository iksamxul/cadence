// Frames of the film, drawn by the page itself in a hidden offscreen window
// (software GL: an offscreen window composites a WebGL canvas only without the GPU): the poster frames the still story uses, and frame strips
// for looking at a chapter. Nothing is shown on screen and nothing is clicked.
//
//   <electron.exe> tools/film.cjs posters            writes the poster PNGs for tools/encode.cjs
//   <electron.exe> tools/film.cjs frames WxH[@dsf] P,P,... [--out=dir]
//
// POSTERS_OUT is where the poster PNGs go (default: the captures folder's film/).

const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const PORT = 4181;
const URL0 = `http://127.0.0.1:${PORT}/cadence/`;
app.commandLine.appendSwitch('force-color-profile', 'srgb');
app.commandLine.appendSwitch('mute-audio');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const wait = ms => new Promise(r => setTimeout(r, ms));

/** The poster of each chapter: where in it, and whether the intro has drawn. The ghost is the first paint. */
const POSTERS = [
  { name: 'ghost', P: 0, intro: 0, shift: true },
  { name: '0', P: 0.3, intro: 1 },
  { name: '1', P: 1.6, intro: 1 },
  { name: '2', P: 2.86, intro: 1 },
  { name: '3', P: 3.97, intro: 1 },
  { name: '4', P: 4.62, intro: 1 },
  { name: '5', P: 5.92, intro: 1 },
  { name: '6', P: 6.97, intro: 1 },
  { name: '7', P: 7.6, intro: 1 },
  { name: '8', P: 8.9, intro: 1 },
  { name: '9', P: 9.98, intro: 1 }
];

async function open(width, height, dsf, query = '') {
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true } });
  win.webContents.setFrameRate(60);
  await win.loadURL('about:blank');
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  const send = (m, p = {}) => dbg.sendCommand(m, p);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile: width < 600 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) errors.push(message);
  });
  await win.loadURL(URL0 + query);
  const js = code => win.webContents.executeJavaScript(code, true);
  await js('document.fonts.ready.then(() => true)');
  for (let i = 0; i < 100 && !(await js('!!window.__film')); i++) await wait(100);
  if (!(await js('!!window.__film'))) throw new Error(`the film did not start: ${errors.join(' | ')}`);
  await js('__film.preload()');
  for (let i = 0; i < 100 && !(await js('__film.ready()')); i++) await wait(100);
  // The bar's liquid glass comes after the load event; wait for its lens where the browser can draw one.
  for (let i = 0; i < 30 && !(await js(`document.querySelector('.bar-in')?.dataset.lgLens === '1'`)); i++) await wait(100);
  return { win, send, js, errors };
}

const shot = async (p, file) => {
  const s = await p.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
};

async function posters() {
  const out = path.resolve(process.env.POSTERS_OUT || path.join(root, '..', '..', 'Klick', 'lab', 'site', 'shots', 'film'));
  fs.mkdirSync(out, { recursive: true });
  for (const shift of [true, false]) {
    const p = await open(1600, 1000, 1.6, shift ? '?poster=shift' : '?poster');
    // A poster is the stage alone: no words, no bar, no ruler.
    await p.js(`(() => { const s = document.createElement('style'); s.textContent = '.bar, .ch-copy, .hud-ruler, .hud-name, .ch-0 .ch-fig { visibility: hidden !important } .film-canvas { opacity: 1 !important } html { scrollbar-width: none }'; document.head.append(s); return true; })()`);
    for (const k of POSTERS.filter(k => !!k.shift === shift)) {
      await p.js(`__film.frame(${k.P}, ${k.intro})`);
      await wait(250);
      await p.js(`__film.frame(${k.P}, ${k.intro})`);
      await wait(120);
      await shot(p, path.join(out, `poster-${k.name}.png`));
      console.log('poster', k.name, 'P', k.P);
    }
    if (p.errors.length) console.log('errors', p.errors.join(' | '));
    p.win.destroy();
  }
}

async function frames(size, list, outDir) {
  const [wh, dsf = '1'] = size.split('@');
  const [w, h] = wh.split('x').map(Number);
  const p = await open(w, h, Number(dsf));
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const P of list) {
    await p.js(`__film.frame(${P}, 1)`);
    await wait(200);
    await p.js(`__film.frame(${P}, 1)`);
    await wait(80);
    const file = path.join(outDir, `f-${w}-${String(P.toFixed(2)).replace('.', '_')}.png`);
    await shot(p, file);
    files.push(file);
  }
  if (p.errors.length) console.log('errors', p.errors.join(' | '));
  p.win.destroy();
  return files;
}

app.whenReady().then(async () => {
  const { serve } = await import(pathToFileURL(path.join(root, 'tools', 'serve.mjs')).href);
  const server = await serve(PORT);
  try {
    const [mode, a, b] = process.argv.slice(2).filter(x => !x.startsWith('--') && !x.endsWith('.cjs'));
    const outArg = process.argv.find(x => x.startsWith('--out='));
    if (mode === 'posters') await posters();
    else if (mode === 'frames') console.log((await frames(a, b.split(',').map(Number), outArg ? outArg.slice(6) : path.join(root, 'proof', 'film'))).join('\n'));
  } catch (e) {
    console.log('FAILED', e.stack || e);
  }
  server.close();
  app.exit(0);
});
