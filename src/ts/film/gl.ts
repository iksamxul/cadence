// A small WebGL2 layer for the film: matrices, three programs (lit solids, thin
// anti-aliased lines of a set width, textured panels), meshes built in code and
// textures. Nothing is loaded here; the Studio captures arrive as images.

export type V3 = [number, number, number];
export type M4 = Float32Array;

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const m4 = {
  mul(a: M4, b: M4): M4 {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  /** Perspective with a lens shift (sx, sy in clip units) that moves the subject without turning the camera. */
  persp(fovY: number, aspect: number, near: number, far: number, sx = 0, sy = 0): M4 {
    const f = 1 / Math.tan(fovY / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[8] = -sx;
    m[9] = -sy;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  },
  look(eye: V3, at: V3, up: V3 = [0, 1, 0]): M4 {
    const z = norm(sub(eye, at));
    const x = norm(cross(up, z));
    const y = cross(z, x);
    const m = new Float32Array(16);
    m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
    m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
    m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
    m[12] = -dot(x, eye); m[13] = -dot(y, eye); m[14] = -dot(z, eye);
    m[15] = 1;
    return m;
  },
  /** Translate · rotate (Z·Y·X, radians) · scale. */
  trs(t: V3, r: V3 = [0, 0, 0], s: V3 | number = 1): M4 {
    const [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
    const ca = Math.cos(r[0]), sa = Math.sin(r[0]), cb = Math.cos(r[1]), sb = Math.sin(r[1]), cc = Math.cos(r[2]), sc = Math.sin(r[2]);
    const m = new Float32Array(16);
    m[0] = cc * cb * sx; m[1] = sc * cb * sx; m[2] = -sb * sx;
    m[4] = (cc * sb * sa - sc * ca) * sy; m[5] = (sc * sb * sa + cc * ca) * sy; m[6] = cb * sa * sy;
    m[8] = (cc * sb * ca + sc * sa) * sz; m[9] = (sc * sb * ca - cc * sa) * sz; m[10] = cb * ca * sz;
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
    return m;
  },
  /** A frame from three axes (already scaled) and an origin. */
  basis(o: V3, x: V3, y: V3, z: V3): M4 {
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]);
  },
  point(m: M4, p: V3): V3 {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  },
  clip(m: M4, p: V3): [number, number, number, number] {
    return [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
      m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]
    ];
  }
};

/* ───────────── Programs ───────────── */

const HEAD = '#version 300 es\nprecision highp float;\n';

const SOLID_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
uniform mat4 uModel, uVP; out vec3 vW; out vec3 vN; out vec3 vO; out vec3 vT;
void main(){
  vec4 w = uModel*vec4(aPos,1.); vW = w.xyz; vN = mat3(uModel)*aNor; vO = aPos;
  vT = mat3(uModel)*vec3(-aPos.y, aPos.x, 0.);
  gl_Position = uVP*w;
}`;
// Metal lit by a dark studio rather than by point lights: what a polished or
// brushed part shows is the room it reflects. The room is a broad softbox
// overhead, a long strip light low on the left, a thin kicker on the right and
// a floor that falls to black. Roughness widens the lights. Fine knurling is a
// ripple in the normal, faded out before it is finer than a pixel.
const SOLID_FS = `${HEAD}
in vec3 vW; in vec3 vN; in vec3 vO; in vec3 vT; out vec4 o;
uniform vec3 uColor, uEye, uBg, uRimColor; uniform float uMetal, uRough, uAlpha, uFogN, uFogF, uRim, uKnurl;
float band(float x, float w){ return exp(-x*x/(w*w)); }
vec3 room(vec3 r, float g){
  float w = .045 + g*.42;
  vec3 c = vec3(.03,.036,.044) + vec3(.06,.068,.078)*smoothstep(-.2,.6,r.y);
  c += vec3(.78,.82,.88) * smoothstep(.72 - w, .92, r.y);
  c += vec3(1.,1.,1.) * band(r.y - .16, w) * smoothstep(.55, -.75, r.x) * 1.15;
  c += vec3(.7,.78,.86) * band(r.x - .82, w*.9) * smoothstep(-.35, .45, r.y) * .55;
  c *= mix(.22, 1., smoothstep(-.32, .02, r.y));
  return c;
}
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(uEye - vW);
  if (dot(n, v) < 0.) n = -n;
  if (uKnurl > 0.) {
    float rr = length(vO.xy);
    float a = atan(vO.y, vO.x) * uKnurl;
    float wall = smoothstep(.985, .998, rr) * step(0., vO.z) * step(vO.z, .104);
    float fine = 1. - smoothstep(.6, 1.6, fwidth(a));
    n = normalize(n + normalize(vT) * sin(a) * .42 * wall * fine);
  }
  float nv = max(dot(n, v), 1e-3);
  vec3 r = reflect(-v, n);
  vec3 f0 = mix(vec3(.04), uColor, uMetal);
  vec3 F = f0 + (1. - f0) * pow(1. - nv, 5.) * (1. - uRough*.7);
  vec3 spec = room(r, uRough) * F;
  vec3 L = normalize(vec3(-.45, .8, .55)); vec3 h = normalize(L + v);
  float a2 = max(uRough*uRough, .002); a2 *= a2;
  float nh = max(dot(n, h), 0.); float dd = nh*nh*(a2 - 1.) + 1.;
  spec += F * (a2 / (3.14159 * dd * dd)) * max(dot(n, L), 0.) * .08;
  float diff = max(dot(n, L), 0.) * .55 + .5 * (.5 + .5 * n.y) * .35 + .06;
  vec3 c = uColor * diff * (1. - uMetal) * (1. - F*.5) + spec;
  c += uRimColor * pow(1. - nv, 3.) * uRim;
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  c = mix(c, uBg, smoothstep(uFogN, uFogF, length(uEye - vW)) * .9);
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  o = vec4(c * uAlpha, uAlpha);
}`;

const LINE_VS = `${HEAD}
layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec2 aU; layout(location=3) in vec2 aS;
uniform mat4 uModel, uVP; uniform vec2 uRes; uniform float uWidth; uniform vec3 uEye;
out float vU; out float vE; out float vD;
void main(){
  vec4 wa = uModel*vec4(aA,1.), wb = uModel*vec4(aB,1.);
  vec4 pa = uVP*wa, pb = uVP*wb;
  vec2 sa = pa.xy / max(pa.w, 1e-3) * uRes * .5, sb = pb.xy / max(pb.w, 1e-3) * uRes * .5;
  vec2 d = sb - sa; float l = length(d); d = l > 1e-4 ? d / l : vec2(1., 0.);
  vec2 n = vec2(-d.y, d.x);
  bool e = aS.y > .5;
  vec4 p = e ? pb : pa;
  float hw = uWidth * .5 + 1.;
  p.xy += (n * aS.x * hw + d * (e ? .5 : -.5) * uWidth) * 2. / uRes * p.w;
  vU = e ? aU.y : aU.x; vE = aS.x * hw; vD = length(uEye - (e ? wb.xyz : wa.xyz));
  gl_Position = p;
}`;
const LINE_FS = `${HEAD}
in float vU; in float vE; in float vD; out vec4 o;
uniform vec3 uColor; uniform float uAlpha, uDraw, uFrom, uHead, uTail, uFogN, uFogF, uWidth;
void main(){
  float a = uAlpha * clamp(uWidth * .5 + .5 - abs(vE), 0., 1.);
  if (uHead >= 0.) { if (vU > uHead) discard; a *= .08 + .92 * smoothstep(uHead - uTail, uHead, vU); }
  else if (vU > uDraw || vU < uFrom) discard;
  a *= 1. - smoothstep(uFogN, uFogF, vD) * .9;
  o = vec4(uColor * a, a);
}`;

const QUAD_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aQ;
uniform mat4 uModel, uVP; uniform vec4 uRect; out vec2 vUV; out vec2 vQ;
void main(){ vQ = aQ; vUV = uRect.xy + vec2(aQ.x, 1. - aQ.y) * uRect.zw; gl_Position = uVP * uModel * vec4(aPos, 1.); }`;
const QUAD_FS = `${HEAD}
in vec2 vUV; in vec2 vQ; out vec4 o;
uniform sampler2D uA, uB; uniform float uAlpha, uSweep, uRadius; uniform vec2 uSize; uniform vec3 uEdge;
void main(){
  vec2 p = (vQ - .5) * uSize; vec2 q = abs(p) - (uSize * .5 - uRadius);
  float dist = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uRadius;
  float m = 1. - smoothstep(-fwidth(dist), 0., dist);
  vec4 c = texture(uA, vUV);
  if (uSweep > -.5) {
    float e = vUV.x * .84 + vUV.y * .16;
    vec4 b = texture(uB, vUV);
    c = mix(b, c, smoothstep(uSweep - .006, uSweep + .006, e));
    float line = 1. - smoothstep(0., .0035, abs(e - uSweep));
    c.rgb = mix(c.rgb, uEdge, line * .85);
    c.a = max(c.a, line * .85);
  }
  float a = c.a * uAlpha * m;
  o = vec4(c.rgb * a, a);
}`;

export interface Prog {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): Prog {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

export const programs = (gl: WebGL2RenderingContext) => ({
  solid: compile(gl, SOLID_VS, SOLID_FS),
  line: compile(gl, LINE_VS, LINE_FS),
  quad: compile(gl, QUAD_VS, QUAD_FS)
});
export type Programs = ReturnType<typeof programs>;

/* ───────────── Meshes ───────────── */

export interface Mesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

/** Interleaved floats; `sizes` is the float count of each attribute, in location order. */
export function mesh(gl: WebGL2RenderingContext, data: number[] | Float32Array, sizes: number[]): Mesh {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
  const per = sizes.reduce((a, b) => a + b, 0);
  let off = 0;
  sizes.forEach((n, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, per * 4, off * 4);
    off += n;
  });
  gl.bindVertexArray(null);
  return { vao, count: data.length / per };
}

/* ───────────── Geometry, built in code ───────────── */

/**
 * A profile's corners rounded with arcs of radius `r` (a machined part has no
 * knife edges: the small radius is what catches the light). Corners listed in
 * `keep` stay sharp.
 */
export function fillet(prof: [number, number][], r: number, steps = 4, keep: number[] = []): [number, number][] {
  const out: [number, number][] = [prof[0]];
  for (let i = 1; i < prof.length - 1; i++) {
    const p = prof[i], a = prof[i - 1], b = prof[i + 1];
    const da = [a[0] - p[0], a[1] - p[1]], db = [b[0] - p[0], b[1] - p[1]];
    const la = Math.hypot(da[0], da[1]), lb = Math.hypot(db[0], db[1]);
    const t = Math.min(r, la * 0.45, lb * 0.45);
    if (keep.includes(i) || t <= 1e-5) {
      out.push(p);
      continue;
    }
    const s0: [number, number] = [p[0] + (da[0] / la) * t, p[1] + (da[1] / la) * t];
    const s1: [number, number] = [p[0] + (db[0] / lb) * t, p[1] + (db[1] / lb) * t];
    // A quadratic curve through the corner: close to an arc, and tangent at both ends.
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      out.push([(1 - u) * (1 - u) * s0[0] + 2 * u * (1 - u) * p[0] + u * u * s1[0], (1 - u) * (1 - u) * s0[1] + 2 * u * (1 - u) * p[1] + u * u * s1[1]]);
    }
  }
  out.push(prof[prof.length - 1]);
  return out;
}

/**
 * A surface of revolution about z from [r, z] pairs. Normals are smooth across
 * the profile except at creases sharper than `crease` degrees, which stay crisp.
 */
export function lathe(prof: [number, number][], segs: number, crease = 32): number[] {
  const out: number[] = [];
  const nb = prof.slice(0, -1).map((a, i) => {
    const b = prof[i + 1];
    const dr = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dr, dz) || 1;
    return [dz / l, -dr / l];
  });
  const cosC = Math.cos((crease * Math.PI) / 180);
  // The normal of profile point i as seen from band b.
  const nAt = (i: number, b: number): number[] => {
    const o = i === b ? b - 1 : b + 1;
    if (o < 0 || o >= nb.length) return nb[b];
    const d = nb[b][0] * nb[o][0] + nb[b][1] * nb[o][1];
    if (d < cosC) return nb[b];
    const x = nb[b][0] + nb[o][0], y = nb[b][1] + nb[o][1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const at = (j: number, i: number, b: number): number[] => {
    const th = (j / segs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    const r = prof[i][0];
    const [nr, nz] = nAt(i, b);
    return [r * c, r * s, prof[i][1], nr * c, nr * s, nz];
  };
  for (let j = 0; j < segs; j++)
    for (let i = 0; i < prof.length - 1; i++) {
      const a = at(j, i, i), b = at(j + 1, i, i), c = at(j + 1, i + 1, i), d = at(j, i + 1, i);
      out.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  return out;
}

/** Flat triangles from faces given as point loops, with face normals. */
export function faces(list: V3[][]): number[] {
  const out: number[] = [];
  for (const f of list) {
    const n = norm(cross(sub(f[1], f[0]), sub(f[2], f[0])));
    for (let i = 1; i < f.length - 1; i++) for (const p of [f[0], f[i], f[i + 1]]) out.push(...p, ...n);
  }
  return out;
}

/** A faceted gem: a crown and a pavilion round `n` sides. */
export function gem(r: number, top: number, bottom: number, n = 8): number[] {
  const list: V3[][] = [];
  const t: V3 = [0, 0, top], b: V3 = [0, 0, -bottom];
  const ring = (k: number): V3 => [r * Math.cos((k / n) * Math.PI * 2), r * Math.sin((k / n) * Math.PI * 2), 0];
  const inner = (k: number): V3 => [r * 0.55 * Math.cos(((k + 0.5) / n) * Math.PI * 2), r * 0.55 * Math.sin(((k + 0.5) / n) * Math.PI * 2), top * 0.62];
  for (let k = 0; k < n; k++) {
    list.push([ring(k), ring(k + 1), inner(k)]);
    list.push([inner(k), ring(k + 1), inner(k + 1)]);
    list.push([inner(k), inner(k + 1), t]);
    list.push([ring(k + 1), ring(k), b]);
  }
  return faces(list);
}

/** A flat outline in xy extruded `d` deep along -z: the sides and the front face (a convex fan). */
export function slab(pts: [number, number][], d: number): number[] {
  const list: V3[][] = [];
  const n = pts.length;
  list.push(pts.map(([x, y]) => [x, y, 0] as V3));
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    list.push([[x0, y0, 0], [x0, y0, -d], [x1, y1, -d], [x1, y1, 0]]);
  }
  return faces(list);
}

export const quadMesh = (gl: WebGL2RenderingContext): Mesh =>
  mesh(gl, [-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, -0.5, 0, 0, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1], [3, 2]);

/** Line segments with a drawing parameter u (0 to 1) along them, turned into ribbons of a set screen width. */
export class Lines {
  segs: number[] = [];
  seg(a: V3, b: V3, ua: number, ub = ua): this {
    this.segs.push(...a, ...b, ua, ub);
    return this;
  }
  poly(pts: V3[], u0 = 0, u1 = 1, closed = false): this {
    const n = pts.length - (closed ? 0 : 1);
    for (let i = 0; i < n; i++) this.seg(pts[i], pts[(i + 1) % pts.length], u0 + ((u1 - u0) * i) / n, u0 + ((u1 - u0) * (i + 1)) / n);
    return this;
  }
  /** An arc in the plane z, from angle a0 to a1 (radians, counter-clockwise positive). */
  arc(r: number, z: number, a0: number, a1: number, segs: number, u0 = 0, u1 = 1, cx = 0, cy = 0): this {
    const pts: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z]);
    }
    return this.poly(pts, u0, u1);
  }
  circle(r: number, z: number, segs: number, u0 = 0, u1 = 1, cx = 0, cy = 0): this {
    return this.arc(r, z, Math.PI / 2, Math.PI / 2 - Math.PI * 2, segs, u0, u1, cx, cy);
  }
  build(gl: WebGL2RenderingContext): Mesh {
    const s = this.segs;
    const out = new Float32Array((s.length / 8) * 6 * 10);
    let o = 0;
    for (let i = 0; i < s.length; i += 8) {
      for (const [side, end] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        for (let k = 0; k < 8; k++) out[o++] = s[i + k];
        out[o++] = side;
        out[o++] = end;
      }
    }
    return mesh(gl, out, [3, 3, 2, 2]);
  }
}

/* ───────────── Textures ───────────── */

export function texture(gl: WebGL2RenderingContext, img: TexImageSource): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
}
