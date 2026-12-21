// The film's world and its choreography. Everything is a pure function of one
// number, P: the chapter index plus how far through that chapter the reader has
// scrolled (0 to 10). The same P always draws the same frame, so scroll scrubs
// it both ways and the posters are frames of it.
//
// Sets, in world units (the dial's outer radius is 1):
//   the dial at the origin, facing +z, with the Studio assembling behind it;
//   the map of the screens to the left; the timing ribbons to the right; a floor.

import { formatCps, formatInterval } from 'cadence-shared/expr.ts';
import { fmtRange } from 'cadence-kit/studio/tabs/humanize/format.ts';
import studio from '../../film-studio.json';
import { Lines, add, cross, fillet, lathe, m4, mesh, mix3, mul, norm, programs, quadMesh, slab, sub } from './gl.ts';
import type { M4, Mesh, Programs, V3 } from './gl.ts';

/* ───────────── Figures, from the app's own code at build time ───────────── */

export interface Figures {
  kind: string;
  kinds: Record<string, { lo: number; hi: number; ys: number[]; p05: number; p95: number; mean: number }>;
}

/* ───────────── Timing ───────────── */

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const sm = (x: number): number => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
export const seg = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
/** Arrives with weight: a little past the seat, then back into it. */
const settle = (u: number): number => {
  u = clamp01(u);
  const c = 1.2, v = u - 1;
  return 1 + (c + 1) * v * v * v + c * v * v;
};
/** Local progress through chapter `i` at P. */
const ch = (P: number, i: number): number => clamp01(P - i);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/* ───────────── Palette: Cadence's graphite and its one cyan ───────────── */

const hex = (h: string): V3 => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const BG = hex('#07090d');
const ACCENT = hex('#179fd4');
const INK = hex('#dfe8f1');
const NEUTRAL = hex('#7d8da0');
const BEZEL = hex('#a7b1bd');
const BAND = hex('#1b232d');
const FACE = hex('#0c1118');
const JEWEL = hex('#d6e3ec');
const PIN = hex('#b4bfcc');

/* ───────────── The dial's scale, as the app's: 0.01 to 10,000 a second over 300° ───────────── */

const LOG_MIN = -2, DECADES = 6;
export const unitOf = (cps: number): number => clamp01((Math.log10(cps) - LOG_MIN) / DECADES);
/** Radians counter-clockwise from +x: 0.01 at seven o'clock, 10 at twelve, 10,000 at five. */
const angleOf = (u: number): number => (-(120 + 300 * u) * Math.PI) / 180;
const polar = (r: number, a: number, z = 0): V3 => [r * Math.cos(a), r * Math.sin(a), z];
const DECADE_LABELS = ['0.01', '0.1', '1', '10', '100', '1k', '10k'];
const ZONES: [number, number, string][] = [[0.01, 1, 'Keep-alive'], [1, 50, 'Human and gaming'], [100, 10000, 'Batch burst']];
const zoneOf = (cps: number): string => ZONES.find(([a, b]) => cps >= a && cps <= b)?.[2] ?? 'Between zones';

/* ───────────── The Studio capture and its panels, as measured in the capture ───────────── */

const [SW, SH] = studio.view as [number, number];
export const STUDIO_W = 4;
const STUDIO_H = (STUDIO_W * SH) / SW;
const DB = studio.dial as [number, number, number, number];
/** Placed so the capture's dial is centred on the 3D dial. */
const STUDIO_C: V3 = [(0.5 - (DB[0] + DB[2] / 2) / SW) * STUDIO_W, -(0.5 - (DB[1] + DB[3] / 2) / SH) * STUDIO_H, -0.14];
/** The 3D dial's scale at which its bezel matches the capture's. */
const STUDIO_DIAL = (studio.bezel * DB[2] * STUDIO_W) / SW;

interface Panel { name: string; box: [number, number, number, number]; r: number }
const PANELS: Panel[] = [...(studio.panels as Panel[]), { name: 'Rate dial', box: DB, r: DB[2] / 2 }];
const panelPose = (b: [number, number, number, number]): { c: V3; w: number; h: number } => ({
  c: [STUDIO_C[0] - STUDIO_W / 2 + ((b[0] + b[2] / 2) / SW) * STUDIO_W, STUDIO_C[1] + STUDIO_H / 2 - ((b[1] + b[3] / 2) / SH) * STUDIO_H, STUDIO_C[2]],
  w: (b[2] / SW) * STUDIO_W,
  h: (b[3] / SH) * STUDIO_H
});

export const LOOKS = [
  { tex: 'studio', name: 'Mercury Frost' },
  { tex: 'look-light', name: 'Mercury Frost, light' },
  { tex: 'look-liquid', name: 'Liquid Crystal' },
  { tex: 'look-sharp', name: 'Tactical Chamfer' },
  { tex: 'look-brass', name: 'Chronograph Brass' }
];

/* ───────────── The map of the screens (16:10) ───────────── */

const MAP_C: V3 = [-6.6, 0.1, -4.2];
const MAP_W = 4.8, MAP_H = 3, DW = 1706, DH = 1066;
const mapPt = (px: number, py: number, z = 0): V3 => [(px / DW - 0.5) * MAP_W, (0.5 - py / DH) * MAP_H, z];
// The five pins of the Spatial capture, at their places on the screen.
const PINS: [number, number][] = [[300, 260], [760, 380], [1340, 300], [1300, 820], [560, 840]];
const WINDOWS: [number, number, number, number][] = [[110, 120, 720, 520], [900, 170, 690, 560], [330, 640, 880, 360]];
const CLICKS = [0.1, 0.24, 0.37, 0.5, 0.64, 0.78, 0.9];

/** A path drawn by hand across the screens: what the recorder took down. */
function recordedPath(): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i <= 320; i++) {
    const s = i / 320;
    const x = 170 + 1340 * s + 110 * Math.sin(s * 9.4) + 34 * Math.sin(s * 23 + 1);
    const y = 900 - 700 * s + 170 * Math.sin(s * 6.3 + 0.4) + 26 * Math.sin(s * 19 + 2);
    pts.push(mapPt(x, y, 0.012));
  }
  return pts;
}

const crs = (q0: number, q1: number, q2: number, q3: number, t: number): number => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t2 + (-q0 + 3 * q1 - 3 * q2 + q3) * t3);
};
const cr3 = (a: V3, b: V3, c: V3, d: V3, t: number): V3 => [crs(a[0], b[0], c[0], d[0], t), crs(a[1], b[1], c[1], d[1], t), crs(a[2], b[2], c[2], d[2], t)];

function catmull(pts: V3[], per: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < per; k++) out.push(cr3(p0, pts[i], pts[i + 1], p3, k / per));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/* ───────────── The timing ribbons ───────────── */

const RIB_C: V3 = [6.6, -0.9, -4.4];
const RIB_KINDS = [
  { kind: 'uniform', name: 'Uniform band' },
  { kind: 'gaussian', name: 'Gaussian bell' },
  { kind: 'lognormal', name: 'Log-normal reflex' },
  { kind: 'pink', name: 'Pink-noise drift' },
  { kind: 'custom', name: 'Custom curve' },
  { kind: 'exgauss', name: 'Ex-Gaussian reflex' },
  { kind: 'weibull', name: 'Weibull peak' }
];
const RIB_M0 = 0.5, RIB_M1 = 1.8, RIB_HALF = 2.2, RIB_TALL = 1.5, RIB_GAP = 0.62;
const ribX = (m: number): number => -RIB_HALF + ((m - RIB_M0) / (RIB_M1 - RIB_M0)) * 2 * RIB_HALF;

/* ───────────── The camera: composed shots at chapter points, joined by a spline ───────────── */

interface Key { P: number; eye: V3; at: V3; fov: number; sh: number }
const KEYS: Key[] = [
  { P: 0, eye: [0.2, 0.15, 4.9], at: [0, 0, 0], fov: 34, sh: 1 },
  { P: 0.85, eye: [1.0, 0.55, 4.5], at: [0, 0, 0], fov: 34, sh: 1 },
  { P: 1.3, eye: [3.3, 1.7, 3.3], at: [0.1, 0, -0.3], fov: 34, sh: 1 },
  { P: 1.8, eye: [1.6, 0.9, 4.0], at: [0, 0, 0], fov: 34, sh: 1 },
  { P: 2.1, eye: [0.18, 0.12, 4.6], at: [0, 0, 0], fov: 34, sh: 1 },
  { P: 2.85, eye: [-0.3, 0.06, 4.44], at: [0, 0, 0], fov: 34, sh: 1 },
  { P: 3.3, eye: [-3.48, 2.04, 2.95], at: [-6.6, -0.3, -4.2], fov: 36, sh: 1 },
  { P: 3.95, eye: [-4.65, 4.53, 2.04], at: [-6.6, -0.8, -4.2], fov: 36, sh: 1 },
  { P: 4.35, eye: [-8.7, 2.81, 1.46], at: [-6.4, -0.9, -4.3], fov: 36, sh: 1 },
  { P: 4.95, eye: [-7.91, 3.55, 1.97], at: [-6.5, -0.8, -4.3], fov: 36, sh: 1 },
  { P: 5.3, eye: [4.18, 1.04, 1.87], at: [6.5, -0.3, -4.6], fov: 36, sh: 1 },
  { P: 5.95, eye: [9.22, 2.91, 2.91], at: [6.4, -0.2, -4.8], fov: 36, sh: 1 },
  { P: 6.2, eye: [2.6, 1.1, 3.6], at: [0.3, 0, -0.1], fov: 34, sh: 1 },
  { P: 6.95, eye: [0.75, 0.25, 7.1], at: [0.45, 0.07, -0.14], fov: 34, sh: 1 },
  { P: 7.95, eye: [0.2, 0.05, 6.9], at: [0.45, 0.07, -0.14], fov: 34, sh: 1 },
  { P: 8.95, eye: [0.6, 0.35, 7.8], at: [0.45, 0.07, -0.6], fov: 34, sh: 1 },
  { P: 9.7, eye: [0.14, 4.96, 11.93], at: [0, -0.8, -2.4], fov: 38, sh: 0.35 },
  { P: 10, eye: [0.07, 5.25, 12.43], at: [0, -0.8, -2.4], fov: 38, sh: 0.35 }
];

function camAt(P: number): { eye: V3; at: V3; fov: number; sh: number } {
  let k = 0;
  while (k < KEYS.length - 2 && P >= KEYS[k + 1].P) k++;
  const a = KEYS[k], b = KEYS[k + 1];
  const t = clamp01((P - a.P) / (b.P - a.P));
  const p0 = KEYS[Math.max(0, k - 1)], p3 = KEYS[Math.min(KEYS.length - 1, k + 2)];
  const e = sm(t);
  return { eye: cr3(p0.eye, a.eye, b.eye, p3.eye, t), at: cr3(p0.at, a.at, b.at, p3.at, t), fov: lerp(a.fov, b.fov, e), sh: lerp(a.sh, b.sh, e) };
}

/* ───────────── What the HUD is told each frame ───────────── */

export interface Call { id: string; at: V3; label: string; value?: string; alpha: number; flip?: boolean }
export interface HudFrame {
  calls: Call[];
  box: { pts: V3[]; alpha: number; pad: number } | null;
  readout: { at: V3; rows: [string, string][]; alpha: number } | null;
  ticks: { at: V3; text: string; alpha: number }[];
  ring: { at: V3; r: number; alpha: number; turn: number } | null;
}

export interface Layout {
  w: number; // device px
  h: number;
  css: number; // css px
  cssH: number;
  wide: boolean;
  /** A poster: the subject centred, with no words beside it. */
  center?: boolean;
}

export interface Look { a: string; b: string; sweep: number; name: string; index: number }

/* ───────────── The world ───────────── */

export function createWorld(gl: WebGL2RenderingContext, F: Figures) {
  const prog: Programs = programs(gl);
  const quad = quadMesh(gl);
  const solid = (d: number[]) => mesh(gl, d, [3, 3]);
  const shift = (d: number[], dx: number, dy: number, dz: number): number[] => {
    const o = d.slice();
    for (let i = 0; i < o.length; i += 6) {
      o[i] += dx;
      o[i + 1] += dy;
      o[i + 2] += dz;
    }
    return o;
  };

  /* The dial's parts, machined. */
  // Smooth surfaces with small filleted edges; the bezel's knurling is drawn in its
  // shading, not cut into its outline.
  const bezel = solid(lathe(fillet([[0.9, 0.02], [0.9, 0.075], [0.935, 0.11], [0.95, 0.12], [0.985, 0.12], [1.0, 0.105], [1.0, 0.0], [0.985, -0.025], [0.92, -0.025]], 0.007, 5), 256));
  const band = solid(lathe(fillet([[0.585, 0.045], [0.6, 0.03], [0.9, 0.03], [0.9, -0.01]], 0.005, 4), 192));
  const face = solid([
    ...lathe([[0, 0], [0.455, 0], [0.455, -0.02]], 128),
    ...lathe(fillet([[0.455, 0.0], [0.455, 0.05], [0.47, 0.062], [0.572, 0.062], [0.585, 0.05], [0.585, 0.0]], 0.006, 4), 192)
  ]);
  const needle = solid([
    ...shift(slab([[-0.017, 0.48], [0.017, 0.48], [0.006, 0.8], [-0.006, 0.8]], 0.014), 0, 0, 0.082),
    ...shift(lathe(fillet([[0, 0.02], [0.03, 0.02], [0.034, 0.008], [0.034, 0]], 0.004, 4), 64), 0, 0.48, 0.07)
  ]);
  // The centre: a polished cap, not a cut stone.
  const dome: [number, number][] = [];
  for (let k = 0; k <= 14; k++) {
    const a = (k / 14) * (Math.PI / 2);
    dome.push([0.068 * Math.sin(a), 0.006 + 0.044 * Math.cos(a)]);
  }
  dome.push([0.068, -0.02]);
  const jewel = solid(lathe(dome, 96, 50));
  const pin = solid(lathe(fillet([[0, 0], [0.012, 0.05], [0.02, 0.16], [0.045, 0.19], [0.056, 0.215], [0.045, 0.24], [0, 0.25]], 0.01, 4), 64));

  /* The dial's scale as lines: the arc, decade ticks, 1-2-5 ticks and the outer minute ring. */
  const scaleLines = (L: Lines, z: number, u0: number, u1: number): Lines => {
    L.arc(0.78, z, angleOf(0), angleOf(1), 150, u0, lerp(u0, u1, 0.5));
    for (let d = 0; d <= DECADES; d++) {
      const a = angleOf(d / DECADES);
      L.seg(polar(0.78, a, z), polar(0.69, a, z), lerp(u0, u1, 0.5 + (0.3 * d) / DECADES), lerp(u0, u1, 0.55 + (0.3 * d) / DECADES));
      if (d === DECADES) continue;
      for (const m of [2, 5]) {
        const b = angleOf((d + Math.log10(m)) / DECADES);
        L.seg(polar(0.78, b, z), polar(0.74, b, z), lerp(u0, u1, 0.6 + (0.3 * d) / DECADES));
      }
    }
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * Math.PI * 2;
      L.seg(polar(0.86, a, z), polar(k % 5 ? 0.875 : 0.885, a, z), lerp(u0, u1, 0.7 + (0.3 * k) / 120));
    }
    return L;
  };

  /* The blueprint: one set of lines per part, so each moves with its part. */
  const bp = {
    construct: (() => {
      const L = new Lines();
      for (const s of [-1, 1]) {
        for (let k = 0; k < 13; k++) {
          const a = 0.06 + k * 0.1;
          L.seg([s * a, 0, 0], [s * (a + 0.06), 0, 0], 0.02 + k * 0.02);
          L.seg([0, s * a, 0], [0, s * (a + 0.06), 0], 0.02 + k * 0.02);
        }
      }
      for (const u of [0, 1]) L.seg(polar(0.6, angleOf(u), 0), polar(1.2, angleOf(u), 0), 0.12, 0.3);
      L.arc(1.14, 0, angleOf(0), angleOf(1), 120, 0.2, 0.4);
      L.seg([-1, -1.3, 0], [1, -1.3, 0], 0.25, 0.4);
      for (const s of [-1, 1]) {
        L.seg([s, -1.24, 0], [s, -1.36, 0], 0.38);
        for (let k = 0; k < 11; k++) L.seg([s, -0.08 - k * 0.11, 0], [s, -0.14 - k * 0.11, 0], 0.1 + k * 0.02);
      }
      return L.build(gl);
    })(),
    bezel: (() => {
      const L = new Lines().circle(1, 0, 180, 0.1, 0.3).circle(1, 0.105, 180, 0.15, 0.35).circle(0.935, 0.12, 180, 0.2, 0.4).circle(0.9, 0.075, 180, 0.25, 0.45);
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        L.seg(polar(1, a, 0), polar(1, a, 0.105), 0.4 + k * 0.004);
      }
      return L.build(gl);
    })(),
    band: scaleLines(new Lines().circle(0.9, 0.03, 160, 0.3, 0.5).circle(0.6, 0.03, 120, 0.35, 0.55), 0.03, 0.4, 0.85).build(gl),
    face: (() => {
      const L = new Lines().circle(0.585, 0.062, 120, 0.45, 0.65).circle(0.455, 0.062, 110, 0.5, 0.7).circle(0.4, 0, 100, 0.55, 0.75);
      for (let k = 0; k < 100; k++) {
        const a = (k / 100) * Math.PI * 2;
        L.seg(polar(0.48, a, 0.062), polar(0.51, a, 0.062), 0.65 + k * 0.0025);
      }
      return L.build(gl);
    })(),
    needle: new Lines().poly([[-0.017, 0.48, 0.09], [0.017, 0.48, 0.09], [0.006, 0.8, 0.09], [-0.006, 0.8, 0.09]], 0.7, 0.9, true).circle(0.034, 0.09, 24, 0.85, 0.95, 0, 0.48).build(gl),
    jewel: (() => {
      const L = new Lines();
      const pts: V3[] = [];
      for (let k = 0; k < 10; k++) pts.push(polar(0.07, (k / 10) * Math.PI * 2, 0.02));
      L.poly(pts, 0.82, 0.95, true);
      for (let k = 0; k < 10; k += 2) L.seg(polar(0.07, (k / 10) * Math.PI * 2, 0.02), [0, 0, 0.07], 0.95, 1);
      return L.build(gl);
    })()
  };

  /* The machined dial's own markings. */
  const marks = {
    band: scaleLines(new Lines(), 0.034, 0, 1).build(gl),
    jog: (() => {
      const L = new Lines();
      for (let k = 0; k < 100; k++) {
        const a = (k / 100) * Math.PI * 2;
        L.seg(polar(0.48, a, 0.064), polar(k % 10 ? 0.5 : 0.53, a, 0.064), 0);
      }
      return L.build(gl);
    })(),
    arc: new Lines().arc(0.78, 0.04, angleOf(0), angleOf(1), 200).build(gl)
  };

  /* The floor: a grid that lights outward from under the dial. */
  const floor = (() => {
    const L = new Lines();
    const y = -2.1;
    const u = (x: number, z: number) => Math.hypot(x, z) / 22;
    for (let x = -16; x <= 16; x += 1) for (let z = -20; z < 8; z += 1) L.seg([x, y, z], [x, y, z + 1], u(x, z), u(x, z + 1));
    for (let z = -20; z <= 8; z += 1) for (let x = -16; x < 16; x += 1) L.seg([x, y, z], [x + 1, y, z], u(x, z), u(x + 1, z));
    return L.build(gl);
  })();

  /* The map. */
  const pinsAt = PINS.map(([x, y]) => mapPt(x, y));
  const recPts = recordedPath();
  const mapLines = {
    frame: new Lines().poly([mapPt(0, 0), mapPt(DW, 0), mapPt(DW, DH), mapPt(0, DH)], 0, 1, true).build(gl),
    grid: (() => {
      const L = new Lines();
      for (let i = 1; i < 16; i++) L.seg(mapPt((i / 16) * DW, 0), mapPt((i / 16) * DW, DH), (i / 16) * 0.5, (i / 16) * 0.5 + 0.5);
      for (let i = 1; i < 10; i++) L.seg(mapPt(0, (i / 10) * DH), mapPt(DW, (i / 10) * DH), (i / 10) * 0.5, (i / 10) * 0.5 + 0.5);
      return L.build(gl);
    })(),
    windows: (() => {
      const L = new Lines();
      WINDOWS.forEach(([x, y, w, h], i) => {
        const u0 = i / 3, u1 = (i + 1) / 3;
        L.poly([mapPt(x, y, 0.004), mapPt(x + w, y, 0.004), mapPt(x + w, y + h, 0.004), mapPt(x, y + h, 0.004)], u0, u1, true);
        L.seg(mapPt(x, y + 30, 0.004), mapPt(x + w, y + 30, 0.004), u1);
      });
      return L.build(gl);
    })(),
    path: new Lines().poly(catmull(pinsAt.map(p => [p[0], p[1], 0.008] as V3), 24)).build(gl),
    rec: new Lines().poly(recPts).build(gl),
    ring: new Lines().circle(1, 0, 64).build(gl)
  };

  /* The ribbons, from the densities the app computed. */
  const ribbons = RIB_KINDS.map(({ kind }) => {
    const k = F.kinds[kind];
    const n = k.ys.length;
    const pts = k.ys.map((y, i) => {
      const m = k.lo + ((k.hi - k.lo) * i) / (n - 1);
      return [ribX(Math.min(RIB_M1, Math.max(RIB_M0, m))), y * RIB_TALL] as [number, number];
    });
    const top: number[] = [];
    const wall: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const nn = norm([-(y1 - y0), x1 - x0, 0]);
      const a: V3 = [x0, y0, 0], b: V3 = [x1, y1, 0], c: V3 = [x1, y1, -1], d: V3 = [x0, y0, -1];
      for (const p of [a, b, c, a, c, d]) top.push(...p, ...nn);
      for (const p of [[x0, 0, 0], [x1, 0, 0], [x1, y1, 0], [x0, 0, 0], [x1, y1, 0], [x0, y0, 0]] as V3[]) wall.push(...p, 0, 0, 1);
    }
    const L = new Lines();
    L.poly(pts.map(([x, y]) => [x, y, 0] as V3), 0, 1);
    L.poly(pts.map(([x, y]) => [x, y, -1] as V3), 0, 1);
    for (let i = 0; i < n; i += 6) L.seg([pts[i][0], pts[i][1], 0], [pts[i][0], pts[i][1], -1], i / n);
    let peak = 0;
    pts.forEach(([, y], i) => {
      if (y > pts[peak][1]) peak = i;
    });
    return { top: solid(top), wall: solid(wall), lines: L.build(gl), peak: [pts[peak][0], pts[peak][1], 0] as V3 };
  });
  const ribAxis = (() => {
    const L = new Lines().seg([-RIB_HALF, 0, 0.01], [RIB_HALF, 0, 0.01], 0, 1);
    for (const m of [0.5, 1, 1.5]) L.seg([ribX(m), 0, 0.01], [ribX(m), -0.08, 0.01], 0.5);
    return L.build(gl);
  })();

  /* Textures, as they arrive. */
  const tex = new Map<string, WebGLTexture>();

  /* ───────────── Drawing ───────────── */

  let VP: M4 = new Float32Array(16);
  let eye: V3 = [0, 0, 5];
  let res: [number, number] = [1, 1];
  let lineW = 1.5;

  const useSolid = () => {
    const u = prog.solid.u;
    gl.useProgram(prog.solid.p);
    gl.uniformMatrix4fv(u.uVP, false, VP);
    gl.uniform3fv(u.uEye, eye);
    gl.uniform3fv(u.uBg, BG);
    gl.uniform1f(u.uFogN, 8);
    gl.uniform1f(u.uFogF, 34);
    gl.uniform3fv(u.uRimColor, ACCENT);
  };
  /** `metal` 0 (paint, glass) to 1 (bare metal); `rough` 0 (polished) to 1 (matte). */
  const drawSolid = (m: Mesh, model: M4, color: V3, alpha: number, metal = 1, rough = 0.35, rim = 0.1, knurl = 0) => {
    if (alpha <= 0.002) return;
    const u = prog.solid.u;
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3fv(u.uColor, color);
    gl.uniform1f(u.uMetal, metal);
    gl.uniform1f(u.uRough, rough);
    gl.uniform1f(u.uKnurl, knurl);
    gl.uniform1f(u.uRim, rim);
    gl.uniform1f(u.uAlpha, alpha);
    gl.depthMask(alpha > 0.995);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  };
  const useLine = () => {
    const u = prog.line.u;
    gl.useProgram(prog.line.p);
    gl.uniformMatrix4fv(u.uVP, false, VP);
    gl.uniform3fv(u.uEye, eye);
    gl.uniform2fv(u.uRes, res);
    gl.uniform1f(u.uFogN, 9);
    gl.uniform1f(u.uFogF, 36);
    gl.depthMask(false);
  };
  const drawLine = (m: Mesh, model: M4, color: V3, alpha: number, o: { draw?: number; head?: number; tail?: number; width?: number } = {}) => {
    if (alpha <= 0.002 || (o.draw !== undefined && o.draw <= 0)) return;
    const u = prog.line.u;
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3fv(u.uColor, color);
    gl.uniform1f(u.uAlpha, alpha);
    gl.uniform1f(u.uDraw, o.draw ?? 1.001);
    gl.uniform1f(u.uFrom, -0.001);
    gl.uniform1f(u.uHead, o.head ?? -1);
    gl.uniform1f(u.uTail, o.tail ?? 0.2);
    gl.uniform1f(u.uWidth, (o.width ?? 1) * lineW);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  };
  const useQuad = () => {
    const u = prog.quad.u;
    gl.useProgram(prog.quad.p);
    gl.uniformMatrix4fv(u.uVP, false, VP);
    gl.uniform1i(u.uA, 0);
    gl.uniform1i(u.uB, 1);
    gl.uniform3fv(u.uEdge, ACCENT);
    gl.depthMask(false);
  };
  /** A textured panel: `model` places a unit square; it is scaled to w × h here. */
  const drawQuad = (model: M4, w: number, h: number, a: string, alpha: number, rect: number[] = [0, 0, 1, 1], radius = 0.02, b?: string, sweep = -1) => {
    const ta = tex.get(a);
    if (!ta || alpha <= 0.002) return;
    const u = prog.quad.u;
    const tb = (b && tex.get(b)) || null;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ta);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tb || ta);
    gl.uniformMatrix4fv(u.uModel, false, m4.mul(model, m4.trs([0, 0, 0], [0, 0, 0], [w, h, 1])));
    gl.uniform4fv(u.uRect, rect);
    gl.uniform2f(u.uSize, w, h);
    gl.uniform1f(u.uRadius, Math.min(radius, w / 2, h / 2));
    gl.uniform1f(u.uAlpha, alpha);
    gl.uniform1f(u.uSweep, tb ? sweep : -1);
    gl.bindVertexArray(quad.vao);
    gl.drawArrays(gl.TRIANGLES, 0, quad.count);
  };

  /* ───────────── State of each set at P ───────────── */

  /** The needle's rate: 10 at rest, the three zones in Calibration, back to 10 before the Studio. */
  const rateAt = (P: number): number => {
    if (P < 2) return 10;
    if (P >= 3) return Math.pow(10, lerp(Math.log10(4000), 1, sm(seg(P, 3, 3.4))));
    const t = ch(P, 2);
    const keys: [number, number][] = [[0, 10], [0.12, 0.05], [0.28, 0.05], [0.44, 12], [0.58, 12], [0.8, 4000], [1, 4000]];
    let i = 0;
    while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    return Math.pow(10, lerp(Math.log10(v0), Math.log10(v1), sm((t - t0) / (t1 - t0))));
  };

  // Exploded offsets of the parts (dial-local), in the order they lock.
  const PARTS = ['face', 'band', 'bezel', 'needle', 'jewel'] as const;
  type Part = (typeof PARTS)[number];
  const EXPLODE: Record<Part, { o: V3; r: V3 }> = {
    face: { o: [-0.25, -0.1, -1.3], r: [0.1, -0.2, 0.6] },
    band: { o: [0.1, -0.15, -0.65], r: [-0.08, 0.1, -0.5] },
    bezel: { o: [0, 0.05, 0.05], r: [0.05, 0.05, 0.4] },
    needle: { o: [0.25, 0.15, 0.75], r: [0.15, -0.2, 0.3] },
    jewel: { o: [0.1, 0.3, 1.25], r: [0.3, 0.4, 0] }
  };

  function partPose(P: number, part: Part): { m: M4; k: number } {
    if (P < 1 || P >= 2) return { m: m4.trs([0, 0, 0]), k: P < 1 ? 0 : 1 };
    const t = ch(P, 1);
    const e = sm(seg(t, 0.0, 0.3));
    const j = PARTS.indexOf(part);
    const u = seg(t, 0.42 + 0.09 * j, 0.64 + 0.09 * j);
    const f = e * (1 - settle(u));
    const x = EXPLODE[part];
    return { m: m4.trs(mul(x.o, f), mul(x.r, f), part === 'bezel' ? 1 + 0.06 * f : 1), k: u };
  }

  function dialGroup(P: number): { m: M4; alpha: number } {
    if (P < 6) return { m: m4.trs([0, 0, 0]), alpha: 1 };
    const t = ch(P, 6);
    const scale = lerp(1, STUDIO_DIAL, sm(seg(t, 0.05, 0.4)));
    return { m: m4.trs([0, 0, 0], [0, 0, 0], scale), alpha: P >= 7 ? 0 : 1 - sm(seg(t, 0.8, 0.95)) };
  }

  const mapGroup = (P: number): M4 => m4.mul(m4.trs(MAP_C, [0, 0.42, 0]), m4.trs([0, 0, 0], [-1.02 * sm(seg(P, 3.1, 3.45)), 0, 0]));
  const mapAlpha = (P: number): number => (P < 5.5 ? sm(seg(P, 2.85, 3.1)) * (1 - sm(seg(P, 5.05, 5.35))) : sm(seg(P, 9.05, 9.45)));
  const ribAlpha = (P: number): number => (P < 7 ? sm(seg(P, 4.95, 5.2)) * (1 - sm(seg(P, 6.05, 6.3))) : sm(seg(P, 9.1, 9.5)));

  function panelAt(P: number, i: number): { m: M4; alpha: number; k: number; pose: ReturnType<typeof panelPose> } {
    const pose = panelPose(PANELS[i].box);
    const t = P >= 7 ? 1 : ch(P, 6);
    const last = i === PANELS.length - 1;
    const n = PANELS.length - 1;
    const start = last ? 0.74 : 0.14 + (0.56 * i) / Math.max(1, n);
    const u = seg(t, start, start + (last ? 0.18 : 0.22));
    const dir = norm(sub(pose.c, [STUDIO_C[0], STUDIO_C[1], pose.c[2]]));
    const off: V3 = last ? [0, 0, 0.5] : [dir[0] * 1.7, dir[1] * 1.7, 2.4];
    const rot: V3 = last ? [0, 0, 0] : [-dir[1] * 0.6, dir[0] * 0.7, dir[0] * 0.12];
    const f = 1 - settle(u);
    return { m: m4.trs(add(pose.c, mul(off, f)), mul(rot, f), 1), alpha: sm(seg(u, 0, 0.35)), k: u, pose };
  }

  /** The assembled Studio: it steps back while the pill and the orb leave it, and returns. */
  function studioWhole(P: number): { m: M4; alpha: number } {
    const back = P >= 8 ? sm(seg(P, 8.15, 8.6)) * (1 - sm(seg(P, 9.0, 9.35))) : 0;
    return { m: m4.trs([STUDIO_C[0], STUDIO_C[1], STUDIO_C[2] - 1.6 * back]), alpha: 1 - 0.55 * back };
  }

  function lookAt(P: number): Look {
    const still = (k: number): Look => ({ a: LOOKS[k].tex, b: LOOKS[k].tex, sweep: -1, name: LOOKS[k].name, index: k });
    if (P < 7) return still(0);
    if (P >= 8) {
      // Back to Mercury Frost before the pill and the orb leave it.
      const s = seg(P, 8.02, 8.16);
      if (s <= 0) return still(4);
      if (s >= 1) return still(0);
      return { a: LOOKS[4].tex, b: 'studio', sweep: -0.05 + 1.1 * sm(s), name: LOOKS[0].name, index: 0 };
    }
    const t = ch(P, 7);
    for (let k = 0; k < 4; k++) {
      const s = seg(t, 0.08 + 0.22 * k, 0.24 + 0.22 * k);
      if (s >= 1) continue;
      if (s <= 0) return still(k);
      return { a: LOOKS[k].tex, b: LOOKS[k + 1].tex, sweep: -0.05 + 1.1 * sm(s), name: LOOKS[k + 1].name, index: k + 1 };
    }
    return still(4);
  }

  /** A camera-facing frame at a screen position and size (css px), `d` in front of the eye. */
  let cam = { r: [1, 0, 0] as V3, u: [0, 1, 0] as V3, f: [0, 0, -1] as V3, th: 0.3, aspect: 1.6, sx: 0, sy: 0 };
  type Frame = { o: V3; x: V3; y: V3; z: V3 };
  function onScreen(L: Layout, cx: number, cy: number, wpx: number, hpx: number, d: number): Frame {
    const nx = (cx / L.css) * 2 - 1 - cam.sx, ny = 1 - (cy / L.cssH) * 2 - cam.sy;
    const o = add(eye, add(mul(cam.f, d), add(mul(cam.r, nx * d * cam.th * cam.aspect), mul(cam.u, ny * d * cam.th))));
    return { o, x: mul(cam.r, (wpx / L.css) * 2 * d * cam.th * cam.aspect), y: mul(cam.u, (hpx / L.cssH) * 2 * d * cam.th), z: mul(cam.f, -1) };
  }
  const blend = (a: Frame, b: Frame, t: number, lift: number): M4 => m4.basis(add(mix3(a.o, b.o, t), mul(b.z, lift)), mix3(a.x, b.x, t), mix3(a.y, b.y, t), norm(mix3(a.z, b.z, t)));

  /* ───────────── One frame ───────────── */

  function draw(P: number, intro: number, L: Layout): HudFrame {
    const hud: HudFrame = { calls: [], box: null, readout: null, ticks: [], ring: null };
    res = [L.w, L.h];
    lineW = Math.max(1, (L.w / L.css) * 1.15);

    // The camera, fitted to the layout: the subject right of the words on wide screens, above them on tall ones.
    const c = camAt(P);
    const aspect = L.w / L.h;
    // Tall screens: the Studio is wider than it is tall, so from the Studio on the
    // camera centres it (the keys frame it for the lens shift of wide screens) and
    // stands a little further back.
    const wsub = L.wide || L.center ? 0 : sm(seg(P, 5.95, 6.3));
    if (wsub > 0) {
      const dx = wsub * 0.42 * (1 - sm(seg(P, 9.3, 9.7)));
      const k = 1 + 0.22 * wsub;
      c.at = [c.at[0] + dx, c.at[1], c.at[2]];
      c.eye = add(c.at, mul(sub([c.eye[0] + dx, c.eye[1], c.eye[2]], c.at), k));
    }
    let fov = (c.fov * Math.PI) / 180;
    const kx = Math.max(1, 1.6 / aspect);
    if (L.wide) eye = add(c.at, mul(sub(c.eye, c.at), kx));
    else {
      const f2 = Math.min(fov * Math.pow(kx, 0.3), (56 * Math.PI) / 180);
      eye = add(c.at, mul(sub(c.eye, c.at), Math.max(1, (kx * 0.66 * Math.tan(fov / 2)) / Math.tan(f2 / 2))));
      fov = f2;
    }
    const sx = L.center ? 0 : L.wide ? 0.3 * c.sh : 0;
    const sy = L.center || L.wide ? 0 : 0.34 * c.sh;
    VP = m4.mul(m4.persp(fov, aspect, 0.1, 80, sx, sy), m4.look(eye, c.at));
    const fwd = norm(sub(c.at, eye));
    const right = norm(cross(fwd, [0, 1, 0]));
    cam = { r: right, u: cross(right, fwd), f: fwd, th: Math.tan(fov / 2), aspect, sx, sy };

    gl.viewport(0, 0, L.w, L.h);
    gl.clearColor(BG[0], BG[1], BG[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const I = m4.trs([0, 0, 0]);
    const dg = dialGroup(P);
    const solidA = P < 1 ? 0 : P < 2 ? sm(seg(ch(P, 1), 0.05, 0.35)) : 1;
    const bpA = P < 1 ? 1 : P < 2 ? 1 - sm(seg(ch(P, 1), 0.12, 0.42)) : 0;
    const v = rateAt(P);
    const turn = angleOf(unitOf(v)) - Math.PI / 2;
    const poses = {} as Record<Part, { m: M4; k: number }>;
    for (const p of PARTS) poses[p] = partPose(P, p);
    const partM = (p: Part) => m4.mul(dg.m, poses[p].m);
    const needleM = m4.mul(partM('needle'), m4.trs([0, 0, 0], [0, 0, turn]));
    const dA = solidA * dg.alpha;

    /* Solids. */
    useSolid();
    drawSolid(face, partM('face'), FACE, dA, 0, 0.62, 0.05);
    drawSolid(band, partM('band'), BAND, dA, 0.7, 0.42, 0.06);
    drawSolid(bezel, partM('bezel'), BEZEL, dA, 1, 0.3, 0.08, 220);
    drawSolid(needle, needleM, ACCENT, dA, 0.55, 0.3, 0.05);
    drawSolid(jewel, partM('jewel'), JEWEL, dA, 1, 0.2, 0.05);

    // Pins, dropping onto the map with weight.
    const mA = mapAlpha(P);
    const MG = mapGroup(P);
    const t3 = P >= 4 ? 1 : ch(P, 3);
    if (mA > 0.002) {
      pinsAt.forEach((p, j) => {
        const u = seg(t3, 0.4 + 0.07 * j, 0.58 + 0.07 * j);
        if (u > 0) drawSolid(pin, m4.mul(MG, m4.trs([p[0], p[1], 1.4 * (1 - settle(u))])), PIN, mA * sm(seg(u, 0, 0.3)), 1, 0.22, 0.08);
      });
    }

    // Ribbons, translucent, back to front.
    const rA = ribAlpha(P);
    const ribG = m4.trs(RIB_C, [0, -0.5, 0]);
    const t5 = P >= 6 ? 1 : ch(P, 5);
    const ribM = (j: number) => {
      const g = sm(seg(t5, 0.08 + 0.06 * j, 0.32 + 0.06 * j));
      const depth = 0.05 + 0.4 * sm(seg(t5, 0.14 + 0.06 * j, 0.44 + 0.06 * j));
      return { m: m4.mul(ribG, m4.trs([0, 0, -RIB_GAP * j], [0, 0, 0], [1, Math.max(0.001, g), depth])), g };
    };
    if (rA > 0.002) {
      for (let j = ribbons.length - 1; j >= 0; j--) {
        const { m, g } = ribM(j);
        if (g <= 0.002) continue;
        const def = RIB_KINDS[j].kind === F.kind;
        drawSolid(ribbons[j].wall, m, def ? ACCENT : NEUTRAL, rA * 0.14 * g, 0, 0.8, 0);
        drawSolid(ribbons[j].top, m, def ? ACCENT : NEUTRAL, rA * (def ? 0.5 : 0.28) * g, 0.2, 0.5, 0.2);
      }
    }

    /* The Studio's panels. */
    const SWh = studioWhole(P);
    const look = lookAt(P);
    if (P >= 6) {
      useQuad();
      const shellA = P >= 7 ? 1 : sm(seg(ch(P, 6), 0.9, 1));
      drawQuad(SWh.m, STUDIO_W, STUDIO_H, look.a, shellA * SWh.alpha, [0, 0, 1, 1], 0.035, look.b, look.sweep);
      if (P < 7)
        PANELS.forEach((p, i) => {
          const s = panelAt(P, i);
          const [x, y, w, h] = p.box;
          drawQuad(s.m, s.pose.w, s.pose.h, 'studio', s.alpha, [x / SW, y / SH, w / SW, h / SH], (p.r / SW) * STUDIO_W);
        });
      // The pill and the orb leave the Studio and dock at the corners of the screen.
      if (P >= 8 && P < 9.3) {
        const t8 = P >= 9 ? 1 : ch(P, 8);
        const out = 1 - sm(seg(P, 9.0, 9.25));
        const pillW = Math.min(380, L.css * 0.62), pillH = (pillW * 132) / 380;
        const orbW = Math.min(88, L.css * 0.2);
        const mg = Math.max(16, L.css * 0.03);
        // Wide: the pill bottom right, the orb top right, under the bar (80px). Tall: the words
        // fill the bottom, so the orb docks top right and the pill below it on the left, with
        // room above the pill for its callout.
        const tall = !(L.wide || L.center);
        const pillDock = tall
          ? onScreen(L, mg + pillW / 2, 80 + mg + orbW + mg + 44 + pillH / 2, pillW, pillH, 5)
          : onScreen(L, L.css - mg - pillW / 2, L.cssH - mg - 48 - pillH / 2, pillW, pillH, 5);
        const orbDock = onScreen(L, L.css - mg - orbW / 2, 80 + mg + orbW / 2, orbW, orbW, 5);
        const from = (cx: number, cy: number, w: number, h: number): Frame => ({ o: m4.point(SWh.m, [cx, cy, 0.02]), x: [w, 0, 0], y: [0, h, 0], z: [0, 0, 1] });
        const up = seg(t8, 0.22, 0.62), uo = seg(t8, 0.36, 0.76);
        if (up > 0) drawQuad(blend(from(1.2, 0.9, 0.46, 0.16), pillDock, settle(up), 0.6 * Math.sin(Math.PI * up)), 1, 1, 'pill', sm(seg(up, 0, 0.2)) * out, [0, 0, 1, 1], 0.1);
        if (uo > 0) drawQuad(blend(from(1.6, -0.8, 0.2, 0.2), orbDock, settle(uo), 0.5 * Math.sin(Math.PI * uo)), 1, 1, 'orb', sm(seg(uo, 0, 0.2)) * out, [0, 0, 1, 1], 0.5);
        const pa = sm(seg(t8, 0.62, 0.72)) * out, oa = sm(seg(t8, 0.76, 0.86)) * out;
        const pillAt = tall ? add(pillDock.o, add(mul(pillDock.x, -0.4), mul(pillDock.y, 0.5))) : add(pillDock.o, mul(pillDock.x, -0.5));
        if (pa > 0) hud.calls.push({ id: 'pill', at: pillAt, label: 'The HUD pill', value: '380 by 132, on top of a game', alpha: pa, flip: !tall });
        if (oa > 0) hud.calls.push({ id: 'orb', at: add(orbDock.o, mul(orbDock.x, -0.5)), label: 'The orb', value: '88 pixels, in a corner', alpha: oa, flip: true });
      }
    }

    /* Lines. */
    useLine();
    drawLine(floor, I, NEUTRAL, 0.11, { draw: intro * 1.05 });

    // The blueprint: a faint ghost of the whole drawing, and the lit lines drawing over it.
    const constructA = P < 1 ? 1 : 1 - sm(seg(ch(P, 1), 0.0, 0.15));
    const bpSets: [Mesh, M4, number][] = [
      [bp.construct, dg.m, constructA],
      [bp.bezel, partM('bezel'), 1],
      [bp.band, partM('band'), 1],
      [bp.face, partM('face'), 1],
      [bp.needle, needleM, 1],
      [bp.jewel, partM('jewel'), 1]
    ];
    for (const [m, model, k] of bpSets) {
      drawLine(m, model, ACCENT, k * bpA * 0.16);
      drawLine(m, model, ACCENT, k * bpA * 0.95, { draw: intro });
    }
    // The machined dial's markings, and Calibration's lit arc up to the needle.
    drawLine(marks.band, partM('band'), INK, dA * 0.8);
    drawLine(marks.jog, partM('face'), NEUTRAL, dA * 0.55);
    const arcA = sm(seg(P, 1.95, 2.15)) * (1 - sm(seg(P, 2.9, 3.1)));
    drawLine(marks.arc, partM('band'), ACCENT, arcA * dA, { draw: unitOf(v), width: 2.4 });

    // The map: frame, grid, windows and the pins' path; then the recording replaying over it.
    if (mA > 0.002) {
      const dim = P >= 4 && P < 9 ? 1 - 0.65 * sm(seg(P, 4.0, 4.2)) : 1;
      drawLine(mapLines.frame, MG, ACCENT, mA * 0.85, { draw: sm(seg(t3, 0.0, 0.22)) });
      drawLine(mapLines.grid, MG, NEUTRAL, mA * 0.22, { draw: sm(seg(t3, 0.08, 0.38)) });
      drawLine(mapLines.windows, MG, NEUTRAL, mA * 0.55, { draw: sm(seg(t3, 0.22, 0.5)) });
      drawLine(mapLines.path, MG, ACCENT, mA * 0.9 * dim, { draw: sm(seg(t3, 0.74, 0.98)), width: 1.6 });
      if (P < 4)
        pinsAt.forEach((p, j) => {
          const land = 0.58 + 0.07 * j;
          const r = seg(t3, land, land + 0.14);
          if (r > 0 && r < 1) drawLine(mapLines.ring, m4.mul(MG, m4.trs([p[0], p[1], 0.006], [0, 0, 0], 0.05 + 0.32 * sm(r))), ACCENT, mA * (1 - r) * 0.9);
        });
      if (P >= 3.5 && P < 4.2)
        pinsAt.forEach((p, j) => {
          const a = mA * sm(seg(t3, 0.62 + 0.07 * j, 0.7 + 0.07 * j)) * (1 - sm(seg(P, 3.95, 4.1)));
          if (a > 0) hud.calls.push({ id: `pin${j}`, at: m4.point(MG, [p[0], p[1], 0.26]), label: `Pin ${j + 1}`, alpha: a, flip: j === 2 || j === 3 });
        });
      // The recorder: a light trail along the recorded path, at 1×, then 2×, then 4×.
      if (P >= 4 && P < 5.5) {
        const t4 = ch(P, 4);
        const head = (seg(t4, 0.1, 0.4) * 0.32 + seg(t4, 0.4, 0.62) * 0.44 + seg(t4, 0.62, 0.88) * 1.12) / 1.88;
        drawLine(mapLines.rec, MG, NEUTRAL, mA * 0.18);
        if (P < 5) {
          drawLine(mapLines.rec, MG, ACCENT, mA, { head: head + 0.0005, tail: 0.22, width: 2 });
          for (const cu of CLICKS) {
            const r = clamp01((head - cu) / 0.05);
            if (r <= 0 || r >= 1) continue;
            const p = recPts[Math.round(cu * (recPts.length - 1))];
            drawLine(mapLines.ring, m4.mul(MG, m4.trs([p[0], p[1], 0.014], [0, 0, 0], 0.04 + 0.2 * sm(r))), ACCENT, mA * (1 - r));
          }
          const hp = recPts[Math.round(clamp01(head) * (recPts.length - 1))];
          const ca = sm(seg(t4, 0.08, 0.16)) * (1 - sm(seg(t4, 0.9, 0.98)));
          if (ca > 0) {
            hud.calls.push({ id: 'replay', at: m4.point(MG, hp), label: 'Replaying', value: `at ${t4 < 0.4 ? '1×' : t4 < 0.62 ? '2×' : '4×'} speed`, alpha: ca });
            hud.calls.push({ id: 'rec', at: m4.point(MG, recPts[0]), label: 'The recording', value: 'one path, seven clicks', alpha: ca, flip: true });
          }
        } else drawLine(mapLines.rec, MG, ACCENT, mA * 0.5);
      } else if (P >= 9) drawLine(mapLines.rec, MG, ACCENT, mA * 0.4);
    }

    // Ribbon edges and their names.
    if (rA > 0.002) {
      drawLine(ribAxis, ribG, NEUTRAL, rA * 0.6);
      ribbons.forEach((r, j) => {
        const { m, g } = ribM(j);
        if (g <= 0.002) return;
        const def = RIB_KINDS[j].kind === F.kind;
        drawLine(r.lines, m, def ? ACCENT : INK, rA * (def ? 0.95 : 0.55) * g);
        // One name at a time, each as its ribbon finishes; once all five are up,
        // the default comes back with what it does at 10 a second.
        const w0 = 0.2 + 0.075 * j;
        const turn = sm(seg(t5, w0, w0 + 0.015)) * (1 - sm(seg(t5, w0 + 0.06, w0 + 0.075)));
        const last = def ? sm(seg(t5, 0.74, 0.8)) : 0;
        const la = rA * Math.max(turn, last) * (P < 6.1 ? 1 : 0);
        const end = def && t5 > 0.72;
        if (la <= 0) return;
        const k = F.kinds[RIB_KINDS[j].kind];
        hud.calls.push({
          id: `rib${j}`,
          at: m4.point(m, r.peak),
          label: RIB_KINDS[j].name,
          value: end ? `the default: 90% of gaps ${fmtRange(k.p05 * 100, k.p95 * 100)} at 10 a second` : undefined,
          alpha: la,
          flip: end || j >= 3
        });
      });
    }

    /* ───────────── The HUD for this frame ───────────── */

    // Workshop: brackets close on the drawing as it draws, and a ring of ticks turns once round it.
    if (P < 1.2) {
      const a = sm(seg(intro, 0, 0.35)) * (1 - sm(seg(P, 0.75, 1.05)));
      if (a > 0) hud.box = { pts: ([[-1.22, -1.38, 0], [1.22, -1.38, 0], [1.22, 1.22, 0], [-1.22, 1.22, 0]] as V3[]).map(p => m4.point(dg.m, p)), alpha: a, pad: 10 + 40 * (1 - sm(intro)) };
      const ra = Math.sin(Math.PI * clamp01(intro)) * 0.8;
      if (ra > 0.01) hud.ring = { at: [0, 0, 0], r: 1.3, alpha: ra, turn: intro };
      const ca = sm(seg(intro, 0.75, 1)) * (1 - sm(seg(P, 0.7, 0.95)));
      if (ca > 0) hud.calls.push({ id: 'bp', at: polar(1.0, Math.PI / 4, 0.1), label: 'The rate dial', value: 'drawn from the app’s own', alpha: ca });
    }
    // Assembly: each part named while it moves, until it locks.
    if (P >= 1 && P < 2) {
      const t = ch(P, 1);
      const names: Record<Part, [string, string, V3]> = {
        face: ['Face', 'with the jog ring, 100 detents', polar(0.53, -0.6, 0.07)],
        band: ['Rate scale', '0.01 to 10,000 a second', polar(0.78, angleOf(0.12), 0.04)],
        bezel: ['Bezel', 'turn it to set a time limit', polar(1.0, 0.5, 0.12)],
        needle: ['Needle', 'points at the rate', [0, 0.8, 0.09]],
        jewel: ['Pivot', 'the needle turns on it', [0, 0, 0.07]]
      };
      for (const p of PARTS) {
        const [label, value, at] = names[p];
        const a = sm(seg(t, 0.18, 0.3)) * (1 - sm(seg(poses[p].k, 0.75, 1)));
        if (a > 0) hud.calls.push({ id: `part-${p}`, at: m4.point(p === 'needle' ? needleM : partM(p), at), label, value, alpha: a, flip: p === 'face' || p === 'band' });
      }
    }
    // Calibration: decade numerals, a readout that follows the needle, and the zone it is in.
    if (P >= 1.85 && P < 3.15) {
      const a = sm(seg(P, 1.9, 2.1)) * (1 - sm(seg(P, 2.88, 3.05)));
      DECADE_LABELS.forEach((text, d) => hud.ticks.push({ at: m4.point(partM('band'), polar(0.62, angleOf(d / DECADES), 0.04)), text, alpha: a * 0.9 }));
      const cps = Number(v.toPrecision(3));
      const k = F.kinds[F.kind];
      const base = 1000 / cps;
      hud.readout = {
        at: m4.point(dg.m, L.wide ? [1.24, 0.66, 0.1] : [-1.0, -1.2, 0.1]),
        rows: [
          ['Rate', `${formatCps(cps)} a second`],
          ['Interval', formatInterval(cps)],
          ['Jitter', `90% of gaps ${fmtRange(k.p05 * base, k.p95 * base)}`],
          ['Zone', zoneOf(cps)]
        ],
        alpha: a
      };
    }
    // The Studio: brackets snap round each panel as it locks, with its name.
    if (P >= 6 && P < 7) {
      let cur = -1;
      PANELS.forEach((_, i) => {
        if (panelAt(P, i).k > 0) cur = i;
      });
      if (cur >= 0) {
        const s = panelAt(P, cur);
        const a = sm(seg(s.k, 0.25, 0.55)) * (1 - sm(seg(ch(P, 6), 0.92, 0.99)));
        const { c: pc, w, h } = s.pose;
        if (a > 0) {
          hud.box = { pts: [[pc[0] - w / 2, pc[1] - h / 2, pc[2]], [pc[0] + w / 2, pc[1] - h / 2, pc[2]], [pc[0] + w / 2, pc[1] + h / 2, pc[2]], [pc[0] - w / 2, pc[1] + h / 2, pc[2]]], alpha: a, pad: 6 + 30 * (1 - sm(s.k)) };
          hud.calls.push({ id: 'panel', at: [pc[0] + w / 2, pc[1] + h / 2, pc[2]], label: PANELS[cur].name, alpha: a, flip: pc[0] > 1.2 });
        }
      }
    }
    // Looks: each look's name rides the line of light across the glass.
    if (P >= 7 && P < 8.1) {
      const a = sm(seg(P, 7.02, 7.1)) * (1 - sm(seg(P, 7.94, 8.02)));
      const x = look.sweep > -0.5 ? clamp01(look.sweep) : 1;
      if (a > 0) hud.calls.push({ id: 'look', at: m4.point(SWh.m, [(x - 0.5) * STUDIO_W, STUDIO_H / 2, 0]), label: look.name, value: `look ${look.index + 1} of 5`, alpha: a, flip: x > 0.6 });
    }
    // Finale: one ring round the whole machine.
    if (P >= 9.3) hud.ring = { at: [STUDIO_C[0], STUDIO_C[1], STUDIO_C[2]], r: 2.9, alpha: sm(seg(P, 9.4, 9.8)) * 0.8, turn: 1 + sm(seg(P, 9.3, 10)) * 0.25 };

    gl.bindVertexArray(null);
    gl.depthMask(true);
    return hud;
  }

  return {
    draw,
    /** CSS px of a world point in the last frame drawn, or null behind the eye. */
    project(p: V3, L: Layout): [number, number] | null {
      const c = m4.clip(VP, p);
      if (c[3] <= 0.01) return null;
      return [((c[0] / c[3]) * 0.5 + 0.5) * L.css, (0.5 - (c[1] / c[3]) * 0.5) * L.cssH];
    },
    /** CSS px per world unit at a point, for sizing the ring. */
    scaleAt(p: V3, L: Layout): number {
      const a = m4.clip(VP, p), b = m4.clip(VP, add(p, cam.u));
      if (a[3] <= 0.01 || b[3] <= 0.01) return 0;
      return Math.abs(b[1] / b[3] - a[1] / a[3]) * 0.5 * L.cssH;
    },
    addTexture(name: string, t: WebGLTexture) {
      tex.set(name, t);
    },
    has: (name: string) => tex.has(name)
  };
}

export type World = ReturnType<typeof createWorld>;
