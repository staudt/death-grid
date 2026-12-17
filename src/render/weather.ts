import { makeRng } from '../core/rng';
import type { View } from './view';

interface Drop {
  x: number;
  y: number;
  z: number;
  v: number;
}

/** World-space rain: drops live around the camera, only drawn over open-sky cells and depth-tested. */
export class Rain {
  private drops: Drop[] = [];
  private rng = makeRng(99);
  constructor(
    private count = 500,
    private radius = 7,
  ) {}

  update(dt: number, cx: number, cy: number) {
    const r = this.rng;
    while (this.drops.length < this.count)
      this.drops.push({ x: cx + r.range(-this.radius, this.radius), y: cy + r.range(-this.radius, this.radius), z: r.range(0, 3), v: r.range(7, 10) });
    for (const d of this.drops) {
      d.z -= d.v * dt;
      if (d.z < 0 || Math.abs(d.x - cx) > this.radius || Math.abs(d.y - cy) > this.radius) {
        d.x = cx + r.range(-this.radius, this.radius);
        d.y = cy + r.range(-this.radius, this.radius);
        d.z = r.range(2, 3);
      }
    }
  }

  render(v: View) {
    const { W, H, buf, depth: zb, posX, posY, dirX, dirY, horizon, F, eyeZ, map, halfFovTan } = v;
    for (const d of this.drops) {
      const rx = d.x - posX;
      const ry = d.y - posY;
      const depth = rx * dirX + ry * dirY;
      if (depth < 0.3) continue;
      const lateral = -dirY * rx + dirX * ry;
      const sx = Math.round((W / 2) * (1 + lateral / (depth * halfFovTan)));
      if (sx < 0 || sx >= W) continue;
      const cx = Math.floor(d.x);
      const cy = Math.floor(d.y);
      if (!map.inBounds(cx, cy) || map.ceil[cy * map.w + cx] !== 0 || map.wall[cy * map.w + cx] !== 0) continue;
      const k = F / depth;
      const y0 = Math.max(0, Math.round(horizon + (eyeZ - d.z - 0.18) * k));
      const y1 = Math.min(H, Math.round(horizon + (eyeZ - d.z) * k));
      const a = Math.max(0.15, 0.55 - depth * 0.06);
      for (let y = y0; y < y1; y++) {
        const i = y * W + sx;
        if (depth >= zb[i]) continue;
        const c = buf[i];
        const r = (c & 255) * (1 - a) + 150 * a;
        const g = ((c >> 8) & 255) * (1 - a) + 165 * a;
        const b = ((c >> 16) & 255) * (1 - a) + 200 * a;
        buf[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
  }
}
