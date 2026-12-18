import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { renderShot, shots } from './scenes';

/** Renders fixed views of the levels to PNG without a browser: npm run snap [outDir]. Prints ms per frame. */
const out = process.argv[2] ?? 'tools/snap-out';
mkdirSync(out, { recursive: true });
for (const shot of shots) {
  const name = shot[5];
  const { view: v, ms } = renderShot(shot, 20);
  await sharp(Buffer.from(v.buf.buffer), { raw: { width: v.W, height: v.H, channels: 4 } }).png().toFile(`${out}/${name}.png`);
  console.log(name, ms.toFixed(2), 'ms');
}
