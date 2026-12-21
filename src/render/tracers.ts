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
      const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
      const fade = Math.min(1, (1 - progress) * 4);
      const green = s.style === 'incoming' ? 105 : 211;
      for (let i = 0; i <= steps; i++) {
        const t = steps ? i / steps : 1;
        const px = Math.round(x0 + dx * t);
        const py = Math.round(y0 + dy * t);
        if (px < 0 || py < 0 || px >= W || py >= H) continue;
        const idx = py * W + px;
        if ((iz0 + (iz1 - iz0) * t) * depth[idx] <= 1) continue;
        const alpha = fade * (0.12 + 0.88 * t);
        const c = buf[idx];
        const r = Math.min(255, (c & 255) + 255 * alpha);
        const g = Math.min(255, ((c >>> 8) & 255) + green * alpha);
        const blue = Math.min(255, ((c >>> 16) & 255) + 95 * alpha * t);
        buf[idx] = 0xff000000 | (blue << 16) | (g << 8) | r;
      }
    }
  }
}
