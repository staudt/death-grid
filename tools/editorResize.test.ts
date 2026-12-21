import { expect, it } from 'vitest';
import { pack, selectLevel } from '../src/content';
import { toV2 } from '../src/world/levelFormat';
import { resizeLevel } from './editorResize';
import { newRoom } from './editorWorld';

it('expands shipped rooms without losing content or opening the perimeter', () => {
  for (const [key, data] of pack.levels) {
    const source = toV2(data);
    const w = Math.max(...source.rows.map(row => row.length));
    const h = source.rows.length;
    if (w > 94 || h > 94) continue;
    const plan = resizeLevel(source, w + 2, h + 2, 0.5, 0.5);
    expect(plan, key).toMatchObject({ cells: 0, objects: 0, lights: 0, edges: 0, links: 0 });
    expect(pack.validateLevel(plan.level), key).toEqual([]);
  }
});

it('moves terrain, height layers, markers, lights and door links together', () => {
  const source = structuredClone(toV2(selectLevel('testbed')));
  source.ceilZ = ['', '..~'];
  source.entities.push({ type: 'exit', x: 3.25, y: 1.5 });
  source.lights.push({ x: 3.25, y: 1.5, radius: 2, intensity: 1, color: [1, 1, 1] });
  const original = structuredClone(source);
  const { level, cells, losesStart } = resizeLevel(source, 20, 18, 1, 0.5);
  expect(source).toEqual(original);
  expect(cells).toBe(0);
  expect(losesStart).toBe(false);
  source.rows.forEach((row, y) => expect(level.rows[y + 3].slice(4)).toBe(row));
  source.floorZ!.forEach((row, y) => expect(level.floorZ![y + 3].slice(4)).toBe(row.padEnd(16, '.')));
  expect(level.ceilZ![4][6]).toBe('~');
  expect(level.entities.at(-1)).toMatchObject({ x: 7.25, y: 4.5 });
  expect(level.lights.at(-1)).toMatchObject({ x: 7.25, y: 4.5 });
  expect(level.edges!.find(e => e.opens)).toMatchObject({ x: 17, y: 13, opens: '18,13n' });
  expect(pack.validateLevel(level)).toEqual([]);
});

it('seals the crop, clears overrides there and removes dangling switch targets', () => {
  const source = newRoom('Crop', 10, 10);
  source.edgeBrushes = { a: { tex: 'brick_red' }, b: { tex: 'door_safe', door: {} } };
  source.edges = [
    { x: 2, y: 3, side: 'n', brush: 'a', opens: '8,4w' },
    { x: 8, y: 4, side: 'w', brush: 'b' },
    { x: 6, y: 3, side: 'w', brush: 'a' },
  ];
  source.floorZ = ['', '.....0'];
  source.entities.push({ type: 'zombie_spawn', x: 5.5, y: 1.5 });
  const plan = resizeLevel(source, 6, 10, 0, 0);
  expect(plan).toMatchObject({ objects: 1, edges: 1, links: 1, losesStart: false });
  expect(plan.level.rows[1]).toBe('#....#');
  expect(plan.level.floorZ![1]).toBe('......');
  expect(plan.level.edges![0].opens).toBeUndefined();
  expect(plan.level.edges![1].x).toBe(6);
  expect(pack.validateLevel(plan.level)).toEqual([]);
});

it('flags direct and embedded starts lost to the new boundary and rejects invalid sizes', () => {
  const room = newRoom('Small', 8, 8);
  expect(resizeLevel(room, 7, 8, 1, 0).losesStart).toBe(true);
  expect(resizeLevel(toV2(selectLevel('testbed')), 8, 12, 0, 0).losesStart).toBe(true);
  for (const w of [4, 97, 5.5, NaN]) expect(() => resizeLevel(room, w, 8, 0, 0)).toThrow();
});
