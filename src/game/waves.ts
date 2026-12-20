import type { GameContext } from './types';
import type { EnemyName } from './roster';
import { zombieHeight, type ZombieKind } from './zombie';

/** What the wave director needs from the zombie system. */
export interface Spawner {
  canSpawn?(x: number, y: number, kind: EnemyName): boolean;
  spawn(x: number, y: number, kind: EnemyName): unknown;
  readonly aliveCount: number;
}

export interface WaveDef {
  count: number;
  /** Relative weights. */
  mix: Partial<Record<ZombieKind, number>>;
  /** Seconds between spawns. */
  interval: number;
  /** Cap on simultaneously alive zombies. */
  maxAlive: number;
}

export const DEFAULT_WAVES: WaveDef[] = [
  { count: 8, mix: { possessed: 1 }, interval: 1.6, maxAlive: 6 },
  { count: 14, mix: { possessed: 4, sprinter: 1 }, interval: 1.2, maxAlive: 9 },
  { count: 20, mix: { possessed: 4, sprinter: 2, bruiser: 0.5 }, interval: 1.0, maxAlive: 12 },
  { count: 26, mix: { possessed: 3, sprinter: 3, bruiser: 1 }, interval: 0.8, maxAlive: 14 },
  { count: 34, mix: { possessed: 3, sprinter: 3, bruiser: 1.5 }, interval: 0.6, maxAlive: 18 },
];

export type WavePhase = 'intermission' | 'active' | 'victory';

/**
 * "Hold the safe room": escalating waves spawned out of sight, with a breather between waves
 * where supplies drop.
 */
export class WaveDirector {
  phase: WavePhase = 'intermission';
  /** 1-based index of the current (or upcoming) wave. */
  wave = 1;
  timer: number;
  private toSpawn = 0;
  private spawnTimer = 0;

  constructor(
    private readonly ctx: GameContext,
    private readonly spawner: Spawner,
    private readonly spawnPoints: { x: number; y: number }[],
    private readonly waves: WaveDef[] = DEFAULT_WAVES,
    private readonly hooks: { onIntermission?(wave: number): void; onVictory?(): void } = {},
    firstDelay = 5,
  ) {
    if (!spawnPoints.length) throw new Error('Waves require at least one zombie_spawn');
    this.timer = firstDelay;
  }

  get totalWaves() {
    return this.waves.length;
  }

  /** Zombies of this wave still to kill (alive + not yet spawned). */
  get remaining() {
    return this.phase === 'active' ? this.toSpawn + this.spawner.aliveCount : 0;
  }

  objective(title: string) {
    const detail =
      this.phase === 'victory'
        ? 'All waves survived'
        : this.phase === 'intermission'
          ? `Wave ${this.wave} / ${this.totalWaves} in ${Math.ceil(this.timer)}s`
          : `Wave ${this.wave} / ${this.totalWaves} · ${this.remaining} left`;
    return { title, detail };
  }

  update(dt: number) {
    if (this.phase === 'victory') return;
    if (this.phase === 'intermission') {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
      return;
    }
    const def = this.waves[this.wave - 1];
    this.spawnTimer -= dt;
    if (this.toSpawn > 0 && this.spawnTimer <= 0 && this.spawner.aliveCount < def.maxAlive) {
      const kind = this.pickKind(def);
      const p = this.pickSpawn(kind);
      if (!p) return;
      this.spawner.spawn(p.x, p.y, kind);
      this.toSpawn--;
      this.spawnTimer = def.interval * (0.6 + this.ctx.rng.next() * 0.8);
    }
    if (this.toSpawn === 0 && this.spawner.aliveCount === 0) this.endWave();
  }

  private startWave() {
    const def = this.waves[this.wave - 1];
    this.phase = 'active';
    this.toSpawn = def.count;
    this.spawnTimer = 0.5;
    this.ctx.hud.announce(`WAVE ${this.wave}`, this.wave === this.totalWaves ? 'Final wave' : 'They are coming', 2.5);
    this.ctx.sfx.play('wave_start');
  }

  private endWave() {
    this.ctx.sfx.play('wave_clear');
    if (this.wave >= this.totalWaves) {
      this.phase = 'victory';
      this.ctx.hud.announce('SURVIVED', 'The safe room holds', 4);
      this.hooks.onVictory?.();
      return;
    }
    this.ctx.hud.announce('WAVE CLEARED', 'Resupply incoming', 2.5);
    this.wave++;
    this.phase = 'intermission';
    this.timer = 10;
    this.hooks.onIntermission?.(this.wave);
  }

  private pickKind(def: WaveDef) {
    const entries = Object.entries(def.mix) as [ZombieKind, number][];
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = this.ctx.rng.next() * total;
    for (const [k, w] of entries) {
      r -= w;
      if (r <= 0) return k;
    }
    return entries[0][0];
  }

  /** Prefer spawn points the player can't see and that aren't right next to them. */
  private pickSpawn(kind: ZombieKind) {
    const { player, map, rng } = this.ctx;
    const eye = player.eyeZ();
    const target = zombieHeight(kind) * 0.9;
    let best: { x: number; y: number } | undefined;
    let bestScore = -Infinity;
    for (const p of this.spawnPoints) {
      if (this.spawner.canSpawn?.(p.x, p.y, kind) === false) continue;
      const d = Math.hypot(p.x - player.x, p.y - player.y);
      const seen = map.lineOfSight(player.x, player.y, p.x, p.y, eye, map.floorAt(p.x, p.y) + target);
      const score = (d < 4 ? -100 : 0) + (seen ? -10 : 0) + rng.next() * 5 + Math.min(d, 12) * 0.3;
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    return best;
  }
}
