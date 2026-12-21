import { Tracers } from '../render/tracers';
import type { Rng } from '../core/rng';
import { buildAtlas, pick, ramp, type SpriteSpec } from '../content/props';
import type { LoadedAtlas, WorldSprite } from '../render/sprites';
import type { GameMap } from '../world/map';
import type { EffectsApi } from './types';

/**
 * Particles and floor decals rendered as WorldSprites (blood, gibs, dust, sparks, brass).
 * All art is procedural (see createParticleAtlas). Particles live in 3D (x, y, z up), are capped
 * (oldest recycled) and never pass through solid map cells. Blood that lands becomes a persistent
 * splat decal (flat sprite just above the floor, capped).
 */

type C = readonly [number, number, number];

const MAX_PARTICLES = 600;
const MAX_DECALS = 150;
const ATLAS_REF = 8; // atlas.refHeight: sprite.height = worldPerPixel * ATLAS_REF

// ---------------------------------------------------------------------------------------------
// Atlas
// ---------------------------------------------------------------------------------------------

const BLOOD = ramp([170, 18, 26]);
const GORE = ramp([176, 56, 62]);
const BONE: C = [214, 208, 188];

function dot(w: number, h: number): SpriteSpec['draw'] {
  return (s, _f, rng) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (w > 2 && (x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue; // round the corners
        s.px(x, y, pick(BLOOD, 0.55 - (x + y) * 0.12 + (rng.next() - 0.5) * 0.1));
      }
    if (w >= 3) s.px(0, 0, [236, 90, 90]);
  };
}

/** Dithered disc (survives the sprite alpha threshold): used for mist and dust. */
function puff(w: number, a: C, b: C): SpriteSpec['draw'] {
  return (s, _f, rng) => {
    const r = w / 2;
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r + (rng.next() - 0.5) * 0.35;
        if (d > 1) continue;
        if (d > 0.62 && (x + y) % 2 === 0) continue; // checker-thin rim
        s.px(x, y, d < 0.5 ? a : b);
      }
  };
}

function gib(w: number, h: number): SpriteSpec['draw'] {
  return (s, _f, rng) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2)) + (rng.next() - 0.5) * 0.4;
        if (d > 1) continue;
        s.px(x, y, pick(GORE, 0.5 - (y / h) * 0.45 + (rng.next() - 0.5) * 0.15));
      }
    s.px(1, 1, [240, 150, 140]);
    if (w >= 6) s.px(w - 2, 1, BONE);
    s.px(w >> 1, h - 1, [96, 14, 22]);
  };
}

function shellFrame(kind: 0 | 1 | 2): SpriteSpec['draw'] {
  return (s) => {
    const BR = ramp([214, 170, 70]);
    if (kind === 0) {
      s.hline(0, 0, 5, pick(BR, 0.95));
      s.hline(0, 1, 5, pick(BR, 0.4));
      s.px(4, 0, [190, 40, 36]);
      s.px(4, 1, [120, 20, 24]);
    } else if (kind === 1) {
      s.px(0, 2, pick(BR, 0.4));
      s.px(1, 1, pick(BR, 0.9));
      s.px(2, 1, pick(BR, 0.6));
      s.px(2, 0, [190, 40, 36]);
      s.px(3, 0, [150, 24, 28]);
      s.px(1, 2, pick(BR, 0.3));
    } else {
      s.vline(0, 0, 5, pick(BR, 0.9));
      s.vline(1, 0, 5, pick(BR, 0.4));
      s.px(0, 0, [190, 40, 36]);
      s.px(1, 0, [120, 20, 24]);
    }
  };
}

/** Flat floor splat: irregular blob, darker core, lighter wet rim, satellite droplets. */
function pool(w: number, h: number, seedPhase: number): SpriteSpec['draw'] {
  return (s, _f, rng) => {
    const a1 = rng.range(2, 4);
    const a2 = rng.range(3, 6);
    const a3 = rng.range(4, 8);
    const p1 = rng.range(0, 6.28) + seedPhase;
    const p2 = rng.range(0, 6.28);
    const p3 = rng.range(0, 6.28);
    const cx = w / 2;
    const cy = h / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / (w / 2);
        const dy = (y + 0.5 - cy) / (h / 2);
        const ang = Math.atan2(dy, dx);
        const wob = 0.72 + 0.1 * Math.sin(ang * a1 + p1) + 0.08 * Math.sin(ang * a2 + p2) + 0.07 * Math.sin(ang * a3 + p3);
        const d = Math.hypot(dx, dy) / wob;
        if (d > 1) continue;
        let t = 0.3 + d * 0.5 + (rng.next() - 0.5) * 0.12;
        if (d > 0.85) t += 0.15;
        s.px(x, y, pick(BLOOD, t * 0.8));
      }
    // wet highlights
    for (let i = 0; i < 4; i++) {
      const x = Math.round(cx + rng.range(-w * 0.25, w * 0.25));
      const y = Math.round(cy + rng.range(-h * 0.2, h * 0.2));
      if (s.get(x, y)) s.px(x, y, [214, 70, 70]);
    }
    // satellite drops
    for (let i = 0; i < 6; i++) {
      const ang = rng.range(0, 6.28);
      const r = rng.range(0.8, 1.0);
      const x = Math.round(cx + Math.cos(ang) * r * (w / 2 - 1));
      const y = Math.round(cy + Math.sin(ang) * r * (h / 2 - 1));
      if (!s.get(x, y)) s.px(x, y, pick(BLOOD, 0.35));
    }
  };
}

const PARTICLE_SPECS: SpriteSpec[] = [
  { name: 'blood_s', w: 2, h: 2, ay: 1, draw: dot(2, 2) },
  { name: 'blood_m', w: 3, h: 3, ay: 1.5, draw: dot(3, 3) },
  { name: 'blood_l', w: 4, h: 4, ay: 2, draw: dot(4, 4) },
  { name: 'mist', w: 12, h: 12, ay: 6, draw: puff(12, [150, 16, 26], [104, 10, 20]) },
  { name: 'gib_a', w: 6, h: 5, ay: 2.5, draw: gib(6, 5) },
  { name: 'gib_b', w: 5, h: 4, ay: 2, draw: gib(5, 4) },
  { name: 'dust', w: 9, h: 9, ay: 4.5, draw: puff(9, [150, 150, 160], [104, 104, 116]) },
  {
    name: 'chip',
    w: 2,
    h: 2,
    ay: 1,
    draw: (s) => {
      s.px(0, 0, [140, 142, 152]);
      s.px(1, 0, [100, 102, 112]);
      s.px(0, 1, [100, 102, 112]);
      s.px(1, 1, [64, 66, 76]);
    },
  },
  {
    name: 'glass',
    w: 2,
    h: 2,
    ay: 1,
    draw: (s) => {
      s.px(0, 0, [220, 236, 244]);
      s.px(1, 0, [150, 180, 196]);
      s.px(0, 1, [120, 150, 168]);
    },
  },
  {
    name: 'spark',
    w: 3,
    h: 3,
    ay: 1.5,
    draw: (s) => {
      s.px(1, 1, [255, 252, 220]);
      s.px(0, 1, [255, 190, 70]);
      s.px(2, 1, [255, 190, 70]);
      s.px(1, 0, [255, 190, 70]);
      s.px(1, 2, [255, 190, 70]);
    },
  },
  { name: 'shell_a', w: 5, h: 2, ay: 1, draw: shellFrame(0) },
  { name: 'shell_b', w: 4, h: 3, ay: 1.5, draw: shellFrame(1) },
  { name: 'shell_c', w: 2, h: 5, ay: 2.5, draw: shellFrame(2) },
  { name: 'pool_a', w: 32, h: 10, ay: 5, draw: pool(32, 10, 0) },
  { name: 'pool_b', w: 28, h: 9, ay: 4.5, draw: pool(28, 9, 2) },
  { name: 'pool_c', w: 24, h: 8, ay: 4, draw: pool(24, 8, 4) },
  { name: 'splat_a', w: 8, h: 4, ay: 2, draw: pool(8, 4, 1) },
  { name: 'splat_b', w: 6, h: 3, ay: 1.5, draw: pool(6, 3, 3) },
];

/** Small procedural atlas of every particle and decal frame (one anim per frame, named as above). */
export function createParticleAtlas(): LoadedAtlas {
  return buildAtlas('particles', PARTICLE_SPECS, ATLAS_REF, 5000);
}

// ---------------------------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------------------------

const enum Kind {
  Blood,
  Mist,
  Gib,
  Dust,
  Spark,
  Shell,
  Chip,
}

interface Particle {
  alive: boolean;
  kind: Kind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  /** World units per source pixel (sprite size). */
  wpp: number;
  /** Per-second multiplier of wpp (mist expands). */
  grow: number;
  gravity: number;
  drag: number;
  bounce: number;
  bounces: number;
  resting: boolean;
  frame: number;
  spr: WorldSprite;
}

interface Decal {
  x: number;
  y: number;
  /** World units per source pixel when fully grown. */
  wpp: number;
  age: number;
  grow: number;
  spr: WorldSprite;
}

export class Effects implements EffectsApi {
  readonly tracers = new Tracers();
  readonly atlas: LoadedAtlas;
  private pool: Particle[] = [];
  private cursor = 0;
  private decals: Decal[] = [];
  private decalCursor = 0;
  private F: Record<string, number> = {};

  constructor(
    private map: GameMap,
    private rng: Rng,
  ) {
    this.atlas = createParticleAtlas();
    for (const [name, a] of Object.entries(this.atlas.anims)) this.F[name] = a.frames[0][0];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        alive: false,
        kind: Kind.Blood,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        wpp: 0.015,
        grow: 1,
        gravity: 8,
        drag: 0,
        bounce: 0,
        bounces: 0,
        resting: false,
        frame: 0,
        spr: { x: 0, y: 0, z: 0, height: 0.1, atlas: this.atlas, frame: 0 },
      });
    }
  }

  get particleCount() {
    let n = 0;
    for (const p of this.pool) if (p.alive) n++;
    return n;
  }
  get decalCount() {
    return this.decals.length;
  }

  clear() {
    for (const p of this.pool) p.alive = false;
    this.decals.length = 0;
    this.decalCursor = 0;
  }

  // ---- public API ---------------------------------------------------------------------------

  /** `amount` ~ number of droplets (2..40); also spawns a little mist and, for big hits, gibs. */
  blood(x: number, y: number, z: number, dirX: number, dirY: number, amount: number) {
    const r = this.rng;
    const n = Math.max(2, Math.min(40, Math.round(amount)));
    let len = Math.hypot(dirX, dirY);
    let dx = dirX;
    let dy = dirY;
    if (len < 1e-4) {
      const a = r.range(0, Math.PI * 2);
      dx = Math.cos(a);
      dy = Math.sin(a);
      len = 1;
    }
    dx /= len;
    dy /= len;
    const base = Math.atan2(dy, dx);
    for (let i = 0; i < n; i++) {
      const p = this.spawn(Kind.Blood, x, y, z);
      const back = r.next() < 0.2;
      const ang = base + (back ? Math.PI : 0) + (r.next() + r.next() - 1) * 0.9;
      const sp = (back ? 0.5 : 1) * r.range(0.8, 3.4);
      p.vx = Math.cos(ang) * sp;
      p.vy = Math.sin(ang) * sp;
      p.vz = r.range(-0.2, 2.3);
      p.life = p.maxLife = r.range(1.2, 2.0);
      p.gravity = 8;
      p.drag = 0.25;
      const k = r.next();
      p.frame = k < 0.5 ? this.F.blood_s : k < 0.85 ? this.F.blood_m : this.F.blood_l;
      p.wpp = 0.014 + r.next() * 0.004;
    }
    const mist = Math.min(6, 1 + (n >> 2));
    for (let i = 0; i < mist; i++) {
      const p = this.spawn(Kind.Mist, x + r.range(-0.04, 0.04), y + r.range(-0.04, 0.04), z + r.range(-0.05, 0.08));
      const sp = r.range(0.2, 1.1);
      const ang = base + r.range(-0.7, 0.7);
      p.vx = Math.cos(ang) * sp;
      p.vy = Math.sin(ang) * sp;
      p.vz = r.range(0.1, 0.5);
      p.gravity = -0.2;
      p.drag = 2.6;
      p.life = p.maxLife = r.range(0.3, 0.55);
      p.frame = this.F.mist;
      p.wpp = r.range(0.011, 0.018);
      p.grow = 1.9;
    }
    if (n >= 14) this.gibs(x, y, z, Math.min(6, n >> 2), dx, dy);
  }

  /** Dust puff + sparks + chips where a bullet strikes a wall. Direction is inferred from nearby walls. */
  impact(x: number, y: number, z: number) {
    const r = this.rng;
    const [px, py, nx, ny] = this.freeSpot(x, y);
    for (let i = 0; i < 3; i++) {
      const p = this.spawn(Kind.Dust, px + r.range(-0.03, 0.03), py + r.range(-0.03, 0.03), z + r.range(-0.04, 0.04));
      const sp = r.range(0.15, 0.7);
      p.vx = nx * sp + r.range(-0.25, 0.25);
      p.vy = ny * sp + r.range(-0.25, 0.25);
      p.vz = r.range(0.0, 0.4);
      p.gravity = -0.1;
      p.drag = 2.4;
      p.life = p.maxLife = r.range(0.35, 0.65);
      p.frame = this.F.dust;
      p.wpp = r.range(0.016, 0.026);
      p.grow = 1.6;
    }
    this.sparks(px, py, z, 4 + r.int(0, 3), nx, ny);
    for (let i = 0; i < 3; i++) {
      const p = this.spawn(Kind.Chip, px, py, z);
      const sp = r.range(0.6, 2.0);
      p.vx = nx * sp + r.range(-0.8, 0.8);
      p.vy = ny * sp + r.range(-0.8, 0.8);
      p.vz = r.range(0.2, 1.6);
      p.life = p.maxLife = r.range(0.6, 1.1);
      p.gravity = 8;
      p.bounce = 0.3;
      p.frame = this.F.chip;
      p.wpp = 0.014;
    }
  }

  shatter(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, dirX: number, dirY: number) {
    const r = this.rng;
    for (let i = 0; i < 28; i++) {
      const k = r.next();
      const p = this.spawn(Kind.Chip, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, r.range(z0, z1));
      const sp = r.range(0.3, 2.2);
      p.vx = dirX * sp + r.range(-0.6, 0.6);
      p.vy = dirY * sp + r.range(-0.6, 0.6);
      p.vz = r.range(-0.3, 1.0);
      p.life = p.maxLife = r.range(1.5, 3);
      p.gravity = 8;
      p.bounce = 0.25;
      p.frame = this.F.glass;
      p.wpp = r.range(0.01, 0.02);
    }
  }

  bloodPool(x: number, y: number, size: number) {
    const r = this.rng;
    const frame = this.F[r.pick(['pool_a', 'pool_b', 'pool_c'])];
    this.addDecal(x, y, frame, Math.max(0.2, Math.min(2.5, size || 0.8)), r.next() < 0.5, 1.4);
  }

  shell(x: number, y: number, angle: number) {
    const r = this.rng;
    const rx = Math.cos(angle + Math.PI / 2);
    const ry = Math.sin(angle + Math.PI / 2);
    const fx = Math.cos(angle);
    const fy = Math.sin(angle);
    const p = this.spawn(Kind.Shell, x + fx * 0.3 + rx * 0.14, y + fy * 0.3 + ry * 0.14, 0.4);
    const side = r.range(1.3, 2.3);
    p.vx = rx * side + fx * r.range(0.1, 0.6);
    p.vy = ry * side + fy * r.range(0.1, 0.6);
    p.vz = r.range(1.4, 2.4);
    p.gravity = 9;
    p.bounce = 0.42;
    p.life = p.maxLife = 7;
    p.frame = this.F.shell_a;
    p.wpp = 0.016;
  }

  /** Extra: bloody chunks (headshots, explosions). Optional direction bias. */
  gibs(x: number, y: number, z: number, count: number, dirX = 0, dirY = 0) {
    const r = this.rng;
    for (let i = 0; i < count; i++) {
      const p = this.spawn(Kind.Gib, x, y, z);
      const a = r.range(0, Math.PI * 2);
      const sp = r.range(0.6, 2.4);
      p.vx = Math.cos(a) * sp + dirX * 1.0;
      p.vy = Math.sin(a) * sp + dirY * 1.0;
      p.vz = r.range(0.8, 2.6);
      p.gravity = 8;
      p.bounce = 0.35;
      p.life = p.maxLife = r.range(5, 8);
      p.frame = r.next() < 0.5 ? this.F.gib_a : this.F.gib_b;
      p.wpp = r.range(0.016, 0.024);
    }
  }

  /** Extra: bright additive-looking sparks (fullbright). Optional direction bias (nx, ny). */
  sparks(x: number, y: number, z: number, count: number, nx = 0, ny = 0) {
    const r = this.rng;
    for (let i = 0; i < count; i++) {
      const p = this.spawn(Kind.Spark, x, y, z);
      const sp = r.range(0.8, 3.2);
      const a = r.range(0, Math.PI * 2);
      p.vx = nx * sp + Math.cos(a) * sp * 0.6;
      p.vy = ny * sp + Math.sin(a) * sp * 0.6;
      p.vz = r.range(-0.2, 1.6);
      p.gravity = 7;
      p.life = p.maxLife = r.range(0.15, 0.4);
      p.frame = this.F.spark;
      p.wpp = r.range(0.012, 0.02);
      p.spr.fullbright = true;
    }
  }

  update(dt: number) {
    this.tracers.update(dt);
    const map = this.map;
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      if (p.kind === Kind.Mist || p.kind === Kind.Dust) p.wpp *= Math.pow(p.grow, dt);

      if (!p.resting) {
        p.vz -= p.gravity * dt;
        if (p.drag > 0) {
          const k = Math.exp(-p.drag * dt);
          p.vx *= k;
          p.vy *= k;
          if (p.kind === Kind.Mist || p.kind === Kind.Dust) p.vz *= k;
        }
        // walls: per-axis so particles slide/bounce instead of tunnelling
        const nx = p.x + p.vx * dt;
        if (map.blocksPoint(nx, p.y, p.z)) {
          if (this.wallHit(p)) continue;
          p.vx *= -0.4;
        } else p.x = nx;
        const ny = p.y + p.vy * dt;
        if (map.blocksPoint(p.x, ny, p.z)) {
          if (this.wallHit(p)) continue;
          p.vy *= -0.4;
        } else p.y = ny;

        p.z += p.vz * dt;
        const ceil = Math.min(map.ceilAt(p.x, p.y) - 0.02, map.floorAt(p.x, p.y) + 8);
        if (p.z > ceil) {
          p.z = ceil;
          p.vz = -Math.abs(p.vz) * 0.3;
        }
        const floor = map.floorAt(p.x, p.y);
        if (p.z <= floor) {
          p.z = floor;
          if (this.floorHit(p)) continue;
        }
        if (p.kind === Kind.Shell && !p.resting) {
          const spin = Math.floor((p.maxLife - p.life) * 22) % 3;
          p.frame = spin === 0 ? this.F.shell_a : spin === 1 ? this.F.shell_b : this.F.shell_c;
        }
      }

      // sprite sync (shrink away over the last stretch of life)
      let fade = 1;
      const tail = p.kind === Kind.Gib || p.kind === Kind.Shell ? 0.8 : p.maxLife * 0.3;
      if (p.life < tail) fade = Math.max(0.05, p.life / tail);
      const s = p.spr;
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.frame = p.frame;
      s.height = p.wpp * ATLAS_REF * (p.kind === Kind.Mist || p.kind === Kind.Dust || p.kind === Kind.Spark ? fade : 1);
      if (p.kind === Kind.Gib || p.kind === Kind.Shell || p.kind === Kind.Chip) s.height = p.wpp * ATLAS_REF * (p.life < tail ? fade : 1);
    }

    for (const d of this.decals) {
      d.age += dt;
      const t = Math.min(1, d.age / d.grow);
      const k = 1 - (1 - t) * (1 - t); // ease-out
      d.spr.height = d.wpp * ATLAS_REF * (0.35 + 0.65 * k);
    }
  }

  collectSprites(out: WorldSprite[]) {
    for (const d of this.decals) out.push(d.spr);
    for (const p of this.pool) if (p.alive) out.push(p.spr);
  }

  // ---- internals ----------------------------------------------------------------------------

  private spawn(kind: Kind, x: number, y: number, z: number): Particle {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES; // ring: recycles the oldest slot
    p.alive = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.z = Math.max(0, z);
    p.vx = p.vy = p.vz = 0;
    p.grow = 1;
    p.drag = 0;
    p.bounce = 0;
    p.bounces = 0;
    p.resting = false;
    p.gravity = 8;
    p.spr.flipX = false;
    p.spr.flash = 0;
    p.spr.fullbright = false;
    return p;
  }

  /** Returns true if the particle died. */
  private wallHit(p: Particle): boolean {
    switch (p.kind) {
      case Kind.Blood:
        p.alive = false; // sticks to the wall (no wall decals in a billboard engine)
        return true;
      case Kind.Spark:
        p.alive = false;
        return true;
      default:
        return false;
    }
  }

  /** Returns true if the particle died. */
  private floorHit(p: Particle): boolean {
    switch (p.kind) {
      case Kind.Blood: {
        p.alive = false;
        if (this.rng.next() < 0.55) {
          const big = p.frame === this.F.blood_l;
          this.addDecal(p.x, p.y, this.rng.next() < 0.5 ? this.F.splat_a : this.F.splat_b, big ? 0.2 : 0.12 + this.rng.next() * 0.06, this.rng.next() < 0.5, 0.12);
        }
        return true;
      }
      case Kind.Spark:
        p.alive = false;
        return true;
      case Kind.Gib:
      case Kind.Shell:
      case Kind.Chip:
        p.bounces++;
        if (Math.abs(p.vz) > 0.7 && p.bounces < 5) {
          p.vz = -p.vz * p.bounce;
          p.vx *= 0.65;
          p.vy *= 0.65;
        } else {
          p.vz = 0;
          p.vx = p.vy = 0;
          p.resting = true;
          p.gravity = 0;
          if (p.kind === Kind.Shell) p.frame = this.F.shell_a;
          if (p.kind === Kind.Gib && this.rng.next() < 0.6) this.addDecal(p.x, p.y, this.F.splat_a, 0.14, this.rng.next() < 0.5, 0.1);
        }
        return false;
      default: // mist / dust: just settle
        p.vz = 0;
        return false;
    }
  }

  private addDecal(x: number, y: number, frame: number, size: number, flip: boolean, grow: number) {
    const fr = this.atlas.frames[frame];
    const wpp = size / fr.w;
    const spr: WorldSprite = { x, y, z: 0.001, height: wpp * ATLAS_REF * 0.35, atlas: this.atlas, frame, flipX: flip };
    const d: Decal = { x, y, wpp, age: 0, grow, spr };
    if (this.decals.length < MAX_DECALS) this.decals.push(d);
    else {
      this.decals[this.decalCursor] = d; // recycle oldest
      this.decalCursor = (this.decalCursor + 1) % MAX_DECALS;
    }
  }

  /** Nearest open position to (x,y) and the outward wall normal there. */
  private freeSpot(x: number, y: number): [number, number, number, number] {
    const m = this.map;
    const solid = (a: number, b: number) => m.isSolid(Math.floor(a), Math.floor(b));
    const e = 0.2;
    let nx = (solid(x - e, y) ? 1 : 0) - (solid(x + e, y) ? 1 : 0);
    let ny = (solid(x, y - e) ? 1 : 0) - (solid(x, y + e) ? 1 : 0);
    let px = x;
    let py = y;
    if (solid(x, y)) {
      // inside the wall cell: step out along whichever neighbour is open
      for (const [ox, oy] of [[0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) {
        if (!solid(x + ox, y + oy)) {
          px = x + ox;
          py = y + oy;
          nx = Math.sign(ox);
          ny = Math.sign(oy);
          break;
        }
      }
    }
    const l = Math.hypot(nx, ny);
    if (l > 0) {
      nx /= l;
      ny /= l;
    } else {
      const a = this.rng.range(0, Math.PI * 2);
      nx = Math.cos(a);
      ny = Math.sin(a);
    }
    return [px, py, nx, ny];
  }
}
