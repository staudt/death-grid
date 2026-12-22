import { pack } from '../src/content';
import { propLights, propSprite } from '../src/content/props';
import type { EnemyName } from '../src/game/roster';
import { renderWorld } from '../src/render/raycaster';
import { loadAtlas, renderSprites, type WorldSprite } from '../src/render/sprites';
import type { TextureBank } from '../src/render/texture';
import { View } from '../src/render/view';
import { type DynamicLight, GameMap } from '../src/world/map';

// Keep just the front idle pose after loading the first preview of each enemy.
const portraits = new Map<EnemyName, Promise<string>>();

async function idlePortrait(name: EnemyName) {
  const atlas = await loadAtlas(import.meta.env.BASE_URL, name === 'bruiser' ? 'bruiser-carry' : name + '-combat');
  const frame = atlas.frames[atlas.anims.idle.frames[0][0]];
  const canvas = document.createElement('canvas');
  canvas.width = frame.w;
  canvas.height = frame.h;
  const pixels = new Uint8ClampedArray(atlas.pixels.buffer as ArrayBuffer);
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, atlas.pw, atlas.ph), -frame.x, -frame.y);
  return canvas.toDataURL();
}

export function enemyPortrait(name: EnemyName) {
  const img = new Image();
  img.alt = name + ' preview';
  if (!portraits.has(name)) portraits.set(name, idlePortrait(name));
  portraits.get(name)!.then(url => { img.src = url; }).catch(() => {
    portraits.delete(name);
    img.alt = 'Preview unavailable';
  });
  return img;
}

export async function createPreview(canvas: HTMLCanvasElement, bank: TextureBank, onMove: () => void) {
  const view = new View(480, 270);
  const pixels = new ImageData(new Uint8ClampedArray(view.buf.buffer as ArrayBuffer), view.W, view.H);
  const ctx = canvas.getContext('2d')!;
  const atlas = await loadAtlas(import.meta.env.BASE_URL, 'props');
  const cam = { x: 0, y: 0, z: 0.6, pitch: 0, angle: 0, fov: Math.PI / 2 };
  let map: GameMap;
  let sprites: WorldSprite[] = [];
  let lights: DynamicLight[] = [];
  let timer: number | undefined;
  let pending: GameMap | undefined;
  function render() {
    if (!map || !canvas.clientWidth) return;
    if (pending) {
      const next = pending;
      pending = undefined;
      const extra = propLights(next.data.entities, pack.props);
      map = extra.length ? new GameMap({ ...next.data, lights: [...next.data.lights, ...extra] }, bank) : next;
      lights = map.flickerLights.map((l) => ({
        x: l.x, y: l.y, radius: l.radius,
        r: l.color[0] * l.intensity, g: l.color[1] * l.intensity, b: l.color[2] * l.intensity,
      }));
    }
    view.begin(cam, map, lights);
    renderWorld(view, bank);
    renderSprites(view, sprites);
    ctx.putImageData(pixels, 0, 0);
  }
  function jump(x: number, y: number, angle = cam.angle) {
    Object.assign(cam, { x, y, angle, pitch: 0, z: map.floorAt(x, y) + 0.6 });
    render();
  }
  function update(next: GameMap, reset = false) {
    map = next;
    sprites = [];
    pending = next;
    for (const e of map.entities) {
      const name = String(e.name);
      const info = pack.props[name];
      if ((e.type !== 'pickup' && e.type !== 'prop') || !info) continue;
      sprites.push(propSprite(atlas, info, name, e.x, e.y, 0, map.floorAt(e.x, e.y)));
    }
    const start = map.entities.find((e) => e.type === 'player_start');
    clearTimeout(timer);
    if (reset && start) jump(start.x, start.y, start.angle ?? 0);
    else timer = window.setTimeout(render, 90);
  }

  const keys = new Set<string>();
  let last = 0;
  let frame = 0;
  function move(now: number) {
    frame = 0;
    if (!keys.size) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
    cam.angle += axis('ArrowRight', 'ArrowLeft') * dt * 2;
    const f = axis('KeyW', 'KeyS') * dt * 3;
    const s = axis('KeyD', 'KeyA') * dt * 3;
    const c = Math.cos(cam.angle);
    const t = Math.sin(cam.angle);
    cam.x = Math.max(0.01, Math.min(map.w - 0.01, cam.x + f * c - s * t));
    cam.y = Math.max(0.01, Math.min(map.h - 0.01, cam.y + f * t + s * c));
    cam.z += axis('KeyE', 'KeyQ') * dt * 2;
    render();
    onMove();
    frame = requestAnimationFrame(move);
  }
  canvas.onkeydown = (e) => {
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(move);
    }
  };
  canvas.onkeyup = (e) => keys.delete(e.code);
  canvas.onblur = () => keys.clear();
  canvas.onpointerdown = (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    cam.angle += e.movementX * 0.008;
    cam.pitch = Math.max(-0.5, Math.min(0.5, cam.pitch - e.movementY * 0.005));
    render();
    onMove();
  };
  return { cam, update, jump, render };
}
