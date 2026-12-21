// The film's heads-up layer: callouts that annotate parts as they move, bracket
// corners, a ring of ticks, the calibration readout and the chapter ruler. It is
// DOM over the canvas, written only with transform and opacity (and text when a
// figure changes), and every write is skipped when nothing changed.

import type { HudFrame, Layout, World } from './world.ts';

interface Slot {
  el: HTMLElement;
  o: string;
  t: string;
}

const NS = 'http://www.w3.org/2000/svg';

export function createHud(root: HTMLElement, chapters: { name: string; len: number }[]) {
  const make = (cls: string, parent: HTMLElement = root, tag = 'div'): HTMLElement => {
    const e = document.createElement(tag);
    e.className = cls;
    parent.append(e);
    return e;
  };
  const slot = (el: HTMLElement): Slot => ({ el, o: '', t: '' });
  const put = (s: Slot, opacity: number, transform: string): void => {
    const o = opacity <= 0.002 ? '0' : opacity >= 0.998 ? '1' : opacity.toFixed(3);
    if (o !== s.o) {
      s.el.style.opacity = o;
      s.o = o;
    }
    if (o !== '0' && transform !== s.t) {
      s.el.style.transform = transform;
      s.t = transform;
    }
  };
  const text = (el: Element, v: string): void => {
    if (el.textContent !== v) el.textContent = v;
  };

  /* Callouts, made the first time each is asked for and kept. */
  const calls = new Map<string, Slot & { b: HTMLElement; s: HTMLElement; x: HTMLElement; flip: boolean; key: string; tw: number; nx: number }>();
  const callout = (id: string) => {
    let c = calls.get(id);
    if (!c) {
      const el = make('hud-co');
      make('hud-ln', el, 'span');
      const tx = make('hud-tx', el, 'span');
      const b = make('hud-lb', tx, 'span');
      const s = make('hud-vl', tx, 'span');
      c = { ...slot(el), b, s, x: tx, flip: false, key: '', tw: 0, nx: NaN };
      calls.set(id, c);
    }
    return c;
  };

  /* Bracket corners. */
  const corners = ['tl', 'tr', 'br', 'bl'].map(k => slot(make(`hud-bk hud-bk-${k}`)));

  /* A ring of ticks: the app's launch sight. */
  const ringEl = make('hud-ring');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const r0 = i % 10 ? 93 : 88;
    const l = document.createElementNS(NS, 'line');
    l.setAttribute('x1', (Math.cos(a) * r0).toFixed(2));
    l.setAttribute('y1', (Math.sin(a) * r0).toFixed(2));
    l.setAttribute('x2', (Math.cos(a) * 98).toFixed(2));
    l.setAttribute('y2', (Math.sin(a) * 98).toFixed(2));
    if (!(i % 10)) l.setAttribute('class', 'major');
    svg.append(l);
  }
  ringEl.append(svg);
  const ring = slot(ringEl);

  /* The calibration readout. */
  const roEl = make('hud-ro');
  const rows = Array.from({ length: 4 }, () => {
    const r = make('hud-row', roEl);
    return [make('hud-k', r, 'span'), make('hud-v', r, 'span')];
  });
  const ro = slot(roEl);

  /* Decade numerals. */
  const ticks = Array.from({ length: 7 }, () => slot(make('hud-tk')));

  /* The ruler: one mark per chapter, a marker, and the chapter's name. */
  const ruler = make('hud-ruler');
  const total = chapters.reduce((a, c) => a + c.len, 0);
  let acc = 0;
  const starts = chapters.map(c => {
    const s = acc;
    acc += c.len;
    return s;
  });
  for (const s of starts) make('hud-rt', ruler, 'span').style.left = `${(s / total) * 100}%`;
  make('hud-rt hud-rt-end', ruler, 'span').style.left = '100%';
  const mark = slot(make('hud-mk', ruler, 'span'));
  const name = make('hud-name', root);
  let rulerW = 0;
  let shownCh = -1;

  return {
    resize() {
      rulerW = ruler.clientWidth;
    },
    update(f: HudFrame, world: World, L: Layout, P: number) {
      // Callouts.
      const seen = new Set<string>();
      // A phone has room for two callouts at a time: the two most present.
      const list = L.css < 600 ? [...f.calls].sort((a, b) => b.alpha - a.alpha).slice(0, 2) : f.calls;
      for (const c of list) {
        const p = world.project(c.at, L);
        const s = callout(c.id);
        seen.add(c.id);
        if (!p) {
          put(s, 0, s.t);
          continue;
        }
        const key = `${c.label}\n${c.value ?? ''}`;
        if (key !== s.key) {
          text(s.b, c.label);
          text(s.s, c.value ?? '');
          // Measured once per new text, not per frame.
          s.tw = s.x.offsetWidth;
          s.key = key;
        }
        // The text goes on the side with room for it: never into the words beside
        // the film, never off the screen. Where neither side has room, it is nudged in.
        const words = L.wide ? Math.min(L.css * 0.42, 40 + L.css * 0.36) : 0;
        const right = L.css - 8 - (p[0] + 52);
        const left = p[0] - 52 - Math.max(8, words);
        const flip = c.flip ? left >= s.tw || left > right : right < s.tw && left > right;
        if (flip !== s.flip) {
          s.el.classList.toggle('l', flip);
          s.flip = flip;
        }
        // Placed by translate alone, so a flip or a nudge never moves anything in layout.
        // Then, wherever the point is (even off the screen), the text stays 8px inside it.
        let nx = flip ? -52 - s.tw : 52;
        const x0 = p[0] + nx;
        if (x0 + s.tw > L.css - 8) nx -= x0 + s.tw - (L.css - 8);
        if (p[0] + nx < 8) nx += 8 - (p[0] + nx);
        nx = Math.round(nx);
        if (nx !== s.nx) {
          s.x.style.translate = `${nx}px 0`;
          s.nx = nx;
        }
        put(s, c.alpha, `translate3d(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px,0)`);
      }
      for (const [id, s] of calls) if (!seen.has(id)) put(s, 0, s.t);

      // Brackets round a projected box.
      if (f.box) {
        const pts = f.box.pts.map(p => world.project(p, L)).filter((p): p is [number, number] => !!p);
        if (pts.length) {
          const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
          const pad = f.box.pad;
          const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
          const at = [[x0, y0], [x1 - 16, y0], [x1 - 16, y1 - 16], [x0, y1 - 16]];
          corners.forEach((s, i) => put(s, f.box!.alpha, `translate3d(${at[i][0].toFixed(1)}px,${at[i][1].toFixed(1)}px,0)`));
        }
      } else corners.forEach(s => put(s, 0, s.t));

      // The ring.
      if (f.ring) {
        const p = world.project(f.ring.at, L);
        const k = world.scaleAt(f.ring.at, L);
        if (p && k > 0) put(ring, f.ring.alpha, `translate3d(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px,0) scale(${((f.ring.r * k) / 100).toFixed(4)}) rotate(${(f.ring.turn * 30).toFixed(2)}deg)`);
        else put(ring, 0, ring.t);
      } else put(ring, 0, ring.t);

      // The readout, kept inside the frame.
      if (f.readout && f.readout.alpha > 0.002) {
        const p = world.project(f.readout.at, L);
        f.readout.rows.forEach(([k, v], i) => {
          text(rows[i][0], k);
          text(rows[i][1], v);
        });
        if (p) {
          // On a tall screen it sits under the bar, clear of the words below the dial.
          const x = L.wide ? Math.min(Math.max(16, p[0]), L.css - 316) : Math.min(16, L.css * 0.04);
          const y = L.wide ? Math.min(Math.max(96, p[1]), L.cssH - 200) : 76;
          put(ro, f.readout.alpha, `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`);
        }
      } else put(ro, 0, ro.t);

      // Decade numerals.
      ticks.forEach((s, i) => {
        const t = f.ticks[i];
        const p = t && world.project(t.at, L);
        if (!t || !p) return put(s, 0, s.t);
        text(s.el, t.text);
        put(s, t.alpha, `translate3d(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px,0)`);
      });

      // The ruler.
      const i = Math.min(chapters.length - 1, Math.floor(P));
      const s = starts[i] + (P - i) * chapters[i].len;
      put(mark, 1, `translate3d(${((s / total) * rulerW).toFixed(1)}px,0,0)`);
      if (i !== shownCh) {
        shownCh = i;
        text(name, `${String(i + 1).padStart(2, '0')}  ${chapters[i].name}`);
      }
    }
  };
}
