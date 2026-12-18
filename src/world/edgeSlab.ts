import type { EdgeBrush } from './map';

/** A solid edge centered on a shared grid line. Clip results are scratch space for one ray. */
export class EdgeSlab {
  readonly left: number;
  readonly right: number;
  readonly north: number;
  readonly south: number;
  enter = 0;
  exit = 0;
  hitX = false;

  constructor(readonly slot: number, readonly brush: EdgeBrush, x: number, y: number, readonly horizontal: boolean) {
    const r = brush.thickness / 2;
    this.left = horizontal ? x : x - r;
    this.right = horizontal ? x + 1 : x + r;
    this.north = horizontal ? y - r : y;
    this.south = horizontal ? y + r : y + 1;
  }

  clip(x: number, y: number, dx: number, dy: number) {
    if (!dx && (x < this.left || x > this.right)) return false;
    if (!dy && (y < this.north || y > this.south)) return false;
    const tx = dx ? ((dx > 0 ? this.left : this.right) - x) / dx : -Infinity;
    const ty = dy ? ((dy > 0 ? this.north : this.south) - y) / dy : -Infinity;
    this.enter = Math.max(tx, ty);
    this.hitX = tx > ty;
    this.exit = Math.min(
      dx ? ((dx > 0 ? this.right : this.left) - x) / dx : Infinity,
      dy ? ((dy > 0 ? this.south : this.north) - y) / dy : Infinity,
    );
    return this.exit >= Math.max(0, this.enter);
  }

  hitDistance(x: number, y: number, z: number, dx: number, dy: number, slope: number) {
    if (!this.clip(x, y, dx, dy)) return Infinity;
    const { z0, z1 } = this.brush;
    if (!slope) return z >= z0 && z <= z1 ? Math.max(0, this.enter) : Infinity;
    const entry = Math.max(0, this.enter, ((slope > 0 ? z0 : z1) - z) / slope);
    const exit = Math.min(this.exit, ((slope > 0 ? z1 : z0) - z) / slope);
    return entry <= exit ? entry : Infinity;
  }
}
