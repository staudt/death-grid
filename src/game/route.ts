import type { EntityDef, GameMap } from '../world/map';
import { isEnemy, type EnemyName } from './roster';

/** A placed enemy as the route sees it. */
export interface Sentry {
  readonly alive: boolean;
  /** Awake, or reacting to a rouse. */
  readonly roused: boolean;
  wake(): void;
}

/** What an explore route needs from the zombie system. */
export interface RouteEnemies {
  spawn(x: number, y: number, kind: EnemyName, idleFacing: number): Sentry;
  readonly aliveCount: number;
}

/** Facing for a placed enemy: its own angle, else toward the nearest encounter of its group. */
export function sentryFacing(e: EntityDef, entities: readonly EntityDef[]) {
  if (typeof e.angle === 'number') return e.angle;
  let best = Infinity;
  let facing = 0;
  for (const t of entities) {
    if (t.type !== 'encounter' || (t.group ?? '') !== (e.group ?? '')) continue;
    const d = (t.x - e.x) ** 2 + (t.y - e.y) ** 2;
    if (d < best && d > 1e-6) {
      best = d;
      facing = Math.atan2(t.y - e.y, t.x - e.x);
    }
  }
  return facing;
}

/**
 * Explore routes place every enemy at load, standing idle. Entering an encounter cell,
 * or any member noticing the player or taking a hit, rouses the whole group once.
 * Rebuilt on restart.
 */
export class Route {
  private readonly triggers = new Map<number, Set<string>>();
  private readonly exits = new Set<number>();
  private readonly pending = new Set<string>();
  private readonly groups = new Map<string, Sentry[]>();
  private exitHint?: string;
  private lastCell = -1;

  constructor(private readonly map: GameMap, private readonly enemies: RouteEnemies) {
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
        this.pending.add(group);
        const kind = isEnemy(e.enemy) ? e.enemy : 'possessed';
        const sentry = enemies.spawn(e.x, e.y, kind, sentryFacing(e, map.entities));
        if (!this.groups.has(group)) this.groups.set(group, []);
        this.groups.get(group)!.push(sentry);
      }
    }
  }

  private rouse(group: string) {
    if (!this.pending.delete(group)) return;
    for (const s of this.groups.get(group) ?? []) s.wake();
  }

  update(x: number, y: number) {
    const cell = this.map.idx(Math.floor(x), Math.floor(y));
    const entered = cell !== this.lastCell;
    this.lastCell = cell;
    if (entered) {
      const groups = this.triggers.get(cell);
      if (groups) for (const group of groups) this.rouse(group);
    }
    for (const group of this.pending) {
      if (this.groups.get(group)?.some(s => s.roused)) this.rouse(group);
    }
    if (!this.exits.has(cell)) return;
    if (!this.pending.size && !this.enemies.aliveCount) return 'victory';
    if (entered) return 'blocked';
  }

  /** Living enemies in groups that have been roused. */
  private get engaged() {
    let n = 0;
    for (const [group, list] of this.groups) {
      if (this.pending.has(group)) continue;
      for (const s of list) if (s.alive) n++;
    }
    return n;
  }

  objective() {
    const alive = this.engaged;
    if (alive) return 'Clear the area · ' + alive + ' remaining';
    if (this.pending.size) return this.map.data.objective ?? 'Explore the area';
    if (!this.exits.size) return 'Area clear';
    if (this.exitHint) return this.exitHint;
    if (!this.triggers.size && this.map.data.objective) return this.map.data.objective;
    return 'Reach the exit';
  }
}
