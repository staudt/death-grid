import { clamp } from '../core/math';
import { CROUCH_HEIGHT, STAND_HEIGHT } from '../world/map';
import { PLAYER_RADIUS } from './player';
import type { GameContext } from './types';
import type { Zombie } from './zombie';

/** First overlap between the shot and the target's vertical cylinder. */
function cylinderEntry(
  ox: number, oy: number, oz: number, dx: number, dy: number, slope: number,
  x: number, y: number, bottom: number, top: number, radius: number,
) {
  const fx = ox - x;
  const fy = oy - y;
  const projection = fx * dx + fy * dy;
  const discriminant = projection * projection - (fx * fx + fy * fy - radius * radius);
  if (discriminant < 0) return Infinity;
  const halfChord = Math.sqrt(discriminant);
  let entry = Math.max(0, -projection - halfChord);
  let exit = -projection + halfChord;
  if (slope === 0) {
    if (oz < bottom || oz > top) return Infinity;
  } else {
    const bottomTime = (bottom - oz) / slope;
    const topTime = (top - oz) / slope;
    entry = Math.max(entry, Math.min(bottomTime, topTime));
    exit = Math.min(exit, Math.max(bottomTime, topTime));
  }
  return entry <= exit ? entry : Infinity;
}

export function fireEnemyShot(
  ctx: GameContext, shooter: Zombie | undefined, enemies: readonly Zombie[],
  x: number, y: number, z: number, angle: number, slope: number, range: number,
  damage: number, force: number, radius = 0,
) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const wall = ctx.map.raycast3d(x, y, z, dx, dy, slope, range);
  let distance = wall;
  let target: Zombie | undefined;
  const player = ctx.player;
  const feet = player.z ?? 0;
  const playerEntry = player.health > 0
    ? cylinderEntry(x, y, z, dx, dy, slope, player.x, player.y, feet - radius,
      feet + (player.crouching ? CROUCH_HEIGHT : STAND_HEIGHT) + radius, PLAYER_RADIUS + radius)
    : Infinity;
  if (playerEntry < distance) distance = playerEntry;

  if (shooter) {
    for (const enemy of enemies) {
      if (enemy === shooter || !enemy.alive) continue;
      const base = enemy.z + enemy.lift;
      const entry = cylinderEntry(x, y, z, dx, dy, slope, enemy.x, enemy.y,
        base - radius, base + enemy.hitHeight + radius, enemy.radius + radius);
      if (entry >= distance) continue;
      distance = entry;
      target = enemy;
    }
    if (target) {
      const fraction = (z + slope * distance - target.z - target.lift) / target.hitHeight;
      target.hitByEnemy(shooter, damage, { z: clamp(fraction, 0, 1), dirX: dx, dirY: dy, force });
      return { distance, hit: true };
    }
  }

  if (playerEntry < wall) {
    const sourceDistance = radius > 0 ? distance : 0;
    ctx.damagePlayer(damage, x + dx * sourceDistance, y + dy * sourceDistance);
    return { distance, hit: true };
  }
  return { distance, hit: false };
}
