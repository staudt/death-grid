import { expect, it } from 'vitest';
import { pack, selectLevel } from '../src/content';
import { createBank } from '../src/content/catalog';
import { toV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { Draft, paint, setCellTexture, setHeight } from './editorModel';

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
  setCellTexture(level, 2, 2, 'ceil', 'ceiling');
  setCellTexture(level, 3, 2, 'ceil', 'ceiling');
  setHeight(level, 2, 2, 'ceilZ', 1.25);
  const map = new GameMap(level, bank);
  expect(level.rows[2][2]).toBe(level.rows[2][3]);
  expect(map.ceilAt(2, 2)).toBe(1.25);
  expect(map.ceilAt(3, 2)).toBe(1);
  expect(map.ceilAt(4, 2)).toBe(Infinity);
  expect(pack.validateLevel(level)).toEqual([]);
});

it('changes only the chosen block, retaining markers, heights and separate upper walls', () => {
  const draft = new Draft(toV2(selectLevel('testbed')));
  draft.edit(level => {
    setCellTexture(level, 7, 6, 'floor', 'floor_tile');
    setCellTexture(level, 3, 3, 'side', 'brick_dark');
    setCellTexture(level, 3, 3, 'sideUpper', 'brick_red');
    setCellTexture(level, 3, 3, 'ceil', 'ceiling');
  });
  const map = new GameMap(draft.current, bank);
  const i = map.idx(3, 3);
  expect(map.floorZ[i]).toBe(0.75);
  expect(map.ceilZ[i]).toBe(1.75);
  expect(map.sideLo[i]).toBe(bank.id('brick_dark'));
  expect(map.sideHi[i]).toBe(bank.id('brick_red'));
  expect(map.sideLo[map.idx(2, 3)]).toBe(bank.id('concrete_stripe'));
  expect(map.entities.filter(e => e.type === 'player_start')).toMatchObject([{ x: 7.5, y: 6.5 }]);
  expect(map.floor[map.idx(7, 6)]).toBe(bank.id('floor_tile'));
  draft.edit(level => {
    setCellTexture(level, 3, 3, 'sideUpper', '');
    setCellTexture(level, 3, 3, 'ceil', 'ceiling_light_panel');
  });
  const updated = new GameMap(draft.current, bank);
  expect(updated.sideHi[i]).toBe(updated.sideLo[i]);
  expect(updated.ceilZ[i]).toBe(1.75);
  expect(updated.ceil[i]).toBe(bank.id('ceiling_light_panel'));
  draft.edit(level => setCellTexture(level, 3, 3, 'ceil', ''));
  expect(new GameMap(draft.current, bank).ceilZ[i]).toBe(Infinity);
  draft.undo();
  expect(draft.current).toEqual(updated.data);
});

it('keeps cell positions intact after the ASCII brush keys are used up', () => {
  const level = structuredClone(toV2(selectLevel('testbed')));
  for (const key of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') level.brushes[key] ??= {};
  setCellTexture(level, 8, 6, 'side', 'hazard_stripe');
  const saved = JSON.parse(JSON.stringify(level));
  expect(saved.rows[6]).toHaveLength(16);
  const map = new GameMap(saved, bank);
  expect(map.sideLo[map.idx(8, 6)]).toBe(bank.id('hazard_stripe'));
  expect(pack.validateLevel(saved)).toEqual([]);
});

it('rejects an out-of-range height without partially committing the stroke', () => {
  const draft = new Draft(toV2(selectLevel('testbed')));
  expect(() => draft.edit((level) => setHeight(level, 2, 2, 'floorZ', 10))).toThrow(/8.75/);
  expect(draft.canUndo).toBe(false);
  expect(draft.changed).toBe(false);
});
