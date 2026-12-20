import { expect, it } from 'vitest';
import { pack } from '../content';
import { createBank } from '../content/catalog';
import mercado from '../content/levels/mercado.json';
import freight from '../content/levels/freight.json';
import rooftops from '../content/levels/rooftops.json';
import { GameMap, type LevelDataV2 } from '../world/map';
import type { EnemyName } from './roster';
import { FlowField } from './pathing';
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

it.each([freight, mercado])('covers every walkable approach to each fight in $name', data => {
  const map = new GameMap(data as unknown as LevelDataV2, bank);
  const triggers = map.entities.filter(e => e.type === 'encounter');
  const start = map.entities.find(e => e.type === 'player_start')!;
  const cell = (e: { x: number; y: number }) => map.idx(Math.floor(e.x), Math.floor(e.y));
  // Blocking any one trigger strip must disconnect the start from every exit.
  for (const group of new Set(triggers.map(e => e.group))) {
    const blocked = new Set(triggers.filter(e => e.group === group).map(cell));
    const reachable = new Set([cell(start)]);
    for (const i of reachable) {
      const x = i % map.w;
      const y = Math.floor(i / map.w);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = map.idx(nx, ny);
        if (!blocked.has(next) && map.canStep(x, y, nx, ny)) reachable.add(next);
      }
    }
    for (const exit of map.entities.filter(e => e.type === 'exit')) {
      expect(reachable.has(cell(exit)), group).toBe(false);
    }
  }
});

it('gives every Moonrise enemy a path to its fight and fields the whole roster', () => {
  const map = new GameMap(mercado as unknown as LevelDataV2, bank);
  const spawns = map.entities.filter(e => e.type === 'zombie_spawn');
  const field = new FlowField();
  for (const trigger of map.entities.filter(e => e.type === 'encounter')) {
    field.update(map, trigger.x, trigger.y, 1);
    for (const e of spawns.filter(e => e.group === trigger.group)) {
      expect(Number.isFinite(field.distAt(e.x, e.y)), trigger.group).toBe(true);
    }
  }
  expect(new Set(spawns.map(e => e.enemy))).toEqual(new Set([
    'walker', 'runner', 'brute', 'possessed', 'sprinter', 'electrician', 'bruiser',
  ]));
  expect(spawns.filter(e => e.group === 'plaza' && e.enemy === 'possessed')).toHaveLength(16);
});

it('spawns the Freight Loop hordes with the possessed and specialist roster', () => {
  const data = freight as unknown as LevelDataV2;
  expect(pack.validateLevel(data)).toEqual([]);
  const map = new GameMap(data, bank);
  const spawned: EnemyName[] = [];
  const route = new Route(map, {
    aliveCount: 0,
    spawn(_x, _y, enemy) {
      if (enemy !== undefined) spawned.push(enemy);
    },
  });
  const roster = {
    receiving: ['possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
    dispatch: ['possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
    substation: ['electrician', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'sprinter'],
    gantry: ['possessed', 'possessed', 'possessed', 'sprinter'],
    roof: ['bruiser', 'electrician', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
  };
  for (const [group, enemies] of Object.entries(roster)) {
    const trigger = map.entities.find(e => e.type === 'encounter' && e.group === group)!;
    route.update(trigger.x, trigger.y);
    expect(spawned.splice(0).sort(), group).toEqual(enemies);
  }
  expect(map.entities.some(e => e.type === 'prop' && e.name === 'dead_body')).toBe(false);
});

it('checks brush and explicit route markers before play', () => {
  const data = level();
  expect(pack.validateLevel(data)).toEqual([]);
  data.entities = data.entities.filter(e => e.type !== 'zombie_spawn');
  expect(pack.validateLevel(data)).toContain('Encounter needs an enemy spawn in group yard');
  data.mode = 'waves';
  expect(pack.validateLevel(data)).toContain('exit requires Explore mode');
});

it('retries occupied encounter markers after the player leaves the trigger', () => {
  const map = new GameMap(level(), bank);
  const enemies = { aliveCount: 0, canSpawn: () => false, spawn() { this.aliveCount++; } };
  const route = new Route(map, enemies);
  route.update(4.5, 4.5);
  expect(enemies.aliveCount).toBe(0);
  expect(route.update(17.5, 4.5)).toBe('blocked');
  enemies.canSpawn = () => true;
  route.update(17.5, 4.5);
  route.update(17.5, 4.5);
  expect(enemies.aliveCount).toBe(2);
});
