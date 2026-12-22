import { favelaSheets } from '../src/content/favela';
import sharp, { type Sharp } from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';

const out = 'public/textures/';
const manifest = out + 'index.json';
const names = new Set<string>(JSON.parse(readFileSync(manifest, 'utf8')));

async function save(name: string, image: Sharp) {
  const id = 'favela_' + name;
  await image.png().toFile(out + id + '.png');
  names.add(id);
}

async function sheet(file: string, columns: number, tiles: string[]) {
  const size = 1254 / columns;
  for (const [i, name] of tiles.entries()) {
    const left = i % columns * size;
    const top = Math.floor(i / columns) * size;
    // Crop to five complete repeats of the star motif along each axis.
    const span = name === 'star_tile' ? 391 : size - 4;
    const tile = sharp('assets/favela/' + file + '.png')
      .extract({ left: left + 2, top: top + 2, width: span, height: span })
      .resize(128, 128).sharpen();
    await save(name, tile);
  }
}

for (const [file, rows] of Object.entries(favelaSheets)) {
  await sheet(file, rows.length, rows.flatMap(row => row.slice(1)));
}

// Quarter-height risers sample successive bands of the same wall texture.
const riser = await sharp(out + 'favela_concrete.png').removeAlpha().raw().toBuffer();
for (let i = 0; i < riser.length; i++) {
  const row = Math.floor(i / (128 * 3)) % 32;
  const gain = row < 3 ? 1.55 : row < 6 || row > 28 ? 0.4 : 0.78;
  riser[i] = Math.min(255, Math.round(riser[i] * gain));
}
await save('riser', sharp(riser, { raw: { width: 128, height: 128, channels: 3 } }));

// Both panoramas include 32 extra columns to blend across the wrap.
async function panorama(name: string, source: Sharp) {
  const sky = await source.removeAlpha().raw().toBuffer();
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 32; x++) {
      for (let c = 0; c < 3; c++) {
        const i = (y * 2080 + x) * 3 + c;
        sky[i] = Math.round((sky[i] * x + sky[i + 2048 * 3] * (32 - x)) / 32);
      }
    }
  }
  await sharp(sky, { raw: { width: 2080, height: 512, channels: 3 } })
    .extract({ left: 0, top: 0, width: 2048, height: 512 })
    .png({ palette: true }).toFile(out + name + '.png');
  names.add(name);
}

// Widen the night panorama without stretching the moon.
await panorama('favela_sky', sharp('assets/favela/sky.png').resize(1536, 512)
  .extend({ left: 144, right: 400, extendWith: 'mirror' }));
// Keep the original texture ID for levels authored before the daylight artwork.
await panorama('sky_night', sharp('assets/favela/daylight.png').resize(2080, 512, { fit: 'fill' }));
writeFileSync(manifest, JSON.stringify([...names], null, 2) + '\n');
