import type { Tracers } from '../render/tracers';
import type { Rng } from '../core/rng';
import type { PostParams } from '../render/postfx';
import type { LoadedAtlas, WorldSprite } from '../render/sprites';
import type { GameMap } from '../world/map';
import type { Noise } from './noise';
import type { Player } from './player';

/**
 * Shared contracts between gameplay systems. Systems never import each other directly;
 * they talk through GameContext so they can be developed (and replaced) independently.
 */

export type HitZone = 'head' | 'body' | 'legs';

export interface HitInfo {
  /** Height relative to the actor's feet, as a fraction of standing height. */
  z: number;
  /** True for individual pellets from a shotgun blast. */
  shotgunPellet?: boolean;
  macheteDropChance?: number;
  /** Close-quarters player hit (machete). Unaware enemies take sneak-attack damage. */
  melee?: boolean;
  /** Knockback impulse along (dirX, dirY). */
  force: number;
  dirX: number;
  dirY: number;
}

/** Anything bullets can hit (zombies, explosive barrels...). */
export interface Actor {
  /** Roster name for enemies (possessed, sprinter, electrician, bruiser). */
  readonly enemy?: string;
  x: number;
  y: number;
  /** Collision/hit radius in world units. */
  radius: number;
  /** Feet height (world z); 0 when omitted. */
  z?: number;
  /** Lift above the floor during a jump. */
  readonly lift?: number;
  /** Height in world units (zombie ≈ 0.95). */
  height: number;
  /** Current target height when a pose is lower than the full movement collider. */
  readonly hitHeight?: number;
  /** Classify a hit using the current pose. Non-anatomical targets take body damage. */
  hitZone?(heightFraction: number): HitZone;
  /** Headshot multiplier for multi-pellet attacks, normally 2. */
  readonly pelletHeadMultiplier?: number;
  alive: boolean;
  /** Hasn't spotted the player. Melee hits on it count as sneak attacks. */
  readonly unaware?: boolean;
  /** Returns true if this hit killed it. */
  hurt(dmg: number, hit: HitInfo): boolean;
}

export type SfxName = typeof import('../content/sounds').sounds[number];

export interface SfxPlayOpts {
  /** World position for distance attenuation + stereo panning. Omit for UI/player sounds. */
  x?: number;
  y?: number;
  volume?: number;
  /** Playback-rate multiplier (random variation applied on top). */
  pitch?: number;
}

export interface SfxApi {
  play(name: SfxName, opts?: SfxPlayOpts): void;
  /** Listener pose, updated every frame. */
  setListener(x: number, y: number, angle: number): void;
  /** Rain / wind loop on/off, 0..1. */
  setAmbience(level: number): void;
  setVolume(v: number): void;
  /** Must be called from a user gesture (browser autoplay policy). */
  unlock(): void;
}

export interface EffectsApi {
  tracers: Pick<Tracers, 'add'>;
  /** Blood burst at a hit point, sprayed along (dirX, dirY). */
  blood(x: number, y: number, z: number, dirX: number, dirY: number, amount: number): void;
  /** Dust/spark puff where a bullet hits a wall. */
  impact(x: number, y: number, z: number): void;
  /** Glass shards from a pane on the segment (x0,y0)-(x1,y1) between heights z0..z1, thrown along (dirX, dirY). */
  shatter(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, dirX: number, dirY: number): void;
  /** Persistent blood pool decal on the floor (when a zombie dies). */
  bloodPool(x: number, y: number, size: number): void;
  /** Ejected shell casing from the player's position. */
  shell(x: number, y: number, angle: number): void;
  update(dt: number): void;
  collectSprites(out: WorldSprite[]): void;
}

export interface HudEvents {
  hitMarker(kill: boolean, headshot: boolean): void;
  /** World angle (radians) the damage came from, for the directional indicator. */
  damageFrom(angle: number): void;
  /** Centered announcement (e.g. "YOU DIED"). */
  announce(text: string, sub?: string, secs?: number): void;
  /** Small pickup feed line (e.g. "+12 SHELLS"). */
  feed(text: string): void;
}

export interface TransientLight {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  /** Seconds left; intensity fades with ttl / maxTtl. */
  ttl: number;
  maxTtl: number;
}

export interface GameContext {
  map: GameMap;
  player: Player;
  time: number;
  rng: Rng;
  atlases: Map<string, LoadedAtlas>;
  actors: Actor[];
  effects: EffectsApi;
  sfx: SfxApi;
  hud: HudEvents;
  post: PostParams;
  addLight(l: TransientLight): void;
  /** Camera shake impulse (0..1). */
  shake(amount: number): void;
  /** Kick the view (recoil): pitch in screen fractions, yaw in radians. */
  kick(pitch: number, yaw: number): void;
  /** Applies damage and returns true if the player blocks the hit. */
  damagePlayer(dmg: number, fromX: number, fromY: number, source?: 'melee' | 'shock'): boolean | void;
  /** Called by zombies on death (kills and scoring). */
  onKill(actor: Actor, headshot: boolean): void;
  /** Make a sound enemies can hear. Omitted by tools and tests that don't need hearing. */
  noise?(n: Noise): void;
}
