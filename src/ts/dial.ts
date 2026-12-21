// The live dial: Cadence's own rate dial (src/renderer/instruments/dial in the
// app), compiled from its source into this page, 3D bezel included. It sets a
// number and shows it; nothing is clicked. The scroll story turns it through the
// three zones of its scale until a hand takes it; then it is the reader's.

import { createRateDial } from 'cadence-kit/instruments/dial/index.ts';
import { zoneName } from 'cadence-kit/instruments/dial/face.ts';
import { formatCps, formatInterval } from 'cadence-shared/expr.ts';

export interface LiveDial {
  /** The scroll's rate; ignored while the dial is in hand. */
  follow(cps: number): void;
  /** Whether a hand has the dial (a press on it, a key, or focus). */
  inHand(): boolean;
  release(): void;
}

export function mountDial(host: HTMLElement): LiveDial {
  const cpsEl = document.getElementById('ro-cps');
  const ivEl = document.getElementById('ro-iv');
  const zoneEl = document.getElementById('ro-zone');
  let shown = '';
  const show = (cps: number) => {
    const key = formatCps(cps);
    if (key === shown) return;
    shown = key;
    if (cpsEl) cpsEl.textContent = key;
    if (ivEl) ivEl.textContent = formatInterval(cps);
    if (zoneEl) zoneEl.textContent = zoneName(cps);
  };

  let hand = false;
  const dial = createRateDial({
    value: 10,
    defaultValue: 10,
    tempo: () => 120,
    onInput: cps => {
      hand = true;
      show(cps);
    },
    onDetent: () => {}
  });
  // The live dial arrives over its still picture, which then fades and goes.
  const still = host.querySelector<HTMLElement>('.dial-still');
  host.append(dial.el);
  host.dataset.state = 'live';
  if (still) {
    const a = still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
    a.onfinish = () => still.remove();
  }

  // The page scrolls under a wheel until the dial is taken in hand; leaving it hands the wheel back.
  let engaged = false;
  host.addEventListener('wheel', e => {
    if (!engaged) e.stopPropagation();
  }, { capture: true, passive: true });
  host.addEventListener('pointerdown', () => {
    engaged = true;
    hand = true;
  });
  host.addEventListener('keydown', () => (hand = true));
  host.addEventListener('focusin', () => (engaged = true));
  host.addEventListener('pointerleave', () => {
    if (!host.contains(document.activeElement)) engaged = false;
  });
  host.addEventListener('focusout', e => {
    if (!host.contains(e.relatedTarget as Node | null)) engaged = false;
  });

  // Off screen, the dial rests completely.
  new IntersectionObserver(es => {
    for (const e of es) dial.visible(e.isIntersecting);
  }).observe(host);

  return {
    follow(cps) {
      if (hand) return;
      dial.set(cps, false);
      show(cps);
    },
    inHand: () => hand,
    release() {
      hand = false;
    }
  };
}
