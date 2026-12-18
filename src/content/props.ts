import type { EntityDef, LightDef } from '../world/levelFormat';
import type { AtlasFrame, SpriteAtlas } from '../assets/atlas';
import { rgb } from '../core/math';
import { makeRng, type Rng } from '../core/rng';
import { atlasFromCanvas, type LoadedAtlas, type WorldSprite } from '../render/sprites';

/**
 * Procedural prop sprites (pixel art drawn in code), packed into ONE LoadedAtlas.
 * One anim per prop, named after the prop (a single frame for static props). Anchors are at the
 * bottom-centre (feet) unless a prop needs otherwise (the streetlamp anchors on its pole).
 *
 * Scale: every prop is drawn at PPU source pixels per world unit, so PROP_INFO.height is simply
 * frame height / PPU. Use `propSprite()` to build a correctly scaled WorldSprite.
 */

type C = readonly [number, number, number];

export interface PropInfo {
  /** World height of the sprite frame (a wall is 1.0, a zombie ~0.95). */
  height: number;
  /** Blocks movement (cylinder of `radius` around the prop). */
  solid: boolean;
  radius: number;
  /** Draw unlit (fire, lamps, glowing pickups). */
  fullbright?: boolean;
  /** Suggested static light the level/game may register at the prop position. */
  light?: { r: number; g: number; b: number; radius: number };
}

/** Source pixels per world unit used for all props. */
// Source px per world unit. Wall = 1.0 (~2.7 m), a person ~0.7, so props are drawn at ~95 px per unit.
export const PPU = 95;
const ATLAS_REF_HEIGHT = 64;

// ---------------------------------------------------------------------------------------------
// Pixel painter
// ---------------------------------------------------------------------------------------------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
const cl = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: C, b: C, t: number): C => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c: C, k: number): C => [c[0] * k, c[1] * k, c[2] * k];
const c8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/** 5-step ramp from a base colour: cool shadows, warm highlights. */
export function ramp(base: C, steps = 5): C[] {
  const out: C[] = [];
  for (let i = 0; i < steps; i++) {
    const k = 0.34 + (i / (steps - 1)) * 1.05; // 0.34 .. 1.39
    let c = mul(base, k);
    if (k < 0.8) c = mix(c, [18, 22, 52], (0.8 - k) * 0.55);
    else if (k > 1.1) c = mix(c, [255, 238, 205], (k - 1.1) * 0.5);
    out.push(c);
  }
  return out;
}
export const pick = (r: readonly C[], t: number): C => r[Math.min(r.length - 1, Math.max(0, Math.floor(cl(t) * r.length)))];

export class Sp {
  constructor(
    private buf: Uint32Array,
    private stride: number,
    readonly ox: number,
    readonly oy: number,
    readonly w: number,
    readonly h: number,
  ) {}
  px(x: number, y: number, c: C | null) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.buf[(this.oy + y) * this.stride + this.ox + x] = c ? rgb(c8(c[0]), c8(c[1]), c8(c[2])) : 0;
  }
  get(x: number, y: number): C | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const v = this.buf[(this.oy + y) * this.stride + this.ox + x];
    return v >>> 24 < 128 ? null : [v & 255, (v >> 8) & 255, (v >> 16) & 255];
  }
  rect(x: number, y: number, w: number, h: number, c: C) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }
  hline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.px(x + i, y, c);
  }
  vline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.px(x, y + i, c);
  }
  /** Fill every pixel in the frame for which fn returns a colour. */
  shape(fn: (x: number, y: number) => C | null) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const c = fn(x, y);
        if (c) this.px(x, y, c);
      }
  }
  /** 1px outline in a darkened version of the neighbouring colour. */
  outline(k = 0.2) {
    const add: [number, number, C][] = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y)) continue;
        const n = this.get(x - 1, y) ?? this.get(x + 1, y) ?? this.get(x, y - 1) ?? this.get(x, y + 1);
        if (n) add.push([x, y, mul(n, k)]);
      }
    for (const [x, y, c] of add) this.px(x, y, c);
  }
  /** Soften outline into dark fill below sprite (contact shadow, 1px). */
  line(x0: number, y0: number, x1: number, y1: number, c: C) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x0, y0, c);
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
}

// ---------------------------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------------------------

export type Draw = (s: Sp, frame: number, rng: Rng) => void;

/** One sprite (or animation: `frames` > 1) to be drawn and packed into an atlas. */
export interface SpriteSpec {
  name: string;
  w: number;
  h: number;
  /** Anchor (defaults: bottom-centre = feet). */
  ax?: number;
  ay?: number;
  draw: Draw;
  frames?: number;
  fps?: number;
  loop?: boolean;
}

interface Spec extends SpriteSpec {
  solid: boolean;
  radius: number;
  fullbright?: boolean;
  light?: PropInfo['light'];
}

const RUST: C = [124, 66, 30];

/** Barrel body with hoops. Returns nothing; lid is drawn separately so fire can replace it. */
function barrelBody(s: Sp, rng: Rng, pal: C[], oy: number, hOff: number) {
  const cx = 13.5;
  const rx = 11;
  const topY = oy + 6;
  const botY = oy + 36 + hOff;
  for (let x = 3; x <= 24; x++) {
    const u = (x - cx) / rx;
    const curve = Math.sqrt(Math.max(0, 1 - u * u));
    const y1 = Math.round(topY);
    const y2 = Math.round(botY + 3 * curve);
    for (let y = y1; y <= y2; y++) {
      let t = 0.52 - u * 0.5 + (u > 0.8 ? 0.12 : 0) + (rng.next() - 0.5) * 0.08;
      if (y > y2 - 2) t -= 0.18;
      s.px(x, y, pick(pal, t));
    }
    // hoops (curve down at the centre like real rings seen from above)
    for (const hy of [oy + 12, oy + 29 + hOff]) {
      const yy = Math.round(hy + 2.5 * curve);
      s.px(x, yy, mul(pick(pal, 0.3 - u * 0.3), 0.8));
      s.px(x, yy + 1, pick(pal, 0.72 - u * 0.45));
      s.px(x, yy + 2, mul(pick(pal, 0.2), 0.7));
    }
  }
}

function drawBarrel(s: Sp, _f: number, rng: Rng) {
  const pal = ramp([84, 98, 120]);
  barrelBody(s, rng, pal, 0, 0);
  // lid ellipse
  for (let y = 2; y <= 10; y++)
    for (let x = 2; x <= 25; x++) {
      const u = (x - 13.5) / 11.6;
      const v = (y - 6) / 4;
      const d = u * u + v * v;
      if (d > 1) continue;
      s.px(x, y, d > 0.74 ? pick(pal, 0.85 - u * 0.2) : pick(pal, 0.38 + (d - 0.3) * 0.3 + (v > 0 ? 0.08 : 0)));
    }
  s.px(10, 6, pick(pal, 0.1));
  s.px(11, 6, pick(pal, 0.1));
  s.px(17, 7, pick(pal, 0.95));
  // rust runs + stencil label
  for (let i = 0; i < 40; i++) {
    const x = rng.int(4, 23);
    const y = rng.int(12, 38);
    s.px(x, y, mix(s.get(x, y) ?? RUST, RUST, 0.7));
  }
  for (let i = 0; i < 6; i++) s.vline(rng.int(5, 22), rng.int(14, 20), rng.int(3, 6), mix(pick(pal, 0.3), RUST, 0.6));
  s.rect(9, 17, 10, 8, [190, 164, 56]);
  s.rect(9, 17, 10, 1, [236, 210, 90]);
  s.rect(9, 24, 10, 1, [120, 96, 28]);
  s.px(13, 19, [20, 18, 14]);
  s.px(14, 19, [20, 18, 14]);
  s.rect(13, 20, 2, 3, [20, 18, 14]);
  s.outline(0.18);
}

const FLAME: C[] = [[255, 250, 196], [255, 216, 72], [255, 144, 30], [226, 66, 22], [150, 30, 18]];

function drawFlame(s: Sp, cx: number, baseY: number, H: number, frame: number, rng: Rng) {
  const phase = frame * 1.7;
  for (let dx = -9; dx <= 9; dx++) {
    const ax = Math.abs(dx) / 9.5;
    const env = 1 - Math.pow(ax, 1.5);
    const tongue = 0.6 + 0.4 * Math.sin(dx * 0.85 + phase) + (rng.next() - 0.5) * 0.45;
    const hh = H * env * cl(tongue, 0.15, 1.05) * (dx === (frame * 3) % 7 - 3 ? 1.25 : 1);
    for (let y = 0; y < hh; y++) {
      const ty = y / hh;
      const core = ax < 0.38 && ty < 0.5;
      let c: C = core ? FLAME[0] : ty < 0.35 ? FLAME[1] : ty < 0.62 ? FLAME[2] : ty < 0.86 ? FLAME[3] : FLAME[4];
      if (ty > 0.7 && ((dx + y + frame) & 1) === 0 && ax > 0.2) continue; // ragged tips
      if (!core && ax < 0.55 && ty < 0.2) c = FLAME[1];
      s.px(cx + dx, baseY - y, c);
    }
  }
  // embers
  for (let i = 0; i < 3; i++) s.px(cx + rng.int(-7, 7), baseY - H - rng.int(1, 4), FLAME[1 + (i % 2)]);
}

function drawBarrelFire(s: Sp, f: number, rng: Rng) {
  const pal = ramp([76, 70, 72]);
  const oy = s.h - 42;
  const body = makeRng(77); // body is identical across frames
  barrelBody(s, body, pal, oy, 0);
  // open top with glowing coals
  for (let y = oy + 2; y <= oy + 10; y++)
    for (let x = 2; x <= 25; x++) {
      const u = (x - 13.5) / 11.6;
      const v = (y - oy - 6) / 4;
      const d = u * u + v * v;
      if (d > 1) continue;
      s.px(x, y, d > 0.8 ? pick(pal, 0.82 - u * 0.2) : mix([60, 20, 14], [255, 150, 44], cl(1 - d * 1.1 + (rng.next() - 0.5) * 0.3)));
    }
  for (let i = 0; i < 28; i++) {
    const x = body.int(4, 23);
    const y = body.int(oy + 12, oy + 38);
    s.px(x, y, mix(s.get(x, y) ?? RUST, [150, 70, 28], 0.7));
  }
  // heat glow on the upper body (firelight)
  for (let y = oy + 9; y < oy + 20; y++) for (let x = 3; x < 25; x++) if (s.get(x, y) && bayer(x, y) < (oy + 20 - y) / 18) s.px(x, y, mix(s.get(x, y)!, [255, 120, 40], 0.32));
  s.outline(0.16);
  drawFlame(s, 13, oy + 6, 28, f, rng);
}

function drawCrate(s: Sp, _f: number, rng: Rng) {
  const pal = ramp([130, 88, 48]);
  const W = s.w;
  const H = s.h;
  // top face (lighter trapezoid)
  for (let y = 1; y <= 7; y++) {
    const inset = (7 - y) * 0.6;
    for (let x = Math.round(2 + inset); x <= Math.round(W - 3 - inset); x++) {
      const t = 0.78 + (rng.next() - 0.5) * 0.14 + ((x + y) % 9 === 0 ? -0.15 : 0);
      s.px(x, y, pick(pal, t));
    }
  }
  s.hline(3, 1, W - 6, pick(pal, 0.98));
  // front face
  const fy = 8;
  const FR = 4;
  for (let y = fy; y < H - 1; y++)
    for (let x = 2; x <= W - 3; x++) {
      const edge = Math.min(x - 2, W - 3 - x, y - fy, H - 2 - y);
      let t = 0.46 + (rng.next() - 0.5) * 0.12;
      if (edge < FR) {
        t += 0.1;
        if (edge === 0) t -= 0.28;
        else if (edge === 1) t += 0.18;
        else if (edge === FR - 1) t -= 0.14;
      } else if ((y - fy) % 9 === 8) t -= 0.25;
      else if ((y - fy) % 9 === 0) t += 0.15;
      // grain
      if (((x * 7 + y * 3) % 11) === 0) t -= 0.12;
      s.px(x, y, pick(pal, t));
    }
  // diagonal brace
  const x0 = 2 + FR;
  const x1 = W - 3 - FR;
  const y0 = fy + FR;
  const y1 = H - 2 - FR;
  for (let i = 0; i <= 100; i++) {
    const p = i / 100;
    const cx = x0 + (x1 - x0) * p;
    const cy = y0 + (y1 - y0) * p;
    for (let k = -2; k <= 2; k++) s.px(cx + k, cy, pick(pal, k === -2 ? 0.3 : k === 2 ? 0.2 : k === -1 ? 0.7 : 0.5 + (rng.next() - 0.5) * 0.1));
  }
  for (const [nx, ny] of [[4, fy + 2], [W - 5, fy + 2], [4, H - 4], [W - 5, H - 4]]) {
    s.px(nx, ny, [30, 24, 20]);
    s.px(nx - 1, ny - 1, [200, 190, 170]);
  }
  s.outline(0.2);
}

const TAN = ramp([164, 130, 84]);

function sandbag(s: Sp, cx: number, cy: number, rx: number, ry: number, rng: Rng, dark = 0) {
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const u = (x - cx) / rx;
      const v = (y - cy) / ry;
      const e = Math.pow(Math.abs(u), 2.6) + Math.pow(Math.abs(v), 2.2);
      if (e > 1) continue;
      let t = 0.62 - v * 0.42 - u * 0.1 + (rng.next() - 0.5) * 0.14 - dark;
      if (e > 0.82) t -= 0.14;
      if (Math.abs(u) > 0.78) t -= 0.16;
      s.px(x, y, pick(TAN, t));
    }
  // creases + end stitching
  for (let i = -3; i <= 3; i++) {
    const x = Math.round(cx + i * rx * 0.28);
    if (bayer(x, 3) < 0.7) s.px(x, cy - ry * 0.2 + Math.abs(i) * 0.3, pick(TAN, 0.22));
  }
  const ex = Math.round(cx + rx * 0.74);
  s.vline(ex, Math.round(cy - ry * 0.45), Math.max(2, Math.round(ry * 0.9)), pick(TAN, 0.1));
  s.px(ex + 1, Math.round(cy - ry * 0.3), pick(TAN, 0.85));
  s.px(ex + 1, Math.round(cy + ry * 0.2), pick(TAN, 0.85));
}

function drawSandbags(s: Sp, _f: number, rng: Rng) {
  const W = s.w;
  const base = s.h - 8;
  for (const cx of [12, 26, 40]) sandbag(s, cx + (W - 52) / 2, base, 10.5, 6.5, rng, 0.04);
  for (const cx of [19, 33]) sandbag(s, cx + (W - 52) / 2, base - 9, 10.5, 6.5, rng);
  s.outline(0.2);
}

function drawDumpster(s: Sp, _f: number, rng: Rng) {
  const pal = ramp([46, 96, 70]);
  const W = s.w;
  const H = s.h;
  const lidPal = ramp([60, 64, 74]);
  // body (slightly tapered)
  for (let y = 14; y < H - 5; y++) {
    const taper = (y - 14) / (H - 19) * 1.5;
    for (let x = Math.round(3 + taper); x <= Math.round(W - 4 - taper); x++) {
      const u = (x - W / 2) / (W / 2);
      let t = 0.52 - u * 0.28 + (rng.next() - 0.5) * 0.08;
      const rib = (x - 3) % 8;
      if (rib === 0) t -= 0.22;
      if (rib === 1) t += 0.16;
      if (y === 14) t -= 0.3;
      if (y > H - 9) t -= 0.12;
      s.px(x, y, pick(pal, t));
    }
  }
  // rust, dents, stencil
  for (let i = 0; i < 26; i++) {
    const x = rng.int(5, W - 6);
    const y = rng.int(16, H - 7);
    const c = s.get(x, y);
    if (c) s.px(x, y, mix(c, RUST, 0.65));
  }
  for (let i = 0; i < 4; i++) s.vline(rng.int(6, W - 7), rng.int(16, 24), rng.int(5, 11), mix(pick(pal, 0.2), RUST, 0.5));
  s.rect(14, 28, 17, 9, [196, 198, 190]);
  s.rect(14, 28, 17, 1, [236, 238, 228]);
  s.rect(14, 36, 17, 1, [134, 136, 130]);
  for (let i = 0; i < 6; i++) s.px(16 + i * 2, 32, [30, 40, 34]);
  s.rect(33, 38, 8, 2, [28, 60, 44]);
  // lid slab
  for (let y = 6; y < 14; y++)
    for (let x = 1; x <= W - 2; x++) {
      const u = (x - W / 2) / (W / 2);
      let t = 0.55 - u * 0.25 + (rng.next() - 0.5) * 0.08;
      if (y === 6) t += 0.35;
      if (y === 13) t -= 0.3;
      s.px(x, y, pick(lidPal, t));
    }
  s.rect(20, 8, 16, 2, pick(lidPal, 0.15)); // handle recess
  s.hline(20, 10, 16, pick(lidPal, 0.9));
  // garbage bag peeking over the lid corner
  for (let y = 0; y < 8; y++)
    for (let x = 6; x < 17; x++) {
      const e = ((x - 11) / 5.5) ** 2 + ((y - 8) / 7) ** 2;
      if (e < 1 && y < 6) s.px(x, y, pick(ramp([30, 32, 40]), 0.5 - (x - 11) * 0.04 + (y === 1 ? 0.3 : 0)));
    }
  // wheels
  for (const wx of [9, W - 10]) {
    s.rect(wx - 2, H - 5, 5, 4, [18, 18, 22]);
    s.px(wx - 1, H - 5, [60, 62, 72]);
  }
  s.outline(0.16);
}

function drawLamp(s: Sp, _f: number, rng: Rng) {
  const H = s.h;
  const pal = ramp([62, 70, 84]);
  const PX = 9;
  // pole (cylinder, 3px)
  for (let y = 9; y < H - 2; y++) {
    s.px(PX - 1, y, pick(pal, 0.78));
    s.px(PX, y, pick(pal, 0.5));
    s.px(PX + 1, y, pick(pal, 0.18));
  }
  // base flare + plate
  for (let y = H - 14; y < H - 2; y++) {
    const w = 1 + Math.round(((y - (H - 14)) / 12) * 3);
    for (let x = -w; x <= w; x++) s.px(PX + x, y, pick(pal, 0.55 - (x / (w + 1)) * 0.4 + (rng.next() - 0.5) * 0.06));
  }
  s.rect(PX - 5, H - 3, 11, 2, pick(pal, 0.4));
  s.hline(PX - 5, H - 3, 11, pick(pal, 0.85));
  // collar rings
  for (const ry of [30, 70]) {
    s.hline(PX - 2, ry, 5, pick(pal, 0.9));
    s.hline(PX - 2, ry + 1, 5, pick(pal, 0.15));
  }
  // curved arm
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const x = PX + t * 14;
    const y = 8 - Math.sin(t * Math.PI * 0.5) * 6 * (1 - t * 0.3);
    s.px(x, y, pick(pal, 0.75));
    s.px(x, y + 1, pick(pal, 0.4));
    s.px(x, y + 2, pick(pal, 0.15));
  }
  // lamp head: hood + lens
  s.rect(PX + 10, 3, 14, 3, [40, 44, 54]);
  s.hline(PX + 10, 3, 14, pick(pal, 0.9));
  s.rect(PX + 11, 6, 12, 2, [255, 244, 190]);
  s.hline(PX + 12, 8, 10, [255, 226, 140]);
  s.px(PX + 10, 6, [40, 44, 54]);
  s.px(PX + 23, 6, [40, 44, 54]);
  // glow haze (dithered so it survives the alpha threshold)
  for (let y = 5; y < 24; y++)
    for (let x = PX + 4; x < PX + 30 && x < s.w; x++) {
      const d = Math.hypot((x - (PX + 17)) / 15, (y - 7) / 14);
      if (d < 1 && !s.get(x, y) && bayer(x, y) < (1 - d) * 0.55) s.px(x, y, mix([255, 214, 130], [255, 244, 190], 1 - d));
    }
}

function drawMedkit(s: Sp, _f: number, rng: Rng) {
  const pal = ramp([220, 224, 232]);
  const W = s.w;
  const H = s.h;
  // handle
  s.rect(8, 1, 8, 2, [96, 100, 112]);
  s.px(7, 3, [96, 100, 112]);
  s.px(16, 3, [96, 100, 112]);
  s.hline(8, 1, 8, [150, 154, 166]);
  for (let y = 4; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const u = (x - W / 2) / (W / 2);
      let t = 0.78 - u * 0.28 + (rng.next() - 0.5) * 0.06;
      if (y === 4) t += 0.18;
      if (y >= H - 3) t -= 0.3;
      s.px(x, y, pick(pal, t));
    }
  // latches
  for (const lx of [4, W - 6]) {
    s.rect(lx, 4, 2, 4, [110, 114, 126]);
    s.px(lx, 4, [170, 174, 186]);
  }
  // red cross
  const cx = Math.round(W / 2);
  const cy = Math.round((4 + H - 1) / 2) + 1;
  for (let i = -3; i <= 3; i++) {
    for (let j = -1; j <= 1; j++) {
      s.px(cx + i - 1, cy + j, i === -3 || j === -1 ? [226, 48, 52] : [196, 28, 36]);
      s.px(cx + j - 1, cy + i, j === -1 || i === -3 ? [226, 48, 52] : [196, 28, 36]);
    }
  }
  s.hline(cx - 4, cy + 1, 7, [150, 18, 26]);
  s.outline(0.22);
}

const RED_SHELL = ramp([196, 38, 36]);
const BRASS = ramp([210, 166, 70]);

function shell(s: Sp, x: number, y: number, h: number) {
  for (let i = 0; i < h; i++) {
    const brass = i >= h - 4;
    const pal = brass ? BRASS : RED_SHELL;
    s.px(x, y + i, pick(pal, 0.78));
    s.px(x + 1, y + i, pick(pal, 0.58));
    s.px(x + 2, y + i, pick(pal, 0.4));
    s.px(x + 3, y + i, pick(pal, 0.16));
  }
  s.hline(x, y, 4, pick(RED_SHELL, 0.2));
  s.px(x, y + 1, pick(RED_SHELL, 0.98));
  s.hline(x, y + h - 4, 4, pick(BRASS, 0.2));
  s.hline(x - 0, y + h - 1, 4, pick(BRASS, 0.1));
}

function drawShells(s: Sp) {
  const H = s.h;
  shell(s, 3, H - 14, 12);
  shell(s, 9, H - 15, 13);
  shell(s, 15, H - 14, 12);
  // lying shell in front
  for (let i = 0; i < 12; i++) {
    const brass = i < 4;
    const pal = brass ? BRASS : RED_SHELL;
    const x = 8 + i;
    s.px(x, H - 5, pick(pal, 0.78));
    s.px(x, H - 4, pick(pal, 0.5));
    s.px(x, H - 3, pick(pal, 0.2));
  }
  s.vline(12, H - 5, 3, pick(BRASS, 0.1));
  s.outline(0.2);
}

function drawAmmo9(s: Sp, _f: number, rng: Rng) {
  const W = s.w;
  const H = s.h;
  const box = ramp([88, 98, 66]);
  // box top
  for (let y = 2; y < 6; y++) for (let x = 3 + (6 - y) * 0 + 0; x < W - 3; x++) s.px(x, y, pick(box, 0.82 + (rng.next() - 0.5) * 0.1));
  // box front
  for (let y = 6; y < H - 3; y++)
    for (let x = 2; x < W - 2; x++) {
      let t = 0.52 - ((x - W / 2) / W) * 0.3 + (rng.next() - 0.5) * 0.08;
      if (y === 6) t += 0.2;
      if (y === H - 4) t -= 0.25;
      s.px(x, y, pick(box, t));
    }
  // yellow label with brass bullet icon
  s.rect(5, 8, W - 10, H - 13, [214, 182, 60]);
  s.hline(5, 8, W - 10, [250, 226, 110]);
  s.hline(5, H - 6, W - 10, [150, 120, 30]);
  s.rect(7, 10, 2, 4, BRASS[3]);
  s.px(7, 9, BRASS[2]);
  s.px(8, 9, BRASS[2]);
  s.rect(7, 14, 2, 1, BRASS[1]);
  for (let i = 0; i < 5; i++) s.px(11 + i, 11 + (i % 2), [40, 36, 20]);
  // loose rounds
  for (const bx of [3, 6]) {
    s.rect(bx, H - 3, 2, 3, BRASS[3]);
    s.px(bx, H - 3, [230, 200, 150]);
    s.px(bx + 1, H - 1, BRASS[1]);
  }
  s.outline(0.2);
}

function drawArmor(s: Sp, _f: number, rng: Rng) {
  const W = s.w;
  const H = s.h;
  const pal = ramp([54, 80, 104]);
  const half = (y: number) => {
    if (y < 5) return 3 + y * 0.9; // shoulders
    if (y < 8) return 8 - (y - 4) * 0.2 + 1;
    return 8;
  };
  for (let y = 2; y < H - 2; y++) {
    const hw = Math.round(half(y - 1) + 1);
    for (let x = Math.round(W / 2 - hw); x < Math.round(W / 2 + hw); x++) {
      // neck hole
      if (y < 6 && Math.abs(x - (W / 2 - 0.5)) < 3 - y * 0.4) continue;
      const u = (x - W / 2) / hw;
      let t = 0.5 - u * 0.3 + (rng.next() - 0.5) * 0.1;
      if (y === 2 || y === H - 3) t -= 0.18;
      s.px(x, y, pick(pal, t));
    }
  }
  // chest plate
  s.rect(6, 8, W - 12, 8, pick(pal, 0.72));
  s.hline(6, 8, W - 12, pick(pal, 0.98));
  s.hline(6, 15, W - 12, pick(pal, 0.15));
  s.vline(6, 8, 8, pick(pal, 0.9));
  s.vline(W - 7, 8, 8, pick(pal, 0.2));
  // straps + pouches
  s.hline(3, 18, W - 6, [20, 22, 28]);
  s.hline(3, 19, W - 6, [40, 44, 54]);
  for (const px of [5, W - 11]) {
    s.rect(px, 20, 6, 4, pick(pal, 0.35));
    s.hline(px, 20, 6, pick(pal, 0.8));
    s.px(px + 2, 21, [190, 190, 170]);
  }
  s.px(W / 2 - 1, 11, [200, 40, 40]);
  s.outline(0.2);
}

function drawKeycard(col: C) {
  const pal = ramp(col);
  return (s: Sp, _f: number, rng: Rng) => {
    const W = s.w;
    const H = s.h;
    // tilted slightly by shearing columns
    for (let y = 3; y < H - 3; y++)
      for (let x = 2; x < W - 2; x++) {
        const sy = y + Math.round((x - W / 2) * -0.08);
        if (sy < 3 || sy >= H - 3) continue;
        let t = 0.62 - ((x - W / 2) / W) * 0.4 - ((y - H / 2) / H) * 0.3 + (rng.next() - 0.5) * 0.04;
        if (y === 3 || x === 2) t += 0.2;
        if (y === H - 4 || x === W - 3) t -= 0.25;
        s.px(x, sy, pick(pal, t));
      }
    s.rect(2, 6, W - 4, 3, [24, 24, 30]); // magstripe
    s.rect(4, 11, 4, 3, [214, 178, 80]); // chip
    s.px(4, 11, [250, 226, 150]);
    s.rect(4, 16, 6, 1, [240, 240, 240]);
    s.rect(4, 18, 4, 1, [230, 230, 230]);
    s.px(W - 5, 4, [255, 255, 255]); // glint
    s.px(W - 6, 5, [255, 255, 255]);
    s.outline(0.2);
  };
}

function drawTrash(s: Sp, _f: number, rng: Rng) {
  const pal = ramp([58, 64, 82]);
  const bagShape = (cx: number, cy: number, rx: number, ry: number, knotDx: number) => {
    for (let y = Math.floor(cy - ry - 5); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const u = (x - cx) / rx;
        const v = (y - cy) / ry;
        const e = u * u + v * v;
        const body = e < 1;
        // gathered neck
        const neck = y < cy - ry * 0.6 && y > cy - ry - 5 && Math.abs(x - (cx + knotDx)) < 1 + (y - (cy - ry - 5)) * 0.25;
        if (!body && !neck) continue;
        let t = 0.5 - u * 0.3 - v * 0.22 + (rng.next() - 0.5) * 0.1;
        if (body && e > 0.74) t = e > 0.9 ? 0.06 : 0.12 + (u < 0 && v < 0 ? 0.3 : 0); // dark rim, lit upper-left edge
        // plastic specular streaks
        if (body && Math.abs(u + 0.45 + v * 0.3) < 0.08 && v < 0.35 && v > -0.6) t += 0.5;
        if (body && Math.abs(u - 0.2 + v * 0.5) < 0.05 && v > -0.2 && v < 0.5) t += 0.3;
        // wrinkles
        if (body && (x * 5 + y * 3) % 13 === 0 && v > -0.3 && e < 0.7) t -= 0.18;
        s.px(x, y, pick(pal, t));
      }
    s.px(cx + knotDx - 1, cy - ry - 5, pick(pal, 0.7));
    s.px(cx + knotDx + 1, cy - ry - 4, pick(pal, 0.6));
  };
  const W = s.w;
  const H = s.h;
  bagShape(W * 0.5, H - 15, 11, 9, 1); // big back bag
  bagShape(W * 0.25, H - 7, 8, 6, -1);
  bagShape(W * 0.74, H - 7, 9, 6.5, 0);
  // litter
  for (const [x, y, c] of [[3, H - 2, [200, 200, 190]], [W - 6, H - 2, [210, 206, 190]], [W - 5, H - 1, [160, 40, 40]], [12, H - 1, [170, 176, 160]]] as [number, number, C][]) s.px(x, y, c);
  s.rect(W - 9, H - 3, 2, 3, [140, 150, 160]);
  s.px(W - 9, H - 3, [210, 220, 230]);
  s.outline(0.15);
}

function drawBody(s: Sp, _f: number, rng: Rng) {
  const W = s.w;
  const H = s.h;
  const skin = ramp([146, 150, 122]);
  const shirt = ramp([128, 112, 84]);
  const jeans = ramp([52, 66, 100]);
  // blood pool on the floor
  for (let y = H - 6; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x - W * 0.45) / (W * 0.47);
      const v = (y - (H - 3.2)) / 3.2;
      const e = u * u + v * v + (rng.next() - 0.5) * 0.2;
      if (e < 1) s.px(x, y, e < 0.45 ? [92, 10, 18] : [128, 18, 26]);
    }
  // legs
  for (let x = 38; x < W - 4; x++) {
    for (let y = H - 11; y < H - 4; y++) s.px(x, y, pick(jeans, 0.62 - (y - (H - 11)) * 0.07 + (y === H - 11 ? 0.25 : 0) + (rng.next() - 0.5) * 0.08));
    const k = x - 38;
    // second leg, slightly lower and kicked out
    for (let y = H - 8 + (k > 12 ? 1 : 0); y < H - 3; y++) if (!s.get(x, y)) s.px(x, y, pick(jeans, 0.28 + (rng.next() - 0.5) * 0.06));
  }
  s.rect(W - 6, H - 11, 5, 5, [26, 22, 26]); // shoes
  s.rect(W - 5, H - 7, 5, 4, [22, 18, 22]);
  s.px(W - 6, H - 11, [88, 80, 88]);
  s.px(W - 5, H - 7, [88, 80, 88]);
  // belt
  s.vline(37, H - 13, 9, [38, 26, 20]);
  s.vline(36, H - 13, 9, [96, 72, 40]);
  // torso
  for (let x = 14; x < 37; x++) {
    const top = H - 15 + (x < 18 ? 1 : 0);
    for (let y = top; y < H - 4; y++) {
      const dy = y - top;
      let t = 0.66 - dy * 0.06 + (rng.next() - 0.5) * 0.1;
      if (dy === 0) t += 0.22;
      s.px(x, y, pick(shirt, t));
    }
  }
  // gore on the shirt, torn edges, exposed ribs
  for (let i = 0; i < 34; i++) s.px(rng.int(15, 35), rng.int(H - 14, H - 6), rng.next() < 0.65 ? [160, 24, 30] : [100, 12, 20]);
  s.rect(24, H - 11, 6, 3, [206, 52, 56]);
  s.rect(25, H - 11, 3, 1, [236, 130, 120]);
  s.vline(26, H - 10, 2, BONE_C);
  s.vline(28, H - 10, 2, BONE_C);
  // arm flung out in front of the body
  for (let i = 0; i < 14; i++) {
    const x = 22 - i;
    const y = H - 6 - (i > 9 ? 1 : 0);
    s.px(x, y, pick(skin, 0.7));
    s.px(x, y + 1, pick(skin, 0.45));
  }
  s.rect(6, H - 7, 3, 3, pick(skin, 0.6)); // hand
  // head
  for (let y = H - 20; y < H - 3; y++)
    for (let x = 1; x < 16; x++) {
      const u = (x - 8.5) / 7;
      const v = (y - (H - 10.5)) / 6.5;
      if (u * u + v * v > 1) continue;
      let t = 0.62 - u * 0.18 - v * 0.25 + (rng.next() - 0.5) * 0.07;
      if (u > 0.2 && v < -0.2) t = 0.08; // hair
      if (u > 0.55) t = 0.1;
      s.px(x, y, pick(skin, t));
    }
  s.px(4, H - 12, [20, 18, 16]); // eye
  s.px(5, H - 12, [20, 18, 16]);
  s.px(3, H - 10, [30, 10, 12]);
  s.rect(2, H - 8, 4, 2, [170, 20, 28]); // blood at mouth
  s.px(3, H - 6, [170, 20, 28]);
  s.outline(0.18);
}

const BONE_C: C = [226, 220, 200];


const SPECS: Spec[] = [
  { name: 'barrel', w: 28, h: 42, draw: drawBarrel, solid: true, radius: 0.27 },
  {
    name: 'barrel_fire',
    w: 28,
    h: 64,
    draw: drawBarrelFire,
    frames: 4,
    fps: 10,
    solid: true,
    radius: 0.27,
    fullbright: true,
    light: { r: 1.7, g: 0.85, b: 0.3, radius: 4.5 },
  },
  { name: 'crate', w: 40, h: 38, draw: drawCrate, solid: true, radius: 0.32 },
  { name: 'sandbags', w: 54, h: 28, draw: drawSandbags, solid: true, radius: 0.4 },
  { name: 'dumpster', w: 58, h: 54, draw: drawDumpster, solid: true, radius: 0.42 },
  {
    name: 'streetlamp',
    w: 34,
    h: 116,
    ax: 9.5,
    draw: drawLamp,
    solid: true,
    radius: 0.1,
    fullbright: true,
    light: { r: 1.3, g: 1.05, b: 0.65, radius: 6.5 },
  },
  { name: 'medkit', w: 24, h: 20, draw: drawMedkit, solid: false, radius: 0.25 },
  { name: 'ammo_shells', w: 22, h: 20, draw: drawShells, solid: false, radius: 0.2 },
  { name: 'ammo_9mm', w: 22, h: 18, draw: drawAmmo9, solid: false, radius: 0.2 },
  { name: 'armor_vest', w: 24, h: 28, draw: drawArmor, solid: false, radius: 0.25 },
  { name: 'keycard_red', w: 16, h: 24, draw: drawKeycard([210, 40, 40]), solid: false, radius: 0.2, fullbright: true },
  { name: 'keycard_blue', w: 16, h: 24, draw: drawKeycard([56, 110, 230]), solid: false, radius: 0.2, fullbright: true },
  { name: 'keycard_yellow', w: 16, h: 24, draw: drawKeycard([236, 196, 44]), solid: false, radius: 0.2, fullbright: true },
  { name: 'trash_bags', w: 46, h: 34, draw: drawTrash, solid: true, radius: 0.3 },
  { name: 'dead_body', w: 64, h: 24, draw: drawBody, solid: false, radius: 0.3 },
];

const round2 = (v: number) => Math.round(v * 100) / 100;

/** World height (wall = 1.0), collision and lighting hints per prop. */
export const PROP_INFO: Record<string, PropInfo> = Object.fromEntries(
  SPECS.map((s) => {
    const info: PropInfo = { height: round2(s.h / PPU), solid: s.solid, radius: round2((s.radius * 56) / PPU) }; // radii were authored at 56 PPU
    if (s.fullbright) info.fullbright = true;
    if (s.light) info.light = s.light;
    return [s.name, info];
  }),
);

export function propLights(entities: EntityDef[], props: Record<string, PropInfo>) {
  const lights: LightDef[] = [];
  for (const e of entities) {
    const l = e.type === 'prop' ? props[String(e.name)]?.light : undefined;
    if (l) lights.push({
      x: e.x, y: e.y, radius: l.radius, color: [l.r, l.g, l.b], intensity: 1,
      flicker: e.name === 'barrel_fire' ? 0.6 : undefined,
    });
  }
  return lights;
}

export const PROP_NAMES: readonly string[] = SPECS.map((s) => s.name);

/** Draw all specs with the pixel painter, shelf-pack them into one canvas and wrap as an atlas. */
export function buildAtlas(name: string, specs: readonly SpriteSpec[], refHeight: number, seed = 1000): LoadedAtlas {
  const AW = 512;
  const placed: { spec: SpriteSpec; frame: number; x: number; y: number }[] = [];
  let cx = 0;
  let cy = 0;
  let rowH = 0;
  for (const spec of specs)
    for (let f = 0; f < (spec.frames ?? 1); f++) {
      if (cx + spec.w > AW) {
        cx = 0;
        cy += rowH + 1;
        rowH = 0;
      }
      placed.push({ spec, frame: f, x: cx, y: cy });
      cx += spec.w + 1;
      rowH = Math.max(rowH, spec.h);
    }
  const AH = cy + rowH + 1;
  const buf = new Uint32Array(AW * AH);
  const frames: AtlasFrame[] = [];
  const anims: SpriteAtlas['anims'] = {};
  placed.forEach((p, i) => {
    const sp = new Sp(buf, AW, p.x, p.y, p.spec.w, p.spec.h);
    p.spec.draw(sp, p.frame, makeRng(seed + specs.indexOf(p.spec) * 31 + p.frame * 7));
    frames.push({ x: p.x, y: p.y, w: p.spec.w, h: p.spec.h, ax: p.spec.ax ?? p.spec.w / 2, ay: p.spec.ay ?? p.spec.h - 1 });
    const a = (anims[p.spec.name] ??= { frames: [[]], fps: p.spec.fps ?? 1, loop: p.spec.loop ?? true });
    a.frames[0].push(i);
  });
  const canvas = document.createElement('canvas');
  canvas.width = AW;
  canvas.height = AH;
  const bytes = new Uint8ClampedArray(buf.length * 4);
  bytes.set(new Uint8Array(buf.buffer));
  canvas.getContext('2d')!.putImageData(new ImageData(bytes, AW, AH), 0, 0);
  return atlasFromCanvas(name, canvas, frames, anims, refHeight);
}

export function createPropAtlas(): LoadedAtlas {
  return buildAtlas('props', SPECS, ATLAS_REF_HEIGHT);
}

/** Frame index of a prop's anim at a given time (seconds). */
export function propFrame(atlas: LoadedAtlas, name: string, time = 0): number {
  const a = atlas.anims[name];
  const fr = a.frames[0];
  return fr[Math.floor(time * a.fps) % fr.length];
}

/** Build a WorldSprite for a prop, scaled so its frame spans PROP_INFO[name].height world units. */
export function propSprite(atlas: LoadedAtlas, info: PropInfo, name: string, x: number, y: number, time = 0, z = 0): WorldSprite {
  const frame = propFrame(atlas, name, time);
  const f = atlas.frames[frame];
  return {
    x,
    y,
    z,
    height: (info.height * atlas.refHeight) / f.h,
    atlas,
    frame,
    fullbright: info.fullbright,
  };
}
