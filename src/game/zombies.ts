import type { WorldSprite } from '../render/sprites';
import { ElectricOrbs } from './electricOrbs';
import { PLAYER_RADIUS } from './player';
import { FlowField } from './pathing';
import type { GameContext } from './types';
import { isSpecial, type EnemyName, type Special } from './roster';
import { Zombie, zombieHeight, zombieRadius, type EnemyPreview } from './zombie';

/** Dead zombies kept around as corpses before the oldest are removed. */
export const MAX_CORPSES = 40;

/** Owns every zombie: spawning, updating, corpse culling and sprite collection. */
export class ZombieManager {
  readonly field = new FlowField();
  readonly zombies: Zombie[] = [];
  readonly orbs: ElectricOrbs;
  private readonly reeled = new Set<Zombie>();
  private lastKick = -Infinity;
  chargedKick = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly preview?: EnemyPreview,
    private readonly roster?: ReadonlyMap<Special, EnemyPreview>,
  ) {
    this.orbs = new ElectricOrbs(ctx);
  }

  get kickTime() {
    return this.ctx.time - this.lastKick;
  }

  /** Hit the nearest reachable body in a forward cone, even if the kick misses the crosshair. */
  kick(charge = 0) {
    if (this.ctx.player.recovering || this.kickTime < 0.58) return;
    this.lastKick = this.ctx.time;
    this.chargedKick = charge > 0;
    const { player: p, map, sfx } = this.ctx;
    const fx = Math.cos(p.angle);
    const fy = Math.sin(p.angle);
    const running = p.sprinting && p.vx * fx + p.vy * fy > 2.6;
    let target: Zombie | undefined;
    let best = 1.35;
    for (const z of this.zombies) {
      if (!z.canBeKicked) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= best || dx * fx + dy * fy < dist * 0.78) continue;
      const knee = p.z + 0.35;
      const body = z.z + z.lift + z.height * 0.45;
      if (Math.abs(body - knee) > 0.48 || !map.lineOfSight(p.x, p.y, z.x, z.y, knee, body) ||
          map.reachBlocked(p.x, p.y, z.x, z.y, knee)) continue;
      best = dist;
      target = z;
    }
    sfx.play('kick_swing');
    if (!target) return;
    // Momentum sets a minimum strength without stacking past a full charge.
    const jumping = !p.grounded;
    const momentum = running && jumping ? 0.8 : running || jumping ? 0.6 : 0;
    const strength = Math.max(charge, momentum);
    target.kickAway(fx, fy, strength, best);
    sfx.play('impact_flesh', { pitch: 0.9 - strength * 0.3 });
    this.ctx.shake(0.14 + strength * 0.16);
  }

  canSpawn(x: number, y: number, name: EnemyName) {
    const variant = this.preview ?? (isSpecial(name) ? this.roster?.get(name) : undefined);
    const kind = variant?.kind ?? (isSpecial(name) ? 'walker' : name);
    const radius = zombieRadius(kind, variant);
    const feet = this.ctx.map.floorAt(x, y);
    const top = feet + zombieHeight(kind, variant);
    return !this.zombies.some(o => o.alive && feet < o.z + o.height && o.z < top &&
      (o.x - x) ** 2 + (o.y - y) ** 2 < (o.radius + radius) ** 2);
  }

  spawn(x: number, y: number, name: EnemyName = 'walker') {
    const atlas = this.ctx.atlases.get('zombie');
    if (!atlas) throw new Error('ZombieManager: "zombie" atlas not loaded');
    const variant = this.preview ?? (isSpecial(name) ? this.roster?.get(name) : undefined);
    const kind = isSpecial(name) ? 'walker' : name;
    const z = new Zombie(this.ctx, atlas, this.field, variant?.kind ?? kind, x, y, this.orbs, variant);
    z.z = this.ctx.map.floorAt(x, y);
    this.zombies.push(z);
    this.ctx.actors.push(z);
    return z;
  }

  update(dt: number) {
    const { map, player } = this.ctx;
    const list = this.zombies;
    // A tumbling player can stagger each body along the slide once.
    if (!player.fallingBack) this.reeled.clear();
    else {
      const dx = player.x - player.prevX;
      const dy = player.y - player.prevY;
      const distance = Math.hypot(dx, dy);
      for (const z of list) {
        if (distance < 0.001 || !z.canBeKicked || this.reeled.has(z)) continue;
        const x = z.x - player.x;
        const y = z.y - player.y;
        if (x * dx + y * dy <= 0 || Math.hypot(x, y) > PLAYER_RADIUS + z.radius ||
            Math.abs(z.z - player.z) > 0.4 || map.reachBlocked(player.x, player.y, z.x, z.y, player.z + 0.3) ||
            !map.lineOfSight(player.x, player.y, z.x, z.y, player.z + 0.3, z.z + 0.3)) continue;
        z.reel(dx / distance, dy / distance);
        this.reeled.add(z);
      }
    }
    this.orbs.update(dt, list);
    this.field.update(map, player.x, player.y, dt);
    // Resolve secondary pushes before anyone moves. They never trigger another transfer.
    for (const z of list) z.shareImpulse(list);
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
    this.orbs.collectSprites(out);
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
    this.reeled.clear();
    this.orbs.clear();
    this.lastKick = -Infinity;
    this.chargedKick = false;
    this.removeWhere(() => true);
  }
}
