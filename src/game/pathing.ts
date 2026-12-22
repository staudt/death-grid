/**
 * Flow-field pathing: a distance field from a target cell, plus a precomputed per-cell steering vector
 * that is bilinearly interpolated so agents glide instead of snapping to 8 directions.
 */

/** The slice of GameMap the flow field needs (a plain object works in tests). */
export interface PathMap {
  w: number;
  h: number;
  /** Static wall (doors are NOT walls). Out of bounds counts as wall. */
  isWall(x: number, y: number): boolean;
  /** Door index per cell or -1 (optional: maps without doors can omit it). */
  doorAt?: ArrayLike<number>;
  doors?: ArrayLike<{ locked: boolean }>;
  /**
   * Optional: can a walker move from cell (ax, ay) to the orthogonally adjacent (bx, by)? Lets heights
   * and edge walls shape the field (rises over a step, railings, fences; drops stay allowed).
   */
  canStep?(ax: number, ay: number, bx: number, by: number): boolean;
  /** Optional, used with canStep: can a walker stand in the cell at all (at any height)? Replaces isWall. */
  isOpen?(x: number, y: number): boolean;
}

const UNREACHED = 1e9;
const DIAG = Math.SQRT2;
const REBUILD_INTERVAL = 0.3;

/** Neighbour offsets: first four orthogonal, then four diagonal. */
const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];
const NC = [1, 1, 1, 1, DIAG, DIAG, DIAG, DIAG];
const NLEN = [1, 1, 1, 1, 1 / DIAG, 1 / DIAG, 1 / DIAG, 1 / DIAG];

export class FlowField {
  w = 0;
  h = 0;
  /** Path distance (in cells) from each cell to the target; >= UNREACHED when unreachable. */
  dist = new Float32Array(0);
  private sx = new Float32Array(0);
  private sy = new Float32Array(0);
  private pass = new Uint8Array(0);
  private queue = new Int32Array(0);
  private inQ = new Uint8Array(0);
  private tcx = -1;
  private tcy = -1;
  private timer = 0;
  private built = false;
  /** Increments each rebuild (useful for caches / tests). */
  version = 0;

  /** Is a cell walkable for the purpose of pathing (unlocked doors count, they get opened)? */
  static passable(map: PathMap, x: number, y: number) {
    if (map.canStep && map.isOpen ? !map.isOpen(x, y) : map.isWall(x, y)) return false;
    if (map.doorAt && map.doors) {
      const d = map.doorAt[y * map.w + x];
      if (d >= 0 && map.doors[d].locked) return false;
    }
    return true;
  }

  /** Force a rebuild on the next update (e.g. after a door got locked/unlocked). */
  invalidate() {
    this.timer = Infinity;
  }

  /**
   * Recompute when the target cell changed or REBUILD_INTERVAL seconds have passed.
   * Returns true when it rebuilt.
   */
  update(map: PathMap, targetX: number, targetY: number, dt = 1 / 60) {
    this.timer += dt;
    const cx = Math.floor(targetX);
    const cy = Math.floor(targetY);
    if (this.built && cx === this.tcx && cy === this.tcy && this.timer < REBUILD_INTERVAL && map.w === this.w && map.h === this.h) {
      return false;
    }
    this.timer = 0;
    this.tcx = cx;
    this.tcy = cy;
    this.rebuild(map, cx, cy);
    return true;
  }

  private rebuild(map: PathMap, cx: number, cy: number) {
    const { w, h } = map;
    const n = w * h;
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      this.dist = new Float32Array(n);
      this.sx = new Float32Array(n);
      this.sy = new Float32Array(n);
      this.pass = new Uint8Array(n);
      this.queue = new Int32Array(n + 1);
      this.inQ = new Uint8Array(n);
    }
    const { dist, pass, queue, inQ, sx, sy } = this;
    const step = map.canStep ? map.canStep.bind(map) : null;
    dist.fill(UNREACHED);
    sx.fill(0);
    sy.fill(0);
    inQ.fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pass[y * w + x] = FlowField.passable(map, x, y) ? 1 : 0;
    this.version++;
    this.built = true;
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return;

    // Label-correcting BFS with a ring-buffer FIFO (each cell is queued at most once at a time).
    const cap = n + 1;
    let head = 0;
    let tail = 0;
    const start = cy * w + cx;
    dist[start] = 0;
    queue[tail++] = start;
    inQ[start] = 1;
    while (head !== tail) {
      const i = queue[head++];
      if (head === cap) head = 0;
      inQ[i] = 0;
      const x = i % w;
      const y = (i - x) / w;
      const d = dist[i];
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k];
        const ny = y + NY[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!pass[j]) continue;
        // No corner cutting: a diagonal step needs both orthogonal cells open.
        if (k >= 4 && (!pass[y * w + nx] || !pass[ny * w + x])) continue;
        // Agents walk from (nx, ny) toward (x, y): orthogonally, or through both corners on a diagonal.
        if (step) {
          if (k < 4) {
            if (!step(nx, ny, x, y)) continue;
          } else if (!step(nx, ny, x, ny) || !step(x, ny, x, y) || !step(nx, ny, nx, y) || !step(nx, y, x, y)) continue;
        }
        const nd = d + NC[k];
        if (nd < dist[j]) {
          dist[j] = nd;
          if (!inQ[j]) {
            inQ[j] = 1;
            queue[tail++] = j;
            if (tail === cap) tail = 0;
          }
        }
      }
    }

    // Per-cell steering vector: sum of unit directions to neighbours weighted by distance gain.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const d = dist[i];
        if (d >= UNREACHED || d === 0) continue;
        let vx = 0;
        let vy = 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + NX[k];
          const ny = y + NY[k];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!pass[j]) continue;
          if (k >= 4 && (!pass[y * w + nx] || !pass[ny * w + x])) continue;
          const gain = d - dist[j];
          if (gain <= 0) continue;
          // Weight by gain per unit length so orthogonal and diagonal steps compare fairly.
          const wgt = gain / NC[k];
          vx += NX[k] * NLEN[k] * wgt;
          vy += NY[k] * NLEN[k] * wgt;
        }
        const len = Math.hypot(vx, vy);
        if (len > 1e-6) {
          sx[i] = vx / len;
          sy[i] = vy / len;
        }
      }
    }
  }

  /** Path distance from the cell containing (x, y) to the target; Infinity if unreachable. */
  distAt(x: number, y: number) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (!this.built || cx < 0 || cy < 0 || cx >= this.w || cy >= this.h) return Infinity;
    const d = this.dist[cy * this.w + cx];
    return d >= UNREACHED ? Infinity : d;
  }

  /**
   * Smooth unit steering direction toward the target ([0,0] if unreachable / at the target cell).
   * Interpolates the cell vectors around (x, y) so the result varies continuously.
   */
  dirAt(x: number, y: number, out: [number, number] = [0, 0]): [number, number] {
    out[0] = 0;
    out[1] = 0;
    if (!this.built) return out;
    const { w, h, dist, sx, sy } = this;
    const fx = x - 0.5;
    const fy = y - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    let ax = 0;
    let ay = 0;
    let aw = 0;
    for (let k = 0; k < 4; k++) {
      const cx = ix + (k & 1);
      const cy = iy + (k >> 1);
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
      const i = cy * w + cx;
      if (dist[i] >= UNREACHED) continue;
      const wt = (k & 1 ? tx : 1 - tx) * (k >> 1 ? ty : 1 - ty);
      ax += sx[i] * wt;
      ay += sy[i] * wt;
      aw += wt;
    }
    if (aw <= 1e-6) {
      // Fall back to the containing cell's own vector.
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx >= 0 && cy >= 0 && cx < w && cy < h) {
        ax = sx[cy * w + cx];
        ay = sy[cy * w + cx];
      }
    }
    const len = Math.hypot(ax, ay);
    if (len > 1e-6) {
      out[0] = ax / len;
      out[1] = ay / len;
    }
    return out;
  }
}

const POINT_FIELDS = 4;
const POINT_REFRESH = 1;

/**
 * A few shared flow fields toward places other than the player, such as a noise or the
 * player's last known position. Enemies searching the same spot share one field.
 */
export class PointFields {
  private readonly cells: number[] = [];
  private readonly fields: FlowField[] = [];
  private readonly used: number[] = [];
  private readonly built: number[] = [];

  /** Field toward the cell containing (x, y). Rebuilt at most once a second, for doors. */
  get(map: PathMap, x: number, y: number, time: number): FlowField {
    const cell = Math.floor(y) * map.w + Math.floor(x);
    let slot = this.cells.indexOf(cell);
    if (slot < 0) {
      if (this.fields.length < POINT_FIELDS) {
        slot = this.fields.length;
        this.fields.push(new FlowField());
        this.cells.push(cell);
        this.used.push(time);
        this.built.push(-Infinity);
      } else {
        slot = 0;
        for (let i = 1; i < this.used.length; i++) if (this.used[i] < this.used[slot]) slot = i;
        this.cells[slot] = cell;
        this.built[slot] = -Infinity;
      }
    }
    this.used[slot] = time;
    const field = this.fields[slot];
    if (time - this.built[slot] >= POINT_REFRESH) {
      field.invalidate();
      field.update(map, x, y, 0);
      this.built[slot] = time;
    }
    return field;
  }
}
