// Builds the site into docs/ (what GitHub Pages serves).
//
//   node tools/build.mjs
//
// It compiles the page's script with Cadence's own motion kit and rate dial,
// taken from one commit of the product repository (never from files being
// edited there): `git archive <rev>` of src/renderer and src/shared into
// .cache/. The commit is the one the captures were taken from, named in
// src/klick-rev.txt (or KLICK_REV), so the live dial and the pictures agree.
// The product repository is ../../Klick next to this one, or KLICK.
// esbuild comes from that repository's node_modules; this site adds no
// dependency of its own.

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const klick = path.resolve(process.env.KLICK || path.join(root, '..', '..', 'Klick'));
const out = path.join(root, 'docs');
const BASE = '/cadence/';
const esbuild = createRequire(path.join(klick, 'package.json'))('esbuild');

const hash = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 10);
const write = (rel, data) => {
  const file = path.join(out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
};

/* ───────────── The product's source at its last commit ───────────── */

const wanted = (process.env.KLICK_REV || fs.readFileSync(path.join(root, 'src', 'klick-rev.txt'), 'utf8')).trim();
const full = execFileSync('git', ['-C', klick, 'rev-parse', '--verify', `${wanted}^{commit}`], { encoding: 'utf8' }).trim();
const rev = full.slice(0, 7);
const snap = path.join(root, '.cache', `klick-${rev}`);
if (!fs.existsSync(path.join(snap, 'src', 'renderer'))) {
  fs.mkdirSync(snap, { recursive: true });
  // tar runs inside the folder with a bare file name, so no drive letter reaches it.
  execFileSync('git', ['-C', klick, 'archive', '--format=tar', '-o', path.join(snap, 'src.tar'), full, 'src/renderer', 'src/shared']);
  execFileSync('tar', ['-xf', 'src.tar'], { cwd: snap });
  fs.rmSync(path.join(snap, 'src.tar'));
}
const kit = path.join(snap, 'src', 'renderer');
const shared = path.join(snap, 'src', 'shared');
console.log(`Cadence source: ${klick} at ${rev}`);

/* ───────────── Clean output (images, video, icons and og.jpg are made by tools/encode.cjs and kept) ───────────── */

// One page: index.html (and 404.html). Folders a build once wrote for other pages are cleared too.
for (const name of fs.readdirSync(out, { withFileTypes: true })) {
  if (name.isDirectory() && !['img', 'fonts'].includes(name.name)) fs.rmSync(path.join(out, name.name), { recursive: true });
  if (name.isFile() && /^(site-[0-9a-f]+\.css|index\.html|404\.html)$/.test(name.name)) fs.rmSync(path.join(out, name.name));
}

/* ───────────── CSS: the product's tokens, motion kit and instruments, then the site ───────────── */

/** Top-level blocks of a stylesheet, comments kept with the block that follows them. */
function blocks(css) {
  const list = [];
  let i = 0;
  let start = 0;
  while (i < css.length) {
    if (css.startsWith('/*', i)) {
      i = css.indexOf('*/', i + 2) + 2;
      continue;
    }
    if (css[i] === '{') {
      let depth = 1;
      i++;
      while (i < css.length && depth) {
        if (css.startsWith('/*', i)) {
          i = css.indexOf('*/', i + 2) + 2;
          continue;
        }
        if (css[i] === '{') depth++;
        else if (css[i] === '}') depth--;
        i++;
      }
      list.push(css.slice(start, i));
      start = i;
      continue;
    }
    if (css[i] === ';' && !css.slice(start, i).includes('{')) {
      list.push(css.slice(start, i + 1));
      start = i + 1;
    }
    i++;
  }
  return list;
}

const selectorOf = block => block.replace(/\/\*[\s\S]*?\*\//g, '').trim().split('{')[0].trim();
const tokens = blocks(fs.readFileSync(path.join(kit, 'styles', 'tokens.css'), 'utf8'))
  // The site declares its own faces (Latin only, shown while loading); the other six looks are not on the page.
  .filter(b => !/^@font-face/.test(selectorOf(b)) && !/data-look=/.test(selectorOf(b)))
  .join('');
for (const need of ['--bg-canvas', '--ink-1', '--accent', '--dial-face-1', '--ease-spring', 'html[data-theme="light"]', 'html.calm-motion']) {
  if (!tokens.includes(need)) throw new Error(`tokens.css no longer has ${need}; the site's colours would be missing`);
}
// The bar is the app's liquid glass: glass.css, less its popover and toast rules.
const glassRules = blocks(fs.readFileSync(path.join(kit, 'styles', 'glass.css'), 'utf8'))
  .filter(b => !/\.(pop|toast)\b/.test(selectorOf(b)))
  .join('');
const cssSource = [
  `/* Cadence ${rev}: tokens.css (Mercury Frost), glass.css (less popovers and toasts), fx.css */`,
  tokens,
  glassRules,
  fs.readFileSync(path.join(kit, 'fx', 'fx.css'), 'utf8'),
  fs.readFileSync(path.join(root, 'src', 'styles', 'site.css'), 'utf8')
].join('\n');
const css = (await esbuild.transform(cssSource, { loader: 'css', minify: true, target: ['chrome110', 'firefox115', 'safari16'] })).code;
const cssName = `site-${hash(css)}.css`;
write(cssName, css);

/* ───────────── Figures the film shows, computed by the app's own code ───────────── */

// The timing curves and the 90% band of gaps come from the Humanize tab's own
// computeCurve, run here on the default profile, so every figure is the app's.
const figEntry = path.join(root, '.cache', 'figures-entry.ts');
fs.mkdirSync(path.dirname(figEntry), { recursive: true });
fs.writeFileSync(figEntry, `
import { computeCurve } from ${JSON.stringify(path.join(kit, 'studio', 'tabs', 'humanize', 'curve.ts').replace(/\\/g, '/'))};
import { defaultHumanize } from ${JSON.stringify(path.join(shared, 'model.ts').replace(/\\/g, '/'))};
export function figures() {
  const base = defaultHumanize().interval;
  const kinds = {};
  for (const kind of ['uniform', 'gaussian', 'lognormal', 'pink', 'custom', 'exgauss', 'weibull']) {
    const d = computeCurve({ ...base, kind }, 1);
    const src = d.curve ?? d.hist;
    const n = 72, ys = [];
    for (let i = 0; i < n; i++) {
      const f = (i / (n - 1)) * (src.length - 1), k = Math.floor(f), w = f - k;
      ys.push(src[k] * (1 - w) + (src[Math.min(src.length - 1, k + 1)] ?? 0) * w);
    }
    const peak = Math.max(...ys) || 1;
    kinds[kind] = { lo: d.lo, hi: d.hi, ys: ys.map(y => Math.round((y / peak) * 1000) / 1000), p05: d.p05, p95: d.p95, mean: d.mean };
  }
  return { kind: base.kind, kinds };
}
`);
const figOut = path.join(root, '.cache', 'figures.mjs');
await esbuild.build({ entryPoints: [figEntry], outfile: figOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'warning', plugins: [{
  name: 'no-vite-glob-fig',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, args => {
      const src = fs.readFileSync(args.path, 'utf8');
      if (!src.includes('import.meta.glob')) return undefined;
      return { contents: src.replace(/import\.meta\.glob(?:<[^>]*>)?\((?:[^()]|\([^()]*\))*\)/g, '({})'), loader: 'ts' };
    });
  }
}] });
const figures = (await import(`${pathToFileURL(figOut).href}?t=${Date.now()}`)).figures();
console.log(`Figures: default ${figures.kind}, 90% of gaps ${figures.kinds[figures.kind].p05.toFixed(3)}–${figures.kinds[figures.kind].p95.toFixed(3)} of the base gap`);

/* ───────────── Script: the page, and the film as its own chunk ───────────── */

const js = await esbuild.build({
  entryPoints: { main: path.join(root, 'src', 'ts', 'main.ts') },
  outdir: path.join(out, 'js'),
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: ['chrome110', 'firefox115', 'safari16'],
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  alias: { 'cadence-kit': kit, 'cadence-shared': shared },
  define: { __FIGURES__: JSON.stringify(figures) },
  // The kit's own stylesheet imports are already in the page's one stylesheet.
  loader: { '.css': 'empty' },
  // import.meta.glob is Vite's. The kit uses it for optional layers (lens glass, edge light) that "simply do
  // nothing" when absent, so on the site each glob is an empty set and those layers fall back to plain styles.
  plugins: [{
    name: 'no-vite-glob',
    setup(b) {
      b.onLoad({ filter: /\.ts$/ }, args => {
        const src = fs.readFileSync(args.path, 'utf8');
        if (!src.includes('import.meta.glob')) return undefined;
        return { contents: src.replace(/import\.meta\.glob(?:<[^>]*>)?\((?:[^()]|\([^()]*\))*\)/g, '({})'), loader: 'ts' };
      });
    }
  }],
  metafile: true,
  legalComments: 'none',
  logLevel: 'warning'
});
const mainJs = Object.keys(js.metafile.outputs).find(f => /\/main-[A-Z0-9]+\.js$/i.test(f));
const mainName = path.basename(mainJs);

/* ───────────── HTML ───────────── */

const images = JSON.parse(fs.readFileSync(path.join(root, 'src', 'images.json'), 'utf8'));
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const srcsetOf = (list, rootUrl) => list.map(f => `${rootUrl}${f.file} ${f.w}w`).join(', ');
/** AVIF and WebP sources at every width the encoder wrote; the browser picks by format, layout width and density. */
function sources(m, sizes, rootUrl, media = '') {
  const at = media ? ` media="${esc(media)}"` : '';
  return `<source type="image/avif" srcset="${srcsetOf(m.avif, rootUrl)}" sizes="${esc(sizes)}"${at}><source type="image/webp" srcset="${srcsetOf(m.webp, rootUrl)}" sizes="${esc(sizes)}"${at}>`;
}

/** A picture: AVIF, then WebP, then the JPEG (or PNG) fallback in the img. `bare` leaves out the <picture>, for one the page already opened. */
function img(name, sizes, alt, loading = 'lazy', cls = '', rootUrl = '', bare = false) {
  const m = images[name];
  if (!m?.avif) throw new Error(`no image named ${name}; run tools/encode.py`);
  const fallback = m.fallback;
  const attrs = [
    `src="${rootUrl}${fallback.file}"`,
    `width="${m.w}" height="${m.h}"`,
    `alt="${esc(alt)}"`,
    loading === 'eager' ? 'fetchpriority="high"' : 'loading="lazy"',
    'decoding="async"',
    `data-img="${name}"`,
    cls ? `class="${cls}"` : ''
  ].filter(Boolean);
  const tag = `${sources(m, sizes, rootUrl)}<img ${attrs.join(' ')}>`;
  return bare ? tag : `<picture>${tag}</picture>`;
}

/** The launch film: its poster, then a video whose sources the browser picks by codec and screen. Nothing loads until it is near. */
function video(name, label, rootUrl) {
  const v = images[name];
  const pick = (codec, h) => v.variants.find(x => x.codec === codec && x.h === h);
  const heights = [...new Set(v.variants.map(x => x.h))].sort((a, b) => b - a);
  const big = '(min-width: 1200px) and (min-resolution: 1.5dppx), (min-width: 2000px)';
  const type = x => x.codec === 'av1' ? 'video/webm; codecs=&quot;av01.0.13M.08&quot;' : `video/mp4; codecs=&quot;avc1.6400${x.h > 1600 ? '34' : '33'}&quot;`;
  const list = [];
  heights.forEach((h, i) => {
    for (const codec of ['av1', 'h264']) {
      const x = pick(codec, h);
      if (x) list.push(`<source src="${rootUrl}${x.file}" type="${type(x)}"${i < heights.length - 1 ? ` media="${big}"` : ''}>`);
    }
  });
  const small = pick('h264', heights[heights.length - 1]);
  const poster = img(`${name}-poster`, '(min-width: 1500px) 960px, (min-width: 1000px) 66vw, calc(100vw - 32px)', 'The Studio once its launch sequence has finished', 'lazy', 'launch-poster', rootUrl);
  return `${poster}<video class="launch-video" width="${small.w}" height="${small.h}" muted playsinline preload="none" disablepictureinpicture disableremoteplayback aria-label="${esc(label)}">${list.join('')}</video>`;
}

const klickDate = execFileSync('git', ['-C', klick, 'show', '-s', '--format=%cd', '--date=format:%d %B %Y', full], { encoding: 'utf8' }).trim().replace(/^0/, '');

function render(file, { abs = false, rootUrl = '' } = {}) {
  let html = fs.readFileSync(path.join(root, 'src', file), 'utf8');
  html = html.replace(/<!--include:([a-z]+)-->/g, (_, part) => fs.readFileSync(path.join(root, 'src', 'partials', `${part}.html`), 'utf8').trimEnd());
  html = html.replaceAll('<!--rev:short-->', `<code>${rev}</code>`).replaceAll('<!--rev:date-->', klickDate);
  html = html.replaceAll('%ROOT%', rootUrl);
  const sizesOf = {};
  html = html.replace(/<!--img:([^|>]+)\|([^|>]*)\|([^|>]*)(?:\|([^|>]*))?(?:\|([^|>]*))?(?:\|(bare))?-->/g, (_, name, sizes, alt, loading, cls, bare) => {
    sizesOf[name] ??= sizes;
    return img(name, sizes, alt, loading || 'lazy', cls || '', rootUrl, Boolean(bare));
  });
  // A <source> for a <picture>: another image for a media query (the film's faint first frame).
  html = html.replace(/<!--source:([^|>]+)\|([^|>]*)\|([^|>]*)-->/g, (_, name, sizes, media) => {
    const m = images[name];
    if (!m?.avif) throw new Error(`no image named ${name}; run tools/encode.py`);
    sizesOf[name] ??= sizes;
    return sources(m, sizes, rootUrl, media);
  });
  html = html.replace(/<!--preload:([^|>]+?)(?:\|([^>]+?))?-->/g, (_, name, media) => {
    const m = images[name];
    return `<link rel="preload" as="image" type="image/avif" imagesrcset="${srcsetOf(m.avif, rootUrl)}" imagesizes="${esc(sizesOf[name] ?? '100vw')}"${media ? ` media="${esc(media)}"` : ''} fetchpriority="high">`;
  });
  html = html.replace(/<!--video:([^|]+)\|([^>]*?)-->/g, (_, name, label) => video(name, label, rootUrl));
  html = html.replace('<!--css-->', `<link rel="stylesheet" href="${rootUrl}${cssName}">`);
  html = html.replace('<!--css:abs-->', `<link rel="stylesheet" href="${BASE}${cssName}">`);
  html = html.replace('<!--js-->', `<script type="module" src="${rootUrl}js/${mainName}"></script>`);
  if (abs) html = html.replace('<g class="lost-ticks"></g>', `<g class="lost-ticks">${ticks()}</g>`);
  if (/<!--(img|video|preload|source|css|js|include|rev)\b|%ROOT%/.test(html)) throw new Error(`${file}: a placeholder was left unfilled`);
  // A content security policy that holds the page to its own files: the one inline script is allowed by its hash.
  const hashes = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ');
  html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
  return html;
}

/** The rate ruler's graduation, 0.01 to 10,000 on a log scale, for the 404 page (the live page draws its own). */
function ticks() {
  const parts = [];
  for (let d = -2; d <= 4; d++) {
    for (let k = 1; k <= 9; k++) {
      const v = Math.log10(k) + d;
      if (v > 4 + 1e-9) break;
      const x = (((v + 2) / 6) * 1000).toFixed(1);
      parts.push(`<line class="${k === 1 ? 't t-major' : 't'}" x1="${x}" x2="${x}" y1="0" y2="${k === 1 ? 16 : k === 5 ? 11 : 7}" vector-effect="non-scaling-stroke"/>`);
    }
  }
  return parts.join('');
}

write('index.html', render('index.html'));
write('404.html', render('404.html', { abs: true, rootUrl: BASE }));


/* ───────────── Fonts, icons and the small files Pages needs ───────────── */

const fontsFrom = path.join(kit, 'assets', 'fonts');
for (const f of ['Geist-Latin.woff2', 'GeistMono-Latin.woff2', 'BigShouldersDisplay-Latin.woff2', 'OFL-Geist.txt', 'OFL-GeistMono.txt', 'OFL-BigShouldersDisplay.txt']) {
  write(path.join('fonts', f), fs.readFileSync(path.join(fontsFrom, f)));
}
write('favicon.svg', fs.readFileSync(path.join(root, 'src', 'favicon.svg')));

/** favicon.ico: the product's own icon (assets/icon.ico), keeping its 16, 32 and 48 pixel entries. */
function smallIco(buf) {
  const count = buf.readUInt16LE(4);
  const keep = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    const size = buf[o] || 256;
    if ([16, 32, 48].includes(size)) keep.push({ dir: buf.subarray(o, o + 16), data: buf.subarray(buf.readUInt32LE(o + 12), buf.readUInt32LE(o + 12) + buf.readUInt32LE(o + 8)) });
  }
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(keep.length, 4);
  let offset = 6 + keep.length * 16;
  const dirs = keep.map(k => {
    const d = Buffer.from(k.dir);
    d.writeUInt32LE(offset, 12);
    offset += k.data.length;
    return d;
  });
  return Buffer.concat([head, ...dirs, ...keep.map(k => k.data)]);
}
write('favicon.ico', smallIco(execFileSync('git', ['-C', klick, 'show', `${full}:assets/icon.ico`], { maxBuffer: 1 << 24 })));

write('site.webmanifest', JSON.stringify({
  name: 'Cadence',
  short_name: 'Cadence',
  start_url: BASE,
  scope: BASE,
  display: 'browser',
  background_color: '#07090d',
  theme_color: '#07090d',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }
  ]
}, null, 1) + '\n');
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: https://iksamxul.github.io${BASE}sitemap.xml\n`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://iksamxul.github.io${BASE}</loc></url></urlset>\n`);
// Pages serves the folder as it is: no Jekyll pass.
write('.nojekyll', '');

fs.writeFileSync(path.join(root, '.cache', 'build-info.json'), JSON.stringify({ klick: rev, css: cssName, js: Object.keys(js.metafile.outputs).filter(f => f.endsWith('.js')).map(f => [path.basename(f), js.metafile.outputs[f].bytes]) }, null, 1));
const jsSizes = Object.entries(js.metafile.outputs).filter(([f]) => f.endsWith('.js')).map(([f, o]) => `${path.basename(f)} ${(o.bytes / 1024).toFixed(1)} KiB`);
console.log(`docs/${cssName} ${(css.length / 1024).toFixed(1)} KiB; ${jsSizes.join('; ')}`);
