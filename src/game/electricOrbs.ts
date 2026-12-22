import { electricAtlas } from '../content/electric';
import type { LoadedAtlas, WorldSprite } from '../render/sprites';
import type { DynamicLight } from '../world/map';
import { fireEnemyShot } from './enemyShot';
import { NOISE } from './noise';
import type { GameContext } from './types';
import type { Zombie } from './zombie';

const SPEED = 7.03125;
const RADIUS = 0.085;
const BURST = 0.16;

interface Orb {
  x: number;
  y: number;
  z: number;
  angle: number;
  dx: number;
  dy: number;
  slope: number;
  damage: number;
  distance: number;
  burst: number;
  shooter?: Zombie;
}

/** Released shots keep moving even if their caster dies. */
export class ElectricOrbs {
  private readonly shots: Orb[] = [];
  private atlas?: LoadedAtlas;

  constructor(private readonly ctx: GameContext) {}

  clear() {
    this.shots.length = 0;
  }

  launch(x: number, y: number, z: number, angle: number, slope: number, damage: number, shooter?: Zombie) {
    this.shots.push({ x, y, z, angle, dx: Math.cos(angle), dy: Math.sin(angle), slope, damage, distance: 0, burst: 0, shooter });
    this.ctx.sfx.play('electric_release', { x, y });
  }

  update(dt: number, enemies: readonly Zombie[] = []) {
    const range = this.ctx.map.w + this.ctx.map.h;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const o = this.shots[i];
      if (o.burst > 0) {
        o.burst -= dt;
        if (o.burst <= 0) this.shots.splice(i, 1);
        continue;
      }
      // Sweep the entire step, checking cover again as doors open and close.
      const step = Math.min(SPEED * dt, range - o.distance);
      const { distance: travel, hit } = fireEnemyShot(this.ctx, o.shooter, enemies,
        o.x, o.y, o.z, o.angle, o.slope, step, o.damage, 1.4, RADIUS);
      o.x += travel * o.dx;
      o.y += travel * o.dy;
      o.z += travel * o.slope;
      o.distance += travel;
      if (!hit && travel >= step && o.distance < range) continue;
      o.burst = BURST;
      // Pull the flash just off the surface so it stays visible.
      o.x -= o.dx * 0.04;
      o.y -= o.dy * 0.04;
      this.ctx.sfx.play('electric_impact', { x: o.x, y: o.y });
      this.ctx.noise?.({ x: o.x, y: o.y, radius: NOISE.orbImpact });
    }
  }

  collectLights(out: DynamicLight[]) {
    for (const o of this.shots) {
      const k = o.burst ? 2 * o.burst / BURST : 0.85 + 0.15 * Math.sin(o.distance * 15);
      out.push({ x: o.x, y: o.y, radius: o.burst ? 2.1 : 1.25, r: k * 0.2, g: k * 0.66, b: k });
    }
  }

  collectSprites(out: WorldSprite[]) {
    for (const o of this.shots) {
      const atlas = this.atlas ??= electricAtlas();
      const frame = Math.floor(this.ctx.time * 24) % 8;
      const fade = o.burst / BURST;
      out.push({
        x: o.x, y: o.y, z: o.z, atlas, frame, fullbright: true,
        height: o.burst ? 0.86 - fade * 0.42 : 0.44,
        tint: o.burst ? [fade, fade, fade] : undefined,
      });
      // Diminishing blue afterimages reveal the trajectory on a near miss.
      for (let j = 1; j <= 4 && j * 0.12 < o.distance && !o.burst; j++) {
        const d = j * 0.12;
        const k = 1 - j / 5;
        out.push({
          x: o.x - d * o.dx, y: o.y - d * o.dy, z: o.z - d * o.slope,
          atlas, frame: (frame + j) % 8, fullbright: true, height: 0.28 * k, tint: [0.2 * k, 0.85 * k, k],
        });
      }
    }
  }
}
