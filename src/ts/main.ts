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
const RISE = fromResponse(0.5, 0.86);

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
  film.querySelector('.ch-0 source')?.remove();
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
        springTo(el, { y: 0, opacity: 1 }, { from: { y: 24, opacity: 0 }, spring: RISE, delay: Math.min(160, i * 32) });
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
  );
  for (const el of items) io.observe(el);
}

/* ───────────── The launch film: loads near, plays once in view, again on request ───────────── */

function launch(): void {
  const video = $<HTMLVideoElement>('.launch-video');
  const button = $<HTMLButtonElement>('#launch-play');
  if (!video || !button) return;
  const label = $('span', button);
  let loaded = false;
  const load = () => {
    if (loaded) return;
    loaded = true;
    const src = video.dataset.src;
    if (src) video.src = src;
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
  if (calm()) {
    if (label) label.textContent = 'Play the launch';
    return;
  }
  if (!('IntersectionObserver' in window)) return;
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
reveals();
launch();
