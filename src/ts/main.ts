// The page's motion and its few controls. Motion comes from Cadence's own kit
// (fx/spring.ts): springs sampled into Web Animations, transform and opacity
// only, every animation interruptible, and nothing running at rest. Calm
// Motion and the system's reduced-motion setting reduce all of it to short
// fades or a still page.

import { fromResponse, fxEnv, jumpTo, springTo, type SpringConfig } from 'cadence-kit/fx/spring.ts';
import { odometer } from 'cadence-kit/fx/micro.ts';

const root = document.documentElement;
const moving = root.classList.contains('motion');
const calm = () => fxEnv.calm();

/** Heavy parts: one small overshoot, then rest (the launch sequence's own springs). */
const HEAVY: SpringConfig = fromResponse(0.62, 0.8);
const RISE: SpringConfig = fromResponse(0.5, 0.86);
const LINE: SpringConfig = fromResponse(0.42, 1);

const $ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => from.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = document) => Array.from(from.querySelectorAll<T>(sel));

/* ───────────── Theme ───────────── */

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

/* ───────────── Press: a spring down on pointer down, back on release ───────────── */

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

/* ───────────── The hero: the copy rises, the Studio lands, leaders draw to true figures, one pass of light ───────────── */

function hero(): void {
  const enter = $$('[data-enter]').sort((a, b) => Number(a.dataset.enter) - Number(b.dataset.enter));
  const shot = $('.hero-shot');
  const leaders = $$('.lead-line');
  const counts = $$('[data-count]');
  if (!moving) {
    for (const l of leaders) l.dataset.shown = '1';
    return;
  }
  // Everything is already painted (site.css holds it a little low); here it settles into place. The Studio waits,
  // still low, until its picture is decoded, then lands heavily, and one pass of light crosses the glass.
  enter.forEach((el, i) => {
    if (el !== shot) springTo(el, { y: 0 }, { from: { y: 12 }, spring: RISE, delay: i * 24 });
  });
  if (shot) {
    jumpTo(shot, { y: 40, scale: 0.975 });
    const img = $<HTMLImageElement>('img', shot);
    const decoded = img ? img.decode().catch(() => undefined) : Promise.resolve();
    const land = () => {
      springTo(shot, { y: 0, scale: 1 }, { spring: HEAVY });
      const glint = $('.glint', shot);
      if (glint && !calm()) {
        glint.animate(
          [
            { transform: 'translateX(-120%)', opacity: 0 },
            { transform: 'translateX(40%)', opacity: 0.55, offset: 0.45 },
            { transform: 'translateX(300%)', opacity: 0 }
          ],
          { duration: 1100, delay: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
    };
    // A slow connection does not hold the page: after 1.5 s the frame lands and the picture fills it when it comes.
    void Promise.race([decoded, new Promise(r => setTimeout(r, 1500))]).then(land);
  }
  // The leaders draw and the figures count in when the specs come into view: each digit column rolls from zero.
  const specs = $('.specs');
  if (specs && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      leaders.forEach((el, i) => {
        el.dataset.shown = '1';
        springTo(el, { scaleY: 1 }, { from: { scaleY: 0 }, spring: LINE, delay: i * 24 });
      });
      for (const el of counts) {
        const final = el.textContent ?? '';
        const o = odometer(el);
        o.set(final.replace(/[0-9]/g, '0'));
        requestAnimationFrame(() => requestAnimationFrame(() => o.set(final)));
      }
    }, { threshold: 0.6 });
    io.observe(specs);
  } else {
    for (const l of leaders) l.dataset.shown = '1';
  }
}

/* ───────────── Sections assemble as they arrive ───────────── */

function reveals(): void {
  const items = $$('[data-reveal]');
  if (!moving || !('IntersectionObserver' in window)) {
    for (const el of items) el.dataset.shown = '1';
    return;
  }
  const io = new IntersectionObserver(
    entries => {
      const arriving = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement);
      // Siblings that arrive together assemble 24 ms apart, never more than 160 ms for the group.
      arriving.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      arriving.forEach((el, i) => {
        io.unobserve(el);
        el.dataset.shown = '1';
        const big = el.matches('figure, .looks, .rules, .dial-stage');
        springTo(el, { y: 0, scale: 1, opacity: 1 }, { from: { y: big ? 44 : 22, scale: big ? 0.985 : 1, opacity: 0 }, spring: big ? HEAVY : RISE, delay: Math.min(160, i * 24) });
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
  );
  for (const el of items) io.observe(el);
}

/* ───────────── Looks: one plate glides to the chosen look, the capture cross-fades ───────────── */

function looks(): void {
  const seg = $('.seg');
  const frame = $('.look-frame');
  const plate = $('.seg-plate');
  const note = $('#look-note');
  if (!seg || !frame || !plate) return;
  const options = $$<HTMLButtonElement>('button[role="radio"]', seg);
  const images = new Map<string, HTMLImageElement>();
  const first = $<HTMLImageElement>('img', frame);
  if (first) images.set('studio', first);
  const template = document.getElementById('look-sources') as HTMLTemplateElement | null;
  let current = options.findIndex(o => o.getAttribute('aria-checked') === 'true');
  let token = 0;

  const place = (animate: boolean) => {
    const btn = options[current];
    const s = seg.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    plate.style.width = `${b.width}px`;
    plate.style.height = `${b.height}px`;
    const to = { x: b.left - s.left, y: b.top - s.top };
    if (animate) springTo(plate, to, { spring: 'micro', hold: true });
    else jumpTo(plate, to);
  };

  const imageFor = (key: string): HTMLImageElement | null => {
    let img = images.get(key);
    if (img) return img;
    const src = template?.content.querySelector<HTMLImageElement>(`img[data-img="${key}"]`);
    if (!src) return null;
    img = src.cloneNode(true) as HTMLImageElement;
    img.loading = 'eager';
    frame.append(img);
    images.set(key, img);
    return img;
  };

  const choose = async (i: number, focus: boolean) => {
    if (i === current) return;
    options[current].setAttribute('aria-checked', 'false');
    options[current].tabIndex = -1;
    current = i;
    const btn = options[i];
    btn.setAttribute('aria-checked', 'true');
    btn.tabIndex = 0;
    if (focus) btn.focus();
    place(true);
    if (note) note.textContent = btn.dataset.note ?? '';
    const cap = frame.parentElement?.querySelector('.look-note');
    if (cap && cap.firstChild) cap.firstChild.textContent = `${btn.textContent?.trim()} · `;
    const img = imageFor(btn.dataset.look ?? '');
    if (!img) return;
    const mine = ++token;
    try {
      await img.decode();
    } catch {
      // Shown as soon as it arrives.
    }
    if (mine !== token) return;
    for (const other of images.values()) if (other !== img && other.classList.contains('is-on')) {
      other.style.zIndex = '0';
    }
    img.style.zIndex = '1';
    img.classList.add('is-on');
    await springTo(img, { opacity: 1 }, { from: { opacity: 0 }, spring: 'sheet' }).finished;
    if (mine !== token) return;
    for (const other of images.values()) if (other !== img) other.classList.remove('is-on');
  };

  options.forEach((btn, i) => {
    btn.tabIndex = i === current ? 0 : -1;
    btn.addEventListener('click', () => void choose(i, false));
    btn.addEventListener('keydown', e => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        void choose(e.key === 'Home' ? 0 : options.length - 1, true);
      } else if (step) {
        e.preventDefault();
        void choose((current + step + options.length) % options.length, true);
      }
    });
    // A look about to be chosen starts loading under the pointer.
    btn.addEventListener('pointerenter', () => imageFor(btn.dataset.look ?? ''), { once: true });
  });
  place(false);
  new ResizeObserver(() => place(false)).observe(seg);
}

/* ───────────── The launch: plays once when it comes into view, again on request ───────────── */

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
  if (label) label.textContent = 'Play it again';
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

/* ───────────── The dial: loaded when its band comes near ───────────── */

function dial(): void {
  const host = $('#live-dial');
  if (!host) return;
  const start = () => {
    void import('./dial.ts').then(m => m.mountDial(host)).catch(() => {
      host.dataset.state = 'failed';
    });
  };
  // Loaded once the page is idle, or sooner if its band comes near, so a keyboard user reaches it in order.
  let started = false;
  const once = () => {
    if (started) return;
    started = true;
    start();
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => {
      if (es.some(e => e.isIntersecting)) {
        io.disconnect();
        once();
      }
    }, { rootMargin: '400px 0px' });
    io.observe(host);
  }
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  addEventListener('load', () => (idle ? idle(once, { timeout: 1500 }) : setTimeout(once, 300)), { once: true });
}

if (matchMedia('(pointer: coarse)').matches) root.classList.add('touch');
root.classList.add('motion-ready');
theme();
press();
hero();
reveals();
looks();
launch();
dial();
