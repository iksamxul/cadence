// The page's motion and its few controls. The story is a film (film/): one held
// stage, scrubbed by scroll, loaded after the first paint. The rest uses
// Cadence's own kit (fx/spring.ts): springs sampled into Web Animations,
// transform and opacity only, nothing running at rest. Reduced motion, Calm
// Motion and browsers without WebGL 2 get the still story: the posters and the words.

import { fromResponse, fxEnv, springTo } from 'cadence-kit/fx/spring.ts';
import type { FilmApi } from './film/index.ts';

const root = document.documentElement;
const moving = root.classList.contains('motion');
const calm = () => fxEnv.calm();
// Apple's smooth spring: response 0.5 s, critically damped, so a section settles without overshoot.
const RISE = fromResponse(0.5, 1);

const $ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => from.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => Array.from(from.querySelectorAll<T>(sel));

/* ───────────── Theme and press ───────────── */

function theme(): void {
  const btn = $<HTMLButtonElement>('.theme');
  if (!btn) return;
  const label = () => btn.setAttribute('aria-label', root.dataset.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
  label();
  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    label();
  });
}

function press(): void {
  for (const el of $$('[data-press]')) {
    const up = () => springTo(el, { scale: 1 }, { spring: 'press' });
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      springTo(el, { scale: 0.97 }, { spring: 'press', hold: true });
    });
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }
}

/* ───────────── Liquid glass ───────────── */

// The bar is the app's own liquid glass (cadence-kit/lib/liquidGlass.ts): an
// SVG displacement map shaped like the capsule, run inside backdrop-filter,
// with the rim light baked once. Only Chromium runs SVG filters there; other
// browsers keep the frosted capsule. Loaded once the page has loaded, so the
// first paint never waits on it.
function liquid(): void {
  const bar = $('.bar-in');
  if (!bar) return;
  const start = () => {
    import('cadence-kit/lib/liquidGlass.ts').then(({ canRefract, glass, initGlass }) => {
      if (!canRefract()) return;
      root.classList.add('glass-liquid');
      glass(bar, { mode: 'prism' });
      initGlass();
    }).catch(() => {});
  };
  if (document.readyState === 'complete') setTimeout(start, 0);
  else addEventListener('load', () => setTimeout(start, 0), { once: true });
}

/* ───────────── The film ───────────── */

/** The still story: every chapter's picture and words, nothing held. */
function still(film: HTMLElement): void {
  root.classList.remove('motion');
  // The first picture shows the finished drawing, not the faint one the film draws over.
  for (const s of film.querySelectorAll('.ch-0 source[media]')) s.remove();
}

async function filmBoot(): Promise<void> {
  const film = $('#film');
  if (!film || !moving) return;
  if (!('WebGL2RenderingContext' in window)) return still(film);
  let api: FilmApi | null = null;
  // After the first paint: the poster is the first thing on screen, and the film's
  // set-up (shaders, meshes) never holds it back.
  await new Promise<void>(go => requestAnimationFrame(() => setTimeout(go, 0)));
  try {
    api = (await import('./film/index.ts')).startFilm(film, '');
  } catch {
    api = null;
  }
  if (!api) return still(film);
  const film_ = api;
  const spot = (i: number) => (i === 0 ? 0 : i === 9 ? 0.85 : 0.55);

  // Links to a chapter scroll the film to it; the heading takes focus for keyboard users.
  document.addEventListener('click', e => {
    const a = (e.target as Element).closest?.('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href')!.slice(1);
    const i = film_.indexOf(id);
    if (i < 0) return;
    e.preventDefault();
    film_.go(i, spot(i), !calm());
    history.replaceState(null, '', `#${id}`);
    const h = $<HTMLElement>(`#${id} h1, #${id} h2`);
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
  });
  const fromHash = film_.indexOf(location.hash.slice(1));
  if (fromHash > 0) film_.go(fromHash, spot(fromHash), false);
  // Focus never lands on words that are not in front: Tab brings their chapter forward.
  film.addEventListener('focusin', e => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('.chapter');
    if (!li || li.classList.contains('is-on')) return;
    const i = film_.indexOf(li.id);
    if (i >= 0) film_.go(i, spot(i), false);
  });
}

/* ───────────── Where you are: the bar marks the section, the address follows it ───────────── */

// One page: the bar's links are anchors. As each part passes the middle of the screen,
// its link is marked and the address takes its hash (replaced, so Back still leaves the page).
function spy(): void {
  const links = $$<HTMLAnchorElement>('.nav a[href*="#"]');
  // The film counts as one part (its chapters share one held stage); then each section after it.
  const targets = $$('main > section[id]');
  if (!targets.length || !('IntersectionObserver' in window)) return;
  // The story's chapters and the sections without a link of their own mark nothing.
  const navFor = (id: string) => (links.some(a => a.hash === `#${id}`) ? id : '');
  let current = location.hash.slice(1);
  const io = new IntersectionObserver(
    es => {
      const hit = es.filter(e => e.isIntersecting).pop();
      if (!hit) return;
      const id = (hit.target as HTMLElement).id;
      if (id === current) return;
      current = id;
      history.replaceState(null, '', id === 'film' ? location.pathname + location.search : `#${id}`);
      const on = navFor(id);
      for (const a of links) {
        if (a.hash === `#${on}`) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    },
    { rootMargin: '-48% 0px -50% 0px' }
  );
  for (const t of targets) io.observe(t);
}

/* ───────────── Sections that arrive: they rise in once ───────────── */

function reveals(): void {
  const items = $$('[data-reveal]');
  if (!moving || !('IntersectionObserver' in window)) {
    for (const el of items) el.dataset.shown = '1';
    return;
  }
  const io = new IntersectionObserver(
    entries => {
      const arriving = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement);
      arriving.forEach((el, i) => {
        io.unobserve(el);
        el.dataset.shown = '1';
        springTo(el, { y: 0, opacity: 1 }, { from: { y: 12, opacity: 0 }, spring: RISE, delay: Math.min(240, i * 48) });
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
  );
  for (const el of items) io.observe(el);
}

/* ───────────── The looks: one Stage view, ten looks, dark or light ───────────── */

// Two radio groups (arrow keys, Home and End move and pick). A picked frame is cloned from its
// template, decoded, then crossfaded in by CSS; with reduced motion the CSS swaps it at once.
// When the section comes near, the neighbours of the shown look (both sides, and the other theme) load too.
function looks(): void {
  const root = document.querySelector<HTMLElement>('.looksw');
  if (!root) return;
  const view = root.querySelector<HTMLElement>('.ls-view')!;
  const now = root.querySelector<HTMLElement>('.ls-now')!;
  const tiles = $$<HTMLButtonElement>('.ls-pick [role=radio]', root);
  const modes = $$<HTMLButtonElement>('.ls-theme [role=radio]', root);
  const ids = tiles.map(b => b.dataset.look!);
  const frames = new Map<string, HTMLElement>();
  const shown = view.querySelector<HTMLElement>('.ls-frame');
  if (shown) frames.set(shown.dataset.key!, shown);
  let look = ids[0];
  let mode = 'dark';
  let near = false;
  let turn = 0;

  const frame = (key: string): HTMLElement | null => {
    let f = frames.get(key);
    if (f) return f;
    const t = root.querySelector<HTMLTemplateElement>(`template[data-key="${key}"]`);
    if (!t) return null;
    f = document.createElement('div');
    f.className = 'ls-frame';
    f.dataset.key = key;
    f.append(t.content.cloneNode(true));
    view.append(f);
    frames.set(key, f);
    return f;
  };
  const load = (key: string) => {
    const img = frame(key)?.querySelector('img');
    if (img) img.loading = 'eager';
    return img;
  };
  const neighbours = () => {
    const i = ids.indexOf(look);
    for (const id of [ids[(i + 1) % ids.length], ids[(i - 1 + ids.length) % ids.length]]) load(`${id}-${mode}`);
    load(`${look}-${mode === 'dark' ? 'light' : 'dark'}`);
  };
  const show = async () => {
    const key = `${look}-${mode}`;
    const mine = ++turn;
    const img = load(key);
    if (img) await img.decode().catch(() => undefined);
    if (mine !== turn) return;
    for (const [k, f] of frames) f.classList.toggle('is-on', k === key);
    const b = tiles[ids.indexOf(look)];
    now.replaceChildren(Object.assign(document.createElement('b'), { textContent: b.dataset.name ?? '' }), `, ${mode}. ${b.dataset.glass} glass. ${b.dataset.blurb ?? ''}`);
    if (near) neighbours();
  };
  const radios = (group: HTMLButtonElement[], pick: (b: HTMLButtonElement) => void) => {
    const check = (b: HTMLButtonElement) => {
      for (const x of group) {
        x.setAttribute('aria-checked', String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      }
      pick(b);
    };
    for (const b of group) {
      b.addEventListener('click', () => check(b));
      b.addEventListener('keydown', e => {
        const i = group.indexOf(b);
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        const j = step ? (i + step + group.length) % group.length : e.key === 'Home' ? 0 : e.key === 'End' ? group.length - 1 : -1;
        if (j < 0) return;
        e.preventDefault();
        group[j].focus();
        check(group[j]);
      });
    }
  };
  radios(tiles, b => {
    look = b.dataset.look!;
    void show();
  });
  radios(modes, b => {
    mode = b.dataset.themeVal!;
    root.dataset.themePick = mode;
    void show();
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      es => {
        if (!es.some(e => e.isIntersecting)) return;
        io.disconnect();
        near = true;
        neighbours();
      },
      { rootMargin: '400px 0px' }
    );
    io.observe(root);
  }
}

/* ───────────── The launch film: 60 fps, loads when near, plays once in view, pauses when it leaves ───────────── */

// The browser picks the source by codec (AV1 in WebM, else H.264) and by screen
// (2132 lines on large, dense screens, else 1440). preload="none" until it is near.
// Reduced motion and Calm Motion keep the poster until Play is pressed.
function launch(): void {
  const video = $<HTMLVideoElement>('.launch-video');
  const button = $<HTMLButtonElement>('#launch-play');
  if (!video || !button) return;
  const label = $('span', button);
  const load = () => {
    if (video.preload !== 'auto') video.preload = 'auto';
  };
  const play = async () => {
    load();
    video.currentTime = 0;
    try {
      await video.play();
    } catch {
      return;
    }
  };
  video.addEventListener('playing', () => video.classList.add('is-on'));
  video.addEventListener('ended', () => {
    if (label) label.textContent = 'Play it again';
  });
  button.addEventListener('click', () => void play());
  if (!('IntersectionObserver' in window)) return;
  // Off screen it never plays on: it pauses, and picks up again when back in view.
  new IntersectionObserver(es => {
    const e = es[es.length - 1];
    if (!e.isIntersecting && !video.paused) video.pause();
    else if (e.isIntersecting && video.paused && video.currentTime > 0 && !video.ended) void video.play().catch(() => {});
  }).observe(video);
  if (calm()) {
    if (label) label.textContent = 'Play the launch';
    return;
  }
  const near = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) {
      near.disconnect();
      load();
    }
  }, { rootMargin: '600px 0px' });
  near.observe(video);
  const io = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting && e.intersectionRatio >= 0.6)) {
      io.disconnect();
      void play();
    }
  }, { threshold: [0.6] });
  io.observe(video);
}

if (matchMedia('(pointer: coarse)').matches) root.classList.add('touch');
root.classList.add('motion-ready');
theme();
liquid();
press();
void filmBoot();
spy();
reveals();
looks();
launch();
