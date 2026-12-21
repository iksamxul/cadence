// The page's motion and its few controls. The scroll story is in scenes.ts; the
// rest comes from Cadence's own kit (fx/spring.ts): springs sampled into Web
// Animations, transform and opacity only, every animation interruptible, and
// nothing running at rest. Reduced motion and Calm Motion leave a still page.

import { fromResponse, fxEnv, springTo } from 'cadence-kit/fx/spring.ts';
import { addScene, beatText, clamp, clear, ease, lerp, mixAt, scrollToBeat, startScenes, write } from './scenes.ts';
import type { LiveDial } from './dial.ts';

const root = document.documentElement;
const moving = root.classList.contains('motion');
const calm = () => fxEnv.calm();
const RISE = fromResponse(0.5, 0.86);
const HEAVY = fromResponse(0.62, 0.8);

const $ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => from.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => Array.from(from.querySelectorAll<T>(sel));

/** Where a scene holds (site.css uses the same queries). */
const HERO_Q = '(min-width: 1000px) and (min-height: 640px)';
const SCENE_Q = '(min-width: 1000px) and (min-height: 640px), (max-width: 999px) and (min-height: 720px)';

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

/* ───────────── The sight: tick rings drawn once ───────────── */

function rings(): void {
  const NS = 'http://www.w3.org/2000/svg';
  for (const svg of $$<SVGSVGElement>('.sight-ring')) {
    for (let i = 0; i < 120; i++) {
      const major = i % 10 === 0;
      const a = (i / 120) * Math.PI * 2;
      const r0 = major ? 92 : 95;
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', (Math.cos(a) * r0).toFixed(2));
      line.setAttribute('y1', (Math.sin(a) * r0).toFixed(2));
      line.setAttribute('x2', (Math.cos(a) * 98).toFixed(2));
      line.setAttribute('y2', (Math.sin(a) * 98).toFixed(2));
      if (major) line.setAttribute('class', 'major');
      svg.append(line);
    }
  }
}

/* ───────────── One: the hero and its dial ───────────── */

let live: LiveDial | null = null;

function hero(): void {
  const el = $('#top');
  if (!el) return;
  const beats = $$('.hero-beats > .beat', el);
  const rates = beats.map(b => Number(b.dataset.cps || 10));
  const ring = $('.hero-dial .sight-ring', el);
  const cue = $('.scroll-cue span', el);
  let handAt = 0;
  addScene({
    el,
    beats: beats.length,
    query: HERO_Q,
    update(p) {
      const m = mixAt(p, beats.length);
      beatText(beats, m);
      // The needle sweeps the scale in the scroll's time, in log space, like the dial's own scale.
      const a = Math.log10(rates[m.i]);
      const b = Math.log10(rates[Math.min(rates.length - 1, m.i + 1)]);
      const cps = Math.pow(10, lerp(a, b, m.t));
      if (live) {
        if (live.inHand()) {
          if (Math.abs(p - handAt) > 0.6) live.release();
        } else {
          handAt = p;
          live.follow(Number(cps.toPrecision(3)));
        }
      }
      if (ring) write(ring, null, `rotate(${(p * 18).toFixed(2)}deg)`);
      if (cue) write(cue, null, `translate3d(0, ${(p * 9.33).toFixed(2)}px, 0)`);
    },
    reset() {
      clear(beats);
      if (ring) clear([ring]);
    }
  });
  if (!moving) return;
  // The opening: the brackets close on the dial and the copy settles, once.
  const brackets = $$('.hero-dial .bk', el);
  const out = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  brackets.forEach((b, i) => {
    springTo(b, { x: 0, y: 0, opacity: 1 }, { from: { x: out[i][0] * 28, y: out[i][1] * 28, opacity: 0 }, spring: HEAVY, delay: 120 });
  });
  const intro = $('.hero-intro', el);
  if (intro) for (const [i, c] of Array.from(intro.children).entries()) springTo(c as HTMLElement, { y: 0 }, { from: { y: 16 }, spring: RISE, delay: i * 40 });
}

/** The dial tilts a few degrees toward the pointer, like an object on a desk; never while it is being turned. */
function tilt(): void {
  const box = $('.hero-dial');
  const t = $('.dial-tilt');
  if (!box || !t || !moving || !matchMedia('(pointer: fine)').matches) return;
  let tx = 0, ty = 0, x = 0, y = 0, raf = 0, last = 0, held = false;
  const step = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const k = 1 - Math.exp(-dt / 0.16);
    x += (tx - x) * k;
    y += (ty - y) * k;
    if (Math.abs(tx - x) < 0.01 && Math.abs(ty - y) < 0.01) {
      x = tx;
      y = ty;
      last = 0;
    } else raf = requestAnimationFrame(step);
    write(t, null, `rotateX(${x.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)`);
  };
  const go = () => {
    if (!raf) raf = requestAnimationFrame(step);
  };
  box.addEventListener('pointermove', e => {
    if (held) return;
    const r = t.getBoundingClientRect();
    const px = clamp((e.clientX - r.left) / r.width, 0, 1) - 0.5;
    const py = clamp((e.clientY - r.top) / r.height, 0, 1) - 0.5;
    tx = -py * 7;
    ty = px * 9;
    go();
  });
  const rest = () => {
    tx = 0;
    ty = 0;
    go();
  };
  box.addEventListener('pointerleave', rest);
  t.addEventListener('pointerdown', () => {
    held = true;
    rest();
  });
  addEventListener('pointerup', () => (held = false));
}

function dial(): void {
  const host = $('#live-dial');
  if (!host) return;
  let started = false;
  const once = () => {
    if (started) return;
    started = true;
    void import('./dial.ts')
      .then(m => {
        live = m.mountDial(host);
        dispatchEvent(new Event('scroll'));
      })
      .catch(() => {
        host.dataset.state = 'failed';
      });
  };
  // After the first paint and the page's load, so the dial never holds up the opening.
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const later = () => (idle ? idle(once, { timeout: 1200 }) : setTimeout(once, 200));
  if (document.readyState === 'complete') later();
  else addEventListener('load', later, { once: true });
  host.addEventListener('pointerenter', once, { once: true });
  host.addEventListener('focusin', once, { once: true });
}

/* ───────────── Two: the Studio rises, then the camera moves panel to panel ───────────── */

type Box = [number, number, number, number];
const CAP_W = 1706;

function tour(): void {
  const el = $('#studio');
  if (!el) return;
  const beats = $$('.tour-beats > .beat', el);
  const figure = $('.tour-shot', el);
  const device = $('.device', el);
  const cam = $('.cam', el);
  const cues = $('.tour-cues', el);
  if (!figure || !device || !cam || !cues) return;
  const cams = (cues.dataset.cams ?? '').split(';').map(s => s.split(',').map(Number) as Box);
  const keys = (cues.dataset.shots ?? '').split(',');
  const shots = new Map<string, HTMLElement>($$<HTMLImageElement>('.shot', cam).map(img => [img.dataset.img ?? '', img]));
  const corners = $$('.sight-box .bk', el);
  let W = 0, H = 0;
  const measure = () => {
    W = device.clientWidth;
    H = device.clientHeight;
  };
  addScene({
    el,
    beats: beats.length,
    query: SCENE_Q,
    measure,
    update(p, enter) {
      if (!W) measure();
      // The rise: the window comes up from below, tipped back, and lands flat.
      const r = ease(clamp(enter * 1.15, 0, 1));
      write(figure, 0.25 + 0.75 * r, `perspective(1600px) translate3d(0, ${((1 - r) * 22).toFixed(2)}vh, 0) rotateX(${((1 - r) * 14).toFixed(2)}deg) scale(${(0.9 + 0.1 * r).toFixed(4)})`);
      const m = mixAt(p, beats.length);
      beatText(beats, m);
      // The camera: the focus box of this beat, eased toward the next one's.
      const a = cams[m.i];
      const b = cams[Math.min(cams.length - 1, m.i + 1)];
      const f = a.map((v, j) => lerp(v, b[j], m.t)) as Box;
      const k = W / CAP_W;
      const zmax = W < 700 ? 2.4 : 1.6;
      const z = clamp(Math.min((0.94 * W) / (f[2] * k), (0.94 * H) / (f[3] * k)), 1, zmax);
      const tx = clamp(W / 2 - z * k * (f[0] + f[2] / 2), W - z * W, 0);
      const ty = clamp(H / 2 - z * k * (f[1] + f[3] / 2), H - z * H, 0);
      write(cam, null, `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${z.toFixed(4)})`);
      // The sight locks on the focus box.
      const x0 = clamp(tx + z * k * f[0], 8, W - 8), y0 = clamp(ty + z * k * f[1], 8, H - 8);
      const x1 = clamp(tx + z * k * (f[0] + f[2]), 8, W - 8), y1 = clamp(ty + z * k * (f[1] + f[3]), 8, H - 8);
      const pos = [[x0, y0], [x1 - W, y0], [x0, y1 - H], [x1 - W, y1 - H]];
      corners.forEach((c, i) => write(c, null, `translate3d(${pos[i][0].toFixed(2)}px, ${pos[i][1].toFixed(2)}px, 0)`));
      // The pictures: the next tab's window fades over this one while the camera moves.
      const from = keys[m.i], to = keys[Math.min(keys.length - 1, m.i + 1)];
      const x = ease((m.t - 0.15) / 0.6);
      for (const [key, img] of shots) {
        const o = key === from ? (from === to ? 1 : 1 - x) : key === to ? x : 0;
        write(img, o, null);
      }
    },
    reset() {
      clear([figure, cam, ...beats, ...corners, ...shots.values()]);
    }
  });
}

/* ───────────── Three: five looks over one Studio ───────────── */

function looks(): void {
  const el = $('#looks');
  if (!el) return;
  const shots = $$('.cam .shot', el);
  const figure = $('.look-shot', el);
  const buttons = $$<HTMLButtonElement>('.look-list button', el);
  let current = 0;
  const mark = (k: number) => {
    if (k === current) return;
    buttons[current]?.removeAttribute('aria-current');
    current = k;
    buttons[k]?.setAttribute('aria-current', 'true');
  };
  addScene({
    el,
    beats: shots.length,
    query: SCENE_Q,
    update(p, enter) {
      const r = ease(clamp(enter * 1.15, 0, 1));
      if (figure) write(figure, null, `translate3d(0, ${((1 - r) * 10).toFixed(2)}vh, 0) scale(${(0.95 + 0.05 * r).toFixed(4)})`);
      const m = mixAt(p, shots.length);
      shots.forEach((img, k) => write(img, k === m.i ? 1 : k === m.i + 1 ? m.t : 0, null));
      // The look in front is the one named; a stacked picture over it takes the name once it is mostly there.
      mark(m.t > 0.5 ? m.i + 1 : m.i);
    },
    reset() {
      clear(shots);
      if (figure) clear([figure]);
    }
  });
  buttons.forEach((b, k) =>
    b.addEventListener('click', () => {
      if (matchMedia(SCENE_Q).matches && moving) scrollToBeat(el, k);
      else {
        mark(k);
        shots[k]?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
      }
    })
  );
}

/* ───────────── Four: the Studio folds into the pill, the pill into the orb ───────────── */

function compact(): void {
  const el = $('#compact');
  if (!el) return;
  const beats = $$('.compact-beats > .beat', el);
  const studio = $('.morph-studio', el);
  const pill = $('.morph-pill', el);
  const orb = $('.morph-orb', el);
  if (!studio || !pill || !orb) return;
  let W = 0;
  addScene({
    el,
    beats: beats.length,
    query: SCENE_Q,
    measure: () => (W = studio.clientWidth),
    update(p, enter) {
      if (!W) W = studio.clientWidth;
      const m = mixAt(p, beats.length);
      beatText(beats, m);
      const r = ease(clamp(enter * 1.15, 0, 1));
      // Beat 0 to 1: the window shrinks toward the pill's width and fades as the pill settles in its place.
      const t1 = m.i === 0 ? m.t : 1;
      const small = Math.min(1, pill.clientWidth / Math.max(1, W));
      const s = lerp(1, small, ease(t1));
      write(studio, (1 - ease((t1 - 0.35) / 0.5)) * (0.25 + 0.75 * r), `translate3d(0, ${((1 - r) * 12).toFixed(2)}vh, 0) scale(${s.toFixed(4)})`);
      // Beat 1 to 2: the pill draws in to the orb.
      const t2 = m.i === 1 ? m.t : m.i > 1 ? 1 : 0;
      const pin = ease((t1 - 0.3) / 0.6);
      write(pill, pin * (1 - ease((t2 - 0.2) / 0.5)), `scale(${(lerp(1.5, 1, pin) * lerp(1, 0.3, ease(t2))).toFixed(4)})`);
      const oin = ease((t2 - 0.35) / 0.6);
      write(orb, oin, `scale(${lerp(2.2, 1, oin).toFixed(4)})`);
    },
    reset() {
      clear([...beats, studio, pill, orb]);
    }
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

/* ───────────── Focus never lands on a beat that is not in front ───────────── */

function focusBeats(): void {
  for (const scene of $$('[data-scene]')) {
    scene.addEventListener('focusin', e => {
      const beat = (e.target as HTMLElement).closest<HTMLElement>('.beat');
      if (!beat || !moving) return;
      const k = Number(beat.dataset.beat || 0);
      const q = scene.id === 'top' ? HERO_Q : SCENE_Q;
      if (matchMedia(q).matches && Number(getComputedStyle(beat).opacity) < 0.5) scrollToBeat(scene, k);
    });
  }
}

if (matchMedia('(pointer: coarse)').matches) root.classList.add('touch');
root.classList.add('motion-ready');
theme();
press();
rings();
hero();
dial();
if (moving) {
  tilt();
  tour();
  looks();
  compact();
  startScenes();
  focusBeats();
} else {
  for (const b of $$<HTMLButtonElement>('.look-list button')) b.addEventListener('click', () => {
    const k = Number(b.dataset.goto || 0);
    $$('#looks .cam .shot')[k]?.scrollIntoView({ block: 'center' });
  });
}
reveals();
launch();
