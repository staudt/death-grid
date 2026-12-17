import sharp from 'sharp';
import { registerProceduralTextures } from '../src/render/procedural';
import { renderWorld } from '../src/render/raycaster';
import { TextureBank } from '../src/render/texture';
import { View } from '../src/render/view';
import { GameMap, type LevelData } from '../src/world/map';
import { mkdirSync, readFileSync } from 'node:fs';

/** Renders fixed views of the levels to PNG without a browser: npm run snap [outDir]. Prints ms per frame. */
const out = process.argv[2] ?? 'tools/snap-out';
mkdirSync(out, { recursive: true });
const shots: [string, number, number, number, number, string][] = [
  ['alley', 16.5, 12.5, -Math.PI / 2, 0, 'alley-saferoom'],
  ['alley', 16.5, 6.5, Math.PI / 2, 0, 'alley-outside'],
  ['alley', 5.5, 8.5, -0.9, 0, 'alley-street'],
  ['testbed', 7.5, 6.5, -Math.PI / 2, 0, 'tb-north'],
  ['testbed', 7.5, 6.5, -2.4, 0, 'tb-stairs'],
  ['testbed', 7.5, 6.5, -0.6, -0.15, 'tb-pit'],
  ['testbed', 8.5, 8.5, 2.6, 0, 'tb-covered'],
  ['testbed', 12.2, 4.8, -0.35, 0, 'tb-fence'],
];
const bank = new TextureBank();
registerProceduralTextures(bank);
for (const [lvl, x, y, ang, pitch, name] of shots) {
  const data = JSON.parse(readFileSync(`src/world/levels/${lvl}.json`, 'utf8')) as LevelData;
  const map = new GameMap(data, bank);
  const v = new View(480, 270);
  v.begin({ x, y, angle: ang, pitch, z: 0.6, fov: Math.PI / 2 }, map, []);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) renderWorld(v, bank);
  const ms = (performance.now() - t0) / 20;
  await sharp(Buffer.from(v.buf.buffer), { raw: { width: v.W, height: v.H, channels: 4 } }).png().toFile(`${out}/${name}.png`);
  console.log(name, ms.toFixed(2), 'ms');
}
