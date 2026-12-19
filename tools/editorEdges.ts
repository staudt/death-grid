import type { EdgeBrushDef, EdgeDef, LevelDataV2 } from '../src/world/levelFormat';
import type { GameMap } from '../src/world/map';

export type Border = Omit<EdgeDef, 'brush'>;
export type Base = 'high' | 'low' | 'zero';

/** World coordinates from either adjacent cell resolve to one north or west slot. */
export function nearestBorder(x: number, y: number, w: number, h: number): Border | undefined {
  if (x < 0 || y < 0 || x > w || y > h) return;
  if (Math.abs(x - Math.round(x)) < Math.abs(y - Math.round(y))) {
    return { side: 'w', x: Math.round(x), y: Math.min(h - 1, Math.floor(y)) };
  }
  return { side: 'n', x: Math.min(w - 1, Math.floor(x)), y: Math.round(y) };
}

/** Lock a drag to the first grid line and include every segment up to the cursor. */
export function borderRun(start: Border, x: number, y: number, w: number, h: number) {
  const horizontal = start.side === 'n';
  const axis = horizontal ? 'x' : 'y';
  const end = Math.max(0, Math.min((horizontal ? w : h) - 1, Math.floor(horizontal ? x : y)));
  const from = start[axis];
  const run: Border[] = [];
  for (let i = Math.min(from, end); i <= Math.max(from, end); i++) run.push({ ...start, [axis]: i });
  return run;
}

export function borderBase(map: GameMap, { x, y, side }: Border, base: Base) {
  if (base === 'zero') return 0;
  const ax = side === 'w' ? x - 1 : x;
  const ay = side === 'n' ? y - 1 : y;
  const floors = [];
  if (map.inBounds(ax, ay)) floors.push(map.floorZ[map.idx(ax, ay)]);
  if (map.inBounds(x, y)) floors.push(map.floorZ[map.idx(x, y)]);
  return +((base === 'high' ? Math.max(...floors) : Math.min(...floors)).toFixed(4));
}

type Presets = Record<string, EdgeBrushDef>;

// A broken pane must leave its replacement frame at exactly the same elevation.
function resolveBrush(level: LevelDataV2, presets: Presets, name: string, base: number): string {
  const defs = level.edgeBrushes ??= {};
  const preset = presets[name];
  const brush = {
    ...preset,
    z0: +(base + (preset.z0 ?? 0)).toFixed(4),
    z1: +(base + (preset.z1 ?? 1)).toFixed(4),
  };
  if (preset.breaksTo) brush.breaksTo = resolveBrush(level, presets, preset.breaksTo, base);
  // Hand-authored levels may use short keys and omit default heights.
  const signature = (def: EdgeBrushDef) =>
    JSON.stringify(Object.entries({ z0: 0, z1: 1, ...def }).sort(([a], [b]) => a.localeCompare(b)));
  const expected = signature(brush);
  const same = Object.keys(defs).find((key) => signature(defs[key]) === expected);
  if (same !== undefined) return same;
  const id = name.toLowerCase().replaceAll(' ', '_') + (base ? '@' + base : '');
  let key = id;
  for (let i = 2; Object.hasOwn(defs, key); i++) {
    key = id + '_' + i;
  }
  defs[key] = brush;
  return key;
}

export function applyBorders(level: LevelDataV2, map: GameMap, run: Border[], presets: Presets, name: string | null, base: Base) {
  const slot = (e: Border) => map.edgeSlot(e.x, e.y, e.side);
  const pending = new Map(run.map((e) => [slot(e), e]));
  const edges = level.edges ?? [];
  const keys = new Map<number, string>();
  const placed = (e: Border) => {
    if (name?.startsWith('local:')) return { ...e, brush: name.slice(6) };
    const z = borderBase(map, e, base);
    if (!keys.has(z)) keys.set(z, resolveBrush(level, presets, name!, z));
    return { ...e, brush: keys.get(z)! };
  };
  if (name === null) {
    const kept = edges.filter((e) => !pending.has(slot(e)));
    if (kept.length !== edges.length) level.edges = kept;
    return;
  }
  // Preserve file order so painting the same material twice is a no-op.
  for (const e of edges) {
    if (!pending.delete(slot(e))) continue;
    const brush = placed(e).brush;
    if (brush !== e.brush) delete e.opens;
    e.brush = brush;
  }
  for (const e of pending.values()) edges.push(placed(e));
  level.edges = edges;
}
