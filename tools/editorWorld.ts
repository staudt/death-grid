import { pack } from '../src/content';
import { FlowField } from '../src/game/pathing';
import type { EntityDef, LevelDataV2, LightDef } from '../src/world/levelFormat';
import type { GameMap } from '../src/world/map';

export function newRoom(name: string, w: number, h: number): LevelDataV2 {
  if (![w, h].every((n) => Number.isInteger(n) && n >= 5 && n <= 96)) throw new Error('Use dimensions from 5 to 96.');
  const wall = '#'.repeat(w);
  const middle = '#' + '.'.repeat(w - 2) + '#';
  return {
    version: 2, name, mode: 'explore',
    rows: [wall, ...Array<string>(h - 2).fill(middle), wall],
    brushes: { '#': { floorZ: 2, side: 'brick_red' }, '.': {}, c: { floor: 'floor_tile', ceil: 'ceiling' } },
    defaultFloor: 'wet_asphalt', defaultCeil: null, sky: 'sky_night',
    ambient: [0.55, 0.56, 0.65], fog: { color: [20, 22, 38], far: 26 },
    entities: [{ type: 'player_start', x: 1.5, y: 1.5, angle: Math.PI / 4 }], lights: [],
  };
}

// Match GameMap's entity order, retaining the original brush's materials and height layers.
export function detachEntities(level: LevelDataV2) {
  const placed: EntityDef[] = [];
  level.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const def = level.brushes[ch]?.entity;
    if (def) placed.push({ ...def, x: x + 0.5, y: y + 0.5 } as EntityDef);
  }));
  if (!placed.length) return;
  for (const b of Object.values(level.brushes)) delete b.entity;
  level.entities.unshift(...placed);
}

export interface ObjectRef { light: boolean; index: number }

export function nearestObject(map: GameMap, x: number, y: number) {
  let hit: ObjectRef | undefined;
  let best = 0.38;
  for (const light of [true, false]) {
    const items = light ? map.data.lights : map.entities;
    items.forEach((item, index) => {
      const d = Math.hypot(item.x - x, item.y - y);
      if (d < best) {
        hit = { light, index };
        best = d;
      }
    });
  }
  return hit;
}

export function place(level: LevelDataV2, kind: string, x: number, y: number, ref?: ObjectRef) {
  if (ref?.light) {
    Object.assign(level.lights[ref.index], { x, y });
    return;
  }
  if (!ref && kind === 'light') {
    level.lights.push({ x, y, radius: 4, color: [1, 0.82, 0.55], intensity: 1 });
    return;
  }
  detachEntities(level);
  const [type, name] = kind.split(':');
  const existing = ref ? level.entities[ref.index] : type === 'player_start'
    ? level.entities.find((e) => e.type === type) : undefined;
  if (existing) Object.assign(existing, { x, y });
  else level.entities.push(name ? { type, name, x, y } : { type, x, y });
}

export function removeObject(level: LevelDataV2, ref: ObjectRef) {
  if (ref.light) level.lights.splice(ref.index, 1);
  else {
    detachEntities(level);
    if (level.entities[ref.index].type !== 'player_start') level.entities.splice(ref.index, 1);
  }
}

export function problems(map: GameMap) {
  const errors = pack.validateLevel(map.data);
  const warnings: string[] = [];
  const starts = map.entities.filter((e) => e.type === 'player_start');
  if (starts.length > 1) errors.push('Only one player start is allowed.');
  const pos = (e: EntityDef | LightDef) => Math.floor(e.x) + ', ' + Math.floor(e.y);
  const start = starts[0];
  if (!start) return { errors, warnings };
  if (!map.isOpen(Math.floor(start.x), Math.floor(start.y))) {
    errors.push('Player needs standing room at ' + pos(start));
    return { errors, warnings };
  }
  const field = new FlowField();
  field.update(map, start.x, start.y);
  for (const e of map.entities) {
    if (e.type !== 'zombie_spawn') continue;
    if (!map.isOpen(Math.floor(e.x), Math.floor(e.y))) {
      errors.push('Enemy needs standing room at ' + pos(e));
    } else if (!Number.isFinite(field.distAt(e.x, e.y))) {
      warnings.push('Enemy at ' + pos(e) + ' has no walking route to the player start.');
    }
  }
  return { errors, warnings };
}

export type PaintShape = 'free' | 'rect' | 'fill' | 'pick';

export function region(map: GameMap, x: number, y: number, endX: number, endY: number, fill: boolean) {
  const cells = new Set<number>();
  const rows = map.data.rows;
  if (!map.inBounds(x, y)) return cells;
  if (fill) {
    const target = rows[y][x];
    cells.add(map.idx(x, y));
    for (const i of cells) {
      const cx = i % map.w;
      const cy = Math.floor(i / map.w);
      for (const [a, b] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
        if (map.inBounds(a, b) && rows[b][a] === target) cells.add(map.idx(a, b));
      }
    }
  } else {
    for (let j = Math.max(0, Math.min(y, endY)); j <= Math.min(map.h - 1, Math.max(y, endY)); j++) {
      for (let i = Math.max(0, Math.min(x, endX)); i <= Math.min(map.w - 1, Math.max(x, endX)); i++) {
        if (!map.data.brushes[rows[j][i]]?.entity) cells.add(map.idx(i, j));
      }
    }
  }
  return cells;
}
