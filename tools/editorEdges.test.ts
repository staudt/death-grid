import { expect, it } from 'vitest';
import { pack, selectLevel } from '../src/content';
import { createBank } from '../src/content/catalog';
import { toV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { applyBorders, borderBase, borderRun, nearestBorder, resizeWall, type Border } from './editorEdges';
import { Draft } from './editorModel';

const bank = createBank(pack.textures);
const presets = pack.edgePresets;

it('snaps both sides of each grid line to a single owned edge, including the outer borders', () => {
  for (const d of [-0.1, 0.1]) {
    expect(nearestBorder(3 + d, 2.5, 5, 4)).toEqual({ x: 3, y: 2, side: 'w' });
    expect(nearestBorder(2.5, 3 + d, 5, 4)).toEqual({ x: 2, y: 3, side: 'n' });
  }
  expect(nearestBorder(4.9, 1.5, 5, 4)).toEqual({ x: 5, y: 1, side: 'w' });
  expect(nearestBorder(2.5, 3.9, 5, 4)).toEqual({ x: 2, y: 4, side: 'n' });
  expect(nearestBorder(-1, 1, 5, 4)).toBeUndefined();
});

it('locks the first axis, fills skipped segments, and clips reverse drags', () => {
  expect(borderRun({ x: 2, y: 1, side: 'n' }, -4, 9, 4, 4)).toEqual(
    [0, 1, 2].map((x) => ({ x, y: 1, side: 'n' })),
  );
  expect(borderRun({ x: 1, y: 1, side: 'w' }, 8, 9, 4, 4)).toEqual(
    [1, 2, 3].map((y) => ({ x: 1, y, side: 'w' })),
  );
});

it('replaces and erases a run on migrated alley without changing cells, and undoes per stroke', () => {
  const source = toV2(selectLevel('alley'));
  const draft = new Draft(source);
  const map = new GameMap(source, bank);
  const run = borderRun({ x: 2, y: 3, side: 'n' }, 5, 4, map.w, map.h);
  for (const name of Object.keys(presets)) {
    draft.edit((level) => applyBorders(level, map, run, presets, name, 'high'));
    const loaded = new GameMap(JSON.parse(JSON.stringify(draft.current)), bank);
    expect(loaded.data.edges).toHaveLength(4);
    expect(loaded.data.rows).toEqual(source.rows);
    expect(loaded.entities).toEqual(map.entities);
    expect(loaded.floorZ).toEqual(map.floorZ);
    expect(loaded.ceilZ).toEqual(map.ceilZ);
    expect(pack.validateLevel(draft.current)).toEqual([]);
  }
  draft.edit((level) => applyBorders(level, map, run, presets, null, 'high'));
  expect(draft.current.edges).toHaveLength(0);
  draft.undo();
  expect(draft.current.edges).toHaveLength(4);
  draft.redo();
  expect(draft.current.edges).toHaveLength(0);
});

it('measures wall height from its base and reuses matching local variations', () => {
  const level = structuredClone(toV2(selectLevel('testbed')));
  const map = new GameMap(level, bank);
  const wall: Border = { x: 3, y: 3, side: 'n' };
  applyBorders(level, map, [wall], presets, 'Thin wall', 'low', 0.5);
  const index = level.edges!.findIndex(e => e.x === 3 && e.y === 3 && e.side === 'n');
  const edge = level.edges![index];
  const original = edge.brush;
  expect(level.edgeBrushes![original]).toMatchObject({ z0: 0.75, z1: 1.25 });
  resizeWall(level, index, 0.25);
  const shorter = edge.brush;
  expect(level.edgeBrushes![shorter]).toMatchObject({ z0: 0.75, z1: 1 });
  expect(level.edgeBrushes![original].z1).toBe(1.25);
  resizeWall(level, index, 0.5);
  expect(edge.brush).toBe(original);
  applyBorders(level, map, [wall], presets, 'local:' + original, 'zero', 0.25);
  expect(edge.brush).toBe(shorter);
  expect(() => resizeWall(level, index, 0)).toThrow();
  expect(pack.validateLevel(level)).toEqual([]);
});

it('lowers the top of a raised chain-link fence without moving its base', () => {
  const level = structuredClone(toV2(selectLevel('testbed')));
  const map = new GameMap(level, bank);
  const fence: Border = { x: 3, y: 3, side: 'n' };
  applyBorders(level, map, [fence], presets, 'Chainlink fence', 'high');
  const index = level.edges!.findIndex(e => e.x === 3 && e.y === 3 && e.side === 'n');
  const edge = level.edges![index];
  const brush = () => level.edgeBrushes![edge.brush];
  expect(brush()).toMatchObject({ z0: 1, z1: 2.3 });
  resizeWall(level, index, 1.05);
  expect(brush()).toMatchObject({ z0: 1, z1: 2.05, tex: 'chainlink_fence', cutout: true });
  expect(pack.validateLevel(level)).toEqual([]);
});

it('reuses existing brushes and preserves history when repainting the same window', () => {
  const draft = new Draft(toV2(selectLevel('testbed')));
  const map = new GameMap(draft.current, bank);
  const edge: Border = { x: 7, y: 9, side: 'w' };
  draft.edit((level) => applyBorders(level, map, [edge], presets, 'Glass window', 'high'));
  expect(draft.changed).toBe(false);
});

it('keeps the frame aligned after shattering an elevated pane without changing the original window', () => {
  const level = structuredClone(toV2(selectLevel('testbed')));
  const map = new GameMap(level, bank);
  const e: Border = { x: 3, y: 3, side: 'n' };
  expect(borderBase(map, e, 'high')).toBe(1);
  expect(borderBase(map, e, 'low')).toBe(0.75);
  expect(borderBase(map, e, 'zero')).toBe(0);
  applyBorders(level, map, [e], presets, 'Glass window', 'high');
  const updated = new GameMap(level, bank);
  const slot = updated.edgeSlot(3, 3, 'n');
  expect(updated.edgeBrushes[updated.edgeAtSlot(slot)]).toMatchObject({ z0: 1, z1: 2, breakable: true });
  updated.breakEdge(slot);
  expect(updated.edgeBrushes[updated.edgeAtSlot(slot)]).toMatchObject({ z0: 1, z1: 2, reachThrough: true });
  expect(updated.edgeBrushes[updated.edgeAtSlot(updated.edgeSlot(7, 9, 'w'))]).toMatchObject({ z0: 0, breakable: true });
});
