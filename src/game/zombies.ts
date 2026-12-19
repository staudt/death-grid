import type { WorldSprite } from '../render/sprites';
import { FlowField } from './pathing';
import type { GameContext } from './types';
import { Zombie, type ZombieKind } from './zombie';

/** Dead zombies kept around as corpses before the oldest are removed. */
export const MAX_CORPSES = 40;

/** Owns every zombie: spawning, updating, corpse culling and sprite collection. */
export class ZombieManager {
  readonly field = new FlowField();
  readonly zombies: Zombie[] = [];

  constructor(private readonly ctx: GameContext) {}

  spawn(x: number, y: number, kind: ZombieKind = 'walker') {
    const atlas = this.ctx.atlases.get('zombie');
    if (!atlas) throw new Error('ZombieManager: "zombie" atlas not loaded');
    const z = new Zombie(this.ctx, atlas, this.field, kind, x, y);
    z.z = this.ctx.map.floorAt(x, y);
    this.zombies.push(z);
    this.ctx.actors.push(z);
    return z;
  }

  update(dt: number) {
    const { map, player } = this.ctx;
    this.field.update(map, player.x, player.y, dt);
    const list = this.zombies;
    let dead = 0;
    for (let i = 0; i < list.length; i++) {
      list[i].update(dt, list);
      if (!list[i].alive) dead++;
    }
    if (dead > MAX_CORPSES) this.cullCorpses(dead - MAX_CORPSES);
  }

  private cullCorpses(n: number) {
    const corpses = this.zombies.filter((z) => !z.alive).sort((a, b) => a.deathSeq - b.deathSeq);
    const doomed = new Set(corpses.slice(0, n));
    this.removeWhere((z) => doomed.has(z));
  }

  private removeWhere(pred: (z: Zombie) => boolean) {
    const filter = (arr: unknown[]) => {
      let o = 0;
      for (let i = 0; i < arr.length; i++) if (!pred(arr[i] as Zombie)) arr[o++] = arr[i];
      arr.length = o;
    };
    filter(this.zombies);
    // ctx.actors is shared with other systems: only touch our own entries.
    const actors = this.ctx.actors;
    let o = 0;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a instanceof Zombie && pred(a)) continue;
      actors[o++] = a;
    }
    actors.length = o;
  }

  collectSprites(out: WorldSprite[], viewX: number, viewY: number) {
    const far = this.ctx.map.fogFar;
    for (const z of this.zombies) {
      if (Math.abs(z.x - viewX) > far || Math.abs(z.y - viewY) > far) continue;
      z.collectSprite(out, viewX, viewY);
    }
  }

  get aliveCount() {
    let n = 0;
    for (const z of this.zombies) if (z.alive) n++;
    return n;
  }

  /** Nearest living zombie to a point (minimap / debug), or null. */
  nearest(x: number, y: number): Zombie | null {
    let best: Zombie | null = null;
    let bd = Infinity;
    for (const z of this.zombies) {
      if (!z.alive) continue;
      const d = (z.x - x) ** 2 + (z.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = z;
      }
    }
    return best;
  }

  /** Remove every zombie (living and dead), e.g. on level restart. */
  clear() {
    this.removeWhere(() => true);
  }
}
