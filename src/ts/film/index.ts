// The film: one held stage, a WebGL canvas, the HUD and the chapters' words.
// Scroll sets a target P; a first-order filter (τ 0.07 s) follows it and the
// frame is drawn only while P is still moving, so at rest nothing runs.

import { texture } from './gl.ts';
import { createHud } from './hud.ts';
import { createWorld, sm, seg } from './world.ts';
import type { Figures, Layout } from './world.ts';

declare const __FIGURES__: Figures;

export interface FilmApi {
  /** Scroll to a chapter (its index), at a point through it. */
  go(i: number, t?: number, smooth?: boolean): void;
  /** The chapter index for an element id, or -1. */
  indexOf(id: string): number;
}

interface Tex {
  name: string;
  at: number;
  w: number[];
}
// The Studio and its looks are wanted from the Humanize chapter on; the pill and the orb from Looks.
const TEXTURES: Tex[] = [
  { name: 'studio', at: 4.5, w: [960, 1440, 1920] },
  { name: 'look-light', at: 5.5, w: [960, 1440, 1920] },
  { name: 'look-liquid', at: 5.5, w: [960, 1440, 1920] },
  { name: 'look-sharp', at: 5.5, w: [960, 1440, 1920] },
  { name: 'look-brass', at: 5.5, w: [960, 1440, 1920] },
  { name: 'pill', at: 6.5, w: [380, 760] },
  { name: 'orb', at: 6.5, w: [88, 176] }
];

export function startFilm(film: HTMLElement, base: string): FilmApi | null {
  const stage = film.querySelector<HTMLElement>('.film-stage')!;
  const canvas = film.querySelector<HTMLCanvasElement>('.film-canvas')!;
  const hudRoot = film.querySelector<HTMLElement>('.hud')!;
  const items = [...film.querySelectorAll<HTMLElement>('.chapter')];
  const copies = items.map(li => li.querySelector<HTMLElement>('.ch-copy')!);
  const chapters = items.map(li => ({ name: li.dataset.name ?? '', len: Number(li.dataset.len) || 1 }));
  const total = chapters.reduce((a, c) => a + c.len, 0);
  const starts: number[] = [];
  chapters.reduce((a, c) => (starts.push(a), a + c.len), 0);

  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let world: ReturnType<typeof createWorld>;
  try {
    world = createWorld(gl, __FIGURES__);
  } catch {
    return null;
  }
  const hud = createHud(hudRoot, chapters);
  const query = new URLSearchParams(location.search);
  const poster = query.has('poster');

  /* Layout. */
  const L: Layout & { center: boolean } = { w: 1, h: 1, css: 1, cssH: 1, wide: true, center: poster && query.get('poster') !== 'shift' };
  const measure = () => {
    L.css = stage.clientWidth;
    L.cssH = stage.clientHeight;
    // Live: up to 2 device pixels per CSS pixel and about 5 million pixels in all, so a dense screen stays sharp and a
    // large one stays at 60 fps. A poster is drawn at the full density it is asked for.
    const dpr = poster ? window.devicePixelRatio || 1 : Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(5e6 / Math.max(1, L.css * L.cssH)));
    L.w = Math.max(1, Math.round(L.css * dpr));
    L.h = Math.max(1, Math.round(L.cssH * dpr));
    L.wide = L.css >= 900 && L.css / L.cssH >= 1.15;
    if (canvas.width !== L.w || canvas.height !== L.h) {
      canvas.width = L.w;
      canvas.height = L.h;
    }
    hud.resize();
  };

  /* Scroll → P. */
  const targetP = (): number => {
    const r = film.getBoundingClientRect();
    const range = film.offsetHeight - stage.offsetHeight;
    const s = (Math.min(Math.max(-r.top / Math.max(1, range), 0), 1)) * total;
    let i = 0;
    while (i < chapters.length - 1 && s >= starts[i + 1]) i++;
    return Math.min(chapters.length, i + (s - starts[i]) / chapters[i].len);
  };

  /* The chapters' words: each holds for its chapter and hands off at the seams. */
  const shown = copies.map(() => ({ o: '', t: '', on: false }));
  const words = (P: number) => {
    const last = copies.length - 1;
    copies.forEach((el, i) => {
      const inn = i === 0 ? 1 : sm(seg(P, i + 0.02, i + 0.12));
      const out = i === last ? 0 : sm(seg(P, i + 0.86, i + 0.96));
      const o = Math.max(0, inn - out);
      const y = (1 - inn) * 24 - out * 24;
      const os = o <= 0.002 ? '0' : o >= 0.998 ? '1' : o.toFixed(3);
      const ts = `translate3d(0,${y.toFixed(1)}px,0)`;
      const c = shown[i];
      if (os !== c.o) {
        el.style.opacity = os;
        c.o = os;
      }
      if (os !== '0' && ts !== c.t) {
        el.style.transform = ts;
        c.t = ts;
      }
      const on = o > 0.5;
      if (on !== c.on) {
        items[i].classList.toggle('is-on', on);
        c.on = on;
      }
    });
  };

  /* Textures, fetched as the story nears them. */
  const asked = new Set<string>();
  const want = (t: Tex) => {
    if (asked.has(t.name)) return;
    asked.add(t.name);
    const need = (L.w * 0.8) / (t.name === 'pill' || t.name === 'orb' ? 4 : 1);
    const w = t.w.find(x => x >= need) ?? t.w[t.w.length - 1];
    const img = new Image();
    img.decoding = 'async';
    img.src = `${base}img/${t.name}-${w}.webp`;
    img
      .decode()
      .then(() => {
        world.addTexture(t.name, texture(gl, img));
        dirty = true;
        kick();
      })
      .catch(() => asked.delete(t.name));
  };
  const fetchNear = (P: number) => {
    for (const t of TEXTURES) if (P >= t.at) want(t);
  };

  /* The loop. */
  let P = targetP();
  let intro = P < 0.02 && !poster ? 0 : 1;
  let introStart = -1;
  let dirty = true;
  let raf = 0;
  let last = 0;
  let shownCanvas = false;
  let visible = true;
  // A frame asked for by the proof or the poster tool holds the film until the page is reloaded.
  let held = false;

  const render = () => {
    const f = world.draw(P, intro, L);
    hud.update(f, world, L, P);
    words(P);
    if (!shownCanvas) {
      shownCanvas = true;
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
    }
  };
  const frame = (now: number) => {
    raf = 0;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    const target = targetP();
    const k = 1 - Math.exp(-dt / 0.07);
    const before = P;
    P = Math.abs(target - P) < 0.0004 ? target : P + (target - P) * k;
    if (intro < 1) {
      if (introStart < 0) introStart = now;
      intro = Math.min(1, (now - introStart) / 1700);
    }
    fetchNear(P);
    if (held) return;
    if (visible && (dirty || P !== before || intro < 1)) {
      dirty = false;
      render();
    }
    if (P !== target || intro < 1 || dirty) raf = requestAnimationFrame(frame);
    else last = 0;
  };
  const kick = () => {
    if (!raf && !poster) raf = requestAnimationFrame(frame);
  };

  measure();
  window.addEventListener('scroll', kick, { passive: true });
  new ResizeObserver(() => {
    measure();
    dirty = true;
    kick();
  }).observe(stage);
  new IntersectionObserver(es => {
    visible = es[es.length - 1].isIntersecting;
    if (visible) {
      dirty = true;
      kick();
    }
  }).observe(film);
  kick();
  // Once the page is idle, fetch the Studio so it is ready long before it is needed.
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1200));
  window.addEventListener('load', () => idle(() => want(TEXTURES[0])), { once: true });

  const go = (i: number, t = 0.5, smooth = true) => {
    const range = film.offsetHeight - stage.offsetHeight;
    const top = film.getBoundingClientRect().top + window.scrollY;
    const s = (starts[i] + t * chapters[i].len) / total;
    window.scrollTo({ top: Math.round(top + s * range), behavior: smooth ? 'smooth' : 'auto' });
  };

  const indexOf = (id: string) => items.findIndex(li => li.id === id);

  // For the proof and the poster tool: where the film is, whether it is still moving, and a frame on demand.
  Object.assign(window, {
    __film: {
      go,
      indexOf,
      P: () => P,
      moving: () => raf !== 0,
      ready: () => TEXTURES.every(t => world.has(t.name)),
      preload: () => TEXTURES.forEach(want),
      frame(p: number, i = 1) {
        held = true;
        measure();
        P = p;
        intro = i;
        render();
      }
    }
  });

  return { go, indexOf };
}
