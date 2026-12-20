/**
 * Dev harness for the HUD + menus. Open /tools/ui-preview.html
 * Hash selects a view: #hud #hud-low #hud-hurt #hud-streak #title #pause #settings #gameover #victory
 * Add ?clean to hide the dev button column.
 */
import type { GameMap } from '../src/world/map';
import alley from '../src/content/levels/alley.json';
import { loadSettings } from '../src/game/settings';
import { Hud, type HudState } from '../src/ui/hud';
import { drawPortrait, PORTRAIT_SIZE, type PortraitPose } from '../src/ui/portrait';
import { Menus, type MenuScreen } from '../src/ui/menus';

const app = document.getElementById('app')!;
const hud = new Hud(app);
const menus = new Menus(app, loadSettings(), {
  onStart: () => menus.show(null),
  onResume: () => menus.show(null),
  onRestart: () => menus.show(null),
  onSettingsChanged: (s) => console.log('settings', s),
});

// Fake GameMap built from the alley level rows (walls = any non-open, non-door glyph).
const rows = alley.rows;
const w = Math.max(...rows.map((r) => r.length));
const h = rows.length;
const legend = alley.legend as Record<string, { wall?: string; door?: unknown }>;
const wall = new Uint16Array(w * h);
const doorAt = new Int16Array(w * h).fill(-1);
const doors: { cx: number; cy: number; planeY: boolean; key?: string }[] = [];
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const d = legend[rows[y][x]];
    if (d?.door) {
      doorAt[y * w + x] = doors.length;
      doors.push({ cx: x, cy: y, planeY: true });
    } else if (d?.wall) wall[y * w + x] = 1;
  }
hud.setMap({ w, h, wall, doorAt, doors } as unknown as GameMap);

const state: HudState = {
  health: 100,
  armor: 50,
  ammoMag: 8,
  ammoReserve: 32,
  ammoType: 'SHELLS',
  weapons: [
    { slot: 1, name: 'Pistol', owned: true, active: false },
    { slot: 2, name: 'Shotgun', owned: true, active: true },
    { slot: 3, name: 'SMG', owned: true, active: false },
    { slot: 4, name: 'Rifle', owned: false, active: false },
    { slot: 5, name: 'Grenade', owned: true, active: false, count: 3 },
    { slot: 6, name: 'Machete', owned: true, active: false },
  ],
  objective: { title: 'Hold the Safe Room', detail: 'Waves: 3 / 5' },
  keys: ['red', 'yellow'],
  score: 1250,
  kills: 12,
  reloading: false,
  lowAmmo: false,
  player: { x: 11.5, y: 12.5, angle: -Math.PI / 2 },
  enemies: [],
  interactHint: '[E] Open door',
};

let spin = true;
let t = 0;
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  t += dt;
  if (spin) state.player.angle = -Math.PI / 2 + Math.sin(t * 0.5) * 0.9;
  state.enemies = [];
  for (let i = 0; i < 7; i++) {
    const a = t * 0.3 + i * 0.9;
    state.enemies.push({ x: state.player.x + Math.cos(a) * (2 + i * 0.9), y: state.player.y + Math.sin(a * 1.3) * (2 + i * 0.5) - 1 });
  }
  hud.setSpread(6 + (Math.sin(t * 2) + 1) * 3);
  hud.update(state, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* --------------------------- dev buttons --------------------------- */
const actions: Record<string, () => void> = {
  hit: () => hud.hitMarker(false, false),
  headshot: () => hud.hitMarker(false, true),
  kill: () => { hud.hitMarker(true, false); state.kills++; },
  'kill+head': () => { hud.hitMarker(true, true); state.kills++; },
  'dmg front': () => { hud.damageFrom(state.player.angle); state.health = Math.max(1, state.health - 8); },
  'dmg right': () => { hud.damageFrom(state.player.angle + Math.PI / 2); state.health = Math.max(1, state.health - 8); },
  'dmg behind': () => { hud.damageFrom(state.player.angle + Math.PI); state.health = Math.max(1, state.health - 8); },
  'dmg left': () => { hud.damageFrom(state.player.angle - Math.PI / 2); state.health = Math.max(1, state.health - 8); },
  announce: () => hud.announce('WAVE 3', 'Hold the safe room', 3),
  feed: () => hud.feed(['+12 SHELLS', '+25 HEALTH', '+ARMOR', 'RED KEY'][Math.floor(Math.random() * 4)]),
  'hp 100': () => (state.health = 100),
  'hp 70': () => (state.health = 70),
  'hp 50': () => (state.health = 50),
  'hp 30': () => (state.health = 30),
  'hp 15': () => (state.health = 15),
  'hp 0': () => (state.health = 0),
  reload: () => (state.reloading = !state.reloading),
  'low ammo': () => { state.lowAmmo = !state.lowAmmo; state.ammoMag = state.lowAmmo ? 1 : 8; },
  'no hint': () => (state.interactHint = state.interactHint ? undefined : '[E] Open door'),
  'stop spin': () => (spin = !spin),
};
const screens: MenuScreen[] = ['title', 'pause', 'settings', 'gameover', 'victory'];

if (!location.search.includes('clean')) {
  const dev = document.createElement('div');
  dev.id = 'dev';
  const add = (label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    dev.appendChild(b);
  };
  for (const [k, fn] of Object.entries(actions)) add(k, fn);
  dev.appendChild(document.createElement('hr'));
  for (const s of screens) add(`menu: ${s}`, () => applyView(s));
  add('menu: none', () => applyView('hud'));
  document.body.appendChild(dev);
}

const STATS = { wave: 4, kills: 87, score: 12450, time: 523 };
function applyView(view: string) {
  const name = view.replace('#', '');
  if ((screens as string[]).includes(name)) menus.show(name as MenuScreen, STATS);
  else menus.show(null);
  hud.setVisible(!(screens as string[]).includes(name) || name === 'pause');
  if (name === 'hud-low') { state.health = 18; state.lowAmmo = true; state.ammoMag = 1; state.armor = 12; }
  if (name === 'hud-hurt') { state.health = 35; setTimeout(() => { actions['dmg right'](); actions['dmg behind'](); actions.hit(); }, 300); }
  if (name === 'hud-streak') { state.kills += 3; }
  if (name.startsWith('hud')) {
    actions.announce();
    actions.feed();
    setTimeout(actions.feed, 100);
    setTimeout(actions.feed, 200);
    setTimeout(() => hud.hitMarker(true, true), 400);
  }
}
window.addEventListener('hashchange', () => applyView(location.hash));
applyView(location.hash || '#hud');
(window as unknown as Record<string, unknown>).preview = { hud, menus, state, actions };

/* #faces: portrait gallery at 3x */
if (location.hash === '#faces') {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;background:#222;z-index:50;display:flex;flex-wrap:wrap;gap:10px;padding:10px;align-content:flex-start';
  const poses: PortraitPose[] = [];
  for (let d = 0; d < 5; d++) poses.push({ damage: d, look: 0, expr: 'neutral', dead: false });
  poses.push({ damage: 0, look: -1, expr: 'neutral', dead: false }, { damage: 0, look: 1, expr: 'neutral', dead: false });
  poses.push({ damage: 0, look: 0, expr: 'pain', dead: false }, { damage: 2, look: 0, expr: 'pain', dead: false });
  poses.push({ damage: 0, look: 0, expr: 'grin', dead: false }, { damage: 3, look: 0, expr: 'grin', dead: false });
  poses.push({ damage: 4, look: 0, expr: 'neutral', dead: true });
  for (const p of poses) {
    const c = document.createElement('canvas');
    c.width = c.height = PORTRAIT_SIZE;
    c.style.cssText = 'width:192px;height:192px;image-rendering:pixelated';
    drawPortrait(c.getContext('2d')!, p);
    wrap.appendChild(c);
  }
  document.body.appendChild(wrap);
}
