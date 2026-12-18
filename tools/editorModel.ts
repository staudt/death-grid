import { decodeHeight, encodeHeight, HEIGHT_STEP, type LevelDataV2 } from '../src/world/levelFormat';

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

/** A sky cell needs a ceiling material before a finite ceiling can render. */
export function cover(level: LevelDataV2, x: number, y: number, texture: string) {
  const original = level.brushes[level.rows[y][x]];
  if (original.ceil === null || !(original.ceil ?? level.defaultCeil)) {
    const brush = { ...original, ceil: texture };
    const match = Object.keys(level.brushes).find((k) => JSON.stringify(level.brushes[k]) === JSON.stringify(brush));
    const key = match ?? [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].find((k) => !level.brushes[k]);
    if (!key) throw new Error('No free brush characters for a ceiling.');
    level.brushes[key] = brush;
    setChar(level.rows, x, y, key);
  }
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
