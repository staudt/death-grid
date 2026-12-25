import type { EntityDef, GameMap } from '../world/map';
import { isEnemy, type EnemyName } from './roster';

/** A placed enemy as the route sees it. */
export interface Sentry {
  readonly alive: boolean;
  /** Alerted or fighting. */
  readonly roused: boolean;
  /** Where an alerted member is heading to look. Undefined while calm or fighting. */
  readonly lead?: { x: number; y: number };
  /** Send a calm member to look at (x, y). It attacks only once it sees the player. */
  alert(x: number, y: number): void;
}

/** What an explore route needs from the zombie system. */
export interface RouteEnemies {
  /** Without a facing, the enemy rises from the ground already hunting the player. */
  spawn(x: number, y: number, kind: EnemyName, idleFacing?: number): Sentry;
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
 * Explore routes place every enemy at load, standing idle. Entering an encounter cell alerts
 * the group toward that trigger. Any member becoming alert or spotting the player alerts the
 * rest toward its lead. Members fight only what they see. Rebuilt on restart.
 * Spawns marked `ambush` stay hidden until their group is roused, then rise and hunt the player.
 */
export class Route {
  /** Trigger cell → group → trigger position. */
  private readonly triggers = new Map<number, Map<string, { x: number; y: number }>>();
  private readonly exits = new Set<number>();
  private readonly pending = new Set<string>();
  private readonly groups = new Map<string, Sentry[]>();
  private readonly ambushes = new Map<string, { x: number; y: number; kind: EnemyName }[]>();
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
        if (!this.triggers.has(cell)) this.triggers.set(cell, new Map());
        const groups = this.triggers.get(cell)!;
        if (!groups.has(group)) groups.set(group, { x: e.x, y: e.y });
      }
      if (e.type === 'zombie_spawn') {
        this.pending.add(group);
        const kind = isEnemy(e.enemy) ? e.enemy : 'possessed';
        if (!this.groups.has(group)) this.groups.set(group, []);
        if (e.ambush === true) {
          if (!this.ambushes.has(group)) this.ambushes.set(group, []);
          this.ambushes.get(group)!.push({ x: e.x, y: e.y, kind });
          continue;
        }
        const sentry = enemies.spawn(e.x, e.y, kind, sentryFacing(e, map.entities));
        this.groups.get(group)!.push(sentry);
      }
    }
  }

  private rouse(group: string, x: number, y: number) {
    if (!this.pending.delete(group)) return;
    const list = this.groups.get(group) ?? [];
    for (const s of list) s.alert(x, y);
    for (const a of this.ambushes.get(group) ?? []) list.push(this.enemies.spawn(a.x, a.y, a.kind));
  }

  update(x: number, y: number) {
    const cell = this.map.idx(Math.floor(x), Math.floor(y));
    const entered = cell !== this.lastCell;
    this.lastCell = cell;
    if (entered) {
      const groups = this.triggers.get(cell);
      if (groups) for (const [group, at] of groups) this.rouse(group, at.x, at.y);
    }
    for (const group of this.pending) {
      const members = this.groups.get(group);
      // Silent kills can wipe out a group before it is roused. Ambushers still wait for their trigger.
      if (members?.length && !this.ambushes.has(group) && members.every(s => !s.alive)) {
        this.pending.delete(group);
        continue;
      }
      // A member that is fighting has seen the player, so it passes on where they are.
      const first = members?.find(s => s.roused);
      if (first) {
        const lead = first.lead;
        this.rouse(group, lead ? lead.x : x, lead ? lead.y : y);
      }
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
