/** Standalone sprite atlas previewer (plain DOM + canvas). Served by `npm run dev` at /tools/sprites/preview.html */
import type { SpriteAtlas } from '../../src/assets/atlas';

const SCALE = 3;
const ROTATE_MS = 450;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const atlasSel = $<HTMLSelectElement>('atlas');
const animSel = $<HTMLSelectElement>('anim');
const dirRow = $('dirRow');
const dirInput = $<HTMLInputElement>('dir');
const dirVal = $('dirVal');
const rotate = $<HTMLInputElement>('rotate');
const anchorBox = $<HTMLInputElement>('anchor');
const playBox = $<HTMLInputElement>('play');
const info = $('info');
const canvas = $<HTMLCanvasElement>('view');
const ctx = canvas.getContext('2d')!;

let atlas: SpriteAtlas | null = null;
let image: HTMLImageElement | null = null;
let frameIdx = 0;
let lastFrameTime = 0;
let lastRotate = 0;
// canvas layout: anchor point and extents shared by every frame, so jitter is visible
let ox = 0,
  oy = 0;

async function loadAtlas(name: string): Promise<void> {
  const res = await fetch(`/sprites/${name}.json`);
  if (!res.ok) {
    info.textContent = `Could not load /sprites/${name}.json (run npm run sprites)`;
    return;
  }
  atlas = (await res.json()) as SpriteAtlas;
  image = new Image();
  image.src = `/sprites/${atlas.image}`;
  await image.decode();

  const fs = atlas.frames;
  const left = Math.max(...fs.map((f) => f.ax)) + 8;
  const right = Math.max(...fs.map((f) => f.w - f.ax)) + 8;
  const top = Math.max(...fs.map((f) => f.ay)) + 8;
  const bottom = Math.max(...fs.map((f) => f.h - f.ay)) + 8;
  ox = left;
  oy = top;
  canvas.width = (left + right) * SCALE;
  canvas.height = (top + bottom) * SCALE;

  animSel.innerHTML = '';
  for (const [n, a] of Object.entries(atlas.anims)) {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = `${n} (${a.frames[0].length}f @ ${a.fps}fps${a.loop ? ' loop' : ''}${a.frames.length > 1 ? `, ${a.frames.length} dirs` : ''})`;
    animSel.appendChild(o);
  }
  dirRow.classList.toggle('hidden', atlas.directions <= 1);
  dirInput.max = String(Math.max(0, atlas.directions - 1));
  dirInput.value = '0';
  dirVal.textContent = '0';
  frameIdx = 0;
}

function currentFrames(): number[] {
  if (!atlas) return [];
  const a = atlas.anims[animSel.value];
  if (!a) return [];
  const d = Math.min(Number(dirInput.value), a.frames.length - 1);
  return a.frames[d];
}

function step(delta: number): void {
  const list = currentFrames();
  if (list.length === 0) return;
  frameIdx = (frameIdx + delta + list.length) % list.length;
}

function draw(): void {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!atlas || !image) return;
  const list = currentFrames();
  if (list.length === 0) return;
  const idx = list[frameIdx % list.length];
  const f = atlas.frames[idx];
  ctx.drawImage(image, f.x, f.y, f.w, f.h, (ox - f.ax) * SCALE, (oy - f.ay) * SCALE, f.w * SCALE, f.h * SCALE);
  if (anchorBox.checked) {
    ctx.strokeStyle = 'rgba(255,0,0,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox * SCALE - 10, oy * SCALE + 0.5);
    ctx.lineTo(ox * SCALE + 10, oy * SCALE + 0.5);
    ctx.moveTo(ox * SCALE + 0.5, oy * SCALE - 10);
    ctx.lineTo(ox * SCALE + 0.5, oy * SCALE + 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,0,0.6)';
    ctx.strokeRect((ox - f.ax) * SCALE + 0.5, (oy - f.ay) * SCALE + 0.5, f.w * SCALE, f.h * SCALE);
  }
  const a = atlas.anims[animSel.value];
  info.textContent =
    `frame ${frameIdx + 1}/${list.length} (atlas #${idx})\n` +
    `rect ${f.x},${f.y} ${f.w}x${f.h}\nanchor ${f.ax},${f.ay}\n` +
    `dir ${dirInput.value}  refHeight ${atlas.refHeight}  fps ${a?.fps}`;
}

function tick(t: number): void {
  if (atlas) {
    const a = atlas.anims[animSel.value];
    if (a && playBox.checked) {
      const dt = 1000 / Math.max(1, a.fps);
      if (t - lastFrameTime >= dt) {
        lastFrameTime = t;
        const n = currentFrames().length;
        if (a.loop || frameIdx < n - 1) step(1);
        else if (!a.loop) frameIdx = 0; // one-shot: restart so it keeps previewing
      }
    }
    if (rotate.checked && atlas.directions > 1 && t - lastRotate >= ROTATE_MS) {
      lastRotate = t;
      dirInput.value = String((Number(dirInput.value) + 1) % atlas.directions);
    }
  }
  dirVal.textContent = dirInput.value;
  draw();
  requestAnimationFrame(tick);
}

atlasSel.addEventListener('change', () => void loadAtlas(atlasSel.value));
animSel.addEventListener('change', () => (frameIdx = 0));
dirInput.addEventListener('input', () => (frameIdx = frameIdx % Math.max(1, currentFrames().length)));
$('prev').addEventListener('click', () => {
  playBox.checked = false;
  step(-1);
});
$('next').addEventListener('click', () => {
  playBox.checked = false;
  step(1);
});

void loadAtlas(atlasSel.value).then(() => requestAnimationFrame(tick));
