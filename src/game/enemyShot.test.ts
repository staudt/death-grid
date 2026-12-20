import { describe, expect, it, vi } from 'vitest';
import { fireEnemyShot } from './enemyShot';
import type { GameContext } from './types';
import type { Zombie } from './zombie';

function enemy(x: number, hitHeight = 1, lift = 0) {
  const hitByEnemy = vi.fn();
  return { hitByEnemy, actor: { x, y: 0, z: 0, alive: true, radius: 0.25, hitHeight, lift, hitByEnemy } as unknown as Zombie };
}

function scene(wall = Infinity) {
  const damagePlayer = vi.fn();
  const ctx = {
    map: { raycast3d: (_x: number, _y: number, _z: number, _dx: number, _dy: number, _slope: number, range: number) => Math.min(wall, range) },
    player: { x: 4, y: 0, z: 0, health: 100, crouching: false },
    damagePlayer,
  } as unknown as GameContext;
  return { ctx, damagePlayer };
}

describe('enemy shots', () => {
  it('skip the shooter and hit the nearest living enemy before the player', () => {
    const { ctx, damagePlayer } = scene();
    const shooter = enemy(0);
    const near = enemy(1);
    const far = enemy(2);
    const dead = enemy(0.5);
    dead.actor.alive = false;
    expect(fireEnemyShot(ctx, shooter.actor, [far.actor, dead.actor, shooter.actor, near.actor],
      0, 0, 0.5, 0, 0, 6, 12, 1.4)).toEqual({ distance: 0.75, hit: true });
    expect(near.hitByEnemy).toHaveBeenCalledWith(shooter.actor, 12, { z: 0.5, dirX: 1, dirY: 0, force: 1.4 });
    for (const target of [far, shooter, dead]) expect(target.hitByEnemy).not.toHaveBeenCalled();
    expect(damagePlayer).not.toHaveBeenCalled();
  });

  it('uses current hit height, airborne lift and cover', () => {
    const { ctx, damagePlayer } = scene(3);
    const shooter = enemy(0);
    const down = enemy(1, 0.2);
    const airborne = enemy(2, 1, 0.75);
    const covered = enemy(3.5);
    expect(fireEnemyShot(ctx, shooter.actor, [down.actor, airborne.actor, covered.actor],
      0, 0, 0.5, 0, 0, 6, 3, 1)).toEqual({ distance: 3, hit: false });
    for (const target of [down, airborne, covered]) expect(target.hitByEnemy).not.toHaveBeenCalled();
    expect(damagePlayer).not.toHaveBeenCalled();
  });

  it('hits from inside the cylinder and when a sloped shot enters through its top', () => {
    const { ctx } = scene();
    const shooter = enemy(0);
    const target = enemy(1, 0.5);
    const fire = (z: number, slope: number) => fireEnemyShot(ctx, shooter.actor, [target.actor],
      1, 0, z, 0, slope, 1, 12, 1.4, 0.125);
    expect(fire(0.25, 0)).toEqual({ distance: 0, hit: true });
    expect(fire(0.75, -1)).toEqual({ distance: 0.125, hit: true });
  });
});
