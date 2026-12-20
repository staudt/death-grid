import { expect, it, vi } from 'vitest';
import { makeRng } from '../core/rng';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import type { GameContext } from './types';
import { WaveDirector } from './waves';

function setup() {
  const bank = createBank(textures);
  const map = new GameMap(testbed as unknown as LevelData, bank);
  const ctx = {
    map, player: { x: 7.5, y: 6.5, eyeZ: () => 0.6 }, rng: makeRng(7),
    hud: { announce: vi.fn() }, sfx: { play: vi.fn() },
  } as unknown as GameContext;
  const spawner = { spawn: vi.fn(), aliveCount: 0 };
  return { ctx, spawner };
}

it('rejects an empty spawn list before a wave can stall', () => {
  const { ctx, spawner } = setup();
  expect(() => new WaveDirector(ctx, spawner, [])).toThrow(/zombie_spawn/);
});

it('prefers a hidden pit spawn over a visible one and waits for the last kill', () => {
  const { ctx, spawner } = setup();
  const points = [{ x: 12.5, y: 7.5 }, { x: 12.5, y: 4.5 }];
  const waves = new WaveDirector(ctx, spawner, points, [
    { count: 1, mix: { possessed: 1 }, interval: 1, maxAlive: 1 },
  ]);
  spawner.spawn.mockImplementation(() => spawner.aliveCount++);
  const sight = vi.spyOn(ctx.map, 'lineOfSight');
  waves.update(5);
  waves.update(0.5);
  expect(sight.mock.results.map((r) => r.value)).toEqual([true, false]);
  expect(sight.mock.calls[1][5]).toBeCloseTo(-0.37);
  expect(spawner.spawn).toHaveBeenCalledWith(12.5, 4.5, 'possessed');
  expect(waves.phase).toBe('active');
  spawner.aliveCount = 0;
  waves.update(0.1);
  expect(waves.phase).toBe('victory');
});

it('keeps a wave pending when every marker is occupied', () => {
  const { ctx, spawner } = setup();
  const canSpawn = vi.fn(() => false);
  const waves = new WaveDirector(ctx, { ...spawner, canSpawn }, [{ x: 12.5, y: 7.5 }], [
    { count: 1, mix: { possessed: 1 }, interval: 1, maxAlive: 1 },
  ]);
  waves.update(5);
  waves.update(0.5);
  expect(spawner.spawn).not.toHaveBeenCalled();
  expect(waves.remaining).toBe(1);
  canSpawn.mockReturnValue(true);
  waves.update(0.1);
  expect(spawner.spawn).toHaveBeenCalledOnce();
});
