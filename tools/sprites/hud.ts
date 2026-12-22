import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** Inventory icons and world pickups share the same transparent side views. */
export async function itemArt(root: string, index: number, size: number) {
  const items = sharp(join(root, 'assets/sheets/hud-items.png'));
  const { width, height } = await items.metadata();
  const w = Math.floor(width / 4);
  const h = Math.floor(height / 2);
  const cell = await items.extract({ left: index % 4 * w, top: Math.floor(index / 4) * h, width: w, height: h })
    .png().toBuffer();
  return sharp(cell).trim({ threshold: 20 }).resize(size, size, { fit: 'inside' });
}

/** The HUD uses fixed cells for the face and tightly cropped individual inventory icons. */
export async function extractHud(root: string) {
  const source = join(root, 'assets/sheets');
  const out = join(root, 'public/sprites/hud');
  mkdirSync(out, { recursive: true });
  // Align the eyes and chin of the wider damage portraits with the original expressions.
  const base = await sharp(join(source, 'hud-portrait.png')).resize(192, 192)
    .extend({ bottom: 64 }).png().toBuffer();
  const damage = sharp(join(source, 'hud-damage.png'));
  const frames = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const input = await damage.clone()
      .extract({ left: col * 512 + 42, top: row * 512 + 1, width: 448, height: 448 })
      .resize(64, 64).png().toBuffer();
    return { input, left: col * 64, top: (row + 2) * 64 };
  }));
  await sharp(base).composite(frames).png({ palette: true }).toFile(join(out, 'portrait.png'));

  // A faint, tileable grain over the metal backing, stable between builds.
  const grain = Buffer.alloc(64 * 64 * 4);
  let seed = 123;
  for (let i = 0; i < grain.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grain.fill(seed >>> 31 ? 255 : 0, i, i + 3);
    grain[i + 3] = seed >>> 31 ? seed & 3 : seed & 31;
  }
  await sharp(grain, { raw: { width: 64, height: 64, channels: 4 } })
    .png({ palette: true }).toFile(join(out, 'steel.png'));

  const names = ['melee', 'revolver', 'shotgun', 'smg', 'cross', 'shield', 'bullet', 'shell'];
  for (const [i, name] of names.entries()) {
    const icon = await itemArt(root, i, i < 4 ? 48 : 32);
    await icon.png({ palette: true }).toFile(join(out, name + '.png'));
  }
}
