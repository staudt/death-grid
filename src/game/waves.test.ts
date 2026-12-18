import { expect, it, vi } from 'vitest';
import { makeRng } from '../core/rng';
import { registerProceduralTextures } from '../render/procedural';
import { TextureBank } from '../render/texture';
import testbed from '../world/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import type { GameContext } from './types';
import { WaveDirector } from './waves';

function setup() {
  const bank = new TextureBank();
  registerProceduralTextures(bank);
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
    { count: 1, mix: { walker: 1 }, interval: 1, maxAlive: 1 },
  ]);
  spawner.spawn.mockImplementation(() => spawner.aliveCount++);
  const sight = vi.spyOn(ctx.map, 'lineOfSight');
  waves.update(5);
  waves.update(0.5);
  expect(sight.mock.results.map((r) => r.value)).toEqual([true, false]);
  expect(sight.mock.calls[1][5]).toBeCloseTo(-0.37);
  expect(spawner.spawn).toHaveBeenCalledWith(12.5, 4.5, 'walker');
  expect(waves.phase).toBe('active');
  spawner.aliveCount = 0;
  waves.update(0.1);
  expect(waves.phase).toBe('victory');
});
