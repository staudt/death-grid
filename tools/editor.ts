import { pack } from '../src/content';
import { createBank } from '../src/content/catalog';
import { applyTextureOverrides } from '../src/assets/overrides';
import { toV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { drawGrid, type GridView } from './editorGrid';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const bank = createBank(pack.textures);
const canvas = el<HTMLCanvasElement>('grid');
const picker = el<HTMLSelectElement>('level');
const details = el('details');
const filter = el<HTMLInputElement>('filter');
const view: GridView = { x: 0, y: 0, scale: 32, col: 0, row: 0, heights: false, markers: true };
let map: GameMap;
const thumbs = new Map<string, string>();

function thumbnail(name: string) {
  if (!thumbs.has(name)) {
    const tex = bank.get(bank.id(name));
    const tile = document.createElement('canvas');
    tile.width = tex.w;
    tile.height = tex.h;
    const ctx = tile.getContext('2d')!;
    const pixels = ctx.createImageData(tex.w, tex.h);
    new Uint32Array(pixels.data.buffer).set(tex.data);
    ctx.putImageData(pixels, 0, 0);
    thumbs.set(name, tile.toDataURL());
  }
  const img = new Image();
  img.alt = '';
  img.src = thumbs.get(name)!;
  return img;
}

function heading(parent: HTMLElement, text: string, tag = 'h2') {
  const title = document.createElement(tag);
  title.textContent = text;
  parent.append(title);
}

function line(parent: HTMLElement, label: string, value: string, image?: string) {
  const row = document.createElement('div');
  row.className = 'row';
  if (image) row.append(thumbnail(image));
  const text = document.createElement('div');
  text.className = 'value';
  text.textContent = value;
  row.append(label, text);
  parent.append(row);
}

function catalog() {
  const results = el('results');
  results.replaceChildren();
  const matches = (name: string) => name.includes(filter.value.trim().toLowerCase());
  for (const [name, texture] of Object.entries(pack.textures)) {
    if (matches(name)) line(results, texture.category, name, name);
  }
  for (const type of pack.entities) if (matches(type)) line(results, 'entity', type);
  for (const name of Object.keys(pack.props)) if (matches(name)) line(results, 'prop', name);
  if (!results.childElementCount) results.textContent = 'No matches';
}

function showCatalog(open: boolean) {
  details.hidden = open;
  el('catalog').hidden = !open;
  el('inspect').setAttribute('aria-pressed', String(!open));
  el('browse').setAttribute('aria-pressed', String(open));
  if (open) catalog();
}

const height = (z: number) => z === Infinity ? 'Open sky' : String(+z.toFixed(3));

function inspect() {
  const { col: x, row: y } = view;
  const i = map.idx(x, y);
  const cell = map.data.rows[y][x] ?? ' ';
  const add = (label: string, value: string) => line(details, label, value);
  const material = (label: string, id: number) => {
    if (!id) return;
    const name = bank.get(id).name;
    line(details, label, name, name);
  };
  details.replaceChildren();
  heading(details, 'Cell ' + x + ', ' + y, 'h1');
  heading(details, 'Geometry');
  add('Brush', cell === ' ' ? 'Space' : cell);
  add('Floor', height(map.floorZ[i]));
  add('Ceiling', height(map.ceilZ[i]));
  if (map.ceilZ[i] !== Infinity) add('Clearance', height(Math.max(0, map.ceilZ[i] - map.floorZ[i])));
  heading(details, 'Materials');
  material('Floor', map.floor[i]);
  material('Ceiling', map.ceil[i]);
  material('Side', map.sideLo[i]);
  if (map.sideHi[i] !== map.sideLo[i]) material('Upper side', map.sideHi[i]);
  if (map.doorAt[i] >= 0) material('Door', map.doors[map.doorAt[i]].tex);

  // South and east edges belong to the neighboring cell.
  const slots = {
    North: map.edgeSlot(x, y, 'n'), East: map.edgeSlot(x + 1, y, 'w'),
    South: map.edgeSlot(x, y + 1, 'n'), West: map.edgeSlot(x, y, 'w'),
  };
  for (const [side, slot] of Object.entries(slots)) {
    const edge = map.edgeBrushes[map.edgeAtSlot(slot)];
    if (!edge) continue;
    heading(details, side + ' edge');
    material(edge.door ? 'Door' : 'Texture', edge.tex);
    add('Bottom / top', height(edge.z0) + ' / ' + height(edge.z1));
    add('Blocks', [edge.solid && 'movement', edge.blocksSight && 'sight & shots'].filter(Boolean).join(', ') || 'Nothing');
    if (edge.breakable) add('Breakable', 'Yes');
    if (edge.reachThrough) add('Melee reach', 'Through');
  }
  const inside = (p: { x: number; y: number }) => Math.floor(p.x) === x && Math.floor(p.y) === y;
  const entities = map.entities.filter(inside);
  const lights = map.data.lights.filter(inside);
  if (entities.length || lights.length) heading(details, 'Contents');
  for (const e of entities) add(e.type, String(e.name ?? 'z ' + height(e.z ?? 0)));
  for (const l of lights) add('Light radius', String(l.radius));
  details.scrollTop = 0;
}

function draw() {
  drawGrid(canvas, map, view);
  el('percent').textContent = Math.round(view.scale / 32 * 100) + '%';
  el('position').textContent = 'X ' + view.col + '   Y ' + view.row;
}

function fit() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  view.scale = Math.max(1, Math.min((w - 60) / map.w, (h - 60) / map.h, 96));
  view.x = (w - map.w * view.scale) / 2;
  view.y = (h - map.h * view.scale) / 2;
  draw();
}

function load() {
  const name = picker.value;
  const source = pack.levels.get(name)!;
  map = new GameMap(structuredClone(toV2(source)), bank);
  const start = map.entities.find((e) => e.type === 'player_start' && map.inBounds(e.x, e.y));
  view.col = Math.floor(start?.x ?? 0);
  view.row = Math.floor(start?.y ?? 0);
  el('size').textContent = map.w + ' × ' + map.h;
  el<HTMLAnchorElement>('play').href = import.meta.env.BASE_URL + '?level=' + encodeURIComponent(name);
  const url = new URL(location.href);
  url.searchParams.set('level', name);
  history.replaceState(null, '', url);
  showCatalog(false);
  inspect();
  fit();
}

function select(x: number, y: number) {
  if (!map.inBounds(x, y)) return;
  view.col = x;
  view.row = y;
  showCatalog(false);
  inspect();
  draw();
}

function zoom(factor: number, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const s = Math.max(1, Math.min(128, view.scale * factor));
  view.x = x - (x - view.x) * s / view.scale;
  view.y = y - (y - view.y) * s / view.scale;
  view.scale = s;
  draw();
}

let drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
canvas.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, left: view.x, top: view.y, moved: false };
};
canvas.onpointermove = (e) => {
  if (!drag || !e.isPrimary) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  view.x = drag.left + dx;
  view.y = drag.top + dy;
  draw();
};
canvas.onpointerup = (e) => {
  if (!drag || !e.isPrimary) return;
  if (!drag.moved) select(Math.floor((e.offsetX - view.x) / view.scale), Math.floor((e.offsetY - view.y) / view.scale));
  drag = undefined;
};
canvas.onlostpointercapture = () => { drag = undefined; };
canvas.onwheel = (e) => {
  e.preventDefault();
  zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY);
};
canvas.onkeydown = (e) => {
  const delta: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  };
  const step = delta[e.key];
  if (!step) return;
  e.preventDefault();
  const x = view.col + step[0];
  const y = view.row + step[1];
  if (!map.inBounds(x, y)) return;
  view.x = Math.min(Math.max(view.x, -x * view.scale), canvas.clientWidth - (x + 1) * view.scale);
  view.y = Math.min(Math.max(view.y, -y * view.scale), canvas.clientHeight - (y + 1) * view.scale);
  select(x, y);
};
el('fit').onclick = fit;
el('in').onclick = () => zoom(1.25);
el('out').onclick = () => zoom(0.8);
for (const key of ['heights', 'markers'] as const) {
  el(key).onclick = () => {
    view[key] = !view[key];
    el(key).setAttribute('aria-pressed', String(view[key]));
    draw();
  };
}
el('inspect').onclick = () => showCatalog(false);
el('browse').onclick = () => showCatalog(true);
filter.oninput = catalog;
picker.onchange = load;
for (const [name, level] of pack.levels) picker.add(new Option(level.name, name));
const requested = new URLSearchParams(location.search).get('level');
picker.value = requested && pack.levels.has(requested) ? requested : pack.defaultLevel;
await applyTextureOverrides(bank, import.meta.env.BASE_URL, Object.keys(pack.textures));
load();
new ResizeObserver(() => {
  canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  fit();
}).observe(canvas);
