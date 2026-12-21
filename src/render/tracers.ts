import type { View } from './view';

type Style = 'round' | 'pellet' | 'incoming';

/** Short-lived world-space streaks. Each slot stores a starting point and displacement. */
export class Tracers {
  private next = 0;
  private readonly pool = Array.from({ length: 32 }, () => ({
    x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, age: 0, duration: 0, style: 'round' as Style,
  }));

  add(x: number, y: number, z: number, endX: number, endY: number, endZ: number, style: Style) {
    const s = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    s.x = x;
    s.y = y;
    s.z = z;
    s.dx = endX - x;
    s.dy = endY - y;
    s.dz = endZ - z;
    s.style = style;
    s.age = 0;
    s.duration = Math.min(0.1, Math.max(0.05, Math.hypot(s.dx, s.dy, s.dz) / 140));
  }

  update(dt: number) {
    for (const s of this.pool) {
      if (!s.duration) continue;
      s.age += dt;
      if (s.age >= s.duration) s.duration = 0;
    }
  }

  render(v: View) {
    const { W, H, F, dirX, dirY, buf, depth } = v;
    for (const s of this.pool) {
      if (!s.duration) continue;
      const progress = s.age / s.duration;
      const length = s.style === 'pellet' ? 0.24 : 0.45;
      const tip = progress * (1 + length);
      let a = Math.max(0, tip - length);
      let b = Math.min(1, tip);
      const x = s.x - v.posX;
      const y = s.y - v.posY;
      const d = x * dirX + y * dirY;
      const dd = s.dx * dirX + s.dy * dirY;
      // Clip before projection, including rounds flying toward or past the camera.
      const near = 0.1;
      if (d + a * dd < near) {
        if (d + b * dd < near) continue;
        a = (near - d) / dd;
      } else if (d + b * dd < near) {
        b = (near - d) / dd;
      }
      const lateral = y * dirX - x * dirY;
      const dl = s.dy * dirX - s.dx * dirY;
      const iz0 = 1 / (d + a * dd);
      const iz1 = 1 / (d + b * dd);
      const x0 = W / 2 + F * (lateral + a * dl) * iz0;
      const y0 = v.horizon + F * (v.eyeZ - s.z - a * s.dz) * iz0;
      const dx = W / 2 + F * (lateral + b * dl) * iz1 - x0;
      const dy = v.horizon + F * (v.eyeZ - s.z - b * s.dz) * iz1 - y0;
      // Draw one cross-section per column (or row for steep shots). This keeps
      // additive light from doubling up and compensates for diagonal slopes.
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const start = Math.round(horizontal ? x0 : y0);
      const end = Math.round(horizontal ? x0 + dx : y0 + dy);
      const steps = Math.abs(end - start);
      const sign = end < start ? -1 : 1;
      const major = horizontal ? W : H;
      const minor = horizontal ? H : W;
      const span = Math.max(Math.abs(dx), Math.abs(dy));
      const tilt = span ? Math.hypot(dx, dy) / span : 1;
      const radius = Math.max(2, H / 360 * (s.style === 'pellet' ? 3 : 4.5)) * tilt;
      const fade = Math.min(1, (1 - progress) * 4);
      const green = s.style === 'incoming' ? 105 : 211;
      const first = Math.max(0, sign > 0 ? -start : start - major + 1);
      const last = Math.min(steps, sign > 0 ? major - 1 - start : start);
      for (let i = first; i <= last; i++) {
        const t = steps ? i / steps : 1;
        const along = start + sign * i;
        const center = horizontal ? y0 + dy * t : x0 + dx * t;
        const width = radius * (0.55 + 0.45 * t);
        const iz = iz0 + (iz1 - iz0) * t;
        const light = fade * (0.12 + 0.88 * t);
        const limit = Math.min(minor - 1, Math.floor(center + width));
        for (let j = Math.max(0, Math.ceil(center - width)); j <= limit; j++) {
          const idx = horizontal ? j * W + along : along * W + j;
          if (iz * depth[idx] <= 1) continue;
          const edge = 1 - Math.abs(j - center) / width;
          const alpha = light * edge * edge * (3 - 2 * edge);
          const c = buf[idx];
          const r = Math.min(255, (c & 255) + 255 * alpha);
          const g = Math.min(255, ((c >>> 8) & 255) + green * alpha * edge);
          const blue = Math.min(255, ((c >>> 16) & 255) + 155 * alpha * edge * edge * t);
          buf[idx] = 0xff000000 | (blue << 16) | (g << 8) | r;
        }
      }
    }
  }
}
