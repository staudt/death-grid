import type { EntityDef, GameMap } from '../world/map';
import { isEnemy } from './roster';
import type { Spawner } from './waves';

/** Explore routes use cell entry and one-shot spawn groups. Rebuilt on restart. */
export class Route {
  private readonly triggers = new Map<number, Set<string>>();
  private readonly exits = new Set<number>();
  private readonly pending = new Set<string>();
  private readonly spawns = new Map<string, EntityDef[]>();
  private readonly waiting: EntityDef[] = [];
  private exitHint?: string;
  private lastCell = -1;

  constructor(private readonly map: GameMap, private readonly enemies: Spawner) {
    for (const e of map.entities) {
      const cell = map.idx(Math.floor(e.x), Math.floor(e.y));
      const group = e.group ?? '';
      if (e.type === 'exit') {
        this.exits.add(cell);
        if (typeof e.hint === 'string') this.exitHint ??= e.hint;
      }
      if (e.type === 'encounter') {
        this.pending.add(group);
        if (!this.triggers.has(cell)) this.triggers.set(cell, new Set());
        this.triggers.get(cell)!.add(group);
      }
      if (e.type === 'zombie_spawn') {
        if (!this.spawns.has(group)) this.spawns.set(group, []);
        this.spawns.get(group)!.push(e);
      }
    }
  }

  update(x: number, y: number) {
    const cell = this.map.idx(Math.floor(x), Math.floor(y));
    const entered = cell !== this.lastCell;
    this.lastCell = cell;
    if (entered) {
      const groups = this.triggers.get(cell);
      if (groups) {
        for (const group of groups) {
          if (!this.pending.delete(group)) continue;
          this.waiting.push(...this.spawns.get(group) ?? []);
        }
      }
    }
    // An enemy from a previous fight can still be standing on an encounter marker.
    let blocked = 0;
    for (const p of this.waiting) {
      const kind = isEnemy(p.enemy) ? p.enemy : 'possessed';
      if (this.enemies.canSpawn?.(p.x, p.y, kind) === false) this.waiting[blocked++] = p;
      else this.enemies.spawn(p.x, p.y, kind);
    }
    this.waiting.length = blocked;
    if (!this.exits.has(cell)) return;
    if (!blocked && !this.pending.size && !this.enemies.aliveCount) return 'victory';
    if (entered) return 'blocked';
  }

  objective() {
    const alive = this.enemies.aliveCount + this.waiting.length;
    if (alive) return 'Clear the area · ' + alive + ' remaining';
    if (this.pending.size) return this.map.data.objective ?? 'Explore the area';
    if (!this.exits.size) return 'Area clear';
    if (this.exitHint) return this.exitHint;
    if (!this.triggers.size && this.map.data.objective) return this.map.data.objective;
    return 'Reach the exit';
  }
}
