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

interface FakeSentry {
  x: number; y: number; kind: EnemyName; facing?: number; alive: boolean; roused: boolean;
  lead?: { x: number; y: number };
  alert(x: number, y: number): void;
}

/** Stand-in enemies: each placed sentry stays idle until alerted. */
function fakeEnemies() {
  const placed: FakeSentry[] = [];
  return {
    placed,
    get aliveCount() { return placed.filter(s => s.alive).length; },
    get awake() { return placed.filter(s => s.alive && s.roused).length; },
    kill() { for (const s of placed) { s.alive = false; s.roused = true; } },
    spawn(x: number, y: number, kind: EnemyName, facing?: number) {
      const s: FakeSentry = {
        x, y, kind, facing, alive: true, roused: false,
        alert(x: number, y: number) { this.roused = true; this.lead = { x, y }; },
      };
      placed.push(s);
      return s;
    },
  };
}

it('places every enemy idle at load and rouses each group once across shared trigger cells', () => {
  const data = level();
  data.entities.push(
    { type: 'encounter', x: 5.5, y: 4.5, group: 'yard' },
    { type: 'encounter', x: 6.5, y: 4.5 },
    { type: 'zombie_spawn', x: 9.5, y: 5.5 },
  );
  expect(pack.validateLevel(data)).toEqual([]);
  const map = new GameMap(data, bank);
  const enemies = fakeEnemies();
  const route = new Route(map, enemies);
  expect(enemies.aliveCount).toBe(3);
  expect(enemies.awake).toBe(0);
  expect(route.objective()).not.toContain('remaining');
  expect(route.update(17.5, 4.5)).toBe('blocked');
  expect(route.update(17.6, 4.5)).toBeUndefined();
  route.update(4.1, 4.2);
  route.update(4.2, 4.5);
  route.update(5.5, 4.5);
  route.update(4.5, 4.5);
  expect(enemies.awake).toBe(2);
  // Members look toward the trigger, not straight at the player.
  expect(enemies.placed[0].lead).toEqual({ x: 4.5, y: 4.5 });
  expect(route.objective()).toBe('Clear the area · 2 remaining');
  for (const s of enemies.placed.slice(0, 2)) s.alive = false;
  expect(route.update(17.5, 4.5)).toBe('blocked');
  route.update(6.5, 4.5);
  expect(enemies.awake).toBe(1);
  expect(route.update(17.5, 4.5)).toBe('blocked');
  enemies.kill();
  expect(route.update(17.5, 4.5)).toBe('victory');

  const again = fakeEnemies();
  const restart = new Route(map, again);
  restart.update(4.5, 4.5);
  expect(again.awake).toBe(2);
});

it('faces placed enemies along their angle or toward their encounter', () => {
  const data = level();
  data.entities = data.entities.filter(e => e.type !== 'zombie_spawn');
  data.entities.push(
    { type: 'zombie_spawn', x: 9.5, y: 5.5, group: 'yard', angle: 1.25 },
    { type: 'zombie_spawn', x: 9.5, y: 4.5, group: 'yard' },
  );
  const map = new GameMap(data, bank);
  const enemies = fakeEnemies();
  new Route(map, enemies);
  const trigger = map.entities.find(e => e.type === 'encounter' && e.group === 'yard')!;
  expect(enemies.placed[0].facing).toBe(1.25);
  expect(enemies.placed[1].facing).toBeCloseTo(Math.atan2(trigger.y - 4.5, trigger.x - 9.5));
});

it('alerts the whole group toward the lead of the first member to notice anything', () => {
  const map = new GameMap(level(), bank);
  const enemies = fakeEnemies();
  const route = new Route(map, enemies);
  enemies.placed[0].roused = true;
  enemies.placed[0].lead = { x: 3.5, y: 2.5 };
  route.update(17.5, 4.5);
  expect(enemies.awake).toBe(2);
  expect(enemies.placed[1].lead).toEqual({ x: 3.5, y: 2.5 });
  expect(route.objective()).toBe('Clear the area · 2 remaining');
  enemies.kill();
  expect(route.update(17.5, 4.5)).toBe('victory');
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
    'possessed', 'sprinter', 'electrician', 'bruiser',
  ]));
  expect(spawns.filter(e => e.group === 'plaza' && e.enemy === 'possessed')).toHaveLength(16);
});

it('spawns the Freight Loop hordes with the possessed and specialist roster', () => {
  const data = freight as unknown as LevelDataV2;
  expect(pack.validateLevel(data)).toEqual([]);
  const map = new GameMap(data, bank);
  const enemies = fakeEnemies();
  const route = new Route(map, enemies);
  expect(enemies.placed).toHaveLength(30);
  const rosters = {
    receiving: ['possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
    dispatch: ['possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
    substation: ['electrician', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed', 'sprinter'],
    gantry: ['possessed', 'possessed', 'possessed', 'sprinter'],
    roof: ['bruiser', 'electrician', 'possessed', 'possessed', 'possessed', 'possessed', 'possessed'],
  };
  for (const [group, roster] of Object.entries(rosters)) {
    const trigger = map.entities.find(e => e.type === 'encounter' && e.group === group)!;
    route.update(trigger.x, trigger.y);
    const woken = enemies.placed.filter(s => s.alive && s.roused);
    expect(woken.map(s => s.kind).sort(), group).toEqual(roster);
    for (const s of woken) s.alive = false;
  }
  expect(map.entities.some(e => e.type === 'prop' && e.name === 'dead_body')).toBe(false);
});

it('checks brush and explicit route markers before play', () => {
  const data = level();
  expect(pack.validateLevel(data)).toEqual([]);
  data.entities = data.entities.filter(e => e.type !== 'zombie_spawn');
  expect(pack.validateLevel(data)).toContain('Encounter needs an enemy spawn in group yard');
});

it('keeps ambushers hidden until their trigger, then raises them hunting', () => {
  const data = level();
  data.entities.push(
    { type: 'encounter', x: 9.5, y: 4.5, group: 'trap' },
    { type: 'zombie_spawn', x: 8.5, y: 2.5, group: 'trap', ambush: true },
    { type: 'zombie_spawn', x: 8.5, y: 6.5, group: 'trap', ambush: true, enemy: 'sprinter' },
  );
  expect(pack.validateLevel(data)).toEqual([]);
  const map = new GameMap(data, bank);
  const enemies = fakeEnemies();
  const route = new Route(map, enemies);
  const before = enemies.placed.length;
  route.update(1.5, 4.5);
  enemies.kill();
  route.update(4.5, 4.5);
  // Everyone placed is dead, but the trap hasn't been sprung, so the exit stays shut.
  expect(route.update(17.5, 4.5)).toBe('blocked');
  route.update(9.5, 4.5);
  const risen = enemies.placed.slice(before);
  expect(risen.map(s => [s.kind, s.facing])).toEqual([['possessed', undefined], ['sprinter', undefined]]);
  expect(route.update(17.5, 4.5)).toBe('blocked');
  for (const s of risen) s.alive = false;
  expect(route.update(17.6, 4.5)).toBe('victory');
});

it('rejects an ambush that nothing can spring', () => {
  const data = level();
  data.entities.push({ type: 'zombie_spawn', x: 8.5, y: 2.5, group: 'lonely', ambush: true });
  expect(pack.validateLevel(data)).toContain('Ambush needs an encounter trigger in group lonely');
});

it('counts a group wiped out before it was roused as cleared', () => {
  const map = new GameMap(level(), bank);
  const enemies = fakeEnemies();
  const route = new Route(map, enemies);
  for (const s of enemies.placed) s.alive = false;
  route.update(1.5, 4.5);
  expect(route.update(17.5, 4.5)).toBe('victory');
});
