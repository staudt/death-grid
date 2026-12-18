import { createBank } from '../src/content/catalog';
import { textures } from '../src/content/procedural';
import { renderWorld } from '../src/render/raycaster';
import { View } from '../src/render/view';
import { GameMap, type LevelData } from '../src/world/map';
import { readFileSync } from 'node:fs';

/** level, x, y, angle, pitch, name, and optionally edges to break first ([x, y, side]). */
export const shots: [string, number, number, number, number, string, [number, number, 'n' | 'w'][]?][] = [
  ['alley', 16.5, 12.5, -Math.PI / 2, 0, 'alley-saferoom'],
  ['alley', 16.5, 6.5, Math.PI / 2, 0, 'alley-outside'],
  ['alley', 5.5, 8.5, -0.9, 0, 'alley-street'],
  ['testbed', 7.5, 6.5, -Math.PI / 2, 0, 'tb-north'],
  ['testbed', 7.5, 6.5, -2.4, 0, 'tb-stairs'],
  ['testbed', 7.5, 6.5, -0.6, -0.15, 'tb-pit'],
  ['testbed', 8.5, 8.5, 2.6, 0, 'tb-covered'],
  ['testbed', 8.35, 6.015, 0, -0.24, 'tb-railing'],
  ['testbed', 12.2, 4.8, -0.35, 0, 'tb-fence'],
  ['testbed', 8.6, 10.5, Math.PI, 0, 'tb-door'],
  ['testbed', 8.6, 10.5, Math.PI, 0, 'tb-door-half'],
  ['testbed', 9.6, 9.3, Math.PI, 0, 'tb-window'],
  ['testbed', 9.6, 9.3, Math.PI, 0, 'tb-window-broken', [[7, 9, 'w']]],
];
const bank = createBank(textures);
export function renderShot([lvl, x, y, ang, pitch, name, breaks]: typeof shots[number], frames = 1) {
  const data = JSON.parse(readFileSync(`src/content/levels/${lvl}.json`, 'utf8')) as LevelData;
  const map = new GameMap(data, bank);
  if (name === 'tb-door-half') map.doors.find((d) => d.edgeSlot === map.edgeSlot(7, 10, 'w'))!.open = 0.5;
  for (const [ex, ey, side] of breaks ?? []) map.breakEdge(map.edgeSlot(ex, ey, side));
  const v = new View(480, 270);
  v.begin({ x, y, angle: ang, pitch, z: 0.6, fov: Math.PI / 2 }, map, []);
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) renderWorld(v, bank);
  return { view: v, ms: (performance.now() - t0) / frames };
}
