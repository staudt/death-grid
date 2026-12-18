import { pack } from '../src/content';
import { createBank } from '../src/content/catalog';
import { applyTextureOverrides } from '../src/assets/overrides';
import { HEIGHT_STEP, toV2, type LevelDataV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { drawGrid, type GridView } from './editorGrid';

import { applyBorders, borderBase, borderRun, nearestBorder, type Base, type Border } from './editorEdges';
import { Draft, cover, paint, setHeight, type Layer } from './editorModel';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const bank = createBank(pack.textures);
const canvas = el<HTMLCanvasElement>('grid');
const picker = el<HTMLSelectElement>('level');
const details = el('details');
const filter = el<HTMLInputElement>('filter');
const view: GridView = { x: 0, y: 0, scale: 32, col: 0, row: 0, heights: false, markers: true, painting: false };
let map: GameMap;
const drafts = new Map<string, Draft>();
let draft: Draft;
const brush = el<HTMLSelectElement>('brush');
const edgeBrush = el<HTMLSelectElement>('edgeBrush');
const edgeBase = el<HTMLSelectElement>('edgeBase');
for (const name of Object.keys(pack.edgePresets)) edgeBrush.add(new Option(name, name));
let mode: 'select' | 'paint' | 'edge' = 'select';
let erasing = false;
let anchor: Border | undefined;
let preview: Border[] = [];

function refresh(loading = false) {
  map = new GameMap(draft.current, bank);
  el<HTMLButtonElement>('undo').disabled = !draft.canUndo;
  el<HTMLButtonElement>('redo').disabled = !draft.canRedo;
  el('play').textContent = draft.changed ? 'Play original' : 'Play level';
  el('play').title = 'Play the level from disk without draft edits';
  const problems = pack.validateLevel(draft.current);
  el('notice').textContent = problems.length ? problems[0] : draft.changed ? 'Unsaved draft - export JSON to keep changes.' : '';
  const chosen = brush.value;
  brush.replaceChildren();
  for (const [key, b] of Object.entries(draft.current.brushes)) {
    if (b.entity) continue;
    const name = b.door?.tex ?? b.side ?? b.floor ?? draft.current.defaultFloor;
    const detail = b.door ? ' (door)' : b.floorZ ? ' (z ' + b.floorZ + ')' : b.ceil ? ' (covered)' : '';
    brush.add(new Option(key + '  ' + name + detail, key));
  }
  if ([...brush.options].some((o) => o.value === chosen)) brush.value = chosen;
  if (!loading) {
    inspect();
    draw();
  }
}

function edit(apply: (level: LevelDataV2) => void) {
  try {
    draft.edit(apply);
    refresh();
  } catch (error) {
    el('notice').textContent = String(error);
  }
}

function stepper(label: string, layer: Layer, z: number) {
  const { col: x, row: y } = view;
  line(details, label, height(z));
  const row = details.lastElementChild!;
  const controls = document.createElement('div');
  controls.className = 'stepper';
  const button = (text: string, title: string, action: () => void) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = action;
    controls.append(b);
  };
  const adjust = (delta: number) => edit((level) => {
    const next = (Math.round(z / HEIGHT_STEP) + delta) * HEIGHT_STEP;
    setHeight(level, x, y, layer, next);
  });
  if (z !== Infinity) button('-', 'Lower ' + label, () => adjust(-1));
  controls.append(row.lastElementChild!);
  if (z === Infinity) {
    button('Cover', 'Add ceiling', () => edit((level) => {
      const material = Object.keys(pack.textures).find((key) => pack.textures[key].category === 'ceiling');
      if (!material) throw new Error('This pack has no ceiling texture.');
      cover(level, x, y, material);
      const floor = map.floorZ[map.idx(x, y)];
      setHeight(level, x, y, layer, Math.round(floor / HEIGHT_STEP) * HEIGHT_STEP + 1);
    }));
  } else {
    button('+', 'Raise ' + label, () => adjust(1));
    if (layer === 'ceilZ') button('Sky', 'Open sky', () => edit((level) => setHeight(level, x, y, layer, Infinity)));
  }
  row.append(controls);
}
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
  stepper('Floor', 'floorZ', map.floorZ[i]);
  stepper('Ceiling', 'ceilZ', map.ceilZ[i]);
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
  if (stroke) {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#70f0c177';
    for (const i of stroke.cells) {
      ctx.fillRect(i % map.w * view.scale, Math.floor(i / map.w) * view.scale, view.scale - 1, view.scale - 1);
    }
  }
  if (preview.length) {
    const ctx = canvas.getContext('2d')!;
    const s = view.scale;
    const first = preview[0];
    const last = preview[preview.length - 1];
    const horizontal = first.side === 'n';
    ctx.beginPath();
    ctx.moveTo(first.x * s, first.y * s);
    ctx.lineTo((last.x + Number(horizontal)) * s, (last.y + Number(!horizontal)) * s);
    ctx.strokeStyle = '#10151b';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = erasing ? '#ff7d85' : '#70f0c1';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  el('percent').textContent = Math.round(view.scale / 32 * 100) + '%';
  const edge = preview[0];
  el('position').textContent = edge
    ? edge.side.toUpperCase() + ' (' + edge.x + ', ' + edge.y + ') x' + preview.length
      + (erasing ? ' erase' : '  Z ' + height(borderBase(map, edge, edgeBase.value as Base)))
    : 'X ' + view.col + '   Y ' + view.row;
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
  if (!drafts.has(name)) drafts.set(name, new Draft(structuredClone(toV2(source))));
  draft = drafts.get(name)!;
  refresh(true);
  setMode('select');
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

function setMode(tool: typeof mode) {
  mode = tool;
  anchor = undefined;
  preview = [];
  stroke = undefined;
  drag = undefined;
  view.painting = mode === 'paint';
  const edges = mode === 'edge';
  canvas.classList.toggle('paint', mode !== 'select');
  for (const id of ['paint', 'select', 'edge']) el(id).setAttribute('aria-pressed', String(tool === id));
  brush.hidden = el('keepLabel').hidden = edges;
  edgeBrush.hidden = edgeBase.hidden = el('erase').hidden = !edges;
  erasing = false;
  el('erase').setAttribute('aria-pressed', 'false');
  edgeBase.disabled = false;
  el('hint').textContent = {
    paint: 'Drag to paint / Shift-drag to pan / Esc to select',
    select: 'Click to inspect / Drag to pan / Scroll to zoom',
    edge: 'Drag along a border / Shift-drag to pan / Esc to cancel',
  }[tool];
  draw();
}

function historyStep(redo: boolean) {
  if (stroke || anchor) return;
  if (redo) draft.redo();
  else draft.undo();
  refresh();
}

el('undo').onclick = () => historyStep(false);
el('redo').onclick = () => historyStep(true);
el('select').onclick = () => setMode('select');
el('paint').onclick = brush.onchange = () => setMode('paint');
el('edge').onclick = () => setMode('edge');
el('erase').onclick = () => {
  erasing = !erasing;
  edgeBase.disabled = erasing;
  el('erase').setAttribute('aria-pressed', String(erasing));
  draw();
};
edgeBrush.onchange = () => setMode('edge');
edgeBase.onchange = draw;
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || !draft) return;
  const key = e.key.toLowerCase();
  if (key === 'escape') {
    stroke = undefined;
    setMode('select');
  }
  if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
    e.preventDefault();
    historyStep(key === 'y' || e.shiftKey);
  }
});
window.addEventListener('beforeunload', (e) => {
  if ([...drafts.values()].some((d) => d.changed)) e.preventDefault();
});
el('export').onclick = () => {
  const json = JSON.stringify(draft.current, null, 2) + '\n';
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = picker.value + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

let stroke: { cells: Set<number>; x: number; y: number } | undefined;

function extendStroke(e: PointerEvent) {
  const x = Math.floor((e.offsetX - view.x) / view.scale);
  const y = Math.floor((e.offsetY - view.y) / view.scale);
  stroke ??= { cells: new Set(), x, y };
  // Fill gaps when the pointer travels several cells between events.
  const dx = x - stroke.x;
  const dy = y - stroke.y;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  for (let n = 0; n <= steps; n++) {
    const cx: number = stroke.x + Math.round(dx * n / steps);
    const cy: number = stroke.y + Math.round(dy * n / steps);
    if (!map.inBounds(cx, cy)) continue;
    view.col = cx;
    view.row = cy;
    const ch = map.data.rows[cy][cx];
    if (!map.data.brushes[ch]?.entity) stroke.cells.add(map.idx(cx, cy));
  }
  stroke.x = x;
  stroke.y = y;
  draw();
}

function previewEdges(e: MouseEvent) {
  const x = (e.offsetX - view.x) / view.scale;
  const y = (e.offsetY - view.y) / view.scale;
  const first = anchor ?? nearestBorder(x, y, map.w, map.h);
  preview = first ? borderRun(first, x, y, map.w, map.h) : [];
  draw();
}

function finishEdges(e: PointerEvent) {
  previewEdges(e);
  const run = preview;
  anchor = undefined;
  preview = [];
  const end = run[run.length - 1];
  view.col = Math.min(end.x, map.w - 1);
  view.row = Math.min(end.y, map.h - 1);
  showCatalog(false);
  edit((level) => applyBorders(level, map, run, pack.edgePresets, erasing ? null : edgeBrush.value, edgeBase.value as Base));
}

let drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
canvas.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  if (mode === 'edge' && !e.shiftKey) {
    previewEdges(e);
    anchor = preview[0];
    return;
  }
  preview = [];
  if (view.painting && !e.shiftKey) {
    extendStroke(e);
    return;
  }
  drag = { x: e.clientX, y: e.clientY, left: view.x, top: view.y, moved: false };
};
canvas.onpointermove = (e) => {
  if (mode === 'edge' && !drag && e.isPrimary) return previewEdges(e);
  if (stroke && e.isPrimary) return extendStroke(e);
  if (!drag || !e.isPrimary) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  view.x = drag.left + dx;
  view.y = drag.top + dy;
  draw();
};
canvas.onpointerleave = () => {
  if (preview.length && !anchor) {
    preview = [];
    draw();
  }
};
canvas.onpointerup = (e) => {
  if (anchor && e.isPrimary) return finishEdges(e);
  if (stroke && e.isPrimary) {
    extendStroke(e);
    const cells = stroke.cells;
    stroke = undefined;
    showCatalog(false);
    edit((level) => {
      const keep = el<HTMLInputElement>('keep').checked;
      for (const i of cells) paint(level, i % map.w, Math.floor(i / map.w), brush.value, keep);
    });
    if (!cells.size && map.inBounds(view.col, view.row) && map.data.brushes[map.data.rows[view.row][view.col]]?.entity) el('notice').textContent = 'Entity cells are protected. Paint another cell.';
    return;
  }
  if (!drag || !e.isPrimary) return;
  if (!drag.moved) select(Math.floor((e.offsetX - view.x) / view.scale), Math.floor((e.offsetY - view.y) / view.scale));
  drag = undefined;
};
canvas.onlostpointercapture = () => {
  drag = undefined;
  if (stroke || anchor) {
    anchor = undefined;
    preview = [];
    stroke = undefined;
    draw();
  }
};
canvas.onwheel = (e) => {
  e.preventDefault();
  if (anchor || stroke) return;
  zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY);
  if (mode === 'edge') previewEdges(e);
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
