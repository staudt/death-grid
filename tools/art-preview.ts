/** Dev page: every procedural texture (2x, plus a 2x2 tiling check at 1x) and every prop/particle frame (3x). Served at /tools/art-preview.html */
import { createParticleAtlas } from '../src/game/effects';
import { registerProceduralTextures } from '../src/render/procedural';
import { createPropAtlas } from '../src/render/props';
import type { LoadedAtlas } from '../src/render/sprites';
import { TextureBank } from '../src/render/texture';

const root = document.getElementById('root')!;

function section(title: string): HTMLElement {
  const h = document.createElement('h2');
  h.textContent = title;
  root.appendChild(h);
  const g = document.createElement('div');
  g.className = 'grid';
  root.appendChild(g);
  return g;
}

function makeCanvas(w: number, h: number, scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.style.width = `${w * scale}px`;
  c.style.height = `${h * scale}px`;
  return c;
}

function cell(label: string, ...canvases: HTMLCanvasElement[]): HTMLElement {
  const d = document.createElement('div');
  d.className = 'cell';
  const pair = document.createElement('div');
  pair.className = 'pair';
  for (const c of canvases) pair.appendChild(c);
  const l = document.createElement('div');
  l.className = 'label';
  l.textContent = label;
  d.append(pair, l);
  return d;
}

function toImage(data: Uint32Array, w: number, h: number): ImageData {
  const bytes = new Uint8ClampedArray(data.length * 4);
  bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  return new ImageData(bytes, w, h);
}

// --- textures -------------------------------------------------------------------------------
const bank = new TextureBank();
registerProceduralTextures(bank);
const texGrid = section('Textures');
texGrid.classList.add('opaque');
for (const t of bank.all) {
  if (t.name === 'none') continue;
  const img = toImage(t.data, t.w, t.h);
  const wide = t.w > 128;
  const single = makeCanvas(t.w, t.h, wide ? 1 : 2);
  single.getContext('2d')!.putImageData(img, 0, 0);
  const canvases = [single];
  if (!wide) {
    // 2x2 tile check at 1x to spot seams
    const tiled = makeCanvas(t.w * 2, t.h * 2, 1);
    const tctx = tiled.getContext('2d')!;
    const tmp = makeCanvas(t.w, t.h, 1);
    tmp.getContext('2d')!.putImageData(img, 0, 0);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) tctx.drawImage(tmp, i * t.w, j * t.h);
    canvases.push(tiled);
  }
  texGrid.appendChild(cell(`${t.name} ${t.w}x${t.h} (id ${bank.id(t.name)})`, ...canvases));
}

// --- sprite atlases -------------------------------------------------------------------------
function showAtlas(title: string, at: LoadedAtlas) {
  const grid = section(title);
  const names = new Map<number, string>();
  for (const [anim, a] of Object.entries(at.anims)) a.frames[0].forEach((fi, i) => names.set(fi, a.frames[0].length > 1 ? `${anim}[${i}]` : anim));
  const src = toImage(at.pixels, at.pw, at.ph);
  const sheet = makeCanvas(at.pw, at.ph, 1);
  sheet.getContext('2d')!.putImageData(src, 0, 0);
  at.frames.forEach((f, i) => {
    const c = makeCanvas(f.w, f.h, 3);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    grid.appendChild(cell(`${names.get(i) ?? `#${i}`} ${f.w}x${f.h}`, c));
  });
}

showAtlas('Props (feet at bottom-centre)', createPropAtlas());
showAtlas('Particles / decals', createParticleAtlas());
