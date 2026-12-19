import { expect, it } from 'vitest';
import { renderWorld } from '../render/raycaster';
import { createTexture, TextureBank } from '../render/texture';
import { View } from '../render/view';
import { wallThickness } from './levelFormat';
import { GameMap } from './map';

function scene(side: 'n' | 'w', thickness?: number) {
  const bank = new TextureBank();
  bank.add(createTexture('wall', 4, 4));
  const map = new GameMap({
    version: 2, name: 'Slab', mode: 'explore', defaultFloor: 'wall', defaultCeil: null,
    rows: ['#####', '#...#', '#...#', '#...#', '#####'],
    brushes: { '#': { floorZ: 2 }, '.': {} },
    ambient: [1, 1, 1], fog: { color: [0, 0, 0], far: 20 }, lights: [], entities: [],
    edgeBrushes: { a: { tex: 'wall', thickness } },
    edges: [{ x: 2, y: 2, side, brush: 'a' }],
  }, bank);
  const view = new View(100, 100);
  function depth(x: number, y: number, angle: number, z = 0.6, row = 50) {
    view.begin({ x, y, z, angle, pitch: 0, fov: Math.PI / 2 }, map, []);
    renderWorld(view, bank);
    return view.depth[100 * row + 50];
  }
  return { map, depth };
}

it('matches the near face from both sides for rendering, bullets and body collision', () => {
  const { map, depth } = scene('w');
  for (const sign of [-1, 1]) {
    const x = 2 - sign * 0.5;
    expect(depth(x, 2.5, sign === 1 ? 0 : Math.PI)).toBeCloseTo(0.44);
    expect(map.raycast3d(x, 2.5, 0.6, sign, 0, 0, 2)).toBeCloseTo(0.44);
    expect(map.hit.edge).toBe(map.edgeSlot(2, 2, 'w'));
    expect(map.collidesCircle(2 + sign * 0.26, 2.5, 0.22, 0, 0.8)).toBe(true);
    expect(map.collidesCircle(2 + sign * 0.29, 2.5, 0.22, 0, 0.8)).toBe(false);
  }
});

it('draws and blocks the exposed end even when a ray never crosses the center plane', () => {
  const { map, depth } = scene('n');
  expect(depth(1.5, 1.97, 0)).toBeCloseTo(0.5);
  // The floor behind the end must not cover the lower rows of the wall.
  expect(depth(1.5, 1.97, 0, 0.6, 94)).toBeCloseTo(0.5);
  expect(map.raycast3d(1.5, 1.97, 0.6, 1, 0, 0, 2)).toBeCloseTo(0.5);
  expect(map.reachBlocked(1.5, 1.97, 2.2, 1.97, 0.6)).toBe(true);
  expect(depth(1.5, 1.9, 0)).toBeGreaterThan(2);
});

it('supports the body on the thick cap up to the rounded contact at its end', () => {
  const { map } = scene('w', 0.2);
  const space = { floor: 0, ceiling: Infinity };
  // The circle reaches the wall face but not its center plane.
  expect(map.collidesCircle(2.25, 2.5, 0.22, 1, 0.8, space)).toBe(false);
  expect(space.floor).toBe(1);
  expect(map.collidesCircle(2.25, 1.85, 0.22, 1, 0.8, space)).toBe(false);
  expect(space.floor).toBe(1);
  expect(map.collidesCircle(2.25, 1.83, 0.22, 1, 0.8, space)).toBe(false);
  expect(space.floor).toBe(0);
});

it('renders and hits the top cap at the ray-plane intersection', () => {
  const { map, depth } = scene('n', 0.2);
  expect(depth(2.5, 1.5, Math.PI / 2, 1.2, 70)).toBeCloseTo(0.5);
  expect(map.raycast3d(2.5, 1.5, 1.2, 0, 1, -0.4, 2)).toBeCloseTo(0.5);
});

it('keeps a zero-depth option and leaves cutouts and doors unchanged', () => {
  expect(wallThickness({ tex: 'rail', z1: 0.4 })).toBe(0.12);
  expect(scene('n', 0).depth(1.5, 1.97, 0)).toBeGreaterThan(2);
  for (const extra of [{ cutout: true }, { breakable: true }, { door: {} }]) {
    expect(wallThickness({ tex: 'panel', ...extra })).toBe(0);
  }
});
