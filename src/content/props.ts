import type { EntityDef, LightDef } from '../world/levelFormat';
import type { AtlasFrame, SpriteAtlas } from '../assets/atlas';
import { rgb } from '../core/math';
import { makeRng, type Rng } from '../core/rng';
import { atlasFromCanvas, type LoadedAtlas, type WorldSprite } from '../render/sprites';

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

// Original authoring scale, independent of the resolution of the sprite sheet.
const PPU = 95;

// ---------------------------------------------------------------------------------------------
// Pixel painter
// ---------------------------------------------------------------------------------------------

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
  hline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.px(x + i, y, c);
  }
  vline(x: number, y: number, len: number, c: C) {
    for (let i = 0; i < len; i++) this.px(x, y + i, c);
  }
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

interface Spec {
  name: string;
  h: number;
  solid: boolean;
  radius: number;
  fullbright?: boolean;
  light?: PropInfo['light'];
}

const SPECS: Spec[] = [
  { name: 'barrel', h: 42, solid: true, radius: 0.27 },
  {
    name: 'barrel_fire',
    h: 64,
    solid: true,
    radius: 0.27,
    fullbright: true,
    light: { r: 1.7, g: 0.85, b: 0.3, radius: 4.5 },
  },
  { name: 'crate', h: 38, solid: true, radius: 0.32 },
  { name: 'sandbags', h: 28, solid: true, radius: 0.4 },
  { name: 'dumpster', h: 54, solid: true, radius: 0.42 },
  {
    name: 'streetlamp',
    h: 116,
    solid: true,
    radius: 0.1,
    fullbright: true,
    light: { r: 1.3, g: 1.05, b: 0.65, radius: 6.5 },
  },
  { name: 'medkit', h: 20, solid: false, radius: 0.25 },
  { name: 'ammo_shells', h: 20, solid: false, radius: 0.2 },
  { name: 'ammo_9mm', h: 18, solid: false, radius: 0.2 },
  { name: 'weapon_revolver', h: 21, solid: false, radius: 0.2, fullbright: true },
  { name: 'weapon_shotgun', h: 24, solid: false, radius: 0.2, fullbright: true },
  { name: 'weapon_smg', h: 31, solid: false, radius: 0.2, fullbright: true },
  { name: 'armor_vest', h: 28, solid: false, radius: 0.25 },
  { name: 'keycard_red', h: 24, solid: false, radius: 0.2, fullbright: true },
  { name: 'keycard_blue', h: 24, solid: false, radius: 0.2, fullbright: true },
  { name: 'keycard_yellow', h: 24, solid: false, radius: 0.2, fullbright: true },
  { name: 'trash_bags', h: 34, solid: true, radius: 0.3 },
  { name: 'dead_body', h: 16, solid: false, radius: 0.3 },
  { name: 'favela_tank', h: 49, solid: true, radius: 0.52 },
  { name: 'favela_plant', h: 44, solid: true, radius: 0.15 },
  { name: 'favela_bottles', h: 29, solid: true, radius: 0.19 },
  { name: 'favela_chair', h: 35, solid: true, radius: 0.2 },
  { name: 'favela_cylinder', h: 24, solid: true, radius: 0.13 },
  { name: 'favela_tv', h: 43, solid: true, radius: 0.24 },
  { name: 'favela_table', h: 32, solid: true, radius: 0.24 },
  { name: 'favela_sacks', h: 31, solid: true, radius: 0.25 },
  { name: 'favela_sofa', h: 41, solid: true, radius: 0.4 },
  { name: 'favela_bed', h: 47, solid: true, radius: 0.52 },
  { name: 'favela_wardrobe', h: 76, solid: true, radius: 0.36 },
  { name: 'favela_nightstand', h: 37, solid: true, radius: 0.17, light: { r: 1, g: 0.59, b: 0.21, radius: 3 } },
  { name: 'favela_washer', h: 40, solid: true, radius: 0.22 },
  { name: 'favela_basket', h: 24, solid: true, radius: 0.17 },
  { name: 'favela_armchair', h: 37, solid: true, radius: 0.28 },
  { name: 'favela_pedestal_fan', h: 55, solid: true, radius: 0.14 },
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

/** Frame index of a prop's anim at a given time (seconds). */
export function propFrame(atlas: LoadedAtlas, name: string, time = 0): number {
  const a = atlas.anims[name];
  const fr = a.frames[0];
  return fr[Math.floor(time * a.fps) % fr.length];
}

/** Build a WorldSprite for a prop, scaled so its frame spans PROP_INFO[name].height world units. */
export function propSprite(atlas: LoadedAtlas, info: PropInfo, name: string, x: number, y: number, time = 0, z = 0): WorldSprite {
  const frame = propFrame(atlas, name, time);
  // Varying flame heights must not resize the drum.
  const f = atlas.frames[atlas.anims[name].frames[0][0]];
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
