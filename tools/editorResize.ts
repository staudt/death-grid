import { edgeId, type BrushDef, type LevelDataV2 } from '../src/world/levelFormat';

// Pick plain materials without copying doors, markers or height overrides into new cells.
function fillBrush(level: LevelDataV2, wall: boolean) {
  const preferred = wall ? '#' : '.';
  const match = [preferred, ...Object.keys(level.brushes)].find(key => {
    const b = level.brushes[key];
    return b && !b.entity && !b.door && (wall ? (b.floorZ ?? 0) >= 1 && b.side : !b.floorZ && !b.ceilZ && !b.ceil);
  });
  if (match) return match;
  const def: BrushDef = wall ? { floorZ: 2, side: 'brick_red' } : {};
  const key = [...(wall ? '#W' : '.f'), ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']
    .find(k => !level.brushes[k]);
  if (!key) throw new Error('No free brush character for the new cells.');
  level.brushes[key] = def;
  return key;
}

/** Build a draft for preview without touching the active document. Anchors are 0, 0.5 or 1. */
export function resizeLevel(source: LevelDataV2, width: number, height: number, ax: number, ay: number) {
  if (![width, height].every(n => Number.isInteger(n) && n >= 5 && n <= 96)) {
    throw new Error('Use whole numbers from 5 to 96.');
  }
  const oldW = Math.max(...source.rows.map(row => row.length));
  const oldH = source.rows.length;
  const dx = Math.trunc((width - oldW) * ax);
  const dy = Math.trunc((height - oldH) * ay);
  const level = structuredClone(source);
  let cells = 0, objects = 0, lights = 0, edges = 0, links = 0;
  let losesStart = false;
  // When cropping, reserve the outermost row or column for a new solid border.
  const kept = (x: number, y: number) =>
    x >= (dx < 0 ? 1 : 0) && x < width - (oldW + dx > width ? 1 : 0) &&
    y >= (dy < 0 ? 1 : 0) && y < height - (oldH + dy > height ? 1 : 0);
  function removed(type: unknown) {
    objects++;
    if (type === 'player_start') losesStart = true;
  }
  source.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (kept(x + dx, y + dy)) continue;
      cells++;
      const marker = source.brushes[row[x]]?.entity;
      if (marker) removed(marker.type);
    }
  });
  let wall: string | undefined, floor: string | undefined;
  function grid(layer: string[], terrain: boolean) {
    return Array.from({ length: height }, (_, y) => {
      let row = '';
      for (let x = 0; x < width; x++) {
        const ch = kept(x, y) ? layer[y - dy]?.[x - dx] : undefined;
        if (ch !== undefined) row += ch;
        else if (!terrain) row += '.';
        else if (!x || !y || x === width - 1 || y === height - 1) row += (wall ??= fillBrush(level, true));
        else row += (floor ??= fillBrush(level, false));
      }
      return row;
    });
  }
  level.rows = grid(source.rows, true);
  if (source.floorZ) level.floorZ = grid(source.floorZ, false);
  if (source.ceilZ) level.ceilZ = grid(source.ceilZ, false);
  level.entities = level.entities.filter(e => {
    e.x += dx;
    e.y += dy;
    if (kept(e.x, e.y)) return true;
    removed(e.type);
    return false;
  });
  level.lights = level.lights.filter(l => {
    l.x += dx;
    l.y += dy;
    if (l.x >= 0 && l.x < width && l.y >= 0 && l.y < height) return true;
    lights++;
    return false;
  });
  if (level.edges) {
    const ids = new Map<string, string>();
    level.edges = level.edges.filter(e => {
      const old = edgeId(e);
      e.x += dx;
      e.y += dy;
      // The east and south perimeter slots are one past the last cell.
      if (e.x < 0 || e.y < 0 || e.x + Number(e.side === 'n') > width || e.y + Number(e.side === 'w') > height) {
        edges++;
        return false;
      }
      ids.set(old, edgeId(e));
      return true;
    });
    for (const e of level.edges) {
      if (!e.opens) continue;
      const target = ids.get(e.opens);
      if (target) e.opens = target;
      else {
        delete e.opens;
        links++;
      }
    }
  }
  return { level, dx, dy, cells, objects, lights, edges, links, losesStart, kept };
}

export function setupResize(current: () => LevelDataV2, apply: (level: LevelDataV2) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#resizeDialog')!;
  const form = document.querySelector<HTMLFormElement>('#resizeForm')!;
  const width = document.querySelector<HTMLInputElement>('#resizeWidth')!;
  const height = document.querySelector<HTMLInputElement>('#resizeHeight')!;
  const ax = document.querySelector<HTMLSelectElement>('#anchorX')!;
  const ay = document.querySelector<HTMLSelectElement>('#anchorY')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#resizePreview')!;
  const summary = document.getElementById('resizeSummary')!;
  const submit = document.querySelector<HTMLButtonElement>('#applyResize')!;
  const ctx = canvas.getContext('2d')!;
  let oldW = 0, oldH = 0;
  function preview() {
    const w = width.valueAsNumber, h = height.valueAsNumber;
    submit.disabled = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const source = current();
    let plan;
    try {
      plan = resizeLevel(source, w, h, Number(ax.value), Number(ay.value));
    } catch (error) {
      summary.textContent = (error as Error).message;
      return;
    }
    const { dx, dy, cells, objects, lights, edges, links, losesStart } = plan;
    const cols = Math.max(w, oldW), rows = Math.max(h, oldH);
    const scale = Math.floor(Math.min((canvas.width - 24) / cols, (canvas.height - 24) / rows));
    const left = (canvas.width - cols * scale) / 2 + Math.max(0, -dx) * scale;
    const top = (canvas.height - rows * scale) / 2 + Math.max(0, -dy) * scale;
    ctx.fillStyle = '#70f0c1';
    ctx.fillRect(left, top, w * scale, h * scale);
    source.rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const wall = (source.brushes[row[x]]?.floorZ ?? 0) >= 1;
        ctx.fillStyle = plan.kept(x + dx, y + dy) ? (wall ? '#40556c' : '#65809b') : '#ff957e';
        ctx.fillRect(left + (x + dx) * scale, top + (y + dy) * scale, scale, scale);
      }
    });
    const losses = Object.entries({ cell: cells, object: objects, light: lights, edge: edges, 'switch link': links })
      .filter(([, count]) => count)
      .map(([item, count]) => count + ' ' + item + (count === 1 ? '' : 's'));
    submit.textContent = losses.length ? 'Crop and resize' : 'Resize';
    summary.textContent = losses.length
      ? 'The crop and new border will remove ' + losses.join(', ') + '.'
      : 'Existing walls stay in place. Paint floor over an old border to open a passage into the added space.';
    if (losesStart) summary.textContent += ' Keep the player start inside the border or move it first.';
    submit.disabled = losesStart || (oldW === w && oldH === h);
    return plan.level;
  }
  document.getElementById('resizeLevel')!.onclick = () => {
    document.querySelector<HTMLDialogElement>('#project')!.close();
    form.reset();
    oldW = Math.max(...current().rows.map(row => row.length));
    oldH = current().rows.length;
    width.valueAsNumber = oldW;
    height.valueAsNumber = oldH;
    document.getElementById('resizeTitle')!.textContent = `Resize level · ${oldW} × ${oldH}`;
    preview();
    dialog.showModal();
  };
  form.oninput = preview;
  document.getElementById('cancelResize')!.onclick = () => dialog.close();
  form.onsubmit = e => {
    e.preventDefault();
    const level = preview();
    if (!level || submit.disabled) return;
    dialog.close();
    apply(level);
  };
}
