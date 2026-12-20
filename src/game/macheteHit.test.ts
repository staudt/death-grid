import { describe, expect, it, vi } from 'vitest';
import { createBank } from '../content/catalog';
import testbed from '../content/levels/testbed.json';
import { textures } from '../content/procedural';
import { GameMap, type LevelData } from '../world/map';
import { macheteHit } from './macheteHit';
import { Player } from './player';
import type { Actor, GameContext } from './types';

function target(x: number, y: number, overrides: Partial<Actor> = {}) {
  const hurt = vi.fn<Actor['hurt']>(() => false);
  return { x, y, radius: 0.2, height: 0.95, alive: true, ...overrides, hurt };
}

function scene(x: number, y: number, actors: Actor[]) {
  const map = new GameMap(testbed as unknown as LevelData, createBank(textures));
  const player = Object.assign(new Player(), { x, y, z: map.floorAt(x, y) });
  const blood = vi.fn();
  const play = vi.fn();
  const hitMarker = vi.fn();
  const shake = vi.fn();
  const ctx = { map, player, actors, effects: { blood }, sfx: { play }, hud: { hitMarker }, shake };
  return { ctx: ctx as unknown as GameContext, map, player, blood, play, hitMarker, shake };
}

describe('machete contact', () => {
  it('hits only the nearest actor with the chop and measures from the actor surface', () => {
    const near = target(9.55, 7.5);
    const far = target(9.6, 7.5);
    const side = target(9.1, 8.1);
    const { ctx, blood, play, hitMarker, shake } = scene(8.5, 7.5, [far, near, side]);
    macheteHit(ctx, 'chop', 40, 0.92, 3);

    expect(near.hurt).toHaveBeenCalledWith(40, expect.objectContaining({ force: 3, dirX: 1, dirY: 0 }));
    expect(far.hurt).not.toHaveBeenCalled();
    expect(side.hurt).not.toHaveBeenCalled();
    expect(blood).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('impact_flesh', expect.anything());
    expect(hitMarker).toHaveBeenCalledWith(false, false);
    expect(shake).toHaveBeenCalledTimes(1);
  });

  it.each(['left', 'right'] as const)('cleaves targets to either side with swing %s', (step) => {
    const left = target(9.05, 6.85);
    const right = target(9.05, 8.15);
    const behind = target(8.0, 7.5);
    const { ctx, hitMarker } = scene(8.5, 7.5, [left, right, behind]);
    right.hurt.mockReturnValue(true);
    macheteHit(ctx, step, 25, 0.9, 2);

    expect(left.hurt).toHaveBeenCalledTimes(1);
    expect(right.hurt).toHaveBeenCalledTimes(1);
    expect(behind.hurt).not.toHaveBeenCalled();
    expect(hitMarker).toHaveBeenCalledExactlyOnceWith(true, false);
  });

  it('requires the swing to overlap the current target pose and lift', () => {
    const grounded = target(9.35, 7.5, { hitHeight: 0.25 });
    const lifted = target(9.35, 7.5, { lift: 0.9 });
    const { ctx, player, hitMarker } = scene(8.5, 7.5, [grounded, lifted]);
    macheteHit(ctx, 'left', 25, 1, 2);
    expect(hitMarker).not.toHaveBeenCalled();

    player.pitch = -0.45;
    macheteHit(ctx, 'left', 25, 1, 2);
    expect(grounded.hurt).toHaveBeenCalledTimes(1);
    expect(lifted.hurt).not.toHaveBeenCalled();
  });

  it('stops at a chainlink fence that bullets pass through', () => {
    const enemy = target(14.4, 2.5);
    const { ctx, hitMarker } = scene(13.6, 2.5, [enemy]);
    expect(ctx.map.lineOfSight(13.6, 2.5, 14.4, 2.5, 0.5, 0.5)).toBe(true);
    macheteHit(ctx, 'left', 25, 1, 2);
    expect(enemy.hurt).not.toHaveBeenCalled();
    expect(hitMarker).not.toHaveBeenCalled();
  });

  it('stops at a raised solid cell', () => {
    const enemy = target(8.4, 3.5);
    const { ctx } = scene(6.8, 3.5, [enemy]);
    macheteHit(ctx, 'chop', 25, 1.5, 2);
    expect(enemy.hurt).not.toHaveBeenCalled();
  });
});
