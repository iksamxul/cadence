// The scroll story. Each scene is a tall section whose stage holds on screen while the
// page scrolls through it; how far through it the page is (in beats) drives transforms
// and opacity only, through one easing curve. The figures follow the scroll through a
// short first-order filter, so they glide rather than jump, and settle exactly: when
// nothing is moving, no frame is requested. Reduced motion and Calm Motion never start
// any of this; the page is then a still, complete column.

/** One easing family for the whole page: smoothstep, with ease-out for single parts. */
export const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where the page is in a scene: beat `i`, and `t`, how far it has handed off to beat i + 1 (0 to 1). */
export interface Mix {
  i: number;
  t: number;
}
/** Each beat holds for the first 40% of its scroll, then hands off over the rest. */
export function mixAt(p: number, beats: number): Mix {
  const i = Math.min(beats - 1, Math.floor(p));
  if (i >= beats - 1) return { i: beats - 1, t: 0 };
  return { i, t: ease((p - i - 0.4) / 0.6) };
}

export interface SceneSpec {
  el: HTMLElement;
  beats: number;
  /** The media query under which this scene holds; outside it the scene is still. */
  query: string;
  /** p: beats through the scene (0 to beats - 1); enter: 0 as its top meets the bottom of the screen, 1 at the top. */
  update(p: number, enter: number): void;
  /** Back to the still page. */
  reset(): void;
  /** The scene's size changed (cached measures). */
  measure?(): void;
}

interface Live extends SceneSpec {
  mq: MediaQueryList;
  p: number;
  e: number;
  tp: number;
  te: number;
  on: boolean;
}

const scenes: Live[] = [];
let raf = 0;
let last = 0;
let vh = innerHeight;

/** Text beats: the current one hands off to the next, lifting away as the next rises in. */
export function beatText(items: HTMLElement[], m: Mix): void {
  items.forEach((el, k) => {
    let o = 0;
    let y = k < m.i ? -24 : 24;
    // One at a time: the current beat is gone by the middle of the hand-off, the next arrives after it.
    if (k === m.i) {
      o = 1 - ease(m.t / 0.5);
      y = -24 * ease(m.t / 0.5);
    } else if (k === m.i + 1) {
      o = ease((m.t - 0.5) / 0.5);
      y = 24 * (1 - o);
    }
    // Text stays readable to assistive technology: only its opacity goes, never its visibility.
    write(el, o, `translate3d(0, ${y.toFixed(2)}px, 0)`, false);
  });
}

const cache = new WeakMap<HTMLElement, string>();
/** Writes opacity and transform only when they change. */
export function write(el: HTMLElement, opacity: number | null, transform: string | null, hide = true): void {
  const key = `${opacity === null ? '' : opacity.toFixed(3)}|${transform ?? ''}`;
  if (cache.get(el) === key) return;
  cache.set(el, key);
  if (opacity !== null) {
    el.style.opacity = opacity.toFixed(3);
    if (hide) el.style.visibility = opacity < 0.002 ? 'hidden' : '';
  }
  if (transform !== null) el.style.transform = transform;
}
export function clear(els: Iterable<HTMLElement>): void {
  for (const el of els) {
    cache.delete(el);
    el.style.opacity = '';
    el.style.visibility = '';
    el.style.transform = '';
  }
}

function targets(): void {
  for (const s of scenes) {
    const on = s.mq.matches;
    if (on !== s.on) {
      s.on = on;
      if (!on) s.reset();
      else s.measure?.();
    }
    if (!on) continue;
    const r = s.el.getBoundingClientRect();
    s.tp = clamp(-r.top / (0.8 * vh), 0, s.beats - 1);
    s.te = clamp(1 - r.top / vh, 0, 1);
  }
}

function frame(now: number): void {
  raf = 0;
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  // A short first-order filter: about 90% of the way in a quarter of a second.
  const k = 1 - Math.exp(-dt / 0.11);
  let moving = false;
  for (const s of scenes) {
    if (!s.on) continue;
    const near = s.te > 0 && s.tp < s.beats - 1 + 1e-6;
    const dp = s.tp - s.p;
    const de = s.te - s.e;
    if (Math.abs(dp) < 0.0006 && Math.abs(de) < 0.0006) {
      if (dp === 0 && de === 0) continue;
      s.p = s.tp;
      s.e = s.te;
    } else {
      s.p += dp * k;
      s.e += de * k;
      moving = true;
    }
    if (near || s.e > 0) s.update(s.p, s.e);
  }
  if (moving) raf = requestAnimationFrame(frame);
  else last = 0;
}

function kick(): void {
  targets();
  if (!raf) raf = requestAnimationFrame(frame);
}

export function addScene(spec: SceneSpec): void {
  const mq = matchMedia(spec.query);
  const s: Live = { ...spec, mq, p: 0, e: 0, tp: 0, te: 0, on: false };
  scenes.push(s);
}

/** Starts the story: one passive scroll listener, the scenes placed at once where the page already is. */
export function startScenes(): void {
  vh = innerHeight;
  targets();
  for (const s of scenes) {
    if (!s.on) continue;
    s.measure?.();
    s.p = s.tp;
    s.e = s.te;
    s.update(s.p, s.e);
  }
  addEventListener('scroll', kick, { passive: true });
  addEventListener('resize', () => {
    vh = innerHeight;
    for (const s of scenes) if (s.on) s.measure?.();
    kick();
  });
}

/** The scroll position at which a scene shows beat `k` fully. */
export function scrollToBeat(el: HTMLElement, k: number): void {
  const top = el.getBoundingClientRect().top + scrollY;
  scrollTo({ top: top + k * 0.8 * innerHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** For the proof: whether any scene is still moving. */
(window as unknown as { __scenes: () => boolean }).__scenes = () => raf !== 0;
