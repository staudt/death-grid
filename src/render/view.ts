import type { DynamicLight, GameMap } from '../world/map';

export interface Camera {
  x: number;
  y: number;
  /** Yaw in radians; dir = (cos, sin), world y grows "down"/south. */
  angle: number;
  /** Vertical look as a fraction of screen height (y-shearing). + looks up. */
  pitch: number;
  /** Eye height in world units (walls are 1 tall, standing eye ≈ 0.5). */
  z: number;
  /** Horizontal FOV in radians. */
  fov: number;
}

/**
 * Per-frame view state shared by the world, sprite and viewmodel passes.
 * Holds the low-res framebuffer and the column depth buffer.
 */
export class View {
  W: number;
  H: number;
  buf: Uint32Array;
  /** Perpendicular depth per pixel (walls, floors, ceilings; 1e9 = sky). Sprites and rain test it. */
  depth: Float32Array;
  /** Top of all wall coverage per column (inclusive) and bottom of the nearest wall (exclusive). */
  coverTop: Int32Array;
  coverBot: Int32Array;

  // Camera-derived, recomputed by begin()
  posX = 0;
  posY = 0;
  dirX = 1;
  dirY = 0;
  planeX = 0;
  planeY = 1;
  /** Focal length in pixels. */
  F = 1;
  horizon = 0;
  eyeZ = 0.5;
  angle = 0;
  halfFovTan = 1;

  map!: GameMap;
  dyn: DynamicLight[] = [];
  /** Global multiplier on all lighting (e.g. lightning flash). */
  exposure = 1;

  constructor(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.buf = new Uint32Array(W * H);
    this.depth = new Float32Array(W * H);
    this.coverTop = new Int32Array(W);
    this.coverBot = new Int32Array(W);
  }

  resize(W: number, H: number) {
    if (W === this.W && H === this.H) return;
    this.W = W;
    this.H = H;
    this.buf = new Uint32Array(W * H);
    this.depth = new Float32Array(W * H);
    this.coverTop = new Int32Array(W);
    this.coverBot = new Int32Array(W);
  }

  begin(cam: Camera, map: GameMap, dyn: DynamicLight[]) {
    this.map = map;
    this.dyn = dyn;
    this.posX = cam.x;
    this.posY = cam.y;
    this.angle = cam.angle;
    this.dirX = Math.cos(cam.angle);
    this.dirY = Math.sin(cam.angle);
    this.halfFovTan = Math.tan(cam.fov / 2);
    this.planeX = -this.dirY * this.halfFovTan;
    this.planeY = this.dirX * this.halfFovTan;
    this.F = this.W / 2 / this.halfFovTan;
    this.horizon = Math.round(this.H / 2 + cam.pitch * this.H);
    this.eyeZ = cam.z;
  }

  /**
   * Light (static baked + dynamic) at a world position into out[0..2].
   */
  lightAt(x: number, y: number, out: Float32Array) {
    this.map.sampleLight(x, y, out);
    const dyn = this.dyn;
    for (let i = 0; i < dyn.length; i++) {
      const l = dyn[i];
      const dx = x - l.x;
      const dy = y - l.y;
      const d2 = dx * dx + dy * dy;
      const r2 = l.radius * l.radius;
      if (d2 < r2) {
        const k = 1 - d2 / r2;
        const kk = k * k;
        out[0] += l.r * kk;
        out[1] += l.g * kk;
        out[2] += l.b * kk;
      }
    }
    const e = this.exposure;
    out[0] *= e;
    out[1] *= e;
    out[2] *= e;
  }

  /** Fog blend factor for a depth. */
  fogAt(depth: number) {
    const f = depth / this.map.fogFar;
    return f >= 1 ? 1 : f * f * (3 - 2 * f) * 0.95 + f * 0.05;
  }
}

/** Shade a packed texel by light (per channel) and fog. Returns packed pixel. */
export function shade(c: number, lr: number, lg: number, lb: number, fog: number, fr: number, fgc: number, fb: number) {
  const inv = 1 - fog;
  let r = (c & 255) * lr * inv + fr * fog;
  let g = ((c >> 8) & 255) * lg * inv + fgc * fog;
  let b = ((c >> 16) & 255) * lb * inv + fb * fog;
  if (r > 255) r = 255;
  if (g > 255) g = 255;
  if (b > 255) b = 255;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}
