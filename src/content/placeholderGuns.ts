import type { AtlasFrame, SpriteAtlas } from '../assets/atlas';
import { atlasFromCanvas, type LoadedAtlas } from '../render/sprites';

/**
 * Procedural pixel-art viewmodels for weapons that have no real sheet yet (pistol, SMG).
 * They follow the shotgun sheet's convention so they can be swapped for real art later:
 *  - right-handed gun, pointing up-left from the bottom-right corner of each frame
 *  - the anchor (ax, ay) is the bottom-right pixel of the cell, identical in every frame
 *  - anims: idle, fire, reload, switch_in, switch_out
 */

export type PlaceholderKind = 'pistol' | 'smg';

const CW = 180; // cell size (source px) — similar to the shotgun frames
const CH = 100;
const COLS = 6;

// Dark-metal palette with highlights, in the spirit of the shotgun art.
const OUT = '#0b0c0f';
const METAL = ['#7b828c', '#565d67', '#363b43', '#22262c'] as const; // highlight .. shadow
const POLY = ['#4a4d55', '#33363d', '#232529', '#16171a'] as const; // polymer grip / stock
const GLOVE = ['#4a4650', '#2d2a32', '#1d1b21', '#121115'] as const;
const SKIN = ['#e7ac85', '#d08f68', '#a8694b', '#7a4833'] as const;
const SKIN_DIM = ['#c98b66', '#a56f50', '#7f5240', '#5a392c'] as const;
const SLEEVE = ['#4a5a52', '#36443e', '#27312c', '#1a211e'] as const;

type Pal = readonly [string, string, string, string];

/** Fill a polygon with hard pixel edges (even-odd scanline). */
function poly(g: CanvasRenderingContext2D, pts: [number, number][], color: string) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  g.fillStyle = color;
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const yy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) {
        xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.round(xs[i]);
      const x1 = Math.round(xs[i + 1]);
      if (x1 > x0) g.fillRect(x0, y, x1 - x0, 1);
    }
  }
}

/**
 * A thick, shaded bar from (x0,y0) to (x1,y1) (shallow slopes only: drawn per column).
 * Four tonal bands from top (lit) to bottom (shadow), with a 1px outline.
 */
function bar(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, thick: number, pal: Pal, bands = [0.14, 0.42, 0.78]) {
  const slope = (y1 - y0) / (x1 - x0);
  for (let pass = 0; pass < 2; pass++) {
    for (let x = Math.round(x0); x <= Math.round(x1); x++) {
      const yc = y0 + (x - x0) * slope;
      const top = Math.round(yc - thick / 2);
      const bot = Math.round(yc + thick / 2);
      if (pass === 0) {
        g.fillStyle = OUT;
        g.fillRect(x - (x === Math.round(x0) || x === Math.round(x1) ? 1 : 0), top - 1, 1 + (x === Math.round(x0) || x === Math.round(x1) ? 1 : 0), bot - top + 2);
        continue;
      }
      const h = bot - top;
      for (let y = top; y < bot; y++) {
        const f = (y - top) / h;
        g.fillStyle = f < bands[0] ? pal[0] : f < bands[1] ? pal[1] : f < bands[2] ? pal[2] : pal[3];
        g.fillRect(x, y, 1, 1);
      }
    }
  }
}

function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Shaded polygon: 1px outline, vertical tonal bands, a lit left edge and top row. */
function shape(g: CanvasRenderingContext2D, pts: [number, number][], pal: Pal) {
  poly(g, growOutline(pts), OUT);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const span = Math.max(1, maxY - minY);
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const yy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    const f = (yy - minY) / span;
    const base = f < 0.35 ? pal[1] : f < 0.75 ? pal[2] : pal[3];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.round(xs[i]);
      const x1 = Math.round(xs[i + 1]);
      if (x1 <= x0) continue;
      g.fillStyle = y === Math.floor(minY) ? pal[0] : base;
      g.fillRect(x0, y, x1 - x0, 1);
      g.fillStyle = f < 0.75 ? pal[0] : pal[1];
      g.fillRect(x0, y, Math.min(2, x1 - x0), 1);
    }
  }
}

function growOutline(pts: [number, number][]): [number, number][] {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p[0];
    cy += p[1];
  }
  cx /= pts.length;
  cy /= pts.length;
  return pts.map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy) || 1;
    return [x + (dx / d) * 1.3, y + (dy / d) * 1.3] as [number, number];
  });
}

interface DrawOpts {
  /** 0 = none, 1 = small flash, 2 = big flash */
  flash: number;
  /** Whether the magazine is present (SMG/pistol reload frames drop it). */
  mag: boolean;
  /** Extra pixels the slide/bolt is pulled back (recoil). */
  slide: number;
}

/** Forearm (sleeve + skin wrist) rising from the bottom edge to (x, y). */
function forearm(g: CanvasRenderingContext2D, x: number, y: number, fromX: number) {
  shape(g, [[x - 18, y], [x + 20, y + 4], [fromX + 26, 112], [fromX - 30, 112]], SLEEVE);
  shape(g, [[x - 16, y - 2], [x + 18, y + 2], [x + 22, y + 18], [x - 20, y + 15]], SKIN);
}

/** Fingerless glove: dark back of the hand with skin fingertips wrapping the front of a grip. */
function hand(g: CanvasRenderingContext2D, gx: number, gy: number) {
  shape(g, [[gx - 6, gy - 4], [gx + 30, gy], [gx + 38, gy + 26], [gx + 6, gy + 32], [gx - 8, gy + 18]], GLOVE);
  for (let i = 0; i < 4; i++) {
    const fx = gx - 16 + i * 1.5;
    const fy = gy + 2 + i * 6.5;
    shape(g, [[fx, fy], [fx + 14, fy - 1], [fx + 15, fy + 5], [fx + 2, fy + 6]], SKIN_DIM);
    rect(g, fx + 12, fy + 1, 3, 3, GLOVE[1]);
  }
  // thumb along the frame
  shape(g, [[gx - 18, gy - 12], [gx + 8, gy - 9], [gx + 10, gy - 2], [gx - 14, gy - 4]], SKIN_DIM);
}

function flashAt(g: CanvasRenderingContext2D, x: number, y: number, big: number) {
  const r = big === 2 ? 22 : 13;
  const rays = 9;
  const outer: [number, number][] = [];
  for (let i = 0; i < rays * 2; i++) {
    const a = (i / (rays * 2)) * Math.PI * 2 + 0.3;
    const rr = i % 2 === 0 ? r * (0.8 + 0.5 * Math.abs(Math.sin(i * 2.3))) : r * 0.38;
    outer.push([x + Math.cos(a) * rr * 1.25, y + Math.sin(a) * rr * 0.9]);
  }
  poly(g, outer, '#d4561a');
  poly(g, outer.map(([px, py]) => [x + (px - x) * 0.72, y + (py - y) * 0.72] as [number, number]), '#ff9a2e');
  poly(g, outer.map(([px, py]) => [x + (px - x) * 0.44, y + (py - y) * 0.44] as [number, number]), '#ffe27a');
  poly(g, outer.map(([px, py]) => [x + (px - x) * 0.2, y + (py - y) * 0.2] as [number, number]), '#fffbe0');
}

function drawPistol(g: CanvasRenderingContext2D, o: DrawOpts) {
  const s = o.slide;
  // frame + trigger guard under the slide
  bar(g, 74, 54, 142, 68, 10, METAL, [0.1, 0.35, 0.7]);
  rect(g, 100, 64, 18, 3, OUT);
  rect(g, 102, 66, 14, 8, OUT);
  rect(g, 104, 66, 10, 6, 'rgba(0,0,0,0)');
  // grip, angled back
  shape(g, [[116, 62], [144, 68], [154, 104], [126, 100]], POLY);
  forearm(g, 150, 76, 150);
  // slide
  bar(g, 54, 34, 144 + s, 60 + s * 0.3, 19, METAL);
  rect(g, 52, 31, 4, 12, OUT);
  rect(g, 53, 32, 2, 3, METAL[0]);
  // ejection port, sights, serrations
  bar(g, 104 + s, 42, 126 + s, 47, 4, ['#0b0c0f', '#0b0c0f', '#0b0c0f', '#0b0c0f']);
  rect(g, 62, 26, 4, 7, OUT);
  rect(g, 63, 27, 2, 3, METAL[1]);
  rect(g, 134 + s, 44, 6, 6, OUT);
  rect(g, 135 + s, 44, 4, 3, METAL[1]);
  for (let i = 0; i < 5; i++) rect(g, 124 + i * 3 + s, 48 + i, 1, 11 - i, METAL[3]);
  hand(g, 136, 64);
  if (o.flash) flashAt(g, 44, 26, o.flash);
}

function drawSmg(g: CanvasRenderingContext2D, o: DrawOpts) {
  const s = o.slide;
  // support-hand forearm + magazine behind the gun
  forearm(g, 38, 56, 6);
  if (o.mag) {
    shape(g, [[90, 54], [108, 58], [120, 100], [100, 98]], METAL);
    rect(g, 100, 70, 9, 2, METAL[3]);
  }
  // handguard + barrel + receiver
  bar(g, 6, 22, 52, 31, 8, METAL, [0.12, 0.4, 0.76]);
  bar(g, 20, 29, 64, 38, 12, POLY);
  bar(g, 50, 30, 150, 56, 20, METAL);
  bar(g, 56, 23, 132 + s * 0.3, 45, 4, ['#8d949e', '#5b626c', '#3a3f47', '#262a30'], [0.3, 0.6, 0.85]);
  rect(g, 18, 13, 3, 8, OUT);
  rect(g, 19, 13, 1, 5, METAL[1]);
  rect(g, 118, 34, 7, 7, OUT);
  rect(g, 119, 34, 5, 4, METAL[1]);
  rect(g, 126 + s, 43, 9, 4, OUT);
  rect(g, 127 + s, 43, 7, 2, METAL[0]);
  for (let i = 0; i < 5; i++) rect(g, 28 + i * 5, 26 + i * 1.5, 2, 5, METAL[3]);
  // stock stub
  shape(g, [[148, 44], [180, 54], [180, 82], [150, 68]], POLY);
  // pistol grip + hands
  shape(g, [[118, 54], [140, 60], [152, 104], [128, 100]], POLY);
  forearm(g, 156, 80, 156);
  hand(g, 140, 66);
  // support hand under the handguard
  shape(g, [[26, 38], [70, 44], [74, 62], [32, 68]], GLOVE);
  for (let i = 0; i < 3; i++) shape(g, [[28 + i * 14, 34], [41 + i * 14, 37], [41 + i * 14, 44], [30 + i * 14, 42]], SKIN_DIM);
  if (o.flash) flashAt(g, 0, 20, o.flash);
}

interface Pose {
  dx: number;
  dy: number;
  flash?: number;
  mag?: boolean;
  slide?: number;
}

function buildPoses(): Record<string, Pose[]> {
  return {
    idle: [{ dx: 0, dy: 0 }, { dx: 0, dy: 1 }],
    fire: [
      { dx: 3, dy: 2, flash: 2, slide: 6 },
      { dx: 4, dy: 3, flash: 1, slide: 4 },
      { dx: 2, dy: 1, slide: 1 },
    ],
    // dip down, drop the mag, slap a new one in, come back up
    reload: [
      { dx: 0, dy: 3 },
      { dx: -2, dy: 14, mag: false },
      { dx: -3, dy: 20, mag: false },
      { dx: -3, dy: 18, mag: true },
      { dx: -1, dy: 8, slide: 5 },
      { dx: 0, dy: 1 },
    ],
    switch_in: [
      { dx: 10, dy: 80 },
      { dx: 6, dy: 48 },
      { dx: 3, dy: 22 },
      { dx: 0, dy: 6 },
    ],
    switch_out: [
      { dx: 2, dy: 8 },
      { dx: 5, dy: 28 },
      { dx: 8, dy: 54 },
      { dx: 12, dy: 86 },
    ],
  };
}

const cache = new Map<PlaceholderKind, LoadedAtlas>();

/** Build (once) the procedural atlas for a weapon. Needs a DOM canvas. */
export function placeholderAtlas(kind: PlaceholderKind): LoadedAtlas {
  const hit = cache.get(kind);
  if (hit) return hit;

  const poses = buildPoses();
  const order = ['idle', 'fire', 'reload', 'switch_in', 'switch_out'];
  const total = order.reduce((n, a) => n + poses[a].length, 0);
  const rows = Math.ceil(total / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = CW * COLS;
  canvas.height = CH * rows;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;

  const frames: AtlasFrame[] = [];
  const anims: SpriteAtlas['anims'] = {};
  const fps: Record<string, number> = { idle: 3, fire: 30, reload: 8, switch_in: 14, switch_out: 14 };
  let n = 0;
  for (const name of order) {
    const idx: number[] = [];
    for (const pose of poses[name]) {
      const cx = (n % COLS) * CW;
      const cy = Math.floor(n / COLS) * CH;
      g.save();
      g.beginPath();
      g.rect(cx, cy, CW, CH);
      g.clip();
      g.translate(cx + pose.dx, cy + pose.dy);
      const opts: DrawOpts = { flash: pose.flash ?? 0, mag: pose.mag ?? true, slide: pose.slide ?? 0 };
      if (kind === 'pistol') drawPistol(g, opts);
      else drawSmg(g, opts);
      g.restore();
      // identical anchor in every frame: bottom-right pixel of the cell
      frames.push({ x: cx, y: cy, w: CW, h: CH, ax: CW - 1, ay: CH - 1 });
      idx.push(n);
      n++;
    }
    anims[name] = { frames: [idx], fps: fps[name], loop: name === 'idle' };
  }

  const atlas = atlasFromCanvas(kind, canvas, frames, anims, 115);
  cache.set(kind, atlas);
  return atlas;
}
