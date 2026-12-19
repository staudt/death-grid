import { expect, it } from 'vitest';
import { pack } from '../content';
import { createBank } from '../content/catalog';
import rooftops from '../content/levels/rooftops.json';
import { GameMap, type LevelDataV2 } from '../world/map';
import { Route } from './route';

const bank = createBank(pack.textures);
const level = () => structuredClone(rooftops) as unknown as LevelDataV2;

it('fires each group once across shared trigger cells and gates the exit on all groups and kills', () => {
  const data = level();
  data.entities.push(
    { type: 'encounter', x: 5.5, y: 4.5, group: 'yard' },
    { type: 'encounter', x: 6.5, y: 4.5 },
    { type: 'zombie_spawn', x: 9.5, y: 5.5 },
  );
  expect(pack.validateLevel(data)).toEqual([]);
  const map = new GameMap(data, bank);
  const enemies = { aliveCount: 0, spawn() { this.aliveCount++; } };
  const route = new Route(map, enemies);
  expect(route.update(17.5, 4.5)).toBe('blocked');
  expect(route.update(17.6, 4.5)).toBeUndefined();
  route.update(4.1, 4.2);
  route.update(4.2, 4.5);
  route.update(5.5, 4.5);
  route.update(4.5, 4.5);
  expect(enemies.aliveCount).toBe(2);
  enemies.aliveCount = 0;
  expect(route.update(17.5, 4.5)).toBe('blocked');
  route.update(6.5, 4.5);
  expect(enemies.aliveCount).toBe(1);
  expect(route.update(17.5, 4.5)).toBe('blocked');
  enemies.aliveCount = 0;
  expect(route.update(17.5, 4.5)).toBe('victory');

  const restart = new Route(map, enemies);
  restart.update(4.5, 4.5);
  expect(enemies.aliveCount).toBe(2);
});

it('checks brush and explicit route markers before play', () => {
  const data = level();
  expect(pack.validateLevel(data)).toEqual([]);
  data.entities = data.entities.filter(e => e.type !== 'zombie_spawn');
  expect(pack.validateLevel(data)).toContain('Encounter needs an enemy spawn in group yard');
  data.mode = 'waves';
  expect(pack.validateLevel(data)).toContain('exit requires Explore mode');
});
