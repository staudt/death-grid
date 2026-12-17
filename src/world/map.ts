import type { TextureBank } from '../render/texture';

/* ---------------- Level file format (JSON in src/world/levels) ---------------- */

export type RGB = [number, number, number];

export interface TileDef {
  /** Wall texture name. Omit for an open cell. */
  wall?: string;
  /** Wall height in world units (1 = standard). Tall walls are only visible over sky cells. */
  wallHeight?: number;
  floor?: string;
  /** Ceiling texture name; null = open sky. Defaults to level.defaultCeil. */
  ceil?: string | null;
  /** Sliding door centered in the cell. Axis auto-detected from neighbouring walls. */
  door?: { tex: string; key?: KeyColor; locked?: boolean };
  /** Entity placed at the cell center (e.g. player start, spawn zone). */
  entity?: Omit<EntityDef, 'x' | 'y'>;
}

export type KeyColor = 'red' | 'blue' | 'yellow';

export interface LightDef {
  x: number;
  y: number;
  radius: number;
  /** 0..1 per channel. */
  color: RGB;
  intensity: number;
  /** Flickering lights are evaluated per frame instead of baked. */
  flicker?: number;
}

export interface EntityDef {
  type: string;
  x: number;
  y: number;
  angle?: number;
  [prop: string]: unknown;
}

export interface LevelData {
  name: string;
  mode: 'waves' | 'explore';
  objective?: string;
  rows: string[];
  legend: Record<string, TileDef>;
  defaultFloor: string;
  defaultCeil: string | null;
  /** Ambient light 0..1+ per channel. */
  ambient: RGB;
  /** Fog color (0-255) and the distance at which fog is total. */
  fog: { color: RGB; far: number };
  sky?: string;
  weather?: 'rain' | null;
  lights: LightDef[];
  entities: EntityDef[];
  waves?: unknown;
}

/* ---------------- Runtime map ---------------- */

export interface Door {
  cx: number;
  cy: number;
  /** true: door plane is constant-y (you walk through it north/south). */
  planeY: boolean;
  tex: number;
  key?: KeyColor;
  locked: boolean;
  /** 0 = closed, 1 = fully open. */
  open: number;
  /** -1 closing, 0 idle, 1 opening. */
  dir: number;
  /** Seconds until auto-close when fully open. */
  hold: number;
}

export interface DynamicLight {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
}

export class GameMap {
  readonly w: number;
  readonly h: number;
  /** Wall texture id per cell (0 = no wall). */
  readonly wall: Uint16Array;
  readonly wallH: Float32Array;
  readonly floor: Uint16Array;
  /** Ceiling texture id (0 = sky). */
  readonly ceil: Uint16Array;
  /** Door index per cell or -1. */
  readonly doorAt: Int16Array;
  readonly doors: Door[] = [];
  /** Baked static light at cell vertices: (w+1)*(h+1)*3 floats. */
  readonly light: Float32Array;
  readonly entities: EntityDef[] = [];
  readonly flickerLights: (LightDef & { phase: number })[] = [];
  readonly fogColor: RGB;
  readonly fogFar: number;
  readonly skyTex: number;
  readonly hasSky: boolean;
  readonly maxWallH: number;

  constructor(
    readonly data: LevelData,
    bank: TextureBank,
  ) {
    const rows = data.rows;
    this.h = rows.length;
    this.w = Math.max(...rows.map((r) => r.length));
    const n = this.w * this.h;
    this.wall = new Uint16Array(n);
    this.wallH = new Float32Array(n).fill(1);
    this.floor = new Uint16Array(n);
    this.ceil = new Uint16Array(n);
    this.doorAt = new Int16Array(n).fill(-1);
    this.fogColor = data.fog.color;
    this.fogFar = data.fog.far;
    this.skyTex = data.sky ? bank.id(data.sky) : 0;
    const defFloor = bank.id(data.defaultFloor);
    const defCeil = data.defaultCeil ? bank.id(data.defaultCeil) : 0;
    let anySky = false;
    let maxH = 1;

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        const ch = rows[y][x] ?? ' ';
        const def: TileDef = data.legend[ch] ?? (ch === '.' || ch === ' ' ? {} : { wall: data.legend['#']?.wall });
        if (def.wall) {
          this.wall[i] = bank.id(def.wall);
          this.wallH[i] = def.wallHeight ?? 1;
          maxH = Math.max(maxH, this.wallH[i]);
        }
        this.floor[i] = def.floor ? bank.id(def.floor) : defFloor;
        this.ceil[i] = def.ceil === null ? 0 : def.ceil ? bank.id(def.ceil) : defCeil;
        if (!def.wall && this.ceil[i] === 0) anySky = true;
        if (def.door) {
          this.doorAt[i] = this.doors.length;
          this.doors.push({
            cx: x,
            cy: y,
            planeY: false, // resolved below once all walls are known
            tex: bank.id(def.door.tex),
            key: def.door.key,
            locked: def.door.locked ?? false,
            open: 0,
            dir: 0,
            hold: 0,
          });
        }
        if (def.entity) this.entities.push({ ...def.entity, x: x + 0.5, y: y + 0.5 } as EntityDef);
      }
    }
    for (const d of this.doors) {
      // Walls left+right of the door -> door plane runs along x (constant y), passage is north/south.
      d.planeY = this.isWall(d.cx - 1, d.cy) && this.isWall(d.cx + 1, d.cy);
    }
    this.hasSky = anySky && this.skyTex !== 0;
    this.maxWallH = maxH;
    this.entities.push(...data.entities);
    for (const l of data.lights) if (l.flicker) this.flickerLights.push({ ...l, phase: Math.random() * 100 });
    this.light = this.bakeLight(data);
  }

  idx(x: number, y: number) {
    return y * this.w + x;
  }
  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  isWall(x: number, y: number) {
    return !this.inBounds(x, y) || this.wall[y * this.w + x] !== 0;
  }
  /** Blocks movement: walls and doors that aren't (almost) fully open. */
  isSolid(x: number, y: number) {
    if (!this.inBounds(x, y)) return true;
    const i = y * this.w + x;
    if (this.wall[i] !== 0) return true;
    const d = this.doorAt[i];
    return d >= 0 && this.doors[d].open < 0.85;
  }
  /** Blocks sight/bullets: like isSolid but doors only block while mostly closed. */
  blocksSight(x: number, y: number) {
    if (!this.inBounds(x, y)) return true;
    const i = y * this.w + x;
    if (this.wall[i] !== 0) return true;
    const d = this.doorAt[i];
    return d >= 0 && this.doors[d].open < 0.5;
  }

  /** Is there an unobstructed line between two points (cell-walk DDA)? */
  lineOfSight(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return true;
    return this.raycast(x0, y0, dx / dist, dy / dist, dist) >= dist - 1e-4;
  }

  /** Distance along a unit direction until a sight-blocking cell, capped at maxDist. */
  raycast(x0: number, y0: number, dx: number, dy: number, maxDist: number) {
    let mx = Math.floor(x0);
    let my = Math.floor(y0);
    const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
    const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    let sdx = (dx < 0 ? x0 - mx : mx + 1 - x0) * ddx;
    let sdy = (dy < 0 ? y0 - my : my + 1 - y0) * ddy;
    let t = 0;
    while (t < maxDist) {
      if (sdx < sdy) {
        t = sdx;
        sdx += ddx;
        mx += sx;
      } else {
        t = sdy;
        sdy += ddy;
        my += sy;
      }
      if (t >= maxDist) break;
      if (this.blocksSight(mx, my)) return t;
    }
    return maxDist;
  }

  /** Bilinear sample of baked light at a world position into out[0..2]. */
  sampleLight(x: number, y: number, out: Float32Array | number[]) {
    const W = this.w + 1;
    const fx = Math.min(Math.max(x, 0), this.w - 0.001);
    const fy = Math.min(Math.max(y, 0), this.h - 0.001);
    const ix = fx | 0;
    const iy = fy | 0;
    const tx = fx - ix;
    const ty = fy - iy;
    const L = this.light;
    const a = (iy * W + ix) * 3;
    const b = a + 3;
    const c = a + W * 3;
    const d = c + 3;
    for (let k = 0; k < 3; k++) {
      const top = L[a + k] + (L[b + k] - L[a + k]) * tx;
      const bot = L[c + k] + (L[d + k] - L[c + k]) * tx;
      out[k] = top + (bot - top) * ty;
    }
  }

  updateDoors(dt: number) {
    for (const d of this.doors) {
      if (d.dir !== 0) {
        d.open = Math.min(1, Math.max(0, d.open + d.dir * dt * 1.6));
        if (d.open >= 1 && d.dir > 0) {
          d.dir = 0;
          d.hold = 4;
        } else if (d.open <= 0 && d.dir < 0) d.dir = 0;
      } else if (d.open >= 1) {
        d.hold -= dt;
        if (d.hold <= 0) d.dir = -1;
      }
    }
  }

  private bakeLight(data: LevelData) {
    const W = this.w + 1;
    const H = this.h + 1;
    const L = new Float32Array(W * H * 3);
    const [ar, ag, ab] = data.ambient;
    for (let vy = 0; vy < H; vy++)
      for (let vx = 0; vx < W; vx++) {
        // Vertices fully enclosed by walls get ambient only; outdoor (sky) vertices get a sky boost.
        let r = ar;
        let g = ag;
        let b = ab;
        for (const l of data.lights) {
          if (l.flicker) continue;
          const dx = vx - l.x;
          const dy = vy - l.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= l.radius * l.radius) continue;
          if (!this.vertexVisible(l.x, l.y, vx, vy)) continue;
          const f = 1 - Math.sqrt(d2) / l.radius;
          const k = f * f * l.intensity;
          r += l.color[0] * k;
          g += l.color[1] * k;
          b += l.color[2] * k;
        }
        const o = (vy * W + vx) * 3;
        L[o] = r;
        L[o + 1] = g;
        L[o + 2] = b;
      }
    return L;
  }

  /** LOS from a light to a cell vertex; the vertex touches up to 4 cells, any open one counts. */
  private vertexVisible(lx: number, ly: number, vx: number, vy: number) {
    for (const [ox, oy] of [
      [-0.05, -0.05],
      [0.05, -0.05],
      [-0.05, 0.05],
      [0.05, 0.05],
    ]) {
      const px = vx + ox;
      const py = vy + oy;
      if (this.isWall(Math.floor(px), Math.floor(py))) continue;
      if (this.lineOfSightWalls(lx, ly, px, py)) return true;
    }
    return false;
  }

  private lineOfSightWalls(x0: number, y0: number, x1: number, y1: number) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(dist / 0.1);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isWall(Math.floor(x0 + (x1 - x0) * t), Math.floor(y0 + (y1 - y0) * t))) return false;
    }
    return true;
  }
}
