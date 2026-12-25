import { clamp, damp } from '../core/math';
import type { Input } from '../input/input';
import { drawScreenFrame, type LoadedAtlas } from '../render/sprites';
import type { View } from '../render/view';
import type { GameMap } from '../world/map';
import { Machete } from './machete';
import { NOISE } from './noise';
import type { Player } from './player';
import type { Actor, GameContext, SfxName } from './types';

/* ------------------------------------------------------------------------------------------ *
 * Data
 * ------------------------------------------------------------------------------------------ */

export type ReloadStyle = 'mag' | 'shell' | 'speedloader';

/** Logical animation slots; `WeaponDef.anims` maps them to atlas anim names. */
export type AnimKey = 'idle' | 'fire' | 'pump' | 'reloadStart' | 'reloadInsert' | 'reloadEnd' | 'reload' | 'switchIn' | 'switchOut';

export interface WeaponDef {
  id: string;
  /** Number key (1-6) that selects this weapon. */
  slot: number;
  name: string;
  ammoType: string;
  magSize: number;
  /** Max spare ammo; -1 = infinite (never touches the shared pool). */
  reserveMax: number;
  /** Damage per pellet at point-blank. */
  damage: number;
  headMultiplier?: number;
  pellets: number;
  /** Half-angle of the hip-fire cone (radians). */
  spread: number;
  /** Spread multiplier when fully aimed. */
  adsSpreadMul: number;
  /** Extra spread while moving at sprint speed (radians). */
  moveSpread: number;
  /** Bloom: each shot adds `perShot` (0..1 of `max` extra radians); recovers at `recover` per second. */
  bloom: { perShot: number; max: number; recover: number };
  /** Seconds between shots (for pump guns this includes the pump cycle). */
  fireInterval: number;
  auto: boolean;
  reload: ReloadStyle;
  /** View kick: pitch as a screen fraction, yaw jitter in radians. */
  recoil: { pitch: number; yaw: number };
  /** Max hit distance in world units. */
  range: number;
  /** Damage falloff: full damage up to `start` * range, linearly down to `min` at range. */
  falloff: { start: number; min: number };
  /** Knockback impulse per pellet. */
  force: number;
  /** Camera shake per shot (0..1). */
  shake: number;
  atlas: string;
  /** Logical anim -> atlas anim name. Missing keys are never used by this weapon. */
  anims: Partial<Record<AnimKey, string>>;
  /** Phase lengths in seconds (frames are stretched over them). */
  times: {
    pump: number;
    reloadStart: number;
    reloadInsert: number;
    reloadEnd: number;
    reload: number;
    switchIn: number;
    switchOut: number;
    /** Fraction of a shell insert or speedloader reload at which ammo is seated. */
    insertAt: number;
  };
  sfx: { fire: SfxName; pump?: SfxName; insert?: SfxName; dry: SfxName; switch: SfxName; reloadStart?: SfxName; reloadDone?: SfxName };
  muzzleLight: { r: number; g: number; b: number; radius: number; ttl: number };
  /** Hearing radius in tiles for each shot or swing (see NOISE). */
  noise: number;
  /**
   * Viewmodel layout (fractions of screen width/height for the anchor; scale as a fraction of H).
   * reloadLift/reloadShift: while reloading the gun is raised by reloadLift * H and pulled left by
   * reloadShift * H, so the loading hands are on screen and the reload reads clearly.
   */
  view: { x: number; y: number; scale: number; adsX: number; adsLift: number; kick: number; reloadLift?: number; reloadShift?: number; reloadZoom?: number };
  /** Ammo in the magazine when first given. */
  startMag: number;
  /** Cycle the atlas idle frames at their fps. Default holds frame 0 (procedural breathing is smoother). */
  idleLoop?: boolean;
}

const MUZZLE = { r: 1.6, g: 0.85, b: 0.3, radius: 4, ttl: 0.06 };
const NO_TIMES = { pump: 0, reloadStart: 0, reloadInsert: 0, reloadEnd: 0, reload: 0, switchIn: 0.25, switchOut: 0.2, insertAt: 0.6 };

export const WEAPON_DEFS: readonly WeaponDef[] = [
  {
    id: 'machete', slot: 1, name: 'MACHETE', atlas: 'machete',
    damage: 46, range: 1.4, force: 1.8,
    ammoType: '', magSize: 0, reserveMax: 0, startMag: 0,
    pellets: 0, spread: 0, adsSpreadMul: 1, moveSpread: 0,
    bloom: { perShot: 0, max: 0, recover: 0 },
    fireInterval: 0.5, auto: false, reload: 'mag',
    recoil: { pitch: 0, yaw: 0 }, falloff: { start: 1, min: 1 }, shake: 0,
    anims: { idle: 'idle' }, times: NO_TIMES,
    sfx: { fire: 'machete_swing', dry: 'dry_fire', switch: 'weapon_switch' },
    muzzleLight: { r: 0, g: 0, b: 0, radius: 0, ttl: 0 },
    noise: NOISE.macheteSwing,
    view: { x: 0.5, y: 1, scale: 0.0056, adsX: 0, adsLift: 0, kick: 0 },
  },
  {
    id: 'pistol',
    slot: 2,
    name: '.38 REVOLVER',
    ammoType: '.38',
    magSize: 6,
    reserveMax: 48,
    damage: 36,
    headMultiplier: 2.5,
    pellets: 1,
    spread: 0.005,
    adsSpreadMul: 0.35,
    moveSpread: 0.012,
    bloom: { perShot: 0.45, max: 0.014, recover: 2.8 },
    fireInterval: 0.34,
    auto: false,
    reload: 'speedloader',
    recoil: { pitch: 0.031, yaw: 0.004 },
    range: 40,
    falloff: { start: 0.5, min: 0.6 },
    force: 1.25,
    shake: 0.16,
    atlas: 'revolver',
    anims: { idle: 'idle', fire: 'fire', reload: 'reload', switchIn: 'switch_in', switchOut: 'switch_out' },
    times: { ...NO_TIMES, reload: 1.5, insertAt: 11 / 18 },
    sfx: {
      fire: 'pistol_fire', dry: 'dry_fire', switch: 'weapon_switch',
      reloadStart: 'revolver_open', insert: 'revolver_load', reloadDone: 'revolver_close',
    },
    muzzleLight: { ...MUZZLE, g: 0.8, r: 1.4 },
    noise: NOISE.revolver,
    view: { x: 0.95, y: 1.08, scale: 1 / 270, adsX: 0.74, adsLift: 0.03, kick: 0.45, reloadLift: 0.118, reloadShift: 0.014, reloadZoom: 0.2 },
    startMag: 6,
  },
  {
    id: 'shotgun',
    slot: 3,
    name: 'SHOTGUN',
    ammoType: 'SHELLS',
    magSize: 6,
    reserveMax: 48,
    damage: 11,
    pellets: 8,
    spread: 0.055,
    adsSpreadMul: 0.6,
    moveSpread: 0.012,
    bloom: { perShot: 0, max: 0, recover: 1 },
    fireInterval: 0.85,
    auto: false,
    reload: 'shell',
    recoil: { pitch: 0.05, yaw: 0.008 },
    range: 30,
    falloff: { start: 0.1, min: 0.18 },
    force: 0.7,
    shake: 0.55,
    atlas: 'shotgun',
    anims: {
      idle: 'idle',
      fire: 'fire',
      pump: 'pump',
      reloadStart: 'reload_start',
      reloadInsert: 'reload_insert',
      reloadEnd: 'reload_end',
      switchIn: 'switch_in',
      switchOut: 'switch_out',
    },
    times: { pump: 0.56, reloadStart: 0.28, reloadInsert: 0.42, reloadEnd: 0.3, reload: 0, switchIn: 0.3, switchOut: 0.2, insertAt: 0.55 },
    sfx: { fire: 'shotgun_fire', pump: 'shotgun_pump', insert: 'shell_insert', dry: 'dry_fire', switch: 'weapon_switch' },
    muzzleLight: { ...MUZZLE, radius: 4.5, r: 1.9, g: 1.0, b: 0.35 },
    noise: NOISE.shotgun,
    view: { x: 0.95, y: 1.08, scale: 0.0047, adsX: 0.72, adsLift: 0.03, kick: 1, reloadLift: 0.115, reloadShift: 0.08, reloadZoom: 0.06 },
    startMag: 6,
  },
  {
    id: 'smg',
    slot: 4,
    name: 'SMG',
    ammoType: '9MM',
    magSize: 30,
    reserveMax: 180,
    damage: 12,
    pellets: 1,
    spread: 0.014,
    adsSpreadMul: 0.5,
    moveSpread: 0.02,
    bloom: { perShot: 0.09, max: 0.026, recover: 1.8 },
    fireInterval: 0.075,
    auto: true,
    reload: 'mag',
    recoil: { pitch: 0.015, yaw: 0.0035 },
    range: 40,
    falloff: { start: 0.4, min: 0.45 },
    force: 0.45,
    shake: 0,
    atlas: 'smg',
    anims: { idle: 'idle', fire: 'fire', reload: 'reload', switchIn: 'switch_in', switchOut: 'switch_out' },
    times: { ...NO_TIMES, reload: 1.5 },
    sfx: { fire: 'smg_fire', dry: 'dry_fire', switch: 'weapon_switch', reloadStart: 'weapon_switch', reloadDone: 'weapon_switch' },
    muzzleLight: { ...MUZZLE, radius: 3.6, g: 0.8 },
    noise: NOISE.smg,
    view: { x: 0.95, y: 1.135, scale: 0.0047, adsX: 0.8, adsLift: 0.03, kick: 0.28 },
    startMag: 30,
  },
];

/* ------------------------------------------------------------------------------------------ *
 * Pure helpers (no DOM, no GameContext)
 * ------------------------------------------------------------------------------------------ */

/**
 * Nearest forward intersection of a ray (origin o, unit direction d) with a circle.
 * Returns the distance t >= 0 along the ray, 0 if the origin is already inside, or null on a miss.
 */
export function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t0 = -b - sq;
  if (t0 >= 0) return t0;
  const t1 = -b + sq;
  return t1 >= 0 ? 0 : null;
}

/** Linear damage falloff: 1 up to `start * range`, then down to `min` at `range`. */
export function damageFalloff(dist: number, range: number, start: number, min: number): number {
  const d0 = range * start;
  if (dist <= d0) return 1;
  const k = clamp((dist - d0) / Math.max(1e-6, range - d0), 0, 1);
  return 1 + (min - 1) * k;
}

export interface TraceResult {
  kind: 'none' | 'wall' | 'floor' | 'ceil' | 'actor';
  /** Horizontal distance along the ray. */
  t: number;
  /** World height at the hit. */
  z: number;
  actor?: Actor;
  /** Edge slot that stopped the ray (GameMap.edgeSlot), or -1. */
  edge: number;
}

/**
 * Trace one bullet. (dx, dy) is a unit direction; `slope` is world z gained per unit of horizontal
 * distance; eyeZ is the absolute start height. Floors, ceilings, cell sides, edges and doors stop the
 * ray (GameMap.raycast3d); the nearest alive actor in front of them whose hit height above its feet
 * is within [0, height] is returned. Actor hits report z relative to the actor's feet.
 */
export function tracePellet(
  map: Pick<GameMap, 'raycast3d' | 'hit'>,
  actors: readonly Actor[],
  ox: number,
  oy: number,
  eyeZ: number,
  dx: number,
  dy: number,
  slope: number,
  range: number,
): TraceResult {
  const tMax = Math.max(0, map.raycast3d(ox, oy, eyeZ, dx, dy, slope, range));
  const kind = map.hit.kind;
  const edge = kind === 'edge' ? map.hit.edge : -1;

  let best: Actor | undefined;
  let bestT = tMax;
  let bestZ = 0;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (!a.alive) continue;
    const t = rayCircle(ox, oy, dx, dy, a.x, a.y, a.radius);
    if (t === null || t >= bestT) continue;
    const z = eyeZ + slope * t - (a.z ?? 0) - (a.lift ?? 0);
    if (z < 0 || z > (a.hitHeight ?? a.height)) continue;
    best = a;
    bestT = t;
    bestZ = z;
  }
  if (best) return { kind: 'actor', t: bestT, z: bestZ, actor: best, edge: -1 };

  const z = eyeZ + slope * tMax;
  if (kind === 'none') return { kind: 'none', t: range, z, edge: -1 };
  if (kind === 'floor' || kind === 'ceil') return { kind, t: tMax, z, edge: -1 };
  return { kind: 'wall', t: tMax, z, edge };
}

/** Spare ammo shared between weapons, one pool per ammo type. */
export class AmmoPool {
  private n = new Map<string, number>();
  constructor(private readonly caps: Record<string, number>) {}

  cap(type: string) {
    return this.caps[type] ?? 0;
  }
  amount(type: string) {
    return this.n.get(type) ?? 0;
  }
  set(type: string, n: number) {
    this.n.set(type, clamp(n, 0, this.cap(type)));
  }
  /** Adds up to `n`; returns how many actually fit. */
  add(type: string, n: number) {
    const have = this.amount(type);
    const next = Math.min(this.cap(type), have + n);
    this.n.set(type, next);
    return next - have;
  }
  /** Removes up to `n`; returns how many were taken. */
  take(type: string, n: number) {
    const have = this.amount(type);
    const got = Math.min(have, n);
    this.n.set(type, have - got);
    return got;
  }
}

export function currentSpread(def: WeaponDef, bloom: number, aim: number, speedFrac: number): number {
  const base = def.spread + bloom * def.bloom.max;
  return base * (1 - aim * (1 - def.adsSpreadMul)) + speedFrac * def.moveSpread;
}

export type WeaponEvent = 'fire' | 'pump' | 'dry' | 'insert' | 'reloadStart' | 'reloadDone';

export interface WeaponCmd {
  /** Trigger pulled this tick (edge). */
  fire: boolean;
  /** Trigger held down. */
  fireHeld: boolean;
  /** Reload key pressed this tick (edge). */
  reload: boolean;
}

const BUFFER = 0.2;

/**
 * Per-weapon timing/ammo state machine. Pure: time and ammo only, no rendering or world access.
 * Phases are named after the anim they play. Events are pushed into the array you pass to `update`.
 */
export class WeaponCore {
  mag: number;
  phase: AnimKey = 'idle';
  /** Time spent in the current phase. */
  t = 0;
  bloom = 0;
  private fireBuf = 0;
  private reloadBuf = 0;
  /** Fire was pressed while interrupting a shell reload: shoot as soon as it ends. */
  private pendingFire = false;
  private inserted = false;

  constructor(
    readonly def: WeaponDef,
    private readonly pool: AmmoPool,
    mag = def.startMag,
  ) {
    this.mag = mag;
  }

  /** Spare rounds; -1 means infinite. */
  get reserve() {
    return this.def.reserveMax < 0 ? -1 : this.pool.amount(this.def.ammoType);
  }
  private get spare() {
    return this.def.reserveMax < 0 ? Infinity : this.pool.amount(this.def.ammoType);
  }
  get reloading() {
    return this.phase === 'reload' || this.phase === 'reloadStart' || this.phase === 'reloadInsert' || this.phase === 'reloadEnd';
  }
  /** Idle or reloading: safe moment to swap weapons. */
  get switchable() {
    return this.phase === 'idle' || this.reloading;
  }
  canReload() {
    return this.mag < this.def.magSize && this.spare > 0;
  }

  duration(p: AnimKey): number {
    const T = this.def.times;
    switch (p) {
      case 'fire':
        return Math.max(0.02, this.def.fireInterval - T.pump);
      case 'pump':
        return T.pump;
      case 'reloadStart':
        return T.reloadStart;
      case 'reloadInsert':
        return T.reloadInsert;
      case 'reloadEnd':
        return T.reloadEnd;
      case 'reload':
        return T.reload;
      case 'switchIn':
        return T.switchIn;
      case 'switchOut':
        return T.switchOut;
      default:
        return 0;
    }
  }

  clearFireRequest() {
    this.pendingFire = false;
    this.fireBuf = 0;
  }

  /** Abort whatever is happening (weapon switch). Shells already loaded stay loaded. */
  cancel() {
    this.phase = 'idle';
    this.t = 0;
    this.clearFireRequest();
    this.reloadBuf = 0;
    this.inserted = false;
  }

  private enter(p: AnimKey) {
    this.phase = p;
    this.t = 0;
    this.inserted = false;
  }

  update(dt: number, cmd: WeaponCmd, ev: WeaponEvent[]) {
    this.fireBuf = cmd.fire ? BUFFER : Math.max(0, this.fireBuf - dt);
    this.reloadBuf = cmd.reload ? BUFFER : Math.max(0, this.reloadBuf - dt);
    // bloom only recovers between shots (not while the gun is still cycling)
    if (this.phase !== 'fire' && this.phase !== 'pump') this.bloom = Math.max(0, this.bloom - this.def.bloom.recover * dt);
    this.t += dt;
    for (let i = 0; i < 8; i++) if (!this.step(cmd, ev)) break;
  }

  private wantFire(cmd: WeaponCmd) {
    return this.pendingFire || (this.def.auto ? cmd.fireHeld : this.fireBuf > 0);
  }

  /** Advance one phase transition. Returns true if the phase changed (caller loops). */
  private step(cmd: WeaponCmd, ev: WeaponEvent[]): boolean {
    const def = this.def;
    switch (this.phase) {
      case 'idle': {
        this.t = 0;
        if (this.reloadBuf > 0 && this.canReload()) {
          this.reloadBuf = 0;
          this.beginReload(ev);
          return true;
        }
        if (this.wantFire(cmd)) {
          if (this.mag > 0) {
            this.mag--;
            this.fireBuf = 0;
            this.pendingFire = false;
            this.bloom = Math.min(1, this.bloom + def.bloom.perShot);
            this.enter('fire');
            ev.push('fire');
            return true;
          }
          if (this.canReload()) {
            this.fireBuf = 0;
            this.pendingFire = false;
            this.beginReload(ev);
            return true;
          }
          // truly empty: click once per trigger pull
          if (this.fireBuf > 0 || this.pendingFire) ev.push('dry');
          this.fireBuf = 0;
          this.pendingFire = false;
        }
        return false;
      }
      case 'fire': {
        const d = this.duration('fire');
        if (this.t < d) return false;
        const over = this.t - d;
        if (def.times.pump > 0) {
          this.enter('pump');
          ev.push('pump');
        } else this.finishShot(ev);
        this.t = over;
        return true;
      }
      case 'pump': {
        const d = this.duration('pump');
        if (this.t < d) return false;
        const over = this.t - d;
        this.finishShot(ev);
        this.t = over;
        return true;
      }
      case 'reload': {
        const d = this.duration('reload');
        const loader = def.reload === 'speedloader';
        if (!this.inserted && this.t >= d * (loader ? def.times.insertAt : 1)) {
          const take = Math.min(def.magSize - this.mag, this.spare);
          if (def.reserveMax >= 0) this.pool.take(def.ammoType, take);
          this.mag += take;
          this.inserted = true;
          if (loader) ev.push('insert');
        }
        if (this.t < d) return false;
        this.enter('idle');
        ev.push('reloadDone');
        return true;
      }
      case 'reloadStart':
      case 'reloadInsert': {
        // Firing interrupts a shell reload as soon as there is at least one shell in the gun.
        if (this.mag >= 1 && (def.auto ? cmd.fireHeld : this.fireBuf > 0)) {
          this.pendingFire = true;
          this.fireBuf = 0;
          this.enter('reloadEnd');
          return true;
        }
        const d = this.duration(this.phase);
        if (this.phase === 'reloadInsert' && !this.inserted && this.t >= d * def.times.insertAt && this.spare > 0 && this.mag < def.magSize) {
          this.inserted = true;
          if (def.reserveMax >= 0) this.pool.take(def.ammoType, 1);
          this.mag++;
          ev.push('insert');
        }
        if (this.t < d) return false;
        const over = this.t - d;
        if (this.canReload()) this.enter('reloadInsert');
        else this.enter('reloadEnd');
        this.t = over;
        return true;
      }
      case 'reloadEnd': {
        const d = this.duration('reloadEnd');
        if (this.t < d) return false;
        const over = this.t - d;
        this.enter('idle');
        this.t = over;
        ev.push('reloadDone');
        return true;
      }
      default:
        return false;
    }
  }

  private finishShot(ev: WeaponEvent[]) {
    if (this.mag === 0 && this.canReload()) {
      this.clearFireRequest();
      this.reloadBuf = 0;
      this.beginReload(ev);
    } else this.enter('idle');
  }

  private beginReload(ev: WeaponEvent[]) {
    ev.push('reloadStart');
    this.enter(this.def.reload === 'shell' ? 'reloadStart' : 'reload');
  }

  /** Current anim slot and progress through it (0..1; for idle, seconds). */
  animState(): { key: AnimKey; progress: number } {
    if (this.phase === 'idle') return { key: 'idle', progress: this.t };
    const d = this.duration(this.phase);
    return { key: this.phase, progress: d > 0 ? Math.min(0.999, this.t / d) : 0 };
  }
}

/**
 * How far into the raised reload pose the viewmodel should be (0..1): up while loading,
 * easing back down over the closing part of the anim.
 */
export function reloadPose(core: WeaponCore): number {
  const { key, progress } = core.animState();
  switch (key) {
    case 'reloadStart':
    case 'reloadInsert':
      return 1;
    case 'reloadEnd':
      return 1 - progress;
    case 'reload':
      return progress < 0.8 ? 1 : (1 - progress) / 0.2;
    default:
      return 0;
  }
}

/** Atlas frame index for an anim at a progress (0..1) or, for looping idle, at a time. */
export function pickFrame(atlas: LoadedAtlas, animName: string | undefined, progress: number, idleTime: number, idleLoop = false): number {
  const a = (animName && atlas.anims[animName]) || atlas.anims.idle;
  if (!a) return 0;
  const list = a.frames[0];
  if (animName === 'idle' || a === atlas.anims.idle) return idleLoop ? list[Math.floor(idleTime * a.fps) % list.length] : list[0];
  return list[Math.min(list.length - 1, Math.floor(progress * list.length))];
}

/* ------------------------------------------------------------------------------------------ *
 * Weapons: input, hitscan, viewmodel
 * ------------------------------------------------------------------------------------------ */

export interface WeaponHud {
  ammoMag: number;
  /** -1 = infinite. */
  ammoReserve: number;
  ammoType: string;
  reloading: boolean;
  lowAmmo: boolean;
  weapons: { slot: number; name: string; owned: boolean; active: boolean }[];
}

/** Spare rounds with a newly found gun: the .38 comes with 24 in all and the shotgun with a full load plus six. */
const GIVE_RESERVE: Record<string, number> = { smg: 90, shotgun: 6, pistol: 18 };
/** Spare rounds from a gun already owned (another revolver on the floor or an enemy's drop). */
const DUPLICATE_RESERVE: Record<string, number> = { smg: 90, shotgun: 6, pistol: 6 };

/** Weapon ids are machete, pistol (the .38), shotgun and smg. Ammo is keyed by type (SHELLS, 9MM). */
export interface WeaponLoadout {
  weapons: string[];
  ammo: Record<string, number>;
  mags: Record<string, number>;
  current: string;
}

export class Weapons {
  private readonly defs = WEAPON_DEFS;
  private cores: WeaponCore[] = [];
  private owned: boolean[] = [];
  private pool!: AmmoPool;
  private cur = 0;
  /** Weapon switch in progress. */
  private sw: { phase: 'out' | 'in'; t: number } | null = null;
  private pending: number | null = null;
  private prevFire = false;
  private events: WeaponEvent[] = [];

  private readonly machete = new Machete();
  get bladeCharge() { return this.machete.charge; }
  get blocking() { return this.machete.blocking; }
  get swinging() { return this.machete.swinging; }

  private aimK = 0;
  private inspectTime = -1;
  // Simulation offsets shared by the camera and the next bullet. Mouse input stays independent.
  private burstShots = 0;
  private sinceShot = 0;
  private climb = 0;
  private drift = 0;

  get aimPitch() { return Math.min(0.6, this.ctx.player.pitch + this.climb); }
  get aimYaw() { return this.ctx.player.angle + this.drift; }

  get inspecting() {
    return this.inspectTime >= 0;
  }

  // viewmodel state
  private time = 0;
  private swayX = 0;
  private swayY = 0;
  private pendDx = 0;
  private pendDy = 0;
  private kickK = 0;
  private bootLower = 0;
  private flash = 0;
  private sprintK = 0;
  /** 0..1 reload pose (gun raised toward the center). */
  private reloadK = 0;
  /** Short jolt when a shell goes in. */
  private insertK = 0;
  private light: [number, number, number] = [1, 1, 1];
  private litNow: [number, number, number] = [1, 1, 1];
  private lightInit = false;
  private out: [number, number, number] = [1, 1, 1];
  /** View metrics cached from the last render() for converting pitch to a bullet slope. */
  private vH = 360;
  private vF = 320;

  constructor(private readonly ctx: GameContext) {
    this.reset();
  }

  /* ---------------------------------- public state ---------------------------------- */

  /** 0..1 aim-down-sights amount (smoothed). */
  get aim() {
    return this.aimK;
  }

  /** Current spread half-angle in radians (for the crosshair). */
  get spread() {
    const core = this.cores[this.cur];
    return currentSpread(core.def, core.bloom, this.aimK, this.ctx.player.speedFrac);
  }

  get currentId() {
    return this.defs[this.cur].id;
  }

  /** World light at the player's position, [r,g,b] (call every frame). */
  setLight(rgb: ArrayLike<number>) {
    this.light[0] = rgb[0];
    this.light[1] = rgb[1];
    this.light[2] = rgb[2];
  }

  /** Per-frame mouse delta (pixels) for weapon sway/lag. */
  addSway(dx: number, dy: number) {
    this.pendDx += dx;
    this.pendDy += dy;
  }

  hud(): WeaponHud {
    const c = this.cores[this.cur];
    const d = c.def;
    return {
      ammoMag: c.mag,
      ammoReserve: c.reserve,
      ammoType: d.ammoType,
      reloading: c.reloading && !this.sw,
      lowAmmo: d.magSize > 0 && c.mag <= Math.max(2, Math.floor(d.magSize * 0.25)),
      weapons: this.defs.map((w, i) => ({ slot: w.slot, name: w.name, owned: this.owned[i], active: i === this.cur })),
    };
  }

  /** Add reserve ammo. Returns true if anything was added (false when full / unknown type). */
  addAmmo(type: string, n: number): boolean {
    return this.pool.add(type, n) > 0;
  }

  has(id: string) {
    return this.defs.some((d, i) => d.id === id && this.owned[i]);
  }

  /** Equip new weapons. Leave duplicates on the ground if no reserve ammo fits. */
  give(id: string) {
    const i = this.defs.findIndex((d) => d.id === id);
    if (i < 0) return false;
    const d = this.defs[i];
    if (this.owned[i]) return this.addAmmo(d.ammoType, DUPLICATE_RESERVE[id] ?? d.magSize);
    const reserve = GIVE_RESERVE[id] ?? d.magSize;
    this.owned[i] = true;
    this.cores[i].mag = d.startMag;
    this.pool.add(d.ammoType, reserve);
    this.requestSwitch(i);
    return true;
  }

  /** Owned weapons, loaded rounds and spare ammo, for carrying into the next level. */
  snapshot(): WeaponLoadout {
    const ammo: Record<string, number> = {};
    const mags: Record<string, number> = {};
    for (const [i, d] of this.defs.entries()) {
      if (!this.owned[i]) continue;
      if (d.magSize > 0) mags[d.id] = this.cores[i].mag;
      if (d.reserveMax >= 0 && d.ammoType) ammo[d.ammoType] = this.pool.amount(d.ammoType);
    }
    return {
      weapons: this.defs.filter((_, i) => this.owned[i]).map((d) => d.id),
      ammo, mags, current: this.defs[this.pending ?? this.cur].id,
    };
  }

  /** Replace the inventory without animation. Unknown ids are ignored and the machete is always kept. */
  restore(l: Partial<WeaponLoadout>) {
    this.reset();
    for (const [i, d] of this.defs.entries()) {
      if (!l.weapons?.includes(d.id)) continue;
      this.owned[i] = true;
      this.cores[i].mag = Math.min(d.magSize, Math.max(0, l.mags?.[d.id] ?? d.startMag));
      if (l.ammo?.[d.ammoType] === undefined) this.pool.add(d.ammoType, GIVE_RESERVE[d.id] ?? 0);
    }
    for (const [type, n] of Object.entries(l.ammo ?? {})) this.pool.set(type, n);
    const pick = this.defs.findIndex((d, i) => d.id === l.current && this.owned[i]);
    // Default to the highest-slot firearm, as if it was the last one picked up.
    this.cur = pick >= 0 ? pick : this.owned.lastIndexOf(true);
  }

  /** Each run starts with just the machete. */
  reset() {
    const caps: Record<string, number> = {};
    for (const d of this.defs) if (d.reserveMax >= 0) caps[d.ammoType] = Math.max(caps[d.ammoType] ?? 0, d.reserveMax);
    this.pool = new AmmoPool(caps);
    this.cores = this.defs.map((d) => new WeaponCore(d, this.pool, 0));
    this.machete.reset();
    this.owned = this.defs.map((d) => d.id === 'machete');
    this.cur = this.owned.indexOf(true);
    this.sw = null;
    this.pending = null;
    this.aimK = 0;
    this.burstShots = this.sinceShot = this.climb = this.drift = 0;
    this.inspectTime = -1;
    this.kickK = 0;
    this.bootLower = 0;
    this.flash = 0;
    this.sprintK = 0;
    this.reloadK = 0;
    this.insertK = 0;
    this.prevFire = false;
  }

  /* ------------------------------------- update -------------------------------------- */

  update(dt: number, input: Input, kickTime = Infinity) {
    // The boot retracts at 5/16 s. Bring the gun back over the next 0.17 s.
    const recovery = 0.48;
    const p = this.ctx.player;
    const kicking = p.kneeUp || kickTime < recovery;
    // Keep the gun down through the first frames of a released charge.
    const lowerIn = Math.max(this.bootLower, kickTime / 0.09);
    const lower = p.kneeUp ? 1 : clamp(Math.min(lowerIn, (recovery - kickTime) / 0.17), 0, 1);
    this.bootLower = Math.max(lower * lower * (3 - 2 * lower), p.fallPose ?? 0);
    const sprint = p.sprinting;

    // weapon selection requests
    for (let s = 1; s <= 6; s++) {
      if (input.pressed(`slot${s}` as 'slot1')) {
        const i = this.defs.findIndex((d) => d.slot === s);
        if (i >= 0 && this.owned[i]) this.requestSwitch(i);
      }
    }
    if (input.pressed('nextWeapon')) this.cycle(1);
    if (input.pressed('prevWeapon')) this.cycle(-1);

    const core = this.cores[this.cur];

    // switching: out -> swap -> in
    if (this.sw) {
      this.sw.t += dt;
      const d = this.sw.phase === 'out' ? core.def.times.switchOut : core.def.times.switchIn;
      if (this.sw.t >= d) {
        if (this.sw.phase === 'out') {
          this.cur = this.pending ?? this.cur;
          this.pending = null;
          this.cores[this.cur].cancel();
          this.sw = { phase: 'in', t: 0 };
        } else this.sw = null;
      }
    } else if (this.pending !== null && this.pending !== this.cur && core.switchable) {
      core.cancel();
      this.sw = { phase: 'out', t: 0 };
      this.ctx.sfx.play(core.def.sfx.switch);
    } else if (this.pending === this.cur) this.pending = null;

    const c = this.cores[this.cur];
    const blocked = kicking || p.recovering;
    this.sinceShot += dt;
    if (this.sw || c.def.id !== 'smg') {
      this.burstShots = this.climb = this.drift = 0;
    } else if (this.sinceShot > 0.12) {
      this.burstShots = 0;
      this.climb = damp(this.climb, 0, 12, dt);
      this.drift = damp(this.drift, 0, 12, dt);
    }
    if (blocked) c.clearFireRequest();
    const ready = !sprint && !this.sw && !blocked;
    const fireDown = ready && input.isDown('fire');
    const fireEdge = ready && (input.pressed('fire') || (fireDown && !this.prevFire));
    this.prevFire = fireDown;

    if (c.def.id === 'machete') {
      this.aimK = 0;
      this.inspectTime = -1;
      if (blocked || this.sw) this.machete.reset();
      else this.machete.update(this.ctx, c.def, dt, input, this.vH / this.vF);
      return;
    }

    if (!this.sw) {
      this.events.length = 0;
      c.update(dt, { fire: fireEdge, fireHeld: fireDown, reload: input.pressed('reload') }, this.events);
      for (const e of this.events) this.onEvent(e, c.def);
    } else {
      c.bloom = Math.max(0, c.bloom - c.def.bloom.recover * dt);
    }

    const wantAim = ready && input.isDown('aim') && !c.reloading;
    // Inspection is cosmetic. Normal weapon input always takes priority.
    if (!ready || wantAim || fireDown || fireEdge || input.pressed('reload') || c.phase !== 'idle') {
      this.inspectTime = -1;
    } else if (this.inspecting || input.pressed('inspect')) {
      const anim = this.ctx.atlases.get(c.def.atlas)?.anims.inspect;
      this.inspectTime = this.inspecting ? this.inspectTime + dt : 0;
      if (!anim || this.inspectTime * anim.fps >= anim.frames[0].length) this.inspectTime = -1;
    }
    this.aimK = damp(this.aimK, wantAim ? 1 : 0, 16, dt);
    if (Math.abs(this.aimK - (wantAim ? 1 : 0)) < 0.002) this.aimK = wantAim ? 1 : 0;
  }

  private requestSwitch(i: number) {
    if (i === this.cur && !this.sw) return;
    this.pending = i;
  }

  private cycle(dir: number) {
    const slots = this.defs.map((_, i) => i).filter((i) => this.owned[i]);
    if (slots.length < 2) return;
    const from = this.pending ?? this.cur;
    const at = slots.indexOf(from);
    this.requestSwitch(slots[(at + dir + slots.length) % slots.length]);
  }

  private onEvent(e: WeaponEvent, def: WeaponDef) {
    const { sfx } = this.ctx;
    switch (e) {
      case 'fire':
        this.shoot(def);
        if (def.reload === 'mag') this.ejectShell();
        break;
      case 'pump':
        if (def.sfx.pump) sfx.play(def.sfx.pump);
        this.ejectShell();
        break;
      case 'dry':
        sfx.play(def.sfx.dry);
        break;
      case 'insert':
        if (def.sfx.insert) sfx.play(def.sfx.insert);
        this.insertK = 1;
        break;
      case 'reloadStart':
        if (def.sfx.reloadStart) sfx.play(def.sfx.reloadStart, { pitch: 0.9 });
        break;
      case 'reloadDone':
        if (def.sfx.reloadDone) sfx.play(def.sfx.reloadDone, { pitch: 1.15 });
        break;
    }
  }

  private ejectShell() {
    const { player, effects, rng } = this.ctx;
    effects.shell(player.x, player.y, player.angle + Math.PI / 2 + rng.range(-0.4, 0.4));
  }

  /* -------------------------------------- hitscan ------------------------------------- */

  private shoot(def: WeaponDef) {
    const { player: p, map, actors, effects, sfx, hud, rng } = this.ctx;
    const core = this.cores[this.cur];
    const spread = currentSpread(def, core.bloom, this.aimK, p.speedFrac);
    const eyeZ = p.eyeZ();
    const baseSlope = (this.aimPitch * this.vH) / this.vF;

    let anyHit = false;
    let anyKill = false;
    let anyHead = false;
    let fleshSfx = false;
    let wallSfx = false;
    let broke = -1;

    for (let i = 0; i < def.pellets; i++) {
      const ang = this.aimYaw + (rng.next() + rng.next() - 1) * spread;
      const slope = baseSlope + (rng.next() + rng.next() - 1) * spread * 0.8;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const r = tracePellet(map, actors, p.x, p.y, eyeZ, dx, dy, slope, def.range);
      // Offset only the visual origin. Converge on the actual hit, including elevated targets.
      const show = def.id === 'smg' ? this.burstShots % 3 === 0 : i < 2;
      if (show && r.t > 0.4) {
        const side = 0.13 * (1 - this.aimK);
        const hipDrop = def.id === 'smg' ? 0.035 : 0.1;
        const drop = hipDrop * (1 - this.aimK) + 0.035 * this.aimK;
        effects.tracers.add(
          p.x + dx * 0.35 - dy * side, p.y + dy * 0.35 + dx * side, eyeZ + slope * 0.35 - drop,
          p.x + dx * r.t, p.y + dy * r.t, eyeZ + slope * r.t, def.id === 'shotgun' ? 'pellet' : 'round',
        );
      }
      if (r.kind === 'none') continue;
      const hx = p.x + dx * r.t;
      const hy = p.y + dy * r.t;

      if (r.kind === 'actor' && r.actor) {
        const a = r.actor;
        const zf = r.z / a.height;
        const zone = a.hitZone?.(zf) ?? 'body';
        const head = zone === 'head';
        const fall = damageFalloff(r.t, def.range, def.falloff.start, def.falloff.min);
        const headBonus = (def.pellets > 1 ? a.pelletHeadMultiplier : undefined) ?? def.headMultiplier ?? 2;
        const dmg = def.damage * fall * (head ? headBonus : zone === 'legs' ? 0.6 : 1);
        const killed = a.hurt(dmg, {
          z: zf, force: def.force * fall, dirX: dx, dirY: dy, shotgunPellet: def.id === 'shotgun',
        });
        anyHit = true;
        anyKill ||= killed;
        // One pronounced spray per shot, even if several pellets hit the head.
        const spray = head && !anyHead ? 12 : 2;
        anyHead ||= head;
        effects.blood(hx, hy, r.z, dx, dy, spray);
        if (head && !fleshSfx) {
          sfx.play('headshot', { x: hx, y: hy });
          fleshSfx = true;
        } else if (!fleshSfx) {
          sfx.play('impact_flesh', { x: hx, y: hy });
          fleshSfx = true;
        }
      } else if (r.edge >= 0 && (broke = map.breakEdge(r.edge)) >= 0) {
        const eb = map.edgeBrushes[broke];
        const [x0, y0, x1, y1] = map.edgeEnds(r.edge);
        effects.shatter(x0, y0, x1, y1, eb.z0, eb.z1, dx, dy);
        sfx.play('glass_break', { x: hx, y: hy });
        this.ctx.noise?.({ x: hx, y: hy, radius: NOISE.glassBreak });
      } else {
        effects.impact(hx, hy, clamp(r.z, 0.02, 0.98));
        if (!wallSfx) {
          sfx.play('impact_wall', { x: hx, y: hy, volume: 0.6 });
          // Step back off the surface so the source sits in open space.
          this.ctx.noise?.({ x: hx - dx * 0.1, y: hy - dy * 0.1, radius: NOISE.bulletImpact });
          wallSfx = true;
        }
      }
    }
    if (anyHit) hud.hitMarker(anyKill, anyHead);

    // feedback: view kick, shake, muzzle flash light + viewmodel boost
    if (def.id === 'smg') {
      // Rise into a rightward pull, sweep left, then settle back toward the right.
      const n = this.burstShots++;
      this.sinceShot = 0;
      const side = n < 3 ? 0.2 : n < 10 ? 1 : n < 21 ? -1 : 0.8;
      this.climb = Math.min(0.32, this.climb + def.recoil.pitch * (n < 7 ? 1 : 0.6));
      this.drift += def.recoil.yaw * side;
    } else {
      const adsKick = 1 - this.aimK * 0.35;
      this.ctx.kick(def.recoil.pitch * adsKick, rng.range(-1, 1) * def.recoil.yaw * adsKick);
    }
    if (def.shake > 0) this.ctx.shake(def.shake);
    this.kickK = Math.min(1.4, this.kickK + def.view.kick);
    this.flash = 1;
    const m = def.muzzleLight;
    this.ctx.addLight({
      x: p.x + Math.cos(p.angle) * 0.35,
      y: p.y + Math.sin(p.angle) * 0.35,
      radius: m.radius,
      r: m.r,
      g: m.g,
      b: m.b,
      ttl: m.ttl,
      maxTtl: m.ttl,
    });
    sfx.play(def.sfx.fire);
    this.ctx.noise?.({ x: p.x, y: p.y, radius: def.noise, fromPlayer: true });
  }

  /* ------------------------------------- viewmodel ------------------------------------ */

  render(view: View, player: Player, dt: number) {
    this.vH = view.H;
    this.vF = view.F;
    this.time += dt;
    const { W, H } = view;

    // Which weapon/anim to draw (during switch_out we still hold the old one).
    const core = this.cores[this.cur];
    const def = core.def;
    // Missing art was already reported at load time (npm run sprites); draw no viewmodel.
    const atlas = this.ctx.atlases.get(def.atlas);
    if (!atlas) return;
    let key: AnimKey;
    let progress: number;
    if (this.sw) {
      key = this.sw.phase === 'out' ? 'switchOut' : 'switchIn';
      const d = this.sw.phase === 'out' ? def.times.switchOut : def.times.switchIn;
      progress = Math.min(0.999, this.sw.t / d);
    } else {
      const st = core.animState();
      key = st.key;
      progress = st.progress;
    }
    const blade = def.id === 'machete' ? this.machete.pose() : undefined;
    const inspect = this.inspecting ? atlas.anims.inspect : undefined;
    const frame = inspect
      ? inspect.frames[0][Math.floor(this.inspectTime * inspect.fps)]
      : pickFrame(atlas, blade?.anim ?? def.anims[key], blade?.progress ?? progress, this.time, def.idleLoop);

    // Layout
    const scale = H * def.view.scale;
    const s = scale; // 1 source px in screen px: offsets below are authored in source px
    const aim = this.aimK;
    this.sprintK = damp(this.sprintK, player.sprinting && !this.sw && !(blade && (this.swinging || this.bladeCharge)) ? 1 : 0, 9, dt);
    const sk = this.sprintK;

    // ADS: the side-view gun drops out of frame while a rear "down the sight" view rises in.
    const aimE = aim * aim * (3 - 2 * aim);
    let px = W * def.view.x;
    let py = H * def.view.y + H * 0.8 * aimE;

    if (blade) {
      px += blade.x * W;
      py += (blade.y - 1) * H;
    }
    if (this.sw && (blade || def.id === 'smg')) py += H * (key === 'switchOut' ? progress : 1 - progress);

    // walk bob: figure-8 locked to the player's step phase
    const ph = player.bobPhase;
    const bobAmp = player.bobAmount * (1 + sk * 0.9) * (1 - aim * 0.75);
    px += Math.sin(ph) * 2.4 * s * bobAmp;
    py += Math.sin(ph * 2) * 1.7 * s * bobAmp;
    // idle breathing
    const still = clamp(1 - player.bobAmount, 0, 1) * (1 - aim * 0.8);
    py += Math.sin(this.time * 1.7) * 0.7 * s * still;

    // sprint: drop and slide away
    px += sk * W * 0.05;
    py += sk * H * 0.15;

    // mouse sway / lag (gun trails the view)
    this.swayX = clamp(this.swayX - this.pendDx * 0.12 * s, -9 * s, 9 * s);
    this.swayY = clamp(this.swayY - this.pendDy * 0.08 * s, -7 * s, 7 * s);
    this.pendDx = this.pendDy = 0;
    this.swayX = damp(this.swayX, 0, 8, dt);
    this.swayY = damp(this.swayY, 0, 8, dt);
    const swayMul = 1 - aim * 0.6;
    px += this.swayX * swayMul;
    py += this.swayY * swayMul;

    // recoil kick: back along the barrel (down-right) and a little up
    this.kickK = damp(this.kickK, 0, 13, dt);
    const kick = this.kickK * (1 - aim * 0.4);
    px += kick * 9 * s;
    py += kick * -2.5 * s;

    // keep the stock/arm hanging off the bottom edge
    if (!blade) py = Math.max(py, H);

    // reload pose: raise the gun and pull it toward the center (bottom rows are extended below)
    this.reloadK = damp(this.reloadK, this.sw ? 0 : reloadPose(core), 12, dt);
    this.insertK = damp(this.insertK, 0, 14, dt);
    const rk = this.reloadK * this.reloadK * (3 - 2 * this.reloadK);
    py -= rk * H * (def.view.reloadLift ?? 0.06) - this.insertK * 3 * s;
    px -= rk * H * (def.view.reloadShift ?? 0.03) + this.insertK * 1.5 * s;

    let roll = blade?.roll;
    let zoom = 1;
    if (inspect) {
      const t = this.inspectTime * inspect.fps / inspect.frames[0].length;
      const lift = Math.sin(Math.PI * t);
      if (def.id === 'smg') {
        // Bring the receiver across the screen, roll it outward, then check the charging handle.
        const turn = Math.sin(2 * Math.PI * t);
        px -= H * lift * (0.36 + 0.07 * turn);
        py -= H * lift * 0.08;
        roll = lift * (-0.24 + 0.08 * turn);
        if (frame !== atlas.anims.idle.frames[0][0]) py += H * 0.055;
        zoom += 0.23 * lift;
      } else {
        px -= H * lift * (0.12 + 0.04 * Math.sin(2 * Math.PI * t));
        py -= H * lift * 0.095;
      }
    }

    px = Math.round(px);
    py = Math.round(py + this.bootLower * H * (blade ? 0.95 : 0.55));

    // lighting: sampled world light, softened and floored so the gun never vanishes in the dark
    if (!this.lightInit) {
      this.litNow[0] = this.light[0];
      this.litNow[1] = this.light[1];
      this.litNow[2] = this.light[2];
      this.lightInit = true;
    }
    for (let i = 0; i < 3; i++) this.litNow[i] = damp(this.litNow[i], this.light[i], 7, dt);
    this.flash = Math.max(0, this.flash - dt * 13);
    const glint = def.id === 'smg' ? this.flash * (1 - 0.7 * aimE) : this.flash;
    for (let i = 0; i < 3; i++) this.out[i] = 0.3 + 0.8 * this.litNow[i] + glint * (i === 2 ? 0.5 : 0.8);

    const poseScale = scale * (blade?.scale ?? 1) * (1 + rk * (def.view.reloadZoom ?? 0));
    if (aimE < 0.97) drawScreenFrame(view, atlas, frame, px, py, poseScale * zoom, this.out, true, roll);
    if (aimE > 0.01) this.renderAds(view, atlas, def, aimE, kick);
  }

  /**
   * Aim-down-sights view: the aim point sits exactly at screen center (where bullets go).
   * Draws the atlas's `ads` / `ads_fire` anims (anchor = aim point). Weapons without them show no sight.
   */
  private renderAds(view: View, atlas: LoadedAtlas, def: WeaponDef, aimE: number, kick: number) {
    const { W, H } = view;
    const u = H / 360;
    // Rise in from below; recoil pushes the sight up and slightly right, sway is damped.
    const ox = this.swayX * 0.35 + kick * 3 * u;
    const oy = ((1 - aimE) * 0.75 + this.bootLower * 0.55) * H - kick * 16 * u + this.swayY * 0.35;
    // Keep the SMG sight ring clear at full auto. The muzzle light and receiver glint still flash.
    const adsAnim = atlas.anims[def.id !== 'smg' && this.flash > 0.3 && atlas.anims.ads_fire ? 'ads_fire' : 'ads'];
    if (!adsAnim) return;
    const f = adsAnim.frames[0];
    const idx = f[Math.min(f.length - 1, Math.floor((1 - this.flash) * f.length))];
    drawScreenFrame(view, atlas, idx, W / 2 + ox, H / 2 + oy, H * def.view.scale, this.out);
  }
}
