import { expect, it } from 'vitest';
import { pack, selectLevel } from '../src/content';
import { createBank } from '../src/content/catalog';
import { toV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { cover, Draft, paint, setHeight } from './editorModel';

const bank = createBank(pack.textures);

it('paints one reversible stroke without changing entity cells, edges or height overrides', () => {
  const source = toV2(selectLevel('testbed'));
  const draft = new Draft(source);
  draft.edit((level) => {
    for (let x = 2; x < 8; x++) paint(level, x, 6, '#', true);
    paint(level, 2, 2, '#', true);
  });
  expect(draft.current.rows[6].slice(2, 8)).toBe('#####P');
  expect(draft.current.floorZ).toEqual(source.floorZ);
  expect(draft.current.edges).toEqual(source.edges);
  expect(draft.current.brushes).toEqual(source.brushes);
  draft.undo();
  expect(draft.changed).toBe(false);
  expect(draft.current.rows[6].slice(2, 8)).toBe('.....P');
  draft.redo();
  draft.edit((level) => paint(level, 2, 2, '#', false));
  expect(new GameMap(draft.current, bank).floorAt(2, 2)).toBe(2);
  draft.undo();
  draft.edit((level) => setHeight(level, 4, 6, 'floorZ', -0.5));
  expect(draft.canRedo).toBe(false);
});

it('rebases both height layers for a deeper pit and leaves sky and stairs intact', () => {
  const level = structuredClone(toV2(selectLevel('testbed')));
  const before = new GameMap(level, bank);
  setHeight(level, 2, 8, 'ceilZ', Infinity);
  setHeight(level, 11, 3, 'floorZ', -1.25);
  const after = new GameMap(level, bank);
  expect(after.floorAt(11, 3)).toBe(-1.25);
  expect(after.floorAt(2, 2)).toBe(before.floorAt(2, 2));
  expect(after.ceilAt(2, 8)).toBe(Infinity);
  expect(after.ceilAt(3, 8)).toBe(before.ceilAt(3, 8));
});

it('adds a ceiling to one cell and reuses the derived brush', () => {
  const level = structuredClone(toV2(selectLevel('alley')));
  cover(level, 2, 2, 'ceiling');
  cover(level, 3, 2, 'ceiling');
  setHeight(level, 2, 2, 'ceilZ', 1.25);
  const map = new GameMap(level, bank);
  expect(level.rows[2][2]).toBe(level.rows[2][3]);
  expect(map.ceilAt(2, 2)).toBe(1.25);
  expect(map.ceilAt(3, 2)).toBe(1);
  expect(map.ceilAt(4, 2)).toBe(Infinity);
  expect(pack.validateLevel(level)).toEqual([]);
});

it('rejects an out-of-range height without partially committing the stroke', () => {
  const draft = new Draft(toV2(selectLevel('testbed')));
  expect(() => draft.edit((level) => setHeight(level, 2, 2, 'floorZ', 10))).toThrow(/8.75/);
  expect(draft.canUndo).toBe(false);
  expect(draft.changed).toBe(false);
});
