import { decodeHeight, encodeHeight, HEIGHT_STEP, type BrushDef, type LevelDataV2 } from '../src/world/levelFormat';

export type Layer = 'floorZ' | 'ceilZ';

function setChar(rows: string[], x: number, y: number, ch: string) {
  while (rows.length <= y) rows.push('');
  const row = rows[y].padEnd(x + 1, '.');
  rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

/** Keep existing absolute heights when moving the layer's encoding range. */
function fitRange(level: LevelDataV2, target: number) {
  const base = level.zBase ?? 0;
  const span = 35 * HEIGHT_STEP;
  if (target >= base && target <= base + span) return;
  let low = target;
  let high = target;
  for (const layer of [level.floorZ, level.ceilZ]) {
    for (const row of layer ?? []) {
      for (const ch of row) {
        const z = decodeHeight(ch, base);
        if (z === undefined || z === Infinity) continue;
        low = Math.min(low, z);
        high = Math.max(high, z);
      }
    }
  }
  if (high - low > span) throw new Error('Height layers can span at most 8.75 units.');
  for (const key of ['floorZ', 'ceilZ'] as const) {
    if (level[key]) level[key] = level[key].map((row) =>
      [...row].map((ch) => encodeHeight(decodeHeight(ch, base), low)).join(''));
  }
  level.zBase = low;
}

export function setHeight(level: LevelDataV2, x: number, y: number, layer: Layer, value?: number) {
  if (level[layer]?.[y]?.[x] !== undefined) setChar(level[layer]!, x, y, '.');
  if (value === undefined) return;
  if (value !== Infinity) fitRange(level, value);
  setChar(level[layer] ??= [], x, y, encodeHeight(value, level.zBase));
}

export type CellSurface = 'side' | 'sideUpper' | 'floor' | 'ceil';

function freeBrushKey(level: LevelDataV2) {
  for (const key of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
    if (!level.brushes[key]) return key;
  }
  // Large palettes can exhaust ASCII. Keep each additional letter one UTF-16 unit wide.
  for (let code = 0xc0; code < 0xd800; code++) {
    const key = String.fromCharCode(code);
    if (/\p{L}/u.test(key) && !level.brushes[key]) return key;
  }
  throw new Error('No free brush characters for this material combination.');
}

/** Reuse material combinations without changing the shared brush or adjacent cells. */
function assignBrush(level: LevelDataV2, x: number, y: number, brush: BrushDef) {
  const signature = (b: BrushDef) => JSON.stringify(Object.entries(b).sort(([a], [b]) => a.localeCompare(b)));
  const wanted = signature(brush);
  const keys = Object.keys(level.brushes);
  const match = keys.find(k => signature(level.brushes[k]) === wanted);
  const key = match ?? freeBrushKey(level);
  if (!match) level.brushes[key] = brush;
  setChar(level.rows, x, y, key);
}

/** An empty choice restores automatic wall mapping, the default floor or open sky. */
export function setCellTexture(level: LevelDataV2, x: number, y: number, field: CellSurface, texture: string) {
  const original = level.brushes[level.rows[y][x]] ?? {};
  if (field === 'ceil') {
    if (!texture) return setHeight(level, x, y, 'ceilZ', Infinity);
    const top = decodeHeight(level.ceilZ?.[y]?.[x], level.zBase) ?? original.ceilZ;
    if (top === Infinity || original.ceil === null || !(original.ceil ?? level.defaultCeil)) {
      const floor = decodeHeight(level.floorZ?.[y]?.[x], level.zBase) ?? original.floorZ ?? 0;
      setHeight(level, x, y, 'ceilZ', Math.round(floor / HEIGHT_STEP) * HEIGHT_STEP + 1);
    }
  }
  if (original[field] === texture || (!texture && !original[field])) return;
  const brush = { ...original };
  if (texture) brush[field] = texture;
  else delete brush[field];
  assignBrush(level, x, y, brush);
}

export function paint(level: LevelDataV2, x: number, y: number, brush: string, keep: boolean) {
  const old = level.rows[y]?.[x];
  if (!old || level.brushes[old]?.entity || level.brushes[brush]?.entity || !level.brushes[brush]) return;
  setChar(level.rows, x, y, brush);
  if (!keep) {
    setHeight(level, x, y, 'floorZ');
    setHeight(level, x, y, 'ceilZ');
  }
}

/** One immutable snapshot per completed stroke, including multi-cell drags. */
export class Draft {
  private past: LevelDataV2[] = [];
  private future: LevelDataV2[] = [];
  current: LevelDataV2;

  private source?: LevelDataV2;
  constructor(level: LevelDataV2, saved = true) {
    this.current = level;
    if (saved) this.source = level;
  }

  // Vite reloads pages when the level glob changes. Preserve undo/redo and
  // the identity of the saved snapshot without serializing the same level twice.
  snapshot() {
    const states = [...this.past, this.current, ...this.future];
    return { states, cursor: this.past.length, saved: this.source ? states.indexOf(this.source) : -1 };
  }

  static restore({ states, cursor, saved }: ReturnType<Draft['snapshot']>) {
    const draft = new Draft(states[cursor], false);
    draft.source = states[saved];
    draft.past = states.slice(0, cursor);
    draft.future = states.slice(cursor + 1);
    return draft;
  }

  markSaved() { this.source = this.current; }

  get changed() { return this.current !== this.source; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  edit(apply: (level: LevelDataV2) => void) {
    const next = structuredClone(this.current);
    apply(next);
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.past.push(this.current);
    if (this.past.length > 80) this.past.shift();
    this.future = [];
    this.current = next;
  }

  undo() {
    if (!this.canUndo) return;
    this.future.push(this.current);
    this.current = this.past.pop()!;
  }

  redo() {
    if (!this.canRedo) return;
    this.past.push(this.current);
    this.current = this.future.pop()!;
  }
}
