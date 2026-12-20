import { favelaSheets } from './favela';
import type { TextureCatalog } from './catalog';
import { rgb } from '../core/math';
import { makeRng } from '../core/rng';
import { createTexture, type Texture } from '../render/texture';

/**
 * Procedural pixel-art textures in the "gritty 90s pixel art, modern palette" style.
 * Every material uses a fixed colour ramp, 4x4 Bayer dithering, 1px bevels and tileable noise.
 * All generators are deterministic. Real art can replace any of them: drop <name>.png into
 * public/textures/ and list the name in public/textures/index.json (see src/assets/overrides.ts).
 */

type C = readonly [number, number, number];

// ---------------------------------------------------------------------------------------------
// Toolkit
// ---------------------------------------------------------------------------------------------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
const sm = (t: number) => t * t * (3 - 2 * t);
const cl = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: C, b: C, t: number): C => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c: C, k: number): C => [c[0] * k, c[1] * k, c[2] * k];
const c8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/** Integer hash -> 0..1 (for per-cell decisions that must not depend on call order). */
function hash3(a: number, b: number, c: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise that tiles over (w, h). cx/cy are the lattice cell size in pixels. */
function noise(seed: number, cx: number, cy = cx, w = 64, h = 64) {
  const gw = Math.max(1, Math.floor(w / cx));
  const gh = Math.max(1, Math.floor(h / cy));
  const r = makeRng(seed);
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = r.next();
  return (x: number, y: number) => {
    const fx = x / cx;
    const fy = y / cy;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = sm(fx - x0);
    const ty = sm(fy - y0);
    const xa = ((x0 % gw) + gw) % gw;
    const ya = ((y0 % gh) + gh) % gh;
    const xb = (xa + 1) % gw;
    const yb = (ya + 1) % gh;
    const a = g[ya * gw + xa];
    const b = g[ya * gw + xb];
    const c = g[yb * gw + xa];
    const d = g[yb * gw + xb];
    const top = a + (b - a) * tx;
    return top + (c + (d - c) * tx - top) * ty;
  };
}

/** 4-octave tiling fractal noise, ~0..1 (centred on 0.5). */
function fbm(seed: number, w = 64, h = 64) {
  const a = noise(seed, 32, 32, w, h);
  const b = noise(seed + 1, 16, 16, w, h);
  const c = noise(seed + 2, 8, 8, w, h);
  const d = noise(seed + 3, 4, 4, w, h);
  return (x: number, y: number) => a(x, y) * 0.4 + b(x, y) * 0.3 + c(x, y) * 0.2 + d(x, y) * 0.1;
}

/** Pick from a colour ramp at fractional position t (0..1), dithering between neighbouring steps. */
function rampD(ramp: readonly C[], t: number, x: number, y: number): C {
  const f = cl(t) * (ramp.length - 1);
  const i = Math.floor(f);
  const up = f - i > bayer(x, y) ? 1 : 0;
  return ramp[Math.min(ramp.length - 1, i + up)];
}

/** Drawing surface for textures. Coordinates wrap (tileable by construction). */
class Cv {
  readonly tex: Texture;
  readonly w: number;
  readonly h: number;
  private d: Uint32Array;
  constructor(name: string, w = 64, h = 64) {
    this.tex = createTexture(name, w, h);
    this.w = w;
    this.h = h;
    this.d = this.tex.data;
  }
  set(x: number, y: number, c: C) {
    x = Math.floor(x) & this.tex.wm;
    y = Math.floor(y) & this.tex.hm;
    this.d[y * this.w + x] = rgb(c8(c[0]), c8(c[1]), c8(c[2]));
  }
  /** Make a pixel fully transparent (cutout hole). */
  clear(x: number, y: number) {
    this.d[(Math.floor(y) & this.tex.hm) * this.w + (Math.floor(x) & this.tex.wm)] = 0;
  }
  get(x: number, y: number): C {
    const v = this.d[(Math.floor(y) & this.tex.hm) * this.w + (Math.floor(x) & this.tex.wm)];
    return [v & 255, (v >> 8) & 255, (v >> 16) & 255];
  }
  /** Mix colour c over the existing pixel with weight a. */
  blend(x: number, y: number, c: C, a: number) {
    this.set(x, y, mix(this.get(x, y), c, a));
  }
  /** Multiply existing pixel brightness. */
  shadeAt(x: number, y: number, k: number) {
    this.set(x, y, mul(this.get(x, y), k));
  }
  each(fn: (x: number, y: number, c: C) => C | void) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const r = fn(x, y, this.get(x, y));
        if (r) this.set(x, y, r);
      }
    return this;
  }
  fill(c: C) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, c);
    return this;
  }
  rect(x: number, y: number, w: number, h: number, c: C) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  hline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.set(x + i, y, c);
  }
  vline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.set(x, y + i, c);
  }
  /** 1px bevel: light top/left, dark bottom/right. */
  bevel(x: number, y: number, w: number, h: number, hi: C, lo: C) {
    this.hline(x, y, w, hi);
    this.vline(x, y, h, hi);
    this.hline(x, y + h - 1, w, lo);
    this.vline(x + w - 1, y, h, lo);
    this.set(x + w - 1, y, mix(hi, lo, 0.5));
    this.set(x, y + h - 1, mix(hi, lo, 0.5));
  }
  line(x0: number, y0: number, x1: number, y1: number, c: C) {
    let dx = Math.abs(x1 - x0);
    let dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }
  disc(cx: number, cy: number, r: number, c: C) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.5) this.set(cx + x, cy + y, c);
  }
}

/** Dithered, streaky dirt: darkens in 1..2 Bayer-dithered steps. vgrad adds darkening toward the bottom. */
function grime(cv: Cv, seed: number, strength = 1, vgrad = 0.22) {
  const streak = noise(seed, 6, 48, cv.w, cv.h);
  const blot = fbm(seed + 7, cv.w, cv.h);
  cv.each((x, y, c) => {
    const v = streak(x, y) * 0.55 + blot(x, y) * 0.45;
    const d = cl((v - 0.42) * 2.4 * strength + (y / cv.h) * vgrad * strength, 0, 1.4);
    const lvl = d * 1.6;
    const n = Math.floor(lvl) + (lvl - Math.floor(lvl) > bayer(x, y) ? 1 : 0);
    if (n <= 0) return;
    return mul(c, 1 - 0.13 * Math.min(2, n));
  });
}

/** Single-pixel light/dark flecks. */
function speckle(cv: Cv, seed: number, density: number, hi = 1.2, lo = 0.8) {
  const r = makeRng(seed);
  cv.each((_x, _y, c) => {
    const v = r.next();
    if (v < density * 0.5) return mul(c, hi);
    if (v < density) return mul(c, lo);
  });
}

/** Wandering crack with a faint lit edge. */
function crack(cv: Cv, seed: number, x: number, y: number, len: number, dark: C, vertical = true) {
  const r = makeRng(seed);
  let cx = x;
  let cy = y;
  for (let i = 0; i < len; i++) {
    cv.set(cx, cy, dark);
    cv.blend(cx + 1, cy, [255, 255, 255], 0.1);
    if (vertical) {
      cy++;
      cx += r.next() < 0.35 ? (r.next() < 0.5 ? -1 : 1) : 0;
    } else {
      cx++;
      cy += r.next() < 0.35 ? (r.next() < 0.5 ? -1 : 1) : 0;
    }
  }
}

const darkest = (ramp: readonly C[]) => ramp[0];

// ---------------------------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------------------------

const BRICK_RED: C[] = [[58, 24, 28], [88, 36, 34], [122, 52, 42], [152, 70, 50], [182, 94, 62]];
const MORTAR_RED: C[] = [[44, 38, 42], [70, 64, 64], [100, 94, 88]];
const BRICK_DARK: C[] = [[30, 26, 32], [48, 40, 46], [68, 56, 60], [90, 74, 74], [112, 94, 90]];
const MORTAR_DARK: C[] = [[24, 22, 28], [40, 38, 44], [62, 58, 62]];

function brickWall(name: string, ramp: C[], mortar: C[], seed: number, grimeK = 1): Cv {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 100);
  cv.each((x, y) => rampD(mortar, 0.2 + nz(x, y) * 0.7, x, y));
  for (let row = 0; row < 8; row++) {
    const off = row & 1 ? 8 : 0;
    for (let i = 0; i < 4; i++) {
      const bx = i * 16 + off;
      const by = row * 8;
      const tone = 0.2 + rng.next() * 0.55;
      for (let dy = 0; dy < 7; dy++)
        for (let dx = 0; dx < 15; dx++) {
          const x = bx + dx;
          const y = by + dy;
          let t = tone + (nz(x, y) - 0.5) * 0.55 + (rng.next() - 0.5) * 0.12;
          if (dy === 0) t += 0.3;
          else if (dy === 6) t -= 0.32;
          if (dx === 0) t += 0.12;
          else if (dx === 14) t -= 0.18;
          cv.set(x, y, rampD(ramp, t, x, y));
        }
      // chipped corner + pits
      if (rng.next() < 0.35) {
        const cx = rng.next() < 0.5 ? 0 : 14;
        const cy = rng.next() < 0.5 ? 0 : 6;
        cv.set(bx + cx, by + cy, rampD(mortar, 0.4, bx, by));
      }
      for (let k = rng.int(0, 2); k > 0; k--) cv.set(bx + rng.int(2, 12), by + rng.int(1, 5), ramp[0]);
    }
  }
  grime(cv, seed + 200, grimeK, 0.25);
  return cv;
}

// 3x5 pixel font for the graffiti tag
const FONT: Record<string, string[]> = {
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  A: ['010', '101', '111', '101', '101'],
};

function brickGraffiti(name: string, seed: number): Texture {
  const cv = brickWall(name, BRICK_RED, MORTAR_RED, seed, 0.8);
  const rng = makeRng(seed + 5);
  const text = 'DEAD';
  const S = 3; // block scale
  const shear = 0.35;
  const ox = 9;
  const oy = 12;
  const OUT: C = [26, 10, 18];
  const FILL: C = [232, 98, 40];
  const HI: C = [255, 196, 72];
  const SH: C = [158, 36, 46];
  const cells: { x: number; y: number }[] = [];
  for (let ci = 0; ci < text.length; ci++) {
    const glyph = FONT[text[ci]];
    for (let gy = 0; gy < 5; gy++)
      for (let gx = 0; gx < 3; gx++)
        if (glyph[gy][gx] === '1') cells.push({ x: ox + ci * (3 * S + 1) + gx * S, y: oy + gy * S });
  }
  const put = (x: number, y: number, c: C) => cv.set(x + Math.round((5 * S - (y - oy)) * shear), y, c);
  // outline / drop shadow first
  for (const c of cells)
    for (let dy = -1; dy <= S + 1; dy++) for (let dx = -1; dx <= S + 1; dx++) put(c.x + dx, c.y + dy, OUT);
  for (const c of cells)
    for (let dy = 0; dy < S; dy++)
      for (let dx = 0; dx < S; dx++) put(c.x + dx, c.y + dy, dy === 0 || dx === 0 ? HI : dy === S - 1 || dx === S - 1 ? SH : FILL);
  // drips
  for (const c of cells) {
    if (c.y + S < oy + 5 * S - 1 || rng.next() < 0.45) continue;
    const len = rng.int(3, 9);
    const dx = c.x + rng.int(0, S - 1);
    for (let i = 0; i < len; i++) put(dx, oy + 5 * S + 1 + i, i === len - 1 ? HI : FILL);
  }
  // underline swoosh + small tag
  for (let i = 0; i < 36; i++) {
    cv.set(10 + i, oy + 5 * S + 6 + Math.round(Math.sin(i / 7) * 1.4), i % 5 === 0 ? SH : FILL);
  }
  cv.set(50, 50, HI);
  grime(cv, seed + 9, 0.35, 0.1);
  return cv.tex;
}

const CONC: C[] = [[50, 54, 64], [70, 75, 87], [92, 97, 110], [114, 119, 131], [138, 143, 154]];
const RED_STRIPE: C[] = [[84, 14, 18], [128, 24, 26], [170, 38, 34], [204, 62, 50]];

function concrete(name: string, seed: number, stripe: boolean): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 50);
  const blot = noise(seed + 60, 2, 2);
  cv.each((x, y) => {
    let t = 0.4 + (nz(x, y) - 0.5) * 0.9 + (blot(x, y) - 0.5) * 0.25 + (rng.next() - 0.5) * 0.1;
    const lx = x & 31;
    const ly = y & 31;
    if (lx === 0 || ly === 0) return mul(darkest(CONC), 0.75);
    if (lx === 1 || ly === 1) t += 0.28;
    if (lx === 31 || ly === 31) t -= 0.18;
    return rampD(CONC, t, x, y);
  });
  // form-tie holes
  for (const px of [0, 32])
    for (const py of [0, 32])
      for (const [hx, hy] of [[7, 7], [24, 7], [7, 24], [24, 24]]) {
        cv.rect(px + hx, py + hy, 2, 2, [26, 28, 36]);
        cv.set(px + hx, py + hy + 2, CONC[3]);
        cv.set(px + hx + 1, py + hy + 2, CONC[3]);
        cv.set(px + hx - 1, py + hy - 1, CONC[1]);
      }
  crack(cv, seed + 1, rng.int(6, 26), 3, 20, [30, 32, 40]);
  crack(cv, seed + 2, rng.int(36, 58), 34, 16, [30, 32, 40]);
  if (stripe) {
    for (let x = 0; x < 64; x++) {
      cv.set(x, 35, [22, 8, 12]);
      cv.set(x, 44, [22, 8, 12]);
      for (let y = 36; y <= 43; y++) {
        const t = y === 36 ? 0.95 : y === 37 ? 0.7 : y >= 42 ? (y === 43 ? 0.0 : 0.3) : 0.45 + (nz(x, y) - 0.5) * 0.4;
        cv.set(x, y, rampD(RED_STRIPE, t, x, y));
      }
    }
  }
  grime(cv, seed + 3, 1, 0.3);
  speckle(cv, seed + 4, 0.06);
  return cv.tex;
}

const TILE_W: C[] = [[118, 128, 134], [156, 166, 170], [190, 198, 198], [222, 226, 222], [244, 244, 236]];
const TILE_GREEN: C[] = [[18, 50, 40], [28, 74, 56], [42, 102, 74], [66, 134, 98]];
const GROUT_T: C[] = [[78, 86, 86], [104, 112, 110], [128, 134, 128]];

function whiteTile(name: string, seed: number, band: boolean): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 20);
  const tones = Array.from({ length: 64 }, () => 0.45 + rng.next() * 0.4);
  cv.each((x, y) => {
    const lx = x & 7;
    const ly = y & 7;
    const green = band && y >= 32 && y < 48;
    if (lx === 0 || ly === 0) return rampD(GROUT_T, 0.15 + nz(x, y) * 0.8, x, y);
    let t = tones[(y >> 3) * 8 + (x >> 3)] + (nz(x, y) - 0.5) * 0.3 + (rng.next() - 0.5) * 0.06;
    if (lx === 1 || ly === 1) t += 0.22;
    if (lx === 7 || ly === 7) t -= 0.22;
    return rampD(green ? TILE_GREEN : TILE_W, green ? t * 0.9 : t, x, y);
  });
  if (band) {
    // dark cap line over and under the band
    for (let x = 0; x < 64; x++) {
      cv.set(x, 31, mix(cv.get(x, 31), [20, 30, 30], 0.55));
      cv.set(x, 48, mix(cv.get(x, 48), [20, 30, 30], 0.55));
    }
  }
  // cracked tiles + chips
  for (let k = 0; k < 3; k++) {
    const tx = rng.int(0, 7) * 8;
    const ty = rng.int(0, 7) * 8;
    cv.line(tx + 2, ty + 1, tx + rng.int(4, 7), ty + rng.int(4, 7), [50, 56, 58]);
  }
  for (let k = 0; k < 4; k++) {
    const tx = rng.int(0, 7) * 8 + (rng.next() < 0.5 ? 1 : 7);
    const ty = rng.int(0, 7) * 8 + (rng.next() < 0.5 ? 1 : 7);
    cv.set(tx, ty, [58, 62, 62]);
  }
  grime(cv, seed + 30, 1.15, 0.3);
  return cv.tex;
}

const LAB: C[] = [[68, 73, 84], [90, 95, 107], [114, 119, 131], [140, 145, 156], [166, 171, 181]];

function labPanel(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const chunk = noise(seed + 2, 2, 2);
  const SEAM: C = [30, 33, 41];
  cv.each((x, y) => {
    const lx = x & 31;
    const ly = y & 31;
    if (lx === 0 || ly === 0) return SEAM;
    let t = 0.5 + (nz(x, y) - 0.5) * 0.7 + (chunk(x, y) - 0.5) * 0.3 + (rng.next() - 0.5) * 0.06;
    if (lx === 1 || ly === 1) t += 0.3;
    if (lx === 31 || ly === 31) t -= 0.22;
    // faint inset line 3px in
    if ((lx === 4 && ly > 3 && ly < 29) || (ly === 4 && lx > 3 && lx < 29)) t -= 0.14;
    if ((lx === 28 && ly > 3 && ly < 29) || (ly === 28 && lx > 3 && lx < 29)) t += 0.1;
    return rampD(LAB, t, x, y);
  });
  // red stripe across the corridor
  for (let x = 0; x < 64; x++) {
    cv.set(x, 37, [26, 8, 12]);
    cv.set(x, 46, [26, 8, 12]);
    for (let y = 38; y <= 45; y++) {
      const t = y === 38 ? 0.95 : y === 39 ? 0.7 : y >= 44 ? (y === 45 ? 0 : 0.28) : 0.45 + (chunk(x, y) - 0.5) * 0.5;
      cv.set(x, y, rampD(RED_STRIPE, t, x, y));
    }
    if ((x & 31) === 0) for (let y = 37; y <= 46; y++) cv.shadeAt(x, y, 0.55);
  }
  // screws
  for (const px of [0, 32])
    for (const py of [0, 32])
      for (const [sx, sy] of [[3, 3], [28, 3], [3, 28], [28, 28]]) {
        cv.set(px + sx, py + sy, [44, 48, 58]);
        cv.set(px + sx + 1, py + sy + 1, LAB[3]);
      }
  grime(cv, seed + 3, 1, 0.3);
  return cv.tex;
}

const STEEL: C[] = [[44, 48, 58], [64, 69, 80], [86, 92, 104], [110, 116, 128], [138, 144, 156]];

function metalShutter(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const rust = noise(seed + 2, 4, 40);
  const SLAT = [0.82, 0.58, 0.4, 0.18];
  const RUST: C[] = [[78, 38, 24], [118, 58, 28], [150, 84, 38]];
  cv.each((x, y) => {
    let t = SLAT[y & 3] + (nz(x, y) - 0.5) * 0.3 + (rng.next() - 0.5) * 0.05;
    if (x < 3 || x > 60) t = 0.25 + (x === 3 || x === 60 ? 0.3 : 0) + (nz(x, y) - 0.5) * 0.2;
    let c = rampD(STEEL, t, x, y);
    const rv = rust(x, y) * 0.7 + nz(x, y) * 0.3;
    if (rv > 0.6) c = mix(c, rampD(RUST, (rv - 0.6) * 3.5, x, y), 0.7);
    return c;
  });
  // dents
  for (const [dx, dy, r] of [[18, 14, 5], [44, 36, 6], [26, 44, 4]]) {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const d = Math.hypot(x, y);
        if (d > r) continue;
        const k = x + y < 0 ? 0.82 : 1.2;
        if (d > r - 1.5) cv.shadeAt(dx + x, dy + y, k);
      }
  }
  // handle plate + bolts
  cv.rect(24, 49, 16, 5, STEEL[1]);
  cv.bevel(24, 49, 16, 5, STEEL[4], STEEL[0]);
  cv.rect(27, 51, 10, 1, STEEL[0]);
  cv.set(25, 50, STEEL[4]);
  cv.set(38, 50, STEEL[4]);
  cv.hline(0, 62, 64, STEEL[0]);
  cv.hline(0, 63, 64, [24, 26, 32]);
  grime(cv, seed + 3, 0.9, 0.25);
  return cv.tex;
}

const HAZ_Y: C[] = [[132, 98, 10], [182, 140, 16], [224, 178, 28], [248, 208, 64]];
const HAZ_K: C[] = [[12, 12, 14], [24, 24, 28], [40, 40, 46]];

function hazardStripe(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  cv.each((x, y) => {
    const p = (x + y) & 15;
    const yellow = p < 8;
    let t = 0.55 + (nz(x, y) - 0.5) * 0.5 + (rng.next() - 0.5) * 0.08;
    if (p === 0 || p === 8) t -= 0.35;
    if (p === 1 || p === 9) t += 0.2;
    return yellow ? rampD(HAZ_Y, t, x, y) : rampD(HAZ_K, t * 0.8, x, y);
  });
  // worn paint chips down to bare steel
  const wear = noise(seed + 2, 5, 5);
  cv.each((x, y) => {
    const w = wear(x, y);
    if (w > 0.78 && w - 0.78 > (bayer(x, y) - 0.5) * 0.12 + 0.05) return rampD(STEEL, 0.3 + nz(x, y) * 0.5, x, y);
  });
  // steel frame rails
  for (const [y0, hi, lo] of [[0, STEEL[3], STEEL[1]], [60, STEEL[3], STEEL[1]]] as const) {
    cv.rect(0, y0, 64, 4, STEEL[2]);
    cv.hline(0, y0, 64, hi);
    cv.hline(0, y0 + 3, 64, lo);
    for (let x = 4; x < 64; x += 16) {
      cv.set(x, y0 + 1, STEEL[4]);
      cv.set(x + 1, y0 + 2, STEEL[0]);
    }
  }
  grime(cv, seed + 3, 0.9, 0.25);
  return cv.tex;
}

const WOOD: C[] = [[56, 34, 22], [82, 52, 30], [110, 72, 40], [138, 96, 54], [166, 122, 72]];

function woodCrate(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const grain = noise(seed + 1, 24, 3);
  const grain2 = noise(seed + 2, 10, 2);
  const nz = fbm(seed + 3);
  const FR = 7; // frame width
  const plankTone = [0.5, 0.38, 0.55, 0.43, 0.6, 0.4, 0.5, 0.45];
  cv.each((x, y) => {
    const edge = Math.min(x, y, 63 - x, 63 - y);
    const inFrame = edge < FR;
    const row = y >> 3;
    let t = (inFrame ? 0.55 : plankTone[row & 7]) + (grain(x, y) - 0.5) * 0.45 + (grain2(x, y) - 0.5) * 0.25 + (nz(x, y) - 0.5) * 0.15;
    if (inFrame) {
      // vertical grain on side beams, horizontal on top/bottom beams
      if (edge === FR - 1) t -= 0.3;
      if (edge === 0) t -= 0.3;
      if (edge === 1) t += 0.2;
    } else {
      if ((y & 7) === 7) t -= 0.35;
      if ((y & 7) === 0) t += 0.22;
    }
    return rampD(WOOD, t, x, y);
  });
  // diagonal brace
  for (let i = 0; i < 64; i++) {
    for (let k = -3; k <= 3; k++) {
      const x = i + k;
      const y = i;
      if (x < FR - 1 || x > 64 - FR || y < FR - 1 || y > 64 - FR) continue;
      const t = 0.5 + (grain(x, y) - 0.5) * 0.4 + (k === -3 ? -0.25 : k === 3 ? -0.3 : k === -2 ? 0.2 : 0);
      cv.set(x, y, rampD(WOOD, t, x, y));
    }
  }
  // nails
  for (const [nx, ny] of [[3, 3], [60, 3], [3, 60], [60, 60], [14, 14], [49, 49]]) {
    cv.set(nx, ny, [30, 26, 24]);
    cv.set(nx - 1, ny - 1, [190, 180, 160]);
  }
  // knots
  for (let k = 0; k < 3; k++) {
    const kx = rng.int(12, 50);
    const ky = rng.int(12, 50);
    cv.set(kx, ky, WOOD[0]);
    cv.set(kx + 1, ky, WOOD[1]);
    cv.set(kx, ky + 1, WOOD[1]);
  }
  grime(cv, seed + 4, 0.8, 0.2);
  return cv.tex;
}

function chainlink(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const wall = noise(seed + 2, 16, 8);
  // dark backdrop: smudgy brick-and-shadow
  cv.each((x, y) => {
    let t = 0.3 + (nz(x, y) - 0.5) * 0.6 + (y / 64) * 0.15;
    if ((y & 7) === 7 || ((x + ((y >> 3) & 1) * 8) & 15) === 15) t -= 0.2;
    if (wall(x, y) > 0.62) t += 0.18;
    return rampD([[10, 11, 18], [18, 20, 30], [28, 30, 44], [42, 40, 54]], t, x, y);
  });
  const WIRE: C[] = [[70, 76, 90], [106, 114, 130], [146, 154, 170], [198, 206, 220]];
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const a = (x + y) & 7;
      const b = (x - y) & 7;
      if (a === 0 || b === 0) {
        let t = 0.45 + (nz(x, y) - 0.5) * 0.35;
        if (a === 0 && b === 0) t += 0.35; // knot
        else if (b === 0) t -= 0.12;
        cv.set(x, y, rampD(WIRE, t, x, y));
      } else if (a === 1 || b === 1) {
        // faint shadow beside the wire
        cv.shadeAt(x, y, 0.72);
      }
    }
  // rain glints
  for (let k = 0; k < 14; k++) cv.set(rng.int(0, 63), rng.int(0, 63), WIRE[3]);
  // top rail and side posts
  cv.rect(0, 0, 64, 4, WIRE[1]);
  cv.hline(0, 0, 64, WIRE[3]);
  cv.hline(0, 1, 64, WIRE[2]);
  cv.hline(0, 3, 64, WIRE[0]);
  cv.hline(0, 4, 64, [12, 12, 18]);
  for (const px of [0, 61]) {
    cv.rect(px, 0, 3, 64, WIRE[1]);
    cv.vline(px, 0, 64, WIRE[3]);
    cv.vline(px + 1, 0, 64, WIRE[2]);
    cv.vline(px + 2, 0, 64, WIRE[0]);
  }
  grime(cv, seed + 3, 0.6, 0.15);
  return cv.tex;
}

/**
 * Free-standing chainlink fence for cutout edges: wire diamonds over alpha-0 holes, a top rail
 * and one post at the left of each tile. Edge textures hang from the edge top, so the rail sits there.
 */
function chainlinkFence(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const WIRE: C[] = [[70, 76, 90], [106, 114, 130], [146, 154, 170], [198, 206, 220]];
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const a = (x + y) & 7;
      const b = (x - y) & 7;
      if (a !== 0 && b !== 0) {
        cv.clear(x, y);
        continue;
      }
      let t = 0.45 + (nz(x, y) - 0.5) * 0.35 - (y / 64) * 0.15;
      if (a === 0 && b === 0) t += 0.35; // knot
      else if (b === 0) t -= 0.12;
      // rust streaks lower down
      const c = rampD(WIRE, t, x, y);
      cv.set(x, y, nz(x * 2, y) > 0.68 && y > 24 ? mix(c, [96, 58, 34], 0.45) : c);
    }
  // rain glints on the wire
  for (let k = 0; k < 10; k++) {
    const x = rng.int(0, 63);
    const y = rng.int(0, 63);
    if (((x + y) & 7) === 0 || ((x - y) & 7) === 0) cv.set(x, y, WIRE[3]);
  }
  // top rail
  cv.hline(0, 0, 64, WIRE[3]);
  cv.hline(0, 1, 64, WIRE[2]);
  cv.hline(0, 2, 64, WIRE[1]);
  cv.hline(0, 3, 64, WIRE[0]);
  // post
  for (let y = 0; y < 64; y++) {
    const k = 1 - (y / 64) * 0.25;
    cv.set(0, y, mul(WIRE[3], k));
    cv.set(1, y, mul(WIRE[2], k));
    cv.set(2, y, mul(WIRE[0], k));
  }
  cv.rect(0, 0, 3, 2, WIRE[3]); // post cap
  return cv.tex;
}

/**
 * Window for a cutout edge (texture top = edge top): metal frame, a sill, a plaster wall below and
 * clear glass (alpha 0) with a few opaque highlight streaks. `broken`: only jagged shards stay in the frame.
 */
function windowPane(name: string, seed: number, broken: boolean): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const FRAME: C[] = [[30, 34, 38], [52, 58, 62], [78, 86, 90], [112, 120, 122]];
  const WALL: C[] = [[44, 40, 42], [62, 56, 56], [82, 74, 72], [100, 92, 88]];
  const GLASS: C[] = [[90, 112, 128], [128, 152, 168], [176, 196, 210], [220, 232, 240]];
  const SILL = 38;
  // Glass area: x 3..60, y 4..SILL-1.
  // Broken pane: triangular shards jut in from each frame side, one per 8px segment.
  const tri = (along: number, depth: number, side: number) => {
    const local = Math.abs((along & 7) - 3.5) / 4;
    const peak = hash3(seed, along >> 3, side) ** 1.5 * 13;
    return depth < peak * (1 - local);
  };
  const shard = (x: number, y: number) =>
    tri(x, y - 4, 0) || tri(x + 3, SILL - 1 - y, 1) || tri(y, x - 3, 2) || tri(y + 5, 60 - x, 3);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      if (y >= SILL + 3) {
        // plaster wall under the sill
        let t = 0.45 + (nz(x, y) - 0.5) * 0.5;
        if (y === SILL + 3) t -= 0.35; // shadow under the sill
        cv.set(x, y, rampD(WALL, t, x, y));
      } else if (y >= SILL) {
        cv.set(x, y, rampD(FRAME, y === SILL ? 0.95 : 0.55 - (y - SILL) * 0.15, x, y));
      } else if (y < 4 || x < 3 || x > 60) {
        // frame: lit top/left, dark inner lip
        let t = 0.55 + (nz(x, y) - 0.5) * 0.2;
        if (y === 0 || x === 0) t += 0.3;
        if (y === 3 || x === 2 || x === 63) t -= 0.3;
        cv.set(x, y, rampD(FRAME, t, x, y));
      } else if (broken && !shard(x, y)) {
        cv.clear(x, y);
      } else {
        // Diagonal reflection streaks; everything else is see-through.
        const d = (x + y * 0.6 + 64) % 26;
        const streak = d < 2.2 || (d > 9 && d < 10);
        if (broken) {
          // Shards are opaque: dim glass with a lit rim on the broken edge.
          const rim = !shard(x + 1, y) || !shard(x, y + 1) || !shard(x - 1, y) || !shard(x, y - 1);
          cv.set(x, y, rampD(GLASS, rim ? 0.9 : streak ? 0.55 : 0.12 + nz(x, y) * 0.2, x, y));
        } else if (streak) cv.set(x, y, rampD(GLASS, 0.75, x, y));
        else cv.clear(x, y);
      }
    }
  // grime spots on the wall
  for (let k = 0; k < 30; k++) cv.shadeAt(rng.int(0, 63), rng.int(SILL + 4, 63), 0.8);
  return cv.tex;
}

// ---------------------------------------------------------------------------------------------
// Floors / ceilings
// ---------------------------------------------------------------------------------------------

const ASPH: C[] = [[30, 33, 42], [44, 48, 60], [60, 65, 79], [78, 84, 99], [100, 107, 123]];
const PUDDLE: C[] = [[44, 52, 72], [62, 74, 98], [84, 98, 124], [112, 126, 150], [150, 164, 186]];

function asphalt(name: string, seed: number, wet: boolean): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const coarse = noise(seed + 2, 2, 2);
  cv.each((x, y) => {
    let t = 0.32 + (nz(x, y) - 0.5) * 0.55 + (coarse(x, y) - 0.5) * 0.3;
    const r = rng.next();
    if (r < 0.07) t += 0.35;
    else if (r < 0.15) t -= 0.25;
    return rampD(ASPH, t, x, y);
  });
  // tar-repair seam rectangle
  for (let i = 0; i < 22; i++) {
    cv.set(10 + i, 40, ASPH[0]);
    cv.set(10 + i, 52, ASPH[0]);
    cv.set(10 + i, 41, ASPH[3]);
    if (i < 12) {
      cv.set(10, 40 + i, ASPH[0]);
      cv.set(31, 40 + i, ASPH[0]);
    }
  }
  crack(cv, seed + 5, 46, 4, 30, [14, 15, 20]);
  crack(cv, seed + 6, 6, 12, 18, [14, 15, 20], false);
  if (wet) {
    const pn = fbm(seed + 30);
    const streak = noise(seed + 31, 3, 18);
    const rimN = noise(seed + 32, 3, 3);
    cv.each((x, y, c) => {
      const p = pn(x, y);
      if (p < 0.635) return mul(c, 0.86); // generally damp = darker
      const depth = (p - 0.635) / 0.06;
      if (depth < 0.15) return rampD(PUDDLE, 0.05 + rimN(x, y) * 0.2, x, y); // wet rim
      let t = 0.35 + (nz(x, y) - 0.5) * 0.5 + (y / 64 - 0.5) * 0.15;
      let col = rampD(PUDDLE, t, x, y);
      const s = streak(x, y);
      if (s > 0.66) col = mix(col, (x >> 3) & 1 ? [214, 118, 72] : [206, 56, 84], cl((s - 0.66) * 4, 0, 0.75) * (bayer(x, y) < 0.7 ? 1 : 0.4));
      else if (s < 0.2) col = mix(col, [150, 170, 210], 0.25);
      return col;
    });
    // ripple rings
    for (const [rx, ry, r0] of [[16, 20, 3], [44, 14, 5], [38, 46, 4]]) {
      if (pn(rx, ry) < 0.6) continue;
      for (let a = 0; a < 48; a++) {
        const an = (a / 48) * Math.PI * 2;
        cv.set(rx + Math.cos(an) * r0 * 1.5, ry + Math.sin(an) * r0 * 0.75, PUDDLE[4]);
        if (r0 > 3) cv.set(rx + Math.cos(an) * (r0 - 2) * 1.5, ry + Math.sin(an) * (r0 - 2) * 0.75, PUDDLE[3]);
      }
    }
  }
  grime(cv, seed + 9, 0.5, 0);
  return cv.tex;
}

const SIDE: C[] = [[56, 58, 68], [78, 81, 93], [100, 104, 116], [124, 128, 140], [148, 152, 162]];

function sidewalk(name: string, seed: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const fine = noise(seed + 2, 2, 2);
  cv.each((x, y) => {
    const lx = x & 31;
    const ly = y & 31;
    if (lx === 0 || ly === 0) return [26, 28, 34];
    let t = 0.5 + (nz(x, y) - 0.5) * 0.8 + (fine(x, y) - 0.5) * 0.25;
    if (lx === 1 || ly === 1) t += 0.28;
    if (lx === 31 || ly === 31) t -= 0.2;
    return rampD(SIDE, t, x, y);
  });
  // oil stain, gum, pebbles
  const stain = noise(seed + 3, 12, 12);
  cv.each((x, y, c) => (stain(x, y) > 0.7 ? mul(c, 0.8) : undefined));
  for (let k = 0; k < 7; k++) {
    const gx = rng.int(3, 60);
    const gy = rng.int(3, 60);
    cv.set(gx, gy, [58, 52, 56]);
    if (rng.next() < 0.5) cv.set(gx + 1, gy, [74, 66, 70]);
  }
  crack(cv, seed + 4, 12, 2, 28, [22, 24, 30]);
  crack(cv, seed + 5, 40, 33, 24, [22, 24, 30]);
  speckle(cv, seed + 6, 0.1);
  grime(cv, seed + 7, 0.7, 0);
  return cv.tex;
}

function floorTiles(name: string, seed: number, ramp: C[], grout: C, size: number, variance: number): Texture {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const per = 64 / size;
  const tones = Array.from({ length: per * per }, () => 0.3 + rng.next() * variance);
  const m = size - 1;
  cv.each((x, y) => {
    const lx = x & m;
    const ly = y & m;
    if (lx === 0 || ly === 0) return mul(grout, 0.8 + nz(x, y) * 0.4);
    let t = tones[((y / size) | 0) * per + ((x / size) | 0)] + (nz(x, y) - 0.5) * 0.35 + (rng.next() - 0.5) * 0.08;
    if (lx === 1 || ly === 1) t += 0.22;
    if (lx === m || ly === m) t -= 0.2;
    return rampD(ramp, t, x, y);
  });
  // scuffs: short bright streaks
  for (let k = 0; k < 8; k++) {
    const sx = rng.int(0, 63);
    const sy = rng.int(0, 63);
    const len = rng.int(3, 7);
    for (let i = 0; i < len; i++) if ((sx + i) % size && sy % size) cv.blend(sx + i, sy, [210, 205, 190], 0.18);
  }
  for (let k = 0; k < 2; k++) {
    const tx = rng.int(0, per - 1) * size;
    const ty = rng.int(0, per - 1) * size;
    cv.line(tx + 3, ty + 2, tx + rng.int(7, size - 2), ty + rng.int(7, size - 2), mul(grout, 0.6));
  }
  grime(cv, seed + 3, 1, 0);
  return cv.tex;
}

const CEIL: C[] = [[26, 26, 34], [38, 38, 49], [52, 52, 65], [68, 68, 82]];

function ceilingBase(name: string, seed: number): Cv {
  const cv = new Cv(name);
  const nz = fbm(seed + 1);
  const rng = makeRng(seed);
  const stain = noise(seed + 2, 16, 16);
  cv.each((x, y) => {
    const lx = x & 31;
    const ly = y & 31;
    if (lx < 2 || ly < 2) {
      // T-bar grid
      const lit = lx === 0 || ly === 0;
      return lit ? [74, 74, 86] : [12, 12, 16];
    }
    let t = 0.4 + (nz(x, y) - 0.5) * 0.6 + (rng.next() - 0.5) * 0.08;
    if (lx === 31 || ly === 31) t -= 0.2;
    let c = rampD(CEIL, t, x, y);
    if ((x & 3) === 2 && (y & 3) === 2) c = mul(c, 0.7); // perforation
    if (stain(x, y) > 0.66) c = mix(c, [64, 50, 38], 0.35 * bayer(x, y) + 0.1);
    return c;
  });
  return cv;
}

function ceilingLight(name: string, seed: number): Texture {
  const cv = ceilingBase(name, seed);
  // glow halo
  for (let y = 16; y < 48; y++)
    for (let x = 6; x < 58; x++) {
      const d = Math.max(Math.abs(x - 31.5) / 26, Math.abs(y - 31.5) / 16);
      if (d < 1.1 && d > 0.7 && bayer(x, y) < (1.1 - d) * 1.2) cv.blend(x, y, [255, 214, 140], 0.4);
    }
  cv.rect(10, 22, 44, 20, [88, 88, 98]);
  cv.bevel(10, 22, 44, 20, [150, 150, 160], [34, 34, 42]);
  cv.rect(12, 24, 40, 16, [250, 226, 168]);
  for (let tube = 0; tube < 3; tube++) {
    const ty = 25 + tube * 5;
    cv.rect(13, ty, 38, 3, [255, 254, 238]);
    cv.hline(13, ty + 2, 38, [255, 240, 196]);
  }
  cv.vline(12, 24, 16, [214, 182, 120]);
  cv.vline(51, 24, 16, [214, 182, 120]);
  cv.hline(12, 39, 40, [214, 182, 120]);
  cv.set(10, 22, [180, 180, 190]);
  return cv.tex;
}

// ---------------------------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------------------------

function doorBase(name: string, seed: number, hazardBottom: boolean): Cv {
  const cv = new Cv(name);
  const rng = makeRng(seed);
  const nz = fbm(seed + 1);
  const brush = noise(seed + 2, 24, 2);
  cv.each((x, y) => {
    let t = 0.5 + (nz(x, y) - 0.5) * 0.4 + (brush(x, y) - 0.5) * 0.3 + (rng.next() - 0.5) * 0.05;
    const edge = Math.min(x, y, 63 - x);
    if (edge < 4) {
      t = 0.22 + (nz(x, y) - 0.5) * 0.2;
      if (edge === 0) t = 0.1;
      if (edge === 3) t += 0.25;
    }
    return rampD(STEEL, t, x, y);
  });
  const plates: [number, number, number, number][] = [[5, 5, 54, 25], [5, 33, 54, hazardBottom ? 17 : 26]];
  for (const [px, py, pw, ph] of plates) {
    cv.bevel(px, py, pw, ph, STEEL[4], STEEL[0]);
    cv.bevel(px + 1, py + 1, pw - 2, ph - 2, STEEL[1], STEEL[3]);
    for (const [rx, ry] of [[px + 3, py + 3], [px + pw - 4, py + 3], [px + 3, py + ph - 4], [px + pw - 4, py + ph - 4]]) {
      cv.set(rx, ry, STEEL[0]);
      cv.set(rx - 1, ry - 1, STEEL[4]);
    }
  }
  if (hazardBottom) {
    cv.rect(5, 52, 54, 7, HAZ_K[0]);
    for (let y = 52; y < 59; y++)
      for (let x = 5; x < 59; x++) if (((x + y) & 15) < 8) cv.set(x, y, rampD(HAZ_Y, 0.4 + (y === 52 ? 0.3 : y === 58 ? -0.3 : 0.1), x, y));
    cv.bevel(5, 52, 54, 7, STEEL[4], STEEL[0]);
  }
  // handle bar
  cv.rect(51, 26, 3, 14, STEEL[3]);
  cv.vline(51, 26, 14, STEEL[4]);
  cv.vline(53, 26, 14, STEEL[0]);
  cv.hline(51, 26, 3, STEEL[4]);
  return cv;
}

function doorMetal(name: string, seed: number): Texture {
  const cv = doorBase(name, seed, true);
  grime(cv, seed + 3, 1.1, 0.3);
  return cv.tex;
}

const RED_WHEEL: C[] = [[64, 8, 10], [116, 16, 18], [172, 30, 28], [220, 62, 44]];

function doorSafe(name: string, seed: number): Texture {
  const cv = doorBase(name, seed, false);
  // observation window
  cv.rect(22, 9, 20, 11, [14, 16, 22]);
  cv.bevel(21, 8, 22, 13, STEEL[4], STEEL[0]);
  cv.bevel(22, 9, 20, 11, STEEL[0], STEEL[3]);
  for (let x = 0; x < 18; x++) for (let y = 0; y < 9; y++) if ((x + y) % 7 === 0) cv.set(23 + x, 10 + y, [48, 62, 84]);
  // hazard bar above window
  for (let y = 40; y < 43; y++) for (let x = 9; x < 55; x++) cv.set(x, y, ((x + y) & 7) < 4 ? HAZ_Y[2] : HAZ_K[0]);
  // wheel
  const cx = 32;
  const cy = 31;
  for (let y = -15; y <= 15; y++)
    for (let x = -15; x <= 15; x++) {
      const d = Math.hypot(x, y);
      if (d < 14.5 && d > 8) cv.shadeAt(cx + x + 2, cy + y + 2, 0.55); // drop shadow
    }
  for (let y = -14; y <= 14; y++)
    for (let x = -14; x <= 14; x++) {
      const d = Math.hypot(x, y);
      const light = d > 0 ? (-x - y) / (d * 1.414) : 0;
      if (d <= 13 && d >= 9.5) cv.set(cx + x, cy + y, rampD(RED_WHEEL, 0.5 + light * 0.5 + (d > 12 ? -0.2 : d < 10.5 ? 0.15 : 0), cx + x, cy + y));
    }
  for (let a = 0; a < 4; a++) {
    const an = (a * Math.PI) / 4;
    for (let r = -9; r <= 9; r += 0.5) {
      const x = Math.round(cx + Math.cos(an) * r);
      const y = Math.round(cy + Math.sin(an) * r);
      cv.set(x, y, RED_WHEEL[2]);
      cv.set(x - 1, y - 1, RED_WHEEL[3]);
      cv.set(x + 1, y + 1, RED_WHEEL[0]);
    }
  }
  cv.disc(cx, cy, 3, STEEL[2]);
  cv.set(cx - 1, cy - 1, STEEL[4]);
  cv.set(cx, cy, STEEL[0]);
  grime(cv, seed + 3, 0.9, 0.25);
  return cv.tex;
}

function doorKey(name: string, seed: number, col: C): Texture {
  const cv = doorBase(name, seed, false);
  const KR: C[] = [mul(col, 0.35), mul(col, 0.6), col, mix(col, [255, 255, 255], 0.4)];
  // coloured stripe across
  for (let x = 5; x < 59; x++) {
    cv.set(x, 12, KR[3]);
    cv.set(x, 13, KR[2]);
    cv.set(x, 14, KR[2]);
    cv.set(x, 15, KR[1]);
    cv.set(x, 16, KR[0]);
  }
  for (let x = 8; x < 40; x += 4) cv.set(x, 14, KR[0]); // dashes
  // card reader
  cv.rect(42, 22, 13, 20, [28, 30, 38]);
  cv.bevel(42, 22, 13, 20, STEEL[3], [10, 11, 14]);
  cv.rect(44, 24, 9, 3, KR[3]); // lit LED strip
  cv.hline(44, 26, 9, KR[1]);
  cv.rect(44, 30, 9, 2, [6, 6, 8]); // card slot
  cv.hline(44, 32, 9, STEEL[2]);
  for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) cv.rect(44 + kx * 3, 35 + ky * 2, 2, 1, STEEL[3]);
  grime(cv, seed + 3, 0.9, 0.3);
  return cv.tex;
}

// ---------------------------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------------------------

function sky(name: string, seed: number): Texture {
  const W = 512;
  const H = 128;
  const cv = new Cv(name, W, H);
  const rng = makeRng(seed);
  const cloud = fbm(seed + 1, W, H);
  const cloud2 = noise(seed + 9, 48, 12, W, H);
  const SKY: C[] = [[8, 10, 22], [14, 18, 36], [22, 28, 54], [34, 40, 72], [54, 58, 92], [84, 74, 106]];
  const CLOUD: C[] = [[12, 14, 28], [22, 26, 46], [38, 44, 68], [62, 68, 96]];
  const MX = 380;
  const MY = 30;
  cv.each((x, y) => {
    const g = Math.pow(y / H, 1.25);
    let c = rampD(SKY, g * 0.92, x, y);
    const cn = cloud(x, y) * 0.75 + cloud2(x, y) * 0.25;
    const md = Math.hypot(x - MX, (y - MY) * 1.2);
    if (cn > 0.52) {
      const k = cl((cn - 0.52) * 4);
      const lit = cl(1 - md / 70);
      c = rampD(CLOUD, 0.25 + k * 0.35 + lit * 0.5, x, y);
    }
    // moon halo
    if (md < 46 && md > 9) {
      const h = Math.pow(1 - (md - 9) / 37, 2);
      if (h * 0.7 > bayer(x, y) * 0.55) c = mix(c, [120, 140, 190], 0.28 + h * 0.3);
    }
    // stars in clear sky
    if (cn < 0.5 && y < 64 && rng.next() > 0.9965) c = [150 + rng.int(0, 70), 160 + rng.int(0, 60), 200];
    return c;
  });
  // moon disc
  for (let y = -10; y <= 10; y++)
    for (let x = -10; x <= 10; x++) {
      const d = Math.hypot(x, y);
      if (d > 9.5) continue;
      const lit = cl(0.6 + (-x - y) / 40);
      let c = mix([188, 196, 214], [238, 240, 248], lit);
      if (d > 8.2) c = mix(c, [150, 160, 186], 0.5);
      for (const [cx, cy, cr] of [[-3, -2, 2.2], [3, 3, 1.8], [2, -4, 1.3], [-4, 4, 1.2]]) if (Math.hypot(x - cx, y - cy) < cr) c = mul(c, 0.85);
      cv.set(MX + x, MY + y, c);
    }
  // skyline: far + near layers, windows, neon, antennas
  const layers = [
    { col: [24, 28, 46] as C, edge: [40, 46, 70] as C, min: 26, max: 74, lit: 0.1, seed: 1 },
    { col: [9, 11, 18] as C, edge: [24, 28, 42] as C, min: 14, max: 52, lit: 0.07, seed: 2 },
  ];
  for (const L of layers) {
    let x = 0;
    let bi = 0;
    while (x < W) {
      let bw = rng.int(14, 36);
      if (W - x - bw < 14) bw = W - x;
      const bh = rng.int(L.min, L.max);
      for (let i = 0; i < bw; i++) {
        for (let wy = 0; wy < bh; wy++) {
          const px = x + i;
          const py = H - 1 - wy;
          let c: C = L.col;
          const inner = i > 1 && i < bw - 2 && wy < bh - 4 && wy > 3;
          if (inner && i % 5 > 0 && i % 5 < 3 && wy % 6 > 1 && wy % 6 < 4) {
            const h = hash3(bi, (i / 5) | 0, ((wy / 6) | 0) + L.seed * 99);
            c = h < L.lit ? (h < L.lit * 0.4 ? [255, 206, 118] : [214, 160, 88]) : mul(L.col, 0.7);
          }
          if (wy === bh - 1) c = L.edge;
          cv.set(px, py, c);
        }
      }
      // rooftop details
      const detail = rng.next();
      const topY = H - bh;
      if (detail < 0.3) cv.vline(x + (bw >> 1), topY - rng.int(5, 12), 12, L.edge); // antenna
      else if (detail < 0.5) {
        cv.rect(x + 3, topY - 6, 7, 6, L.col); // water tower
        cv.hline(x + 3, topY - 6, 7, L.edge);
        cv.hline(x + 4, topY - 1, 1, L.edge);
      }
      x += bw;
      bi++;
    }
  }
  // neon sign (pink vertical) and a blinking-red beacon
  for (const [nx, ny] of [[96, 76], [300, 82]]) {
    for (let i = 0; i < 12; i++) {
      cv.set(nx, ny + i, [255, 70, 120]);
      cv.set(nx + 1, ny + i, [214, 40, 90]);
      if (i % 3 === 0) cv.blend(nx - 1, ny + i, [255, 70, 120], 0.35);
      if (i % 3 === 0) cv.blend(nx + 2, ny + i, [255, 70, 120], 0.35);
    }
  }
  cv.set(210, 58, [255, 60, 60]);
  return cv.tex;
}

// ---------------------------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------------------------

const FLOOR_BEIGE: C[] = [[56, 52, 50], [78, 72, 66], [100, 93, 84], [124, 116, 104], [148, 138, 124]];
const FLOOR_GREY: C[] = [[44, 46, 52], [62, 64, 72], [82, 84, 92], [104, 106, 114], [128, 128, 134]];

const KEY_RED: C = [214, 44, 44];
const KEY_BLUE: C = [54, 108, 232];
const KEY_YELLOW: C = [236, 198, 44];

export const textures: TextureCatalog = {
  brick_red: { category: 'wall', create: () => brickWall('brick_red', BRICK_RED, MORTAR_RED, 1).tex },
  brick_dark: { category: 'wall', create: () => brickWall('brick_dark', BRICK_DARK, MORTAR_DARK, 2).tex },
  brick_graffiti: { category: 'wall', create: () => brickGraffiti('brick_graffiti', 3) },
  concrete: { category: 'wall', create: () => concrete('concrete', 4, false) },
  concrete_stripe: { category: 'wall', create: () => concrete('concrete_stripe', 5, true) },
  tile_white: { category: 'wall', create: () => whiteTile('tile_white', 6, false) },
  tile_subway: { category: 'wall', create: () => whiteTile('tile_subway', 7, true) },
  tile_subway_floor: { category: 'floor', create: () => floorTiles('tile_subway_floor', 8, FLOOR_GREY, [30, 32, 36], 16, 0.4) },
  floor_tile: { category: 'floor', create: () => floorTiles('floor_tile', 9, FLOOR_BEIGE, [34, 30, 28], 16, 0.35) },
  lab_panel: { category: 'wall', create: () => labPanel('lab_panel', 10) },
  metal_shutter: { category: 'wall', create: () => metalShutter('metal_shutter', 11) },
  hazard_stripe: { category: 'wall', create: () => hazardStripe('hazard_stripe', 12) },
  wood_crate: { category: 'wall', create: () => woodCrate('wood_crate', 13) },
  chainlink_wall: { category: 'wall', create: () => chainlink('chainlink_wall', 14) },
  chainlink_fence: { category: 'edge', create: () => chainlinkFence('chainlink_fence', 26) },
  window_glass: { category: 'edge', create: () => windowPane('window_glass', 27, false) },
  window_broken: { category: 'edge', create: () => windowPane('window_broken', 27, true) },
  asphalt: { category: 'floor', create: () => asphalt('asphalt', 15, false) },
  wet_asphalt: { category: 'floor', create: () => asphalt('wet_asphalt', 16, true) },
  sidewalk: { category: 'floor', create: () => sidewalk('sidewalk', 17) },
  ceiling: { category: 'ceiling', create: () => ceilingBase('ceiling', 18).tex },
  ceiling_light_panel: { category: 'ceiling', create: () => ceilingLight('ceiling_light_panel', 19) },
  door_metal: { category: 'edge', create: () => doorMetal('door_metal', 20) },
  door_safe: { category: 'edge', create: () => doorSafe('door_safe', 21) },
  door_key_red: { category: 'edge', create: () => doorKey('door_key_red', 22, KEY_RED) },
  door_key_blue: { category: 'edge', create: () => doorKey('door_key_blue', 23, KEY_BLUE) },
  door_key_yellow: { category: 'edge', create: () => doorKey('door_key_yellow', 24, KEY_YELLOW) },
  sky_night: { category: 'sky', create: () => sky('sky_night', 25) },
};

// Keep each PNG independently addressable even when running without browser assets.
function registerFavela(suffix: string, fallback: string) {
  const name = 'favela_' + suffix;
  const base = textures[fallback];
  textures[name] = { category: base.category, create: () => ({ ...base.create(), name }) };
}
const variants: Record<string, string> = {
  door: 'metal_shutter', tin: 'metal_shutter', wet: 'wet_asphalt', patio: 'floor_tile',
  ceiling_lamp: 'ceiling_light_panel',
};
for (const rows of Object.values(favelaSheets)) {
  for (const [fallback, ...tiles] of rows) {
    for (const tile of tiles) registerFavela(tile, variants[tile] ?? fallback);
  }
}
registerFavela('sky', 'sky_night');
registerFavela('riser', 'concrete');
