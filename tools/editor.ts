import { pack } from '../src/content';
import { createBank } from '../src/content/catalog';
import { applyTextureOverrides } from '../src/assets/overrides';
import { ENEMY_NAMES, isEnemy } from '../src/game/roster';
import { edgeId, HEIGHT_STEP, toV2, type LevelDataV2 } from '../src/world/levelFormat';
import { GameMap } from '../src/world/map';
import { drawGrid, type GridView } from './editorGrid';

import { applyBorders, borderBase, borderRun, nearestBorder, resizeWall, wallHeight, type Base, type Border } from './editorEdges';
import { createPalette } from './editorPalette';
import { createPreview, enemyPortrait } from './editorPreview';
import { setupFiles } from './editorFiles';
import { setupResize } from './editorResize';
import { detachEntities, nearestObject, place, problems, region, removeObject, type ObjectRef } from './editorWorld';
import { Draft, paint, setCellTexture, setHeight, type CellSurface, type Layer } from './editorModel';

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
const edgeHeight = el<HTMLInputElement>('edgeHeight');
const shape = el<HTMLSelectElement>('shape');
const objectType = el<HTMLSelectElement>('objectType');
const live = await createPreview(el<HTMLCanvasElement>('scene'), bank, draw);
const palette = createPalette(el('palette'), () => draft.current, edit, (key, edge) => {
  showCatalog(false);
  setMode(edge ? 'edge' : 'paint');
  if (edge) {
    edgeBrush.value = 'local:' + key;
    updateEdgeControls(true);
  } else brush.value = key;
});
const disk = setupFiles(picker, drafts, load, (level) => problems(new GameMap(level, bank, { deferLighting: true })).errors, refresh);
setupResize(() => draft.current, next => edit(level => Object.assign(level, next)));
for (const [name, value] of [['Player start', 'player_start'], ['Enemy spawn', 'zombie_spawn'], ['Point light', 'light']]) {
  objectType.add(new Option(name, value));
}
const exploreObjects = document.createElement('optgroup');
exploreObjects.label = 'Explore';
exploreObjects.append(
  new Option('Encounter trigger', 'encounter'), new Option('Exit trigger', 'exit'), new Option('Secret area', 'secret'),
);
objectType.append(exploreObjects);
for (const name of Object.keys(pack.props)) {
  const type = /^(medkit|ammo_|armor_|keycard_|weapon_)/.test(name) ? 'pickup' : 'prop';
  objectType.add(new Option(type + ' / ' + name, type + ':' + name));
}
let moving: { ref?: ObjectRef; x: number; y: number; startX: number; startY: number } | undefined;
let mode: 'select' | 'paint' | 'edge' | 'objects' = 'select';
let erasing = false;
let anchor: Border | undefined;
let preview: Border[] = [];

function updateEdgeControls(reset = false) {
  const key = edgeBrush.value;
  const local = key.startsWith('local:');
  const def = local ? draft.current.edgeBrushes?.[key.slice(6)] : pack.edgePresets[key];
  const size = wallHeight(def);
  edgeBase.disabled = erasing || local;
  el('edgeHeightLabel').hidden = mode !== 'edge' || size === undefined;
  edgeHeight.disabled = erasing || size === undefined;
  const initial = size === undefined ? '' : String(size);
  if (reset || edgeHeight.defaultValue !== initial) {
    edgeHeight.defaultValue = edgeHeight.value = initial;
  }
}

function refresh(loading = false) {
  const previous = map;
  map = new GameMap(draft.current, bank, { deferLighting: true });
  const resized = !loading && (previous.w !== map.w || previous.h !== map.h);
  el('size').textContent = map.w + ' × ' + map.h;
  if (resized) {
    // The start moves with the terrain, including on undo and redo.
    const before = previous.entities.find(e => e.type === 'player_start');
    const after = map.entities.find(e => e.type === 'player_start');
    const dx = before && after ? Math.round(after.x - before.x) : 0;
    const dy = before && after ? Math.round(after.y - before.y) : 0;
    view.col = Math.max(0, Math.min(map.w - 1, view.col + dx));
    view.row = Math.max(0, Math.min(map.h - 1, view.row + dy));
    live.cam.x = Math.max(0.5, Math.min(map.w - 0.5, live.cam.x + dx));
    live.cam.y = Math.max(0.5, Math.min(map.h - 0.5, live.cam.y + dy));
    preview = [];
  }
  el<HTMLButtonElement>('undo').disabled = !draft.canUndo;
  el<HTMLButtonElement>('redo').disabled = !draft.canRedo;
  el('play').textContent = draft.changed ? 'Play original' : 'Play level';
  el('play').title = 'Play the level from disk without draft edits';
  live.update(map, loading);
  el('play').hidden = !disk.has(picker.value);
  const { errors, warnings } = problems(map);
  const count = errors.length + warnings.length;
  el('issues').replaceChildren();
  heading(el('issues'), errors.length ? 'Errors' : warnings.length ? 'Ready to playtest' : 'All checks passed');
  line(el('issues'), 'Level', draft.current.name);
  line(el('issues'), 'Objects', String(map.entities.length));
  line(el('issues'), 'Lights', String(map.data.lights.length));
  for (const error of errors) heading(el('issues'), error, 'p');
  if (warnings.length) heading(el('issues'), 'Warnings (optional)');
  for (const warning of warnings) heading(el('issues'), warning, 'p');
  el('check').textContent = count ? 'Checks ' + count : 'Checks';
  el('notice').textContent = errors[0] ?? (draft.changed ? 'Unsaved draft' : '');
  const last = edgeBrush.value;
  edgeBrush.replaceChildren();
  for (const name of Object.keys(pack.edgePresets)) edgeBrush.add(new Option(name, name));
  for (const key of Object.keys(draft.current.edgeBrushes ?? {})) edgeBrush.add(new Option('Level / ' + key, 'local:' + key));
  if ([...edgeBrush.options].some((o) => o.value === last)) edgeBrush.value = last;
  updateEdgeControls(loading || last !== edgeBrush.value);
  if (!el('catalog').hidden) palette.update();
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
    if (resized) fit();
    else draw();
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

function stepControls() {
  const controls = document.createElement('div');
  controls.className = 'stepper';
  const button = (text: string, title: string, action: () => void) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = action;
    controls.append(b);
    return b;
  };
  return { controls, button };
}

function stepper(label: string, layer: Layer, z: number) {
  const { col: x, row: y } = view;
  line(details, label, height(z));
  const row = details.lastElementChild!;
  const { controls, button } = stepControls();
  const adjust = (delta: number) => edit((level) => {
    const next = (Math.round(z / HEIGHT_STEP) + delta) * HEIGHT_STEP;
    setHeight(level, x, y, layer, next);
  });
  if (z !== Infinity) button('-', 'Lower ' + label, () => adjust(-1));
  controls.append(row.lastElementChild!);
  if (z === Infinity) {
    button('Cover', 'Add ceiling', () => edit((level) => {
      const b = level.brushes[level.rows[y][x]];
      const material = (b.ceil === undefined ? level.defaultCeil : b.ceil) ??
        Object.keys(pack.textures).find((key) => pack.textures[key].category === 'ceiling');
      if (!material) throw new Error('This pack has no ceiling texture.');
      setCellTexture(level, x, y, 'ceil', material);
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

function line(parent: HTMLElement, label: string, value: string, image?: string, action?: () => void) {
  const row = document.createElement(action ? 'button' : 'div');
  if (action) row.onclick = action;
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
    if (!matches(name)) continue;
    if (texture.category === 'sky') {
      line(results, 'Level sky', name, name, () => edit(level => { level.sky = name; }));
    } else line(results, texture.category, name, name, () => palette.texture(name));
  }
  for (const type of pack.entities) if (matches(type)) line(results, 'entity', type);
  for (const name of Object.keys(pack.props)) if (matches(name)) line(results, 'prop', name);
  if (!results.childElementCount) results.textContent = 'No matches';
}

function showCatalog(open: boolean) {
  el('issues').hidden = true;
  el('check').setAttribute('aria-pressed', 'false');
  if (open) palette.update();
  details.hidden = open;
  el('catalog').hidden = !open;
  el('inspect').setAttribute('aria-pressed', String(!open));
  el('browse').setAttribute('aria-pressed', String(open));
  if (open) catalog();
}

const height = (z: number) => z === Infinity ? 'Open sky' : String(+z.toFixed(3));

const textureDialog = el<HTMLDialogElement>('textureDialog');
const search = el<HTMLInputElement>('textureSearch');
el('closeTextures').onclick = () => textureDialog.close();

function surfacePicker(field: CellSurface, label: string, current: string, fallback: string, preview?: string) {
  const { col: x, row: y } = view;
  const button = document.createElement('button');
  button.className = 'surface';
  button.ariaLabel = label + ' texture';
  button.setAttribute('aria-haspopup', 'dialog');
  const swatch = preview ? thumbnail(preview) : document.createElement('span');
  if (!preview) swatch.className = 'automatic';
  const caption = document.createElement('div');
  const title = document.createElement('span');
  title.textContent = label;
  const value = document.createElement('div');
  value.className = 'value';
  value.textContent = current || fallback;
  caption.append(title, value);
  button.append(swatch, caption);
  details.append(button);
  button.onclick = () => {
    const choices = el('textureChoices');
    el('textureTitle').textContent = label + ' texture · Cell ' + x + ', ' + y;
    const first = field === 'floor' ? 'floor' : field === 'ceil' ? 'ceiling' : 'wall';
    const option = (name: string) => {
      const item = document.createElement('button');
      item.setAttribute('aria-pressed', String(current === name));
      if (name) item.append(thumbnail(name));
      item.append(name || fallback);
      item.onclick = () => {
        textureDialog.close();
        if (name === current) return;
        const scroll = details.scrollTop;
        edit(level => setCellTexture(level, x, y, field, name));
        details.scrollTop = scroll;
      };
      return item;
    };
    const show = () => {
      const query = search.value.trim().toLowerCase().replaceAll(' ', '_');
      choices.replaceChildren();
      if (!query) choices.append(option(''));
      for (const category of new Set([first, 'wall', 'floor', 'ceiling', 'edge'])) {
        const tiles = document.createElement('div');
        tiles.className = 'tiles';
        for (const [name, tex] of Object.entries(pack.textures)) {
          if (tex.category === category && name.includes(query)) tiles.append(option(name));
        }
        if (!tiles.childElementCount) continue;
        heading(choices, category);
        choices.append(tiles);
      }
      if (!choices.childElementCount) choices.textContent = 'No matching textures';
      choices.scrollTop = 0;
    };
    search.value = '';
    search.oninput = show;
    show();
    textureDialog.showModal();
  };
}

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
  const b = map.data.brushes[cell] ?? {};
  const floor = bank.get(map.floor[i]).name;
  const ceiling = map.ceil[i] ? bank.get(map.ceil[i]).name : '';
  surfacePicker('side', 'Wall', b.side ?? '', 'Automatic', b.side);
  surfacePicker('floor', 'Floor', b.floor ?? '', 'Default · ' + floor, floor);
  surfacePicker('ceil', 'Ceiling', ceiling, 'Open sky', ceiling || map.data.sky);
  surfacePicker('sideUpper', 'Upper wall', b.sideUpper ?? '', b.side ? 'Match wall' : 'Automatic', b.sideUpper ?? b.side);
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
    const edges = draft.current.edges ?? [];
    const index = edges.findIndex(e => map.edgeSlot(e.x, e.y, e.side) === slot);
    const size = wallHeight(draft.current.edgeBrushes?.[edges[index]?.brush]);
    if (size !== undefined) {
      const row = document.createElement('div');
      row.className = 'row';
      const { controls, button } = stepControls();
      const input = edgeHeight.cloneNode() as HTMLInputElement;
      input.removeAttribute('id');
      input.disabled = false;
      input.setAttribute('aria-label', side + ' wall height');
      input.value = String(size);
      input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
      const resize = (value: number) => {
        if (!(value > 0)) {
          input.value = String(size);
          return;
        }
        const scroll = details.scrollTop;
        edit(level => resizeWall(level, index, value));
        details.scrollTop = scroll;
      };
      input.onchange = () => resize(input.valueAsNumber);
      const min = Number(input.min);
      button('-', 'Lower ' + side + ' wall', () => resize(Math.max(min, size - HEIGHT_STEP))).disabled = size <= min;
      controls.append(input);
      button('+', 'Raise ' + side + ' wall', () => resize(size + HEIGHT_STEP));
      row.append('Height', controls);
      details.append(row);
    }
    if (edge.thickness) {
      add('Thickness', String(edge.thickness));
      const select = document.createElement('select');
      select.setAttribute('aria-label', side + ' switch target');
      select.add(new Option('No switch', ''));
      for (const e of edges) {
        const door = draft.current.edgeBrushes?.[e.brush]?.door;
        if (door && !door.locked && !door.key) select.add(new Option('Open ' + edgeId(e), edgeId(e)));
      }
      const target = edges[index]?.opens;
      if (target && ![...select.options].some(o => o.value === target)) select.add(new Option('Missing ' + target, target));
      select.value = target ?? '';
      select.onchange = () => edit(level => {
        const source = level.edges![index];
        if (select.value) source.opens = select.value;
        else delete source.opens;
      });
      details.append(select);
    }
    add('Bottom / top', height(edge.z0) + ' / ' + height(edge.z1));
    add('Blocks', [edge.solid && 'movement', edge.blocksSight && 'sight & shots'].filter(Boolean).join(', ') || 'Nothing');
    if (edge.breakable) add('Breakable', 'Yes');
    if (edge.reachThrough) add('Melee reach', 'Through');
  }
  const insideCell = (p: { x: number; y: number }) => Math.floor(p.x) === x && Math.floor(p.y) === y;
  if (mode === 'objects') {
    const group = details.querySelector('h2')!;
    const contents = document.createElement('div');
    group.before(contents);
    objectControls(contents, insideCell);
  } else objectControls(details, insideCell);
  details.scrollTop = 0;
}

function objectControls(host: HTMLElement, inside: (p: { x: number; y: number }) => boolean) {
  function numeric(label: string, value: number, change: (level: LevelDataV2, n: number) => void) {
    const row = document.createElement('label');
    row.className = 'row';
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.value = String(+value.toFixed(3));
    input.onchange = () => {
      if (Number.isFinite(input.valueAsNumber)) edit((level) => change(level, input.valueAsNumber));
    };
    row.append(label, input);
    host.append(row);
  }
  function remove(ref: ObjectRef) {
    const button = document.createElement('button');
    button.textContent = 'Remove';
    button.onclick = () => edit((level) => removeObject(level, ref));
    host.lastElementChild!.append(button);
  }
  map.entities.forEach((e, index) => {
    if (!inside(e)) return;
    line(host, e.type === 'zombie_spawn' ? 'Enemy spawn' : e.type, String(e.name ?? ''));
    if (e.type !== 'player_start') remove({ index, light: false });
    else numeric('Facing (degrees)', (e.angle ?? 0) * 180 / Math.PI, (level, n) => {
      detachEntities(level);
      level.entities[index].angle = n * Math.PI / 180;
    });
    if (e.type === 'zombie_spawn') {
      const name = isEnemy(e.enemy) ? e.enemy : 'possessed';
      const row = document.createElement('div');
      row.className = 'row enemy-type';
      const label = document.createElement('label');
      const select = document.createElement('select');
      for (const id of ENEMY_NAMES) select.add(new Option(id[0].toUpperCase() + id.slice(1), id));
      select.value = name;
      select.onchange = () => {
        const scroll = details.scrollTop;
        edit(level => {
          detachEntities(level);
          if (select.value === 'possessed') delete level.entities[index].enemy;
          else level.entities[index].enemy = select.value;
        });
        details.scrollTop = scroll;
      };
      label.append('Enemy type', select);
      row.append(enemyPortrait(name), label);
      host.append(row);
      facingControls(index, e.angle);
      const ambush = document.createElement('label');
      ambush.className = 'row';
      ambush.title = 'Hidden until its group is roused, then rises from the ground hunting the player';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = e.ambush === true;
      box.onchange = () => edit((level) => {
        detachEntities(level);
        if (box.checked) level.entities[index].ambush = true;
        else delete level.entities[index].ambush;
      });
      ambush.append('Ambush', box);
      host.append(ambush);
    }
    if (['encounter', 'zombie_spawn', 'exit'].includes(e.type)) {
      const key = e.type === 'exit' ? 'hint' : 'group';
      const row = document.createElement('label');
      row.className = 'row';
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = key === 'hint' ? 'Reach the exit' : 'Default';
      const current = e[key];
      input.value = typeof current === 'string' ? current : '';
      input.onchange = () => edit((level) => {
        detachEntities(level);
        const value = input.value.trim();
        if (value) level.entities[index][key] = value;
        else delete level.entities[index][key];
      });
      const label = e.type === 'encounter' ? 'Encounter group' : 'Enemy spawn group';
      row.append(key === 'hint' ? 'Exit hint' : label, input);
      host.append(row);
    }
  });
  /** Idle enemies face this way. Blank faces the group's nearest encounter trigger. */
  function facingControls(index: number, angle: number | undefined) {
    const set = (degrees: number | undefined) => edit((level) => {
      detachEntities(level);
      const target = level.entities[index];
      if (degrees === undefined) delete target.angle;
      else target.angle = +(((degrees % 360) + 360) % 360 * Math.PI / 180).toFixed(4);
    });
    const row = document.createElement('label');
    row.className = 'row';
    const input = document.createElement('input');
    input.type = 'number';
    input.step = '15';
    input.placeholder = 'Toward encounter';
    input.value = typeof angle === 'number' ? String(Math.round(angle * 180 / Math.PI)) : '';
    input.onchange = () => set(input.value.trim() === '' ? undefined : Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : undefined);
    row.append('Facing (degrees)', input);
    host.append(row);
    // Screen directions: +x is east and +y is south on the grid.
    const compass = document.createElement('div');
    compass.className = 'facing';
    for (const [label, degrees, title] of [
      ['↖', 225, 'Northwest'], ['↑', 270, 'North'], ['↗', 315, 'Northeast'],
      ['←', 180, 'West'], ['•', undefined, 'Toward encounter'], ['→', 0, 'East'],
      ['↙', 135, 'Southwest'], ['↓', 90, 'South'], ['↘', 45, 'Southeast'],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = 'Face ' + title.toLowerCase();
      button.ariaLabel = button.title;
      const current = typeof angle === 'number' ? Math.round((angle * 180 / Math.PI + 360) % 360) : undefined;
      button.ariaPressed = String(current === degrees);
      button.onclick = () => set(degrees);
      compass.append(button);
    }
    host.append(compass);
  }
  map.data.lights.forEach((l, index) => {
    if (!inside(l)) return;
    line(host, 'Point light', '');
    remove({ index, light: true });
    numeric('Radius', l.radius, (level, n) => { level.lights[index].radius = Math.max(0.1, n); });
    numeric('Intensity', l.intensity, (level, n) => { level.lights[index].intensity = Math.max(0, n); });
    numeric('Flicker', l.flicker ?? 0, (level, n) => { level.lights[index].flicker = Math.max(0, Math.min(1, n)); });
    const color = document.createElement('input');
    color.type = 'color';
    color.ariaLabel = 'Light color';
    color.value = '#' + l.color.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    color.onchange = () => edit((level) => {
      for (let i = 0; i < 3; i++) level.lights[index].color[i] = parseInt(color.value.slice(i * 2 + 1, i * 2 + 3), 16) / 255;
    });
    host.append(color);
  });
}

function draw() {
  drawGrid(canvas, map, view);
  if (moving || !el('preview').hidden) {
    const ctx = canvas.getContext('2d')!;
    const pos = moving ?? live.cam;
    ctx.beginPath();
    ctx.arc(pos.x * view.scale, pos.y * view.scale, 7, 0, Math.PI * 2);
    ctx.strokeStyle = moving ? '#70f0c1' : '#fff';
    ctx.lineWidth = 2;
    if (!moving) {
      ctx.moveTo(pos.x * view.scale, pos.y * view.scale);
      ctx.lineTo(pos.x * view.scale + Math.cos(live.cam.angle) * 18, pos.y * view.scale + Math.sin(live.cam.angle) * 18);
    }
    ctx.stroke();
  }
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
  const local = map.data.edgeBrushes?.[edgeBrush.value.slice(6)];
  el('position').textContent = edge
    ? edge.side.toUpperCase() + ' (' + edge.x + ', ' + edge.y + ') x' + preview.length
      + (erasing ? ' erase' : '  Z ' + height(edgeBrush.value.startsWith('local:') ? local?.z0 ?? 0 : borderBase(map, edge, edgeBase.value as Base)))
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
  const source = disk.get(name)!;
  if (!drafts.has(name)) drafts.set(name, new Draft(structuredClone(toV2(source))));
  draft = drafts.get(name)!;
  refresh(true);
  setMode('select');
  const start = map.entities.find((e) => e.type === 'player_start' && map.inBounds(e.x, e.y));
  view.col = Math.floor(start?.x ?? 0);
  view.row = Math.floor(start?.y ?? 0);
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
  moving = undefined;
  anchor = undefined;
  preview = [];
  stroke = undefined;
  drag = undefined;
  view.painting = mode === 'paint';
  const edges = mode === 'edge';
  canvas.classList.toggle('paint', mode !== 'select');
  for (const id of ['paint', 'select', 'edge', 'objects']) el(id).setAttribute('aria-pressed', String(tool === id));
  shape.hidden = !view.painting;
  objectType.hidden = el('snapLabel').hidden = mode !== 'objects';
  if (mode === 'objects') {
    view.markers = true;
    el('markers').setAttribute('aria-pressed', 'true');
  }
  brush.hidden = el('keepLabel').hidden = edges || mode === 'objects';
  edgeBrush.hidden = edgeBase.hidden = el('erase').hidden = !edges;
  erasing = false;
  el('erase').setAttribute('aria-pressed', 'false');
  updateEdgeControls();
  if (!view.painting) shape.value = 'free';
  el('hint').textContent = {
    paint: 'Drag to paint / Shift-drag to pan / Esc to select',
    select: 'Click to inspect / Drag to pan / Scroll to zoom',
    objects: 'Click to place / Drag to move / Shift-drag to pan',
    edge: 'Drag along a border / Shift-drag to pan / Esc to cancel',
  }[tool];
  draw();
}

function historyStep(redo: boolean) {
  if (stroke || anchor || moving) return;
  if (redo) draft.redo();
  else draft.undo();
  refresh();
}

el('undo').onclick = () => historyStep(false);
el('redo').onclick = () => historyStep(true);
el('select').onclick = () => setMode('select');
el('paint').onclick = brush.onchange = () => setMode('paint');
el('objects').onclick = () => {
  setMode('objects');
  showCatalog(false);
  inspect();
};
el('camera').onclick = () => {
  const panel = el('preview');
  panel.hidden = !panel.hidden;
  el('camera').setAttribute('aria-pressed', String(!panel.hidden));
  live.render();
};
el('home').onclick = () => { live.update(map, true); draw(); };
el('check').onclick = () => {
  showCatalog(false);
  details.hidden = true;
  el('inspect').setAttribute('aria-pressed', 'false');
  el('issues').hidden = false;
  el('check').setAttribute('aria-pressed', 'true');
};
el('edge').onclick = () => setMode('edge');
el('erase').onclick = () => {
  erasing = !erasing;
  updateEdgeControls();
  el('erase').setAttribute('aria-pressed', String(erasing));
  draw();
};
edgeBrush.onchange = () => {
  setMode('edge');
  updateEdgeControls(true);
};
edgeBase.onchange = draw;
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || !draft) return;
  if (document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && key === 's') {
    e.preventDefault();
    el('save').click();
    return;
  }
  if (key === 'escape') {
    stroke = undefined;
    setMode('select');
  }
  if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
    e.preventDefault();
    historyStep(key === 'y' || e.shiftKey);
  }
});
let restoring = false;
const recoveryKey = 'dead-grid:editor-reload';
import.meta.hot?.on('vite:beforeFullReload', () => {
  const docs = [...drafts].map(([key, d]) => [key, d.snapshot(), disk.get(key)]);
  try {
    sessionStorage.setItem(recoveryKey, JSON.stringify(docs));
    restoring = true;
  } catch {
    // With no storage left, keep the normal unload warning.
    restoring = false;
  }
});
window.addEventListener('beforeunload', (e) => {
  if (restoring) return;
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
  if (shape.value === 'rect' || shape.value === 'fill') {
    stroke.cells = region(map, stroke.x, stroke.y, x, y, shape.value === 'fill');
    if (map.inBounds(x, y)) {
      view.col = x;
      view.row = y;
    }
    draw();
    return;
  }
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
  const size = edgeHeight.disabled ? undefined : edgeHeight.valueAsNumber;
  edit((level) => applyBorders(level, map, run, pack.edgePresets, erasing ? null : edgeBrush.value, edgeBase.value as Base, size));
}

function point(e: PointerEvent) {
  const snap = el<HTMLInputElement>('snap').checked;
  const pos = (n: number) => snap ? Math.floor(n) + 0.5 : Math.round(n * 100) / 100;
  return { x: pos((e.offsetX - view.x) / view.scale), y: pos((e.offsetY - view.y) / view.scale) };
}

let drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
canvas.ondblclick = (e) => {
  if (mode !== 'select' || el('preview').hidden || e.shiftKey) return;
  const x = Math.floor((e.offsetX - view.x) / view.scale);
  const y = Math.floor((e.offsetY - view.y) / view.scale);
  if (!map.inBounds(x, y)) return;
  live.jump(x + 0.5, y + 0.5);
  draw();
};
canvas.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  if (mode === 'objects' && !e.shiftKey) {
    const ref = nearestObject(map, (e.offsetX - view.x) / view.scale, (e.offsetY - view.y) / view.scale);
    moving = { ...point(e), ref, startX: e.clientX, startY: e.clientY };
    draw();
    return;
  }
  if (mode === 'edge' && !e.shiftKey) {
    previewEdges(e);
    anchor = preview[0];
    return;
  }
  preview = [];
  if (view.painting && !e.shiftKey && shape.value === 'pick') {
    const key = map.data.rows[Math.floor((e.offsetY - view.y) / view.scale)]?.[Math.floor((e.offsetX - view.x) / view.scale)];
    if (key && !map.data.brushes[key]?.entity) {
      brush.value = key;
      shape.value = 'free';
    }
    return;
  }
  if (view.painting && !e.shiftKey) {
    extendStroke(e);
    return;
  }
  drag = { x: e.clientX, y: e.clientY, left: view.x, top: view.y, moved: false };
};
canvas.onpointermove = (e) => {
  if (moving && e.isPrimary) {
    Object.assign(moving, point(e));
    draw();
    return;
  }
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
  if (moving && e.isPrimary) {
    const { ref, startX, startY } = moving;
    moving = undefined;
    const { x, y } = point(e);
    if (!map.inBounds(x, y)) return draw();
    if (ref && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) {
      const item = ref.light ? map.data.lights[ref.index] : map.entities[ref.index];
      return select(Math.floor(item.x), Math.floor(item.y));
    }
    view.col = Math.floor(x);
    view.row = Math.floor(y);
    showCatalog(false);
    edit((level) => place(level, objectType.value, x, y, ref));
    return;
  }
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
  if (stroke || anchor || moving) {
    moving = undefined;
    anchor = undefined;
    preview = [];
    stroke = undefined;
    draw();
  }
};
canvas.onwheel = (e) => {
  e.preventDefault();
  if (anchor || stroke || moving) return;
  if (e.altKey) {
    const surface = e.shiftKey ? 'Ceiling' : 'Floor';
    const action = e.deltaY < 0 ? 'Raise' : 'Lower';
    details.querySelector<HTMLButtonElement>('[aria-label="' + action + ' ' + surface + '"]')?.click();
    return;
  }
  zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY);
  if (mode === 'edge') previewEdges(e);
};
canvas.onkeydown = (e) => {
  if (['+', '=', '-', '_'].includes(e.key)) {
    e.preventDefault();
    const action = ['+', '='].includes(e.key) ? 'Raise' : 'Lower';
    const surface = e.shiftKey ? 'Ceiling' : 'Floor';
    details.querySelector<HTMLButtonElement>('[aria-label="' + action + ' ' + surface + '"]')?.click();
    canvas.focus();
    return;
  }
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
const recovery = sessionStorage.getItem(recoveryKey);
if (recovery) {
  sessionStorage.removeItem(recoveryKey);
  const docs: [string, ReturnType<Draft['snapshot']>, LevelDataV2 | null][] = JSON.parse(recovery);
  for (const [key, snapshot, previous] of docs) {
    const doc = Draft.restore(snapshot);
    if (!doc.changed && disk.has(key) && JSON.stringify(toV2(disk.get(key)!)) !== JSON.stringify(doc.current)) continue;
    if (doc.changed && previous) disk.set(key, previous);
    if (!disk.has(key)) picker.add(new Option(doc.current.name, key));
    drafts.set(key, doc);
  }
}
const requested = new URLSearchParams(location.search).get('level');
picker.value = requested && (disk.has(requested) || drafts.has(requested)) ? requested : pack.defaultLevel;
await applyTextureOverrides(bank, import.meta.env.BASE_URL, Object.keys(pack.textures));
if (matchMedia('(min-width: 1200px) and (min-height: 640px)').matches) {
  el('preview').hidden = false;
  el('camera').setAttribute('aria-pressed', 'true');
}
load();
document.body.inert = false;
new ResizeObserver(() => {
  canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  fit();
}).observe(canvas);
