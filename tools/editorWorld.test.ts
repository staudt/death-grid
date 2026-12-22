import { expect, it } from 'vitest';
import { pack, selectLevel } from '../src/content';
import { createBank } from '../src/content/catalog';
import { toV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { Draft } from './editorModel';
import { newRoom, place, problems, region, removeObject } from './editorWorld';

const bank = createBank(pack.textures);

it('moves embedded starts without changing the original floor or duplicating a spawn', () => {
  const level = structuredClone(toV2(selectLevel('alley')));
  const before = new GameMap(level, bank);
  place(level, 'player_start', 4.5, 7.5);
  const next = new GameMap(level, bank);
  expect(next.floor).toEqual(before.floor);
  expect(next.ceil).toEqual(before.ceil);
  expect(next.entities).toHaveLength(before.entities.length);
  expect(next.entities.filter((e) => e.type === 'player_start')).toMatchObject([{ x: 4.5, y: 7.5 }]);
});

it('checks routes from spawns and detects a missing start or open boundary', () => {
  const level = newRoom('Room', 9, 7);
  level.mode = 'waves';
  const check = () => problems(new GameMap(level, bank)).errors;
  expect(check()).toContain('Waves require at least one zombie_spawn');
  place(level, 'zombie_spawn', 7.5, 5.5);
  expect(check()).toEqual([]);
  level.rows[3] = '#########';
  expect(problems(new GameMap(level, bank))).toEqual({
    errors: [], warnings: ['Enemy at 7, 5 has no walking route to the player start.'],
  });
  level.rows[3] = '.........';
  level.entities = [];
  expect(check().join()).toMatch(/No player_start/);
  expect(check().join()).toMatch(/Border cell/);
});

it('allows fenced enemies but still rejects spawns without standing room', () => {
  const level = newRoom('Fence', 5, 5);
  place(level, 'zombie_spawn', 2.5, 3.5);
  level.edgeBrushes = { fence: { tex: 'chainlink_fence', cutout: true, z1: 1.3 } };
  level.edges = [1, 2, 3].map(x => ({ x, y: 3, side: 'n', brush: 'fence' }));
  const check = () => problems(new GameMap(level, bank));
  expect(check()).toEqual({ errors: [], warnings: [expect.stringContaining('2, 3')] });
  level.edges.pop();
  expect(check()).toEqual({ errors: [], warnings: [] });
  level.rows[3] = '#.c.#';
  level.brushes.c.ceilZ = 0.25;
  expect(check().errors).toContain('Enemy needs standing room at 2, 3');
});

it('fills only connected material and clips rectangles to the room', () => {
  const level = newRoom('Room', 8, 7);
  level.rows[3] = '########';
  const map = new GameMap(level, bank);
  expect(region(map, 1, 1, 5, 5, true).size).toBe(12);
  expect(region(map, 2, 2, -3, -3, false).size).toBe(9);
});

it('preserves drafts, undo and redo across automatic reloads', () => {
  const source = newRoom('Room', 8, 7);
  const draft = new Draft(source);
  draft.edit((level) => place(level, 'light', 2.5, 3.5));
  draft.edit((level) => place(level, 'prop:crate', 4.5, 3.5));
  draft.undo();
  const copy = Draft.restore(JSON.parse(JSON.stringify(draft.snapshot())));
  expect(copy.changed).toBe(true);
  copy.undo();
  expect(copy.changed).toBe(false);
  copy.redo();
  copy.redo();
  copy.edit((level) => removeObject(level, { light: true, index: 0 }));
  expect(copy.current.lights).toHaveLength(0);
  expect(copy.current.entities[1].name).toBe('crate');
});

it('round-trips the existing testbed with light and entity changes undone', () => {
  const source = toV2(selectLevel('testbed'));
  const draft = new Draft(source);
  draft.edit((level) => place(level, 'light', 7.5, 6.5));
  draft.edit((level) => place(level, 'pickup:medkit', 6.5, 6.5));
  draft.undo();
  draft.undo();
  const saved = JSON.parse(JSON.stringify(draft.current));
  expect(saved).toEqual(source);
  expect(problems(new GameMap(saved, bank))).toEqual({ errors: [], warnings: [] });
});
