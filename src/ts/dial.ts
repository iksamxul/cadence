// The live dial: Cadence's own rate dial (src/renderer/instruments/dial in the
// app), compiled from its source into this page. It sets a number and shows
// it; nothing is clicked. Around it: the same words the app uses for the rate,
// its interval and its zone, and the dial's scale unrolled as a ruler.

import { createRateDial } from 'cadence-kit/instruments/dial/index.ts';
import { zoneName } from 'cadence-kit/instruments/dial/face.ts';
import { odometer } from 'cadence-kit/fx/micro.ts';
import { springTo, jumpTo } from 'cadence-kit/fx/spring.ts';
import { formatCps, formatInterval } from 'cadence-shared/expr.ts';
import { CPS_MAX, CPS_MIN } from 'cadence-shared/model.ts';

const LOG_MIN = Math.log10(CPS_MIN);
const LOG_MAX = Math.log10(CPS_MAX);
const SVG = 'http://www.w3.org/2000/svg';

/** Where a rate sits along the ruler, 0 to 1. */
const along = (cps: number) => (Math.log10(Math.min(CPS_MAX, Math.max(CPS_MIN, cps))) - LOG_MIN) / (LOG_MAX - LOG_MIN);

const perMinute = (cps: number): string => {
  const n = cps * 60;
  if (n >= 100) return Math.round(n).toLocaleString('en-US');
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2);
};

function ruler(box: HTMLElement): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  const w = 1000;
  svg.setAttribute('viewBox', `0 0 ${w} 46`);
  const labels = ['0.01', '0.1', '1', '10', '100', '1k', '10k'];
  // Vernier graduation: a long mark at each decade, short ones at 2 to 9 of it, as on the dial's scale.
  for (let d = LOG_MIN; d <= LOG_MAX; d++) {
    for (let k = 1; k <= 9; k++) {
      const v = Math.log10(k) + d;
      if (v > LOG_MAX + 1e-9) break;
      const x = ((v - LOG_MIN) / (LOG_MAX - LOG_MIN)) * w;
      const major = k === 1;
      const line = document.createElementNS(SVG, 'line');
      line.setAttribute('x1', x.toFixed(1));
      line.setAttribute('x2', x.toFixed(1));
      line.setAttribute('y1', '0');
      line.setAttribute('y2', major ? '16' : k === 5 ? '11' : '7');
      line.setAttribute('class', major ? 't t-major' : 't');
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(line);
    }
  }
  box.prepend(svg);
  // Labels as HTML so they keep their shape at any width.
  const row = document.createElement('div');
  row.className = 'ruler-labels';
  labels.forEach((t, i) => {
    const s = document.createElement('span');
    s.textContent = t;
    s.style.left = `${((i / (labels.length - 1)) * 100).toFixed(3)}%`;
    row.append(s);
  });
  box.append(row);
  return svg;
}

export function mountDial(host: HTMLElement): void {
  const cpsEl = document.getElementById('ro-cps');
  const ivEl = document.getElementById('ro-iv');
  const cpmEl = document.getElementById('ro-cpm');
  const zoneEl = document.getElementById('ro-zone');
  const rulerBox = document.querySelector<HTMLElement>('.ruler');
  const mark = document.querySelector<HTMLElement>('.ruler-mark');
  const cpsOdo = cpsEl ? odometer(cpsEl) : null;
  const cpmOdo = cpmEl ? odometer(cpmEl) : null;
  if (rulerBox) ruler(rulerBox);

  let value = 10;
  const placeMark = (animate: boolean) => {
    if (!rulerBox || !mark) return;
    const x = along(value) * rulerBox.clientWidth;
    if (animate) springTo(mark, { x }, { spring: 'micro', hold: true });
    else jumpTo(mark, { x });
  };
  const show = (cps: number, animate = true) => {
    value = cps;
    cpsOdo?.set(formatCps(cps));
    cpmOdo?.set(perMinute(cps));
    if (ivEl) ivEl.textContent = formatInterval(cps);
    if (zoneEl) zoneEl.textContent = zoneName(cps);
    placeMark(animate);
  };

  const dial = createRateDial({
    value,
    defaultValue: 10,
    tempo: () => 120,
    onInput: cps => show(cps),
    onDetent: () => {}
  });
  host.replaceChildren(dial.el);
  host.dataset.state = 'live';
  show(value, false);
  if (rulerBox) new ResizeObserver(() => placeMark(false)).observe(rulerBox);

  // The page scrolls under a wheel until the dial is taken in hand (a press on it, or keyboard focus);
  // leaving it hands the wheel back to the page.
  let engaged = false;
  host.addEventListener('wheel', e => {
    if (!engaged) e.stopPropagation();
  }, { capture: true, passive: true });
  host.addEventListener('pointerdown', () => (engaged = true));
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
}
