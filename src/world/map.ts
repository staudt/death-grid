import { EdgeSlab } from './edgeSlab';
import type { TextureBank } from '../render/texture';
import {
  DEFAULT_CEIL_Z,
  decodeHeight,
  edgeId,
  wallThickness,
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
  switched?: boolean;
  edgeSlot?: number;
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
  thickness: number;
  door?: Door;
  tex: number;
  z0: number;
  z1: number;
  solid: boolean;
  blocksSight: boolean;
  cutout: boolean;
  breakable: boolean;
  /** Edge brush index that replaces this one when broken, or -1 to remove the edge. */
  breaksTo: number;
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
   * Side texture id of raised or closed cells, 0 for open ground. Used by the minimap and rain;
   * the renderer itself reads floorZ/ceilZ and the side textures.
   */
  readonly wall: Uint16Array;
  readonly floor: Uint16Array;
  /** Ceiling texture id (0 = sky). */
  readonly ceil: Uint16Array;
  /** Door index per cell or -1. */
  readonly doorAt: Int16Array;
  readonly switches = new Map<number, Door>();
  readonly doors: Door[] = [];
  /** Edge brush index per edge or -1. Both arrays are (w+1)*(h+1), index ey*(w+1)+ex. */
  readonly edgeN: Int16Array;
  readonly edgeW: Int16Array;
  readonly edgeBrushes: EdgeBrush[] = [];
  /** Only the two cells touched by a thick wall need to test its volume. */
  readonly slabs: EdgeSlab[][] = [];
  /** Baked static light at cell vertices: (w+1)*(h+1)*3 floats. */
  private baked?: Float32Array;

  get light(): Float32Array {
    return this.baked ??= this.bakeLight(this.data);
  }
  readonly entities: EntityDef[] = [];
  readonly flickerLights: (LightDef & { phase: number })[] = [];
  readonly fogColor: RGB;
  readonly fogFar: number;
  readonly skyTex: number;
  readonly hasSky: boolean;
  /** Details of the last raycast3d hit. `edge` is the edge slot (see edgeSlot) when kind is 'edge', else -1. */
  readonly hit = { kind: 'none' as HitKind, cx: 0, cy: 0, edge: -1 };
  readonly data: LevelDataV2;
  /** 1 = a ground-level walker can't stand in this cell (raised floor or too little headroom). */
  private readonly blocked: Uint8Array;

  constructor(level: LevelData, bank: TextureBank, options: { deferLighting?: boolean } = {}) {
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
    const edgeDefs = Object.entries(data.edgeBrushes ?? {});
    edgeDefs.forEach(([name], i) => brushIndex.set(name, i));
    for (const [, eb] of edgeDefs) {
      let breaksTo = -1;
      if (eb.breaksTo !== undefined) {
        breaksTo = brushIndex.get(eb.breaksTo) ?? -1;
        if (breaksTo < 0) throw new Error(`Unknown edge brush "${eb.breaksTo}" in breaksTo`);
      }
      const cutout = eb.cutout ?? false;
      this.edgeBrushes.push({
        thickness: wallThickness(eb),
        tex: bank.id(eb.tex),
        z0: eb.z0 ?? 0,
        z1: eb.z1 ?? 1,
        solid: eb.solid ?? true,
        blocksSight: eb.blocksSight ?? !cutout,
        cutout,
        breakable: eb.breakable ?? false,
        breaksTo,
        reachThrough: eb.reachThrough ?? false,
      });
    }
    const targets = new Map<string, Door>();
    for (const e of data.edges ?? []) {
      let bi = brushIndex.get(e.brush);
      if (bi === undefined) throw new Error(`Unknown edge brush "${e.brush}"`);
      const spec = edgeDefs[bi][1].door;
      if (spec) {
        const brush = this.edgeBrushes[bi];
        if (brush.breakable) throw new Error('Sliding doors cannot be breakable');
        const door: Door = {
          cx: e.x, cy: e.y, planeY: e.side === 'n', edgeSlot: this.edgeSlot(e.x, e.y, e.side),
          tex: brush.tex, key: spec.key, locked: spec.locked ?? false, open: 0, dir: 0, hold: 0,
        };
        this.doors.push(door);
        if (!door.locked && !door.key) targets.set(edgeId(e), door);
        // Only dynamic edges need a private brush.
        bi = this.edgeBrushes.push({ ...brush, door }) - 1;
      }
      (e.side === 'n' ? this.edgeN : this.edgeW)[e.y * (this.w + 1) + e.x] = bi;
    }

    // Resolve links after all doors exist so placement order doesn't matter.
    for (const e of data.edges ?? []) {
      const slot = this.edgeSlot(e.x, e.y, e.side);
      this.indexSlab(slot);
      if (!e.opens) continue;
      const door = targets.get(e.opens);
      if (!door || !this.edgeBrushes[this.edgeAtSlot(slot)].thickness) continue;
      door.switched = door.locked = true;
      this.switches.set(slot, door);
    }

    this.hasSky = anySky && this.skyTex !== 0;
    for (const e of data.entities) this.entities.push(e.z !== undefined ? e : { ...e, z: this.floorAt(e.x, e.y) });
    for (const l of data.lights) if (l.flicker) this.flickerLights.push({ ...l, phase: Math.random() * 100 });
    if (!options.deferLighting) this.baked = this.bakeLight(data);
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

  /** Can a standing walker be in this cell at all, at its own floor height? */
  isOpen(x: number, y: number) {
    if (!this.inBounds(x, y)) return false;
    const i = y * this.w + x;
    return this.ceilZ[i] - this.floorZ[i] >= STAND_HEIGHT;
  }

  /** Ceiling height over a world position (Infinity under sky or outside the map). */
  ceilAt(x: number, y: number) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return this.inBounds(cx, cy) ? this.ceilZ[cy * this.w + cx] : Infinity;
  }

  /**
   * Edge slot: one number for either edge array. North edges are y*(w+1)+x; west edges are offset
   * by the length of edgeN.
   */
  edgeSlot(x: number, y: number, side: 'n' | 'w') {
    const i = y * (this.w + 1) + x;
    return side === 'n' ? i : this.edgeN.length + i;
  }
  /** Edge brush index in a slot (-1 = none). */
  edgeAtSlot(slot: number) {
    const n = this.edgeN.length;
    return slot < n ? this.edgeN[slot] : this.edgeW[slot - n];
  }
  /** World end points [x0, y0, x1, y1] of the edge in a slot. */
  edgeEnds(slot: number): [number, number, number, number] {
    const n = this.edgeN.length;
    const EW = this.w + 1;
    const i = slot < n ? slot : slot - n;
    const x = i % EW;
    const y = (i - x) / EW;
    return slot < n ? [x, y, x + 1, y] : [x, y, x, y + 1];
  }
  private indexSlab(slot: number) {
    const brush = this.edgeBrushes[this.edgeAtSlot(slot)];
    if (!brush?.thickness) return;
    const [x, y] = this.edgeEnds(slot);
    const horizontal = slot < this.edgeN.length;
    const slab = new EdgeSlab(slot, brush, x, y, horizontal);
    const ax = horizontal ? x : x - 1;
    const ay = horizontal ? y - 1 : y;
    if (this.inBounds(x, y)) (this.slabs[this.idx(x, y)] ??= []).push(slab);
    if (this.inBounds(ax, ay)) (this.slabs[this.idx(ax, ay)] ??= []).push(slab);
  }

  /**
   * Break the edge in a slot if its brush is breakable: swap it to the brush's `breaksTo` (or remove
   * it). Returns the brush index that broke, or -1 if nothing broke.
   */
  breakEdge(slot: number) {
    const e = this.edgeAtSlot(slot);
    if (e < 0 || !this.edgeBrushes[e].breakable) return -1;
    const n = this.edgeN.length;
    const to = this.edgeBrushes[e].breaksTo;
    if (slot < n) this.edgeN[slot] = to;
    else this.edgeW[slot - n] = to;
    this.indexSlab(slot);
    return e;
  }

  /** Distance along the panel from its moving end. Negative values are in the gap. */
  panelOffset(d: Door, x: number, y: number) {
    return (d.planeY ? x - d.cx : y - d.cy) - d.open;
  }

  /** Target the entire doorway, even when the panel has slid out of view. */
  doorInRay(x: number, y: number, z: number, dx: number, dy: number, range: number) {
    this.raycast3d(x, y, z, dx, dy, 0, range, true);
    if (this.hit.kind === 'edge') return this.edgeBrushes[this.edgeAtSlot(this.hit.edge)].door;
    if (this.hit.kind === 'door') return this.doors[this.doorAt[this.idx(this.hit.cx, this.hit.cy)]];
  }

  /**
   * Is a straight reach from (x0, y0) to (x1, y1) at height z stopped by a solid edge? Edges flagged
   * `reachThrough` (and edges whose z range misses z) don't stop it. Cells are not checked.
   */
  reachBlocked(x0: number, y0: number, x1: number, y1: number, z: number) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return false;
    const ux = dx / dist;
    const uy = dy / dist;
    const EW = this.w + 1;
    let mx = Math.floor(x0);
    let my = Math.floor(y0);
    const ddx = ux === 0 ? 1e30 : Math.abs(1 / ux);
    const ddy = uy === 0 ? 1e30 : Math.abs(1 / uy);
    const sx = ux < 0 ? -1 : 1;
    const sy = uy < 0 ? -1 : 1;
    let sdx = (ux < 0 ? x0 - mx : mx + 1 - x0) * ddx;
    let sdy = (uy < 0 ? y0 - my : my + 1 - y0) * ddy;
    for (;;) {
      const t = Math.min(sdx, sdy);
      const slabs = this.inBounds(mx, my) && this.slabs[this.idx(mx, my)];
      if (slabs) {
        for (const slab of slabs) {
          if (!slab.brush.reachThrough && slab.hitDistance(x0, y0, z, ux, uy, 0) <= dist) return true;
        }
      }
      let e: number;
      if (sdx < sdy) {
        if (sdx > dist) return false;
        sdx += ddx;
        const ex = sx > 0 ? mx + 1 : mx;
        e = my >= 0 && my < this.h && ex >= 0 && ex <= this.w ? this.edgeW[my * EW + ex] : -1;
        mx += sx;
      } else {
        if (sdy > dist) return false;
        sdy += ddy;
        const ey = sy > 0 ? my + 1 : my;
        e = mx >= 0 && mx < this.w && ey >= 0 && ey <= this.h ? this.edgeN[ey * EW + mx] : -1;
        my += sy;
      }
      if (e >= 0) {
        const eb = this.edgeBrushes[e];
        if (eb.door && (eb.door.open >= 1 || this.panelOffset(eb.door, x0 + ux * t, y0 + uy * t) < 0)) continue;
        if (eb.solid && !eb.reachThrough && z >= eb.z0 && z <= eb.z1) return true;
      }
    }
  }

  /** Does edge brush index e stop a body with feet at feetZ? Low edges (<= STEP_UP above the feet) are stepped over. */
  private edgeBlocks(e: number, feetZ: number, height: number) {
    if (e < 0) return false;
    const eb = this.edgeBrushes[e];
    return eb.door?.open !== 1 && eb.solid && eb.z1 > feetZ + STEP_UP && eb.z0 < feetZ + height;
  }

  /**
   * Test horizontal movement and optionally report the vertical space at a valid position.
   * A step must fit under every ceiling touched by the circle, including adjacent cells.
   */
  collidesCircle(x: number, y: number, r: number, feetZ: number, height: number,
    space?: { floor: number; ceiling: number }) {
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r);
    const y1 = Math.floor(y + r);
    const r2 = r * r;
    let floor = -Infinity;
    let ceiling = Infinity;
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const px = Math.max(cx, Math.min(x, cx + 1));
        const py = Math.max(cy, Math.min(y, cy + 1));
        if ((x - px) ** 2 + (y - py) ** 2 >= r2) continue;
        if (!this.inBounds(cx, cy)) return true;
        const i = this.idx(cx, cy);
        const d = this.doorAt[i];
        if (d >= 0 && this.doors[d].open < 0.85) return true;
        floor = Math.max(floor, this.floorZ[i]);
        ceiling = Math.min(ceiling, this.ceilZ[i]);
      }
    const EW = this.w + 1;
    for (let ey = Math.max(0, y0); ey <= Math.min(this.h, y1 + 1); ey++)
      for (let ex = Math.max(0, x0); ex <= Math.min(this.w, x1 + 1); ex++) {
        const i = ey * EW + ex;
        for (let axis = 0; axis < 2; axis++) {
          const index = axis === 0 ? this.edgeN[i] : this.edgeW[i];
          if (index < 0) continue;
          const edge = this.edgeBrushes[index];
          if (!edge.solid || edge.door?.open === 1) continue;
          // Distance along and across the remaining panel, including its exposed ends.
          const along = axis === 0 ? x - ex : y - ey;
          const across = axis === 0 ? y - ey : x - ex;
          const end = Math.max(0, (edge.door?.open ?? 0) - along, along - 1);
          const face = Math.max(0, Math.abs(across) - edge.thickness / 2);
          if (end * end + face * face >= r2) continue;
          if (edge.z0 >= feetZ + height) ceiling = Math.min(ceiling, edge.z0);
          else floor = Math.max(floor, edge.z1);
        }
      }
    if (floor > feetZ + STEP_UP || Math.max(feetZ, floor) + height > ceiling) return true;
    if (space) {
      space.floor = floor;
      space.ceiling = ceiling;
    }
    return false;
  }

  /**
   * Can a walker go from cell (ax, ay) to the orthogonally adjacent cell (bx, by)?
   * No solid edge in between, a rise of at most STEP_UP, enough headroom. Drops are always fine.
   */
  canStep(ax: number, ay: number, bx: number, by: number, height = STAND_HEIGHT) {
    if (!this.inBounds(ax, ay) || !this.inBounds(bx, by)) return false;
    const fz = this.floorZ[ay * this.w + ax];
    const EW = this.w + 1;
    const e = ax !== bx ? this.edgeW[ay * EW + Math.max(ax, bx)] : this.edgeN[Math.max(ay, by) * EW + ax];
    if (this.edgeBlocks(e, fz, height) && this.edgeBrushes[e].door?.locked !== false) return false;
    const bi = by * this.w + bx;
    if (this.floorZ[bi] > fz + STEP_UP) return false;
    return this.ceilZ[bi] - Math.max(this.floorZ[bi], fz) >= height;
  }

  /** Is a point inside solid space (below the floor, above the ceiling, outside the map, or in a closed door)? */
  blocksPoint(x: number, y: number, z: number) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (!this.inBounds(cx, cy)) return true;
    const i = cy * this.w + cx;
    if (z < this.floorZ[i] || z > this.ceilZ[i]) return true;
    const d = this.doorAt[i];
    return d >= 0 && this.doors[d].open < 0.5;
  }

  /**
   * Is there an unobstructed line between two points? With heights (z0, z1) it is a 3D test through
   * floors, ceilings and edges; without, a 2D cell walk at ground level.
   */
  lineOfSight(x0: number, y0: number, x1: number, y1: number, z0?: number, z1?: number) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return true;
    if (z0 !== undefined && z1 !== undefined) {
      return this.raycast3d(x0, y0, z0, dx / dist, dy / dist, (z1 - z0) / dist, dist) >= dist - 1e-4;
    }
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
  raycast3d(x0: number, y0: number, z0: number, dx: number, dy: number, slope: number, maxDist: number, targetDoors = false) {
    const hit = this.hit;
    const W = this.w;
    const EW = W + 1;
    let mx = Math.floor(x0);
    let my = Math.floor(y0);
    hit.cx = mx;
    hit.cy = my;
    hit.edge = -1;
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
      const slabs = this.slabs[i];
      if (slabs) {
        let nearest = maxDist;
        let slot = -1;
        for (const slab of slabs) {
          if (!slab.brush.blocksSight && !(targetDoors && this.switches.has(slab.slot))) continue;
          const t = slab.hitDistance(x0, y0, z0, dx, dy, slope);
          if (t < nearest && t <= tEnd && t >= t0 - 1e-8) {
            const z = z0 + slope * t;
            if (z < this.floorZ[i] || z > this.ceilZ[i]) continue;
            nearest = t;
            slot = slab.slot;
          }
        }
        if (slot !== -1) {
          hit.kind = 'edge';
          hit.edge = slot;
          return nearest;
        }
      }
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
      let slot: number;
      if (sdx < sdy) {
        t = sdx;
        sdx += ddx;
        slot = my * EW + (sx > 0 ? mx + 1 : mx);
        e = this.edgeW[slot];
        slot += this.edgeN.length;
        mx += sx;
      } else {
        t = sdy;
        sdy += ddy;
        slot = (sy > 0 ? my + 1 : my) * EW + mx;
        e = this.edgeN[slot];
        my += sy;
      }
      const z = z0 + slope * t;
      hit.cx = mx;
      hit.cy = my;
      if (e >= 0) {
        const eb = this.edgeBrushes[e];
        const d = eb.door;
        const covered = !d || (d.open < 1 && this.panelOffset(d, x0 + dx * t, y0 + dy * t) >= 0);
        if (z >= eb.z0 && z <= eb.z1 && ((targetDoors && d) || (eb.blocksSight && covered))) {
          hit.kind = 'edge';
          hit.edge = slot;
          return t;
        }
      }
      if (!this.inBounds(mx, my)) {
        hit.kind = 'wall';
        return t;
      }
      const ni = my * W + mx;
      const d = this.doorAt[ni];
      if (d >= 0 && (targetDoors || this.doors[d].open < 0.5)) {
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

  /** Keep an edge doorway clear until the last body has left the threshold. */
  occupiesDoor(d: Door, x: number, y: number, r: number, z: number, height: number) {
    if (d.edgeSlot === undefined) return false;
    const edge = this.edgeBrushes[this.edgeAtSlot(d.edgeSlot)];
    if (z >= edge.z1 || z + height <= edge.z0) return false;
    const along = d.planeY ? x - d.cx : y - d.cy;
    const across = d.planeY ? y - d.cy : x - d.cx;
    return across ** 2 + Math.max(0, -along, along - 1) ** 2 < r * r;
  }

  updateDoors(dt: number, occupied?: (d: Door) => boolean) {
    for (const d of this.doors) {
      if (d.edgeSlot !== undefined && d.dir <= 0 && d.open > 0 && occupied?.(d)) {
        if (d.open < 1) d.dir = 1;
        else {
          d.dir = 0;
          d.hold = Math.max(d.hold, 0.5);
        }
        continue;
      }
      if (d.dir !== 0) {
        d.open = Math.min(1, Math.max(0, d.open + d.dir * dt * 1.6));
        if (d.open >= 1 && d.dir > 0) {
          d.dir = 0;
          d.hold = 4;
        } else if (d.open <= 0 && d.dir < 0) d.dir = 0;
      } else if (d.open >= 1 && !d.switched) {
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
