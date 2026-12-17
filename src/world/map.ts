import type { TextureBank } from '../render/texture';
import {
  DEFAULT_CEIL_Z,
  decodeHeight,
  toV2,
  type EntityDef,
  type KeyColor,
  type LevelData,
  type LevelDataV2,
  type LightDef,
  type RGB,
} from './levelFormat';

export type { EntityDef, KeyColor, LevelData, LevelDataV2, LightDef, RGB } from './levelFormat';

/** Highest rise a walker climbs without jumping. */
export const STEP_UP = 0.3;
/** Body heights, used for headroom checks. */
export const STAND_HEIGHT = 0.8;
export const CROUCH_HEIGHT = 0.5;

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

/** A thin wall on a cell edge, resolved for runtime use. */
export interface EdgeBrush {
  tex: number;
  z0: number;
  z1: number;
  solid: boolean;
  blocksSight: boolean;
  cutout: boolean;
  breakable: boolean;
  reachThrough: boolean;
}

export type HitKind = 'none' | 'wall' | 'floor' | 'ceil' | 'edge' | 'door';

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
  /** Floor and ceiling height per cell. Open sky = Infinity. A cell with floorZ >= ceilZ is closed. */
  readonly floorZ: Float32Array;
  readonly ceilZ: Float32Array;
  /** Texture ids of the faces below the floor top / above the ceiling (0 = none). */
  readonly sideLo: Uint16Array;
  readonly sideHi: Uint16Array;
  /**
   * Renderer view of raised cells until the height renderer lands (roadmap L2): texture id of any
   * cell with a raised floor, drawn as a block from 0 to wallH. 0 = not drawn.
   */
  readonly wall: Uint16Array;
  readonly wallH: Float32Array;
  readonly floor: Uint16Array;
  /** Ceiling texture id (0 = sky). */
  readonly ceil: Uint16Array;
  /** Door index per cell or -1. */
  readonly doorAt: Int16Array;
  readonly doors: Door[] = [];
  /** Edge brush index per edge or -1. Both arrays are (w+1)*(h+1), index ey*(w+1)+ex. */
  readonly edgeN: Int16Array;
  readonly edgeW: Int16Array;
  readonly edgeBrushes: EdgeBrush[] = [];
  /** Baked static light at cell vertices: (w+1)*(h+1)*3 floats. */
  readonly light: Float32Array;
  readonly entities: EntityDef[] = [];
  readonly flickerLights: (LightDef & { phase: number })[] = [];
  readonly fogColor: RGB;
  readonly fogFar: number;
  readonly skyTex: number;
  readonly hasSky: boolean;
  readonly maxWallH: number;
  /** Details of the last raycast3d hit. */
  readonly hit = { kind: 'none' as HitKind, cx: 0, cy: 0 };
  readonly data: LevelDataV2;
  /** 1 = a ground-level walker can't stand in this cell (raised floor or too little headroom). */
  private readonly blocked: Uint8Array;

  constructor(level: LevelData, bank: TextureBank) {
    const data = toV2(level);
    this.data = data;
    const rows = data.rows;
    this.h = rows.length;
    this.w = Math.max(...rows.map((r) => r.length));
    const n = this.w * this.h;
    this.floorZ = new Float32Array(n);
    this.ceilZ = new Float32Array(n);
    this.sideLo = new Uint16Array(n);
    this.sideHi = new Uint16Array(n);
    this.wall = new Uint16Array(n);
    this.wallH = new Float32Array(n).fill(1);
    this.floor = new Uint16Array(n);
    this.ceil = new Uint16Array(n);
    this.doorAt = new Int16Array(n).fill(-1);
    this.blocked = new Uint8Array(n);
    const en = (this.w + 1) * (this.h + 1);
    this.edgeN = new Int16Array(en).fill(-1);
    this.edgeW = new Int16Array(en).fill(-1);
    this.fogColor = data.fog.color;
    this.fogFar = data.fog.far;
    this.skyTex = data.sky ? bank.id(data.sky) : 0;
    const defFloor = bank.id(data.defaultFloor);
    const defCeil = data.defaultCeil ? bank.id(data.defaultCeil) : 0;
    const zBase = data.zBase ?? 0;
    let anySky = false;
    let maxH = 1;

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        const b = data.brushes[rows[y][x] ?? ' '] ?? {};
        this.floor[i] = b.floor ? bank.id(b.floor) : defFloor;
        this.ceil[i] = b.ceil === null ? 0 : b.ceil ? bank.id(b.ceil) : defCeil;
        const fz = decodeHeight(data.floorZ?.[y]?.[x], zBase) ?? b.floorZ ?? 0;
        let cz = decodeHeight(data.ceilZ?.[y]?.[x], zBase) ?? b.ceilZ ?? DEFAULT_CEIL_Z;
        if (cz === Infinity) this.ceil[i] = 0;
        if (this.ceil[i] === 0) cz = Infinity;
        this.floorZ[i] = fz;
        this.ceilZ[i] = cz;
        this.sideLo[i] = b.side ? bank.id(b.side) : 0;
        this.sideHi[i] = b.sideUpper ? bank.id(b.sideUpper) : this.sideLo[i];
        const closed = fz >= cz;
        if (fz > 0 || closed) {
          this.wall[i] = this.sideLo[i] || this.floor[i];
          this.wallH[i] = closed ? Math.max(fz, DEFAULT_CEIL_Z) : fz;
          maxH = Math.max(maxH, this.wallH[i]);
        }
        if (fz > STEP_UP || cz - Math.max(fz, 0) < STAND_HEIGHT) this.blocked[i] = 1;
        if (!this.wall[i] && this.ceil[i] === 0) anySky = true;
        if (b.door) {
          this.doorAt[i] = this.doors.length;
          this.doors.push({
            cx: x,
            cy: y,
            planeY: false, // resolved below once all walls are known
            tex: bank.id(b.door.tex),
            key: b.door.key,
            locked: b.door.locked ?? false,
            open: 0,
            dir: 0,
            hold: 0,
          });
        }
        if (b.entity) this.entities.push({ ...b.entity, x: x + 0.5, y: y + 0.5, z: b.entity.z ?? fz } as EntityDef);
      }
    }
    for (const d of this.doors) {
      // Walls left+right of the door -> door plane runs along x (constant y), passage is north/south.
      d.planeY = this.isWall(d.cx - 1, d.cy) && this.isWall(d.cx + 1, d.cy);
    }

    const brushIndex = new Map<string, number>();
    for (const [name, eb] of Object.entries(data.edgeBrushes ?? {})) {
      brushIndex.set(name, this.edgeBrushes.length);
      const cutout = eb.cutout ?? false;
      this.edgeBrushes.push({
        tex: bank.id(eb.tex),
        z0: eb.z0 ?? 0,
        z1: eb.z1 ?? 1,
        solid: eb.solid ?? true,
        blocksSight: eb.blocksSight ?? !cutout,
        cutout,
        breakable: eb.breakable ?? false,
        reachThrough: eb.reachThrough ?? false,
      });
    }
    for (const e of data.edges ?? []) {
      const bi = brushIndex.get(e.brush);
      if (bi === undefined) throw new Error(`Unknown edge brush "${e.brush}"`);
      (e.side === 'n' ? this.edgeN : this.edgeW)[e.y * (this.w + 1) + e.x] = bi;
    }

    this.hasSky = anySky && this.skyTex !== 0;
    this.maxWallH = maxH;
    for (const e of data.entities) this.entities.push(e.z !== undefined ? e : { ...e, z: this.floorAt(e.x, e.y) });
    for (const l of data.lights) if (l.flicker) this.flickerLights.push({ ...l, phase: Math.random() * 100 });
    this.light = this.bakeLight(data);
  }

  idx(x: number, y: number) {
    return y * this.w + x;
  }
  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  /** Floor height under a world position (0 outside the map). */
  floorAt(x: number, y: number) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return this.inBounds(cx, cy) ? this.floorZ[cy * this.w + cx] : 0;
  }
  /** A ground-level walker can't stand here (ignores doors). Out of bounds counts as wall. */
  isWall(x: number, y: number) {
    return !this.inBounds(x, y) || this.blocked[y * this.w + x] !== 0;
  }
  /**
   * Can a body with feet at feetZ and the given height NOT occupy the cell?
   * Blocked by a floor rising more than STEP_UP above the feet, too little headroom, or a closed door.
   */
  isSolidAt(x: number, y: number, feetZ: number, height: number) {
    if (!this.inBounds(x, y)) return true;
    const i = y * this.w + x;
    const fz = this.floorZ[i];
    if (fz > feetZ + STEP_UP) return true;
    if (this.ceilZ[i] - Math.max(fz, feetZ) < height) return true;
    const d = this.doorAt[i];
    return d >= 0 && this.doors[d].open < 0.85;
  }
  /** Blocks movement at ground level: raised cells and doors that aren't (almost) fully open. */
  isSolid(x: number, y: number) {
    return this.isSolidAt(x, y, 0, STAND_HEIGHT);
  }
  /** Blocks sight/bullets: like isSolid but doors only block while mostly closed. */
  blocksSight(x: number, y: number) {
    if (this.isWall(x, y)) return true;
    const d = this.doorAt[y * this.w + x];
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

  /**
   * 3D ray through the height field. Starts at (x0, y0, z0), moves along the unit horizontal
   * direction (dx, dy) and rises `slope` per horizontal unit. Returns the horizontal distance to the
   * first floor, ceiling, cell side, sight-blocking edge or closed door, capped at maxDist.
   * Details go to `this.hit`.
   */
  raycast3d(x0: number, y0: number, z0: number, dx: number, dy: number, slope: number, maxDist: number) {
    const hit = this.hit;
    const W = this.w;
    const EW = W + 1;
    let mx = Math.floor(x0);
    let my = Math.floor(y0);
    hit.cx = mx;
    hit.cy = my;
    if (!this.inBounds(mx, my)) {
      hit.kind = 'wall';
      return 0;
    }
    const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
    const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    let sdx = (dx < 0 ? x0 - mx : mx + 1 - x0) * ddx;
    let sdy = (dy < 0 ? y0 - my : my + 1 - y0) * ddy;
    let t0 = 0;
    for (;;) {
      // Floor / ceiling of the current cell between t0 and the next boundary.
      const i = my * W + mx;
      const tEnd = Math.min(sdx, sdy, maxDist);
      const zEnd = z0 + slope * tEnd;
      if (zEnd < this.floorZ[i]) {
        hit.kind = 'floor';
        return slope < 0 ? Math.max(t0, (this.floorZ[i] - z0) / slope) : t0;
      }
      if (zEnd > this.ceilZ[i]) {
        hit.kind = 'ceil';
        return slope > 0 ? Math.max(t0, (this.ceilZ[i] - z0) / slope) : t0;
      }
      if (tEnd >= maxDist) {
        hit.kind = 'none';
        return maxDist;
      }
      // Cross into the next cell. The edge on a shared border belongs to the east / south cell.
      let t: number;
      let e: number;
      if (sdx < sdy) {
        t = sdx;
        sdx += ddx;
        e = this.edgeW[my * EW + (sx > 0 ? mx + 1 : mx)];
        mx += sx;
      } else {
        t = sdy;
        sdy += ddy;
        e = this.edgeN[(sy > 0 ? my + 1 : my) * EW + mx];
        my += sy;
      }
      const z = z0 + slope * t;
      hit.cx = mx;
      hit.cy = my;
      if (e >= 0) {
        const eb = this.edgeBrushes[e];
        if (eb.blocksSight && z >= eb.z0 && z <= eb.z1) {
          hit.kind = 'edge';
          return t;
        }
      }
      if (!this.inBounds(mx, my)) {
        hit.kind = 'wall';
        return t;
      }
      const ni = my * W + mx;
      const d = this.doorAt[ni];
      if (d >= 0 && this.doors[d].open < 0.5) {
        hit.kind = 'door';
        return t;
      }
      if (z < this.floorZ[ni] || z > this.ceilZ[ni]) {
        hit.kind = 'wall';
        return t;
      }
      t0 = t;
    }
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

  private bakeLight(data: LevelDataV2) {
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
