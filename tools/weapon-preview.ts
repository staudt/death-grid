/**
 * Dev harness: renders the weapon viewmodel over a flat background (no world).
 * Open /tools/weapon-preview.html. Hash flags: #fire #aim #walk #sprint #reload #weapon=smg #h=360 #w=640
 * Console/automation: window.wp.press('fire' | 'reload' | 'slot2' ...), window.wp.hold('aim', true), window.wp.walk(true)
 */
import { makeRng } from '../src/core/rng';
import { Player } from '../src/game/player';
import type { GameContext } from '../src/game/types';
import { Weapons } from '../src/game/weapons';
import { loadAtlas, type LoadedAtlas } from '../src/render/sprites';
import { View } from '../src/render/view';
import type { GameMap } from '../src/world/map';
import type { Input } from '../src/input/input';

const params = new URLSearchParams(location.hash.slice(1));
const W = Number(params.get('w') ?? 640);
const H = Number(params.get('h') ?? 360);

const atlases = new Map<string, LoadedAtlas>();
try {
  atlases.set('shotgun', await loadAtlas('/', 'shotgun'));
} catch (e) {
  console.warn('shotgun atlas missing - run npm run sprites', e);
}

atlases.set('machete', await loadAtlas('/', 'machete'));
atlases.set('revolver', await loadAtlas('/', 'revolver'));
atlases.set('smg', await loadAtlas('/', 'smg'));

const counters = { kick: 0, shake: 0, shells: 0, lights: 0, sfx: [] as string[] };
const player = new Player();
const fakeMap = {
  hit: { kind: 'none' },
  raycast3d: (_x: number, _y: number, _z: number, _dx: number, _dy: number, _slope: number, max: number) => max,
} as unknown as GameMap;
const ctx = {
  map: fakeMap,
  player,
  time: 0,
  rng: makeRng(7),
  atlases,
  actors: [],
  effects: { tracers: { add() {} }, blood() {}, impact() {}, bloodPool() {}, shell: () => counters.shells++, update() {}, collectSprites() {} },
  sfx: {
    play: (n: string) => counters.sfx.push(n),
    setListener() {},
    setAmbience() {},
    setVolume() {},
    unlock() {},
  },
  hud: { hitMarker() {}, damageFrom() {}, announce() {}, feed() {} },
  post: {},
  addLight: () => counters.lights++,
  shake: () => counters.shake++,
  kick: () => counters.kick++,
  damagePlayer() {},
  onKill() {},
} as unknown as GameContext;

// fake input
const down = new Set<string>();
const releasedSet = new Set<string>();
const pressedSet = new Set<string>();
const input = {
  isDown: (a: string) => down.has(a),
  released: (a: string) => releasedSet.has(a),
  pressed: (a: string) => pressedSet.has(a),
} as unknown as Input;

const weapons = new Weapons(ctx);
const view = new View(W, H);
const cam = { x: 2, y: 2, angle: 0, pitch: 0, z: 0.5, fov: Math.PI / 2 };
view.begin(cam, fakeMap, []);

const canvas = document.getElementById('c') as HTMLCanvasElement;
canvas.width = W * 2;
canvas.height = H * 2;
canvas.style.width = `${W * 2}px`;
canvas.style.height = `${H * 2}px`;
const g = canvas.getContext('2d')!;
g.imageSmoothingEnabled = false;
const off = document.createElement('canvas');
off.width = W;
off.height = H;
const og = off.getContext('2d')!;
const img = og.createImageData(W, H);
const img32 = new Uint32Array(img.data.buffer);

let walking = false;
let sprinting = false;
let mouseSwayT = 0;
let swayOn = false;

function apply() {
  player.sprinting = sprinting;
  player.speedFrac = sprinting ? 1 : walking ? 0.62 : 0;
}

const api = {
  press(a: string) {
    const gun = ({ slot2: 'pistol', slot3: 'shotgun', slot4: 'smg' } as Record<string, string>)[a];
    if (gun && !weapons.has(gun)) weapons.give(gun);
    releasedSet.add(a);
    pressedSet.add(a);
  },
  hold(a: string, on: boolean) {
    if (on && !down.has(a)) pressedSet.add(a);
    if (on) down.add(a);
    else if (down.delete(a)) releasedSet.add(a);
    refresh();
  },
  walk(on: boolean) {
    walking = on;
    apply();
    refresh();
  },
  sprint(on: boolean) {
    sprinting = on;
    apply();
    refresh();
  },
  sway(on: boolean) {
    swayOn = on;
  },
  weapons,
  counters,
};
(window as unknown as { wp: typeof api }).wp = api;

// UI
const bar = document.getElementById('bar')!;
const toggles: Record<string, HTMLButtonElement> = {};
function btn(label: string, fn: () => void, key?: string) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = fn;
  bar.appendChild(b);
  if (key) toggles[key] = b;
}
btn('Fire', () => api.press('fire'));
btn('Hold fire', () => api.hold('fire', !down.has('fire')), 'fire');
btn('Reload', () => api.press('reload'));
btn('Inspect (I)', () => api.press('inspect'));
window.addEventListener('keydown', e => {
  if (e.code === 'KeyI' && !e.repeat) api.press('inspect');
});
btn('Aim / Block', () => api.hold('aim', !down.has('aim')), 'aim');
btn('Walk', () => api.walk(!walking), 'walk');
btn('Sprint', () => api.sprint(!sprinting), 'sprint');
btn('Sway', () => api.sway(!swayOn), 'sway');
btn('1 machete', () => api.press('slot1'));
btn('2 .38 revolver', () => api.press('slot2'));
btn('3 shotgun', () => api.press('slot3'));
btn('4 smg', () => api.press('slot4'));
btn('reset', () => weapons.reset());
function refresh() {
  toggles.fire.classList.toggle('on', down.has('fire'));
  toggles.aim.classList.toggle('on', down.has('aim'));
  toggles.walk.classList.toggle('on', walking);
  toggles.sprint.classList.toggle('on', sprinting);
  toggles.sway.classList.toggle('on', swayOn);
}

// hash flags
if (params.has('weapon')) {
  api.press(`slot${{ machete: 1, pistol: 2, revolver: 2, shotgun: 3, smg: 4 }[params.get('weapon')!] ?? 3}`);
}
if (params.has('aim')) api.hold('aim', true);
if (params.has('walk')) api.walk(true);
if (params.has('sprint')) api.sprint(true);
if (params.has('fire')) api.press('fire');
if (params.has('reload')) api.press('reload');

const BG_TOP = 0xff1c1612; // ABGR
const BG_BOT = 0xff2a241f;
const info = document.getElementById('info')!;
let last = performance.now();
let frameN = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  frameN++;

  if (walking || sprinting) {
    player.bobPhase += dt * (5 + (sprinting ? 4.8 : 3) * 1.6);
    player.bobAmount = sprinting ? 1.4 : 1;
  } else player.bobAmount = 0;
  if (swayOn) {
    mouseSwayT += dt;
    weapons.addSway(Math.sin(mouseSwayT * 3) * 30, Math.cos(mouseSwayT * 2) * 8);
  }
  weapons.setLight([0.7, 0.62, 0.55]);

  weapons.update(dt, input);
  pressedSet.clear();
  releasedSet.clear();

  view.begin(cam, fakeMap, []);
  const buf = view.buf;
  const horizon = H >> 1;
  for (let y = 0; y < H; y++) buf.fill(y < horizon ? BG_TOP : BG_BOT, y * W, (y + 1) * W);
  // crosshair + center lines so barrel direction is easy to judge
  const cx = W >> 1;
  for (let i = -4; i <= 4; i++) {
    buf[horizon * W + cx + i] = 0xff40ff40;
    buf[(horizon + i) * W + cx] = 0xff40ff40;
  }
  weapons.render(view, player, dt);
  img32.set(buf);
  og.putImageData(img, 0, 0);
  g.drawImage(off, 0, 0, W * 2, H * 2);

  const h = weapons.hud();
  info.textContent =
    `${h.weapons.map((w) => (w.active ? `[${w.slot} ${w.name}]` : w.owned ? ` ${w.slot} ${w.name} ` : '')).join('')}\n` +
    `mag ${h.ammoMag}  reserve ${h.ammoReserve} ${h.ammoType}  reloading=${h.reloading} low=${h.lowAmmo}  aim=${weapons.aim.toFixed(2)} spread=${weapons.spread.toFixed(3)}\n` +
    `kicks ${counters.kick} shakes ${counters.shake} shells ${counters.shells} lights ${counters.lights}  last sfx: ${counters.sfx.slice(-4).join(',')}`;
  (window as unknown as { __frames: number }).__frames = frameN;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
