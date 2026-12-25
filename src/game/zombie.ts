import { clamp, damp, TAU, wrapAngle } from '../core/math';
import { pickDirection, type LoadedAtlas, type WorldSprite } from '../render/sprites';
import type { GameMap } from '../world/map';
import type { ElectricOrbs } from './electricOrbs';
import { PLAYER_RADIUS } from './player';
import { fireEnemyShot } from './enemyShot';
import { NOISE } from './noise';
import { rayCircle } from './weapons';
import { FlowField, PointFields } from './pathing';
import type { Noise } from './noise';
import type { Actor, GameContext, HitInfo, HitZone } from './types';

export type ZombieKind = 'possessed' | 'sprinter' | 'bruiser';
export type ZombieState = 'idle' | 'spawning' | 'chase' | 'attack' | 'pain' | 'knockdown' | 'down' | 'getUp' | 'dead'
  | 'charge' | 'leap' | 'evade' | 'search';
/** What a placed enemy knows: nothing, a lead to follow, or the player in sight. */
export type Awareness = 'calm' | 'alert' | 'combat';
type SearchMode = 'turn' | 'go' | 'look' | 'wander';

export interface EnemyPreview {
  kind: ZombieKind;
  motion: LoadedAtlas;
  combat: LoadedAtlas;
  rotary?: LoadedAtlas;
  carry?: LoadedAtlas;
  boot?: LoadedAtlas;
  leap?: LoadedAtlas;
  electric?: boolean;
}

interface KindDef {
  hp: number;
  /** [min, max] chase speed (world units / s). */
  speed: [number, number];
  /** Sprite scale relative to the 0.95 reference. */
  scale: number;
  /** Hit radius (bullets / separation). */
  radius: number;
  /** Collision radius against walls. */
  wallRadius: number;
  damage: number;
  /** Seconds between swing starts. */
  cooldown: number;
  windup: number;
  recovery: number;
  /** Fraction of knockback impulse that applies. */
  knockResist: number;
  /** A single hit of at least this much staggers it. */
  painDmg: number;
  turnRate: number;
  /** Voice pitch multiplier. */
  pitch: number;
}

export const ZOMBIE_KINDS: Record<ZombieKind, KindDef> = {
  possessed: {
    hp: 60,
    speed: [0.9, 1.3],
    scale: 1,
    radius: 0.3,
    wallRadius: 0.25,
    damage: 12,
    cooldown: 1.0,
    windup: 0.4,
    recovery: 0.3,
    knockResist: 1,
    painDmg: 25,
    turnRate: 7,
    pitch: 1,
  },
  sprinter: {
    hp: 120,
    speed: [2.2, 2.4],
    scale: 1,
    radius: 0.28,
    wallRadius: 0.22,
    damage: 8,
    cooldown: 0.8,
    windup: 0.25,
    recovery: 0.25,
    knockResist: 1.2,
    painDmg: 20,
    turnRate: 10,
    pitch: 1.25,
  },
  bruiser: {
    hp: 220,
    speed: [0.72, 0.78],
    scale: 1.26,
    radius: 0.38,
    wallRadius: 0.32,
    damage: 25,
    cooldown: 1.3,
    windup: 0.5,
    recovery: 0.4,
    knockResist: 0.25,
    painDmg: 70,
    turnRate: 5,
    pitch: 0.7,
  },
};

// Walls are 1.0 (~2.7 m) and the eye is 0.6 (~1.6 m), so a ~1.85 m person is ~0.7 units.
const BASE_HEIGHT = 0.7;

export function zombieRadius(kind: ZombieKind) {
  return ZOMBIE_KINDS[kind].radius;
}

export function zombieHeight(kind: ZombieKind) {
  return BASE_HEIGHT * ZOMBIE_KINDS[kind].scale;
}
const SPAWN_TIME = 0.6;
/** Half-angle and range of sight for a calm enemy, then for an alert one. */
const CALM_CONE = 60 * Math.PI / 180;
const CALM_RANGE = 12;
const ALERT_CONE = 80 * Math.PI / 180;
const ALERT_RANGE = 16;
/** Once fighting, an enemy keeps sight of the player in any direction within this range. */
const COMBAT_SIGHT = 24;
const SEE_INTERVAL = 0.2;
/** Seconds to fill the detection meter with the player centred, within NEAR_SIGHT and at full range. */
const NEAR_SIGHT = 4;
const SPOT_NEAR = 0.15;
const SPOT_FAR = 1;
/** A crouched player beyond NEAR_SIGHT looks this much closer to the edge of sight. */
const CROUCH_SIGHT = 0.6;
/** Keep following the player around a corner this long after losing sight. */
const TRACK_GRACE = 2.5;
const SEARCH_SPEED = 0.55;
const SCAN = 70 * Math.PI / 180;
const WANDER_RADIUS = 3;
/** Return to calm after this long without new evidence. */
const CALM_AFTER = 25;
/** Melee damage multiplier against an enemy that hasn't spotted the player. */
const SNEAK_DAMAGE = 2.5;
/** A calm enemy that sees a body this fresh comes to look. */
const CORPSE_FRESH = 60;
const REACH = 0.75;
const REACH_SLACK = 0.2;
/** Steer straight at the player when within this distance and in sight. */
const DIRECT_DIST = 3;
const LEG_REEL_EXTRA = 0.2;
const LEG_DROP_RANGE = 1.5;
const LEG_DROP_DAMAGE = 38;
const BRUISER_LEG_DROP_DAMAGE = 56;
const DOWN_TIME = 0.65;
const TAKEOFF = 0.09;
const SLASH = 0.4;
const LAND = 0.48;
const EVADE_TIME = 0.5;
const CAST_PREFERRED = 6;
const ROTARY_PREFERRED = 4;
const CAST_APPROACH = 1.25;
const ROTARY_APPROACH = 0.7;
const SHOCK_REACH = 1.15;
const SHOCK_WINDUP = 0.15;
const SHOCK_INTERVAL = 0.14;
const CAST_WINDUP = 0.54;
const CAST_COOLDOWN = 2.1;
// Keep the spread within the player's hit radius even at six tiles.
const ORB_SPREAD = 2.5 * Math.PI / 180;
const BRUISER_DROP_RANGE = 2;
const BRUISER_DROP_PELLETS = 5;
const KICK_REACH = 1.05;
const KICK_CONTACT = 0.2;
const SPIN_UP = 0.6;
const TRACK_SPEED = 2.88; // Lateral tiles per second, 96% of full strafe.
const ROTARY_SPREAD = 4.5 * Math.PI / 180;
const ROTARY_CORE = 0.8 * Math.PI / 180;
const BURST_SHOTS = 56;
const SHOT_INTERVAL = 1 / 14;
const LOWER_GUN = SPIN_UP + BURST_SHOTS * SHOT_INTERVAL;
const KNOCK_SCALE = 1.5;
const KNOCK_MAX = 5;

let deathCounter = 0;

export class Zombie implements Actor {
  x: number;
  y: number;
  /** Feet height: follows the floor under the zombie. */
  z = 0;
  readonly radius: number;
  readonly height: number;
  readonly pelletHeadMultiplier?: number;
  alive = true;
  hp: number;
  readonly maxHp: number;
  readonly kind: ZombieKind;
  state: ZombieState = 'spawning';
  facing: number;
  flash = 0;
  /** Order in which zombies died (for oldest-corpse culling). */
  deathSeq = 0;
  diedAt = -Infinity;

  private readonly def: KindDef;
  private readonly speed: number;
  private vx = 0;
  private vy = 0;
  private kx = 0;
  private ky = 0;
  private pendingPush = 0;
  private alerted = false;
  private dodgeSide = 1;
  private leapSpeed = 0;
  // Roll once per opening slash so repeated dodges can't extend a chain forever.
  private followUps: number | null = null;
  private stateT = 0;
  private animPhase: number;
  private cooldown: number;
  private visibleTime = 0;
  private hitDealt = false;
  private ranged = false;
  private muzzleX = 0;
  private muzzleY = 0;
  private nextBoot = 0;
  private shots = 0;
  private aimAngle = 0;
  private aimSlope = 0;
  private rival?: Zombie;
  private pursuit?: FlowField;
  private nextBulletReel = 0;
  private extraOrbs = 0;
  private nextShock = 0;
  private lastTargetX = 0;
  private lastTargetY = 0;
  private orbOffset = 0;
  private groanT: number;
  private hurtSfxT = 0;
  /** Seconds until a roused idle enemy starts moving; negative while undisturbed. */
  private wakeIn = -1;
  /**
   * Hunters (spawned without an idle facing) rise from the ground and always know where the player is,
   * for scripted ambushes. Placed level enemies call standIdle() and must see or hear the player.
   */
  hunter = true;
  awareness: Awareness = 'combat';
  /** Detection meter: alert at 0.5, combat at 1. */
  private spot = 0;
  private seeT = 0;
  private lastSeenX = 0;
  private lastSeenY = 0;
  private lastSeenT = -Infinity;
  private investX = 0;
  private investY = 0;
  /** Time of the latest evidence: a sound, a glimpse or the place the player vanished. */
  private investAt = -Infinity;
  private searchMode: SearchMode = 'look';
  private modeT = 0;
  private reactT = 0;
  private lookFor = 0;
  private scanBase = 0;
  private stuckT = 0;
  private hurry = false;
  private wanderX = 0;
  private wanderY = 0;
  /** The last body it went to look at, so it doesn't keep returning to it. */
  private checkedCorpse?: Zombie;
  private impact = 0;
  private legDamage = 0;
  private reelExtra = 0;
  private shotgunHits = 0;
  private los = false;
  /** Line of sight and no solid edge (except reachThrough ones) in the way of an attack. */
  private canReach = false;
  private losT: number;
  private neighbors: readonly Zombie[] = [];
  private moveSpeed = 0;
  private deathT = 0;
  private readonly wobblePhase: number;
  private readonly brightness: number;
  private readonly tmp: [number, number] = [0, 0];

  constructor(
    private readonly ctx: GameContext,
    private readonly field: FlowField,
    x: number,
    y: number,
    private readonly orbs: ElectricOrbs,
    private readonly preview: EnemyPreview,
    private readonly paths = new PointFields(),
  ) {
    const rng = ctx.rng;
    const kind = preview.kind;
    this.kind = kind;
    const def = (this.def = ZOMBIE_KINDS[kind]);
    this.x = x;
    this.y = y;
    this.radius = zombieRadius(kind);
    this.height = zombieHeight(kind);
    // A full shell deals 88 body damage or up to 110 with headshots.
    this.hp = this.maxHp = preview.electric ? 105 : def.hp;
    if (preview.leap) this.pelletHeadMultiplier = 1.25;
    this.speed = rng.range(def.speed[0], def.speed[1]);
    this.facing = rng.range(-Math.PI, Math.PI);
    this.animPhase = rng.range(0, 4);
    this.cooldown = rng.range(0, 0.5);
    this.groanT = rng.range(1.5, 8);
    this.losT = rng.range(0, 0.15);
    this.wobblePhase = rng.range(0, TAU);
    this.brightness = rng.range(0.9, 1.08);
  }

  /** Public so the HUD / debug code can show what a zombie is doing. */
  get stateTime() {
    return this.stateT;
  }

  /* ---------------------------------- damage ---------------------------------- */

  get canBeKicked() {
    return this.alive && this.state !== 'spawning' && this.state !== 'down' &&
      this.state !== 'knockdown' && this.state !== 'getUp';
  }

  get lift() {
    let t: number;
    if (this.state === 'leap') t = (this.stateT - TAKEOFF) / (LAND - TAKEOFF);
    else if (this.state === 'evade') t = this.stateT / 0.37;
    else return 0;
    if (t <= 0 || t >= 1) return 0;
    const peak = this.state === 'leap' ? 0.16 : 0.09;
    const space = this.ctx.map.ceilAt(this.x, this.y) - this.z - this.height;
    return Math.max(0, Math.min(space, 4 * peak * t * (1 - t)));
  }

  kickAway(dx: number, dy: number, strength: number, distance = Infinity) {
    if (!this.canBeKicked) return;
    const closePossessed = distance <= 0.8 && this.kind === 'possessed' && !this.preview.electric;
    const heavy = this.kind === 'bruiser';
    // An unaware enemy is knocked off its feet. A Bruiser only staggers.
    const fall = closePossessed || (this.unaware && !heavy) || (this.state === 'leap' && this.lift > 0) ||
      strength >= (heavy ? 1 : 0.5);
    const base = heavy ? 2.6 : (fall ? 8 : 5.2) * this.def.knockResist;
    const power = base + strength * (heavy ? 5 : 9);
    this.kx = dx * power;
    this.ky = dy * power;
    this.pendingPush = power;
    this.hp -= 20 + Math.round(25 * strength);
    this.flash = 1;
    if (this.hp <= 0) {
      this.die({ force: 0, z: 0.45, dirX: dx, dirY: dy }, false);
      return;
    }
    this.enter(fall ? 'knockdown' : 'pain');
    if (this.unaware) this.startle();
    this.cooldown = Math.max(this.cooldown, 0.6);
    this.ctx.sfx.play('zombie_hurt', { x: this.x, y: this.y, pitch: this.def.pitch });
  }

  reel(dx: number, dy: number) {
    if (!this.canBeKicked) return;
    // A second Bruiser caught in the slide must not immediately kick the player back.
    this.nextBoot = this.ctx.time + 1.6;
    this.kx += dx * 3;
    this.ky += dy * 3;
    this.enter('pain');
  }

  shareImpulse(others: readonly Zombie[]) {
    const power = this.pendingPush;
    this.pendingPush = 0;
    if (power <= 0) return;
    const falling = this.state === 'knockdown' || !this.alive;
    const kickedDown = falling && power > KNOCK_MAX;
    const range = falling ? 1.4 : 1.05;
    const map = this.ctx.map;
    for (const other of others) {
      if (other === this || !other.alive) continue;
      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d >= range || d < 0.001 || Math.abs(other.z - this.z) > 0.4) continue;
      if (map.reachBlocked(this.x, this.y, other.x, other.y, this.z + 0.3) ||
          !map.lineOfSight(this.x, this.y, other.x, other.y, this.z + 0.3, other.z + 0.3)) continue;
      // Only bodies in the path of a hard kick take the stronger, one-hop hit.
      const direct = kickedDown && dx * this.kx + dy * this.ky > d * power * 0.7;
      const amount = power * (direct ? 0.78 : falling ? 0.62 : 0.32) * Math.min(1, (range - d) / 0.6);
      const factor = amount * Math.min(1, other.def.knockResist) / d;
      other.kx += dx * factor;
      other.ky += dy * factor;
      if (direct && factor * d >= 3 && other.canBeKicked) other.enter('pain');
    }
  }

  hitZone(heightFraction: number): HitZone {
    // A horizontal target has no reliable vertical head/leg split. Pellets
    // from the blast that starts a fall still see the original upright pose.
    if (this.state === 'down' || this.state === 'getUp' ||
        (this.state === 'knockdown' && this.stateT > 0)) return 'body';
    if (heightFraction > 0.78) return 'head';
    return heightFraction < 0.36 ? 'legs' : 'body';
  }

  private get target(): Zombie | GameContext['player'] {
    return this.rival ?? this.ctx.player;
  }

  get health() { return this.hp; }

  eyeZ() {
    return this.z + this.lift + this.hitHeight * 0.85;
  }

  private setRival(enemy?: Zombie) {
    if (this.rival === enemy) return;
    this.rival = enemy;
    this.visibleTime = 0;
    this.losT = 0;
    this.canReach = false;
    this.followUps = null;
    // Don't redirect an attack already wound up against a different target.
    if (this.state === 'attack' || this.state === 'leap' || this.state === 'charge') this.enter('chase');
  }

  hitByEnemy(attacker: Zombie, damage: number, hit: HitInfo) {
    if (!this.alive || attacker === this) return;
    if (attacker.alive) this.setRival(attacker);
    // A rotary burst can stagger again, but must leave time to fight back.
    if (attacker.preview.rotary && hit.force < 0.8 && this.ctx.time >= this.nextBulletReel) {
      hit = { ...hit, force: 0.85 };
      this.nextBulletReel = this.ctx.time + 1.5;
    }
    if (!this.hurt(damage, hit, attacker)) {
      this.ctx.effects.blood(this.x, this.y, hit.z * this.height, hit.dirX, hit.dirY, 4);
    }
  }

  hurt(dmg: number, hit: HitInfo, attacker?: Zombie): boolean {
    if (!this.alive) return false;
    const ctx = this.ctx;
    const zone = this.hitZone(hit.z);
    const legs = zone === 'legs';
    if (hit.melee && this.unaware) dmg *= SNEAK_DAMAGE;
    this.hp -= dmg;
    this.flash = 1;
    // Give light hits a visible shove too. Keep the existing cap on heavy hits.
    const shove = Math.min(1.4, dmg * 0.07) + (legs ? 1.6 : 0);
    const k = clamp((hit.force * KNOCK_SCALE + shove) * this.def.knockResist, 0, KNOCK_MAX);
    this.kx += hit.dirX * k;
    this.ky += hit.dirY * k;
    const mag = Math.hypot(this.kx, this.ky);
    if (mag > KNOCK_MAX) {
      this.kx *= KNOCK_MAX / mag;
      this.ky *= KNOCK_MAX / mag;
    }
    this.pendingPush = Math.min(mag, KNOCK_MAX);

    if (this.hp <= 0) {
      this.die(hit, zone === 'head', !attacker);
      return true;
    }
    if (this.hurtSfxT <= 0) {
      ctx.sfx.play('zombie_hurt', { x: this.x, y: this.y, pitch: this.def.pitch });
      ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.enemyHurt });
      this.hurtSfxT = 0.25;
    }
    if (!this.canBeKicked) return false;
    this.impact += hit.force;
    if (hit.shotgunPellet) this.shotgunHits++;
    const bruiser = this.kind === 'bruiser';
    let drop = false;
    if (legs) {
      const source = attacker ?? ctx.player;
      const distance = Math.hypot(source.x - this.x, source.y - this.y);
      // Lose up to 30% of the stagger contribution between two and six tiles.
      // HP damage already includes the weapon's own falloff.
      const weight = 1 - 0.3 * clamp((distance - 2) / 4, 0, 1);
      this.legDamage += dmg * weight;
      const closeTrip = !bruiser && !this.preview.electric && distance <= LEG_DROP_RANGE;
      drop = closeTrip || this.legDamage >= (bruiser ? BRUISER_LEG_DROP_DAMAGE : LEG_DROP_DAMAGE);
    }
    if (hit.macheteDropChance !== undefined) {
      drop ||= !bruiser && ctx.rng.next() < hit.macheteDropChance;
    } else {
      drop ||= bruiser
        ? this.shotgunHits >= BRUISER_DROP_PELLETS &&
          Math.hypot(ctx.player.x - this.x, ctx.player.y - this.y) <= BRUISER_DROP_RANGE
        : this.impact >= 1.3;
    }
    if (drop) this.enter('knockdown');
    else if (legs || dmg >= this.def.painDmg || this.impact >= 0.8) {
      if (this.state !== 'pain') this.enter('pain');
      if (legs) this.reelExtra = LEG_REEL_EXTRA;
    }
    if (this.unaware && !attacker) this.startle();
    else if (this.state === 'idle') this.enter('chase');
    return false;
  }

  private die(hit: HitInfo, headshot: boolean, playerKill = true) {
    const ctx = this.ctx;
    // Join the collapse at a matching height if the fatal hit interrupts a fall.
    const death = this.preview.combat.anims.death;
    const fraction = this.hitHeight / this.height;
    const lowFrame = this.preview.rotary ? death.frames[0].length - 1 : 3;
    this.deathT = (fraction < 0.55 ? lowFrame : fraction < 0.85 ? 2 : 0) / death.fps;
    this.alive = false;
    this.state = 'dead';
    this.stateT = 0;
    this.deathSeq = ++deathCounter;
    this.diedAt = ctx.time;
    ctx.sfx.play('zombie_death', { x: this.x, y: this.y, pitch: this.def.pitch });
    ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.enemyDeath });
    const droplets = headshot ? (hit.force >= 2 ? 40 : 20) : 12;
    ctx.effects.blood(this.x, this.y, clamp(hit.z * this.height, 0.15, this.height), hit.dirX, hit.dirY, droplets);
    this.rival = undefined;
    this.pursuit = undefined;
    if (playerKill) ctx.onKill(this, headshot);
  }

  /* ---------------------------------- update ---------------------------------- */

  update(dt: number, others: readonly Zombie[]) {
    this.neighbors = others;
    this.impact = 0;
    this.shotgunHits = 0;
    this.flash = Math.max(0, this.flash - dt * 7);
    this.hurtSfxT -= dt;
    const map = this.ctx.map;

    if (this.state === 'dead') {
      this.deathT += dt;
      this.applyKnockback(dt, map);
      return;
    }

    if (this.rival && !this.rival.alive) this.setRival();
    this.stateT += dt;
    this.cooldown -= dt;
    this.updateGroan(dt);
    if (!this.hunter) this.perceive(dt);

    switch (this.state) {
      case 'idle':
        this.moveSpeed = 0;
        this.updateIdle(dt);
        break;
      case 'search':
        this.updateSearch(dt, map);
        break;
      case 'spawning':
        if (this.stateT >= SPAWN_TIME) this.enter('chase');
        this.moveSpeed = 0;
        this.faceTarget(dt, 3);
        break;
      case 'chase':
        this.updateChase(dt, map);
        break;
      case 'charge':
        this.faceTarget(dt, 2);
        if (this.stateT >= 0.28) this.enter('chase');
        break;
      case 'leap':
      case 'evade':
        this.updateLeap(dt, map);
        break;
      case 'attack':
        this.updateAttack(dt);
        break;
      case 'knockdown':
      case 'down':
      case 'getUp':
      case 'pain': {
        this.vx = this.vy = 0;
        this.moveSpeed = 0;
        const anim = this.preview.motion.anims[this.state === 'pain' ? 'reel' : this.state];
        const duration = this.state === 'down' ? DOWN_TIME : anim.frames[0].length / anim.fps;
        if (this.stateT >= duration + this.reelExtra) {
          this.enter(this.state === 'knockdown' ? 'down' : this.state === 'down' ? 'getUp' : 'chase');
        }
        break;
      }
    }

    // Recover pre-existing overlaps without letting normal crowd pressure shove a fallen body.
    let px = 0;
    let py = 0;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      if (o === this || !o.alive) continue;
      const dx = this.x - o.x;
      const dy = this.y - o.y;
      const min = this.radius + o.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || this.z >= o.z + o.height || o.z >= this.z + this.height) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-4) {
        const a = this.wobblePhase + i;
        px += Math.cos(a) * 2;
        py += Math.sin(a) * 2;
      } else {
        const s = Math.min(4, (min - d) / dt);
        px += (dx / d) * s;
        py += (dy / d) * s;
      }
    }
    const pl = this.ctx.player;
    const pdx = this.x - pl.x;
    const pdy = this.y - pl.y;
    const pd = Math.hypot(pdx, pdy);
    const pmin = PLAYER_RADIUS + this.def.wallRadius;
    // Bumping into an enemy gives the player away, whichever way it faces.
    if (pd < pmin + 0.1 && this.unaware && pl.health > 0 && Math.abs(pl.z - this.z) <= 0.45) this.engage();
    if (pd < pmin && pd > 1e-4) {
      // Hard push-out so zombies never sit inside the player.
      const push = (pmin - pd) / dt;
      px += (pdx / pd) * Math.min(push, 6);
      py += (pdy / pd) * Math.min(push, 6);
    }
    if (px !== 0 || py !== 0) this.moveAndSlide(px * dt, py * dt, map);
    this.applyKnockback(dt, map);
  }

  private enter(s: ZombieState) {
    this.nextShock = 0;
    this.visibleTime = 0;
    if (s === 'knockdown') this.legDamage = 0;
    if (s !== 'chase' && s !== 'leap') this.followUps = null;
    this.reelExtra = 0;
    this.state = s;
    this.stateT = 0;
    this.hitDealt = false;
  }

  get enemy() {
    return this.preview.electric ? 'electrician' : this.kind;
  }

  /** Stand where the level placed it until roused. */
  get idle() {
    return this.state === 'idle';
  }

  /** Alerted or fighting, or reacting to a rouse and about to move. */
  get roused() {
    if (!this.hunter) return this.awareness !== 'calm';
    return this.state !== 'idle' || this.wakeIn >= 0;
  }

  /** A placed enemy that hasn't seen the player yet, or has lost them. */
  get unaware() {
    return !this.hunter && this.awareness !== 'combat';
  }

  /** Listening for sounds: placed, alive, not fighting anyone. */
  get listening() {
    return this.alive && this.unaware && !this.rival;
  }

  /** Hearing range multiplier. */
  get hearing() {
    return this.preview.leap ? 1.25 : this.kind === 'bruiser' ? 0.85 : 1;
  }

  /** Where this enemy is heading to look, while alert. */
  get lead(): { x: number; y: number } | undefined {
    return this.awareness === 'alert' ? { x: this.investX, y: this.investY } : undefined;
  }

  /** Hold position facing `facing`. Only sight, sound or a hit will move it. */
  standIdle(facing: number) {
    this.enter('idle');
    this.facing = wrapAngle(facing);
    this.wakeIn = -1;
    this.hunter = false;
    this.awareness = 'calm';
    this.spot = 0;
  }

  /** Alert a calm enemy and send it to look at (x, y). Defaults to the player's position. */
  alert(x = this.ctx.player.x, y = this.ctx.player.y) {
    if (!this.alive || this.hunter || this.awareness !== 'calm') return;
    this.investigate(x, y, true, Math.hypot(x - this.x, y - this.y));
  }

  /** Rouse after a short, staggered reaction. Placed enemies only become alert. */
  wake(delay = this.ctx.rng.range(0.05, 0.35)) {
    if (!this.hunter) return this.alert();
    if (this.state !== 'idle') return;
    this.wakeIn = this.wakeIn < 0 ? delay : Math.min(this.wakeIn, delay);
  }

  private updateIdle(dt: number) {
    if (this.wakeIn < 0) return;
    this.wakeIn -= dt;
    if (this.wakeIn > 0) return;
    this.wakeIn = -1;
    this.enter('chase');
  }

  /** A sound within earshot, delivered by the manager. */
  hearNoise(n: Noise, distance: number) {
    if (!this.listening) return;
    const x = n.knownX ?? n.x;
    const y = n.knownY ?? n.y;
    if (this.awareness === 'calm') {
      this.investigate(x, y, true, distance);
      return;
    }
    // Under sustained fire, follow the first lead for a moment before switching.
    if (this.ctx.time - this.investAt < 0.5) return;
    const elsewhere = Math.hypot(x - this.investX, y - this.investY) > 2;
    if (this.searchMode === 'go' || !elsewhere) {
      this.investX = x;
      this.investY = y;
      this.investAt = this.ctx.time;
      return;
    }
    this.investigate(x, y, true, distance);
  }

  private investigate(x: number, y: number, turn: boolean, distance = 0, hurry = false) {
    const calm = this.awareness === 'calm';
    this.awareness = 'alert';
    this.investX = x;
    this.investY = y;
    this.investAt = this.ctx.time;
    this.hurry = hurry;
    this.searchMode = turn ? 'turn' : 'go';
    this.modeT = 0;
    this.stuckT = 0;
    this.reactT = calm ? 0.2 + 0.3 * Math.min(1, distance / 12) : 0.1;
    if (this.state === 'idle') {
      this.wakeIn = -1;
      this.enter('search');
    }
  }

  /** Hit by the player while unaware: face the blow and hurry toward it. */
  private startle() {
    const p = this.ctx.player;
    this.facing = Math.atan2(p.y - this.y, p.x - this.x);
    this.investigate(p.x, p.y, false, 0, true);
    this.spot = Math.max(this.spot, 0.9);
    this.seeT = 0;
  }

  /** The player is spotted: shout to nearby enemies and attack. */
  private engage() {
    if (this.awareness === 'combat') return;
    const { ctx } = this;
    const p = ctx.player;
    this.awareness = 'combat';
    this.spot = 1;
    this.lastSeenX = p.x;
    this.lastSeenY = p.y;
    this.lastSeenT = ctx.time;
    ctx.sfx.play('zombie_groan', { x: this.x, y: this.y, pitch: this.def.pitch * 1.12 });
    ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.shout, knownX: p.x, knownY: p.y });
    if (this.state === 'idle') {
      if (this.wakeIn < 0) this.wakeIn = ctx.rng.range(0.1, 0.3);
    } else if (this.state === 'search') this.enter('chase');
  }

  /** Sight for placed enemies: fill the detection meter while the player is in view. */
  private perceive(dt: number) {
    this.seeT -= dt;
    if (this.seeT > 0) return;
    this.seeT = SEE_INTERVAL;
    const { player: p, map } = this.ctx;
    if (p.health <= 0) return;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    const eye = this.z + this.height * 0.9;
    if (this.awareness === 'combat') {
      if (dist <= COMBAT_SIGHT && map.lineOfSight(this.x, this.y, p.x, p.y, eye, p.eyeZ())) {
        this.lastSeenX = p.x;
        this.lastSeenY = p.y;
        this.lastSeenT = this.ctx.time;
      }
      return;
    }
    const calm = this.awareness === 'calm';
    const cone = calm ? CALM_CONE : ALERT_CONE;
    const range = calm ? CALM_RANGE : ALERT_RANGE;
    const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - this.facing));
    const apparent = dist <= NEAR_SIGHT || !p.crouching ? dist : NEAR_SIGHT + (dist - NEAR_SIGHT) / CROUCH_SIGHT;
    if (off > cone || apparent > range || !map.lineOfSight(this.x, this.y, p.x, p.y, eye, p.eyeZ())) {
      this.spot = Math.max(0, this.spot - SEE_INTERVAL * 0.5);
      if (calm) this.lookForCorpses(eye);
      return;
    }
    const far = clamp((apparent - NEAR_SIGHT) / (range - NEAR_SIGHT), 0, 1);
    const fill = (SPOT_NEAR + (SPOT_FAR - SPOT_NEAR) * far) * (1 + off / cone);
    this.spot += SEE_INTERVAL / fill;
    if (this.spot >= 1) this.engage();
    else if (this.spot >= 0.5 && calm) this.investigate(p.x, p.y, true, dist);
  }

  /** A calm enemy that sees a fresh body nearby goes to look at it. */
  private lookForCorpses(eye: number) {
    const { map, time } = this.ctx;
    let nearest: Zombie | undefined;
    let best = CALM_RANGE;
    for (const o of this.neighbors) {
      if (o.alive || o === this.checkedCorpse || time - o.diedAt > CORPSE_FRESH) continue;
      const dx = o.x - this.x;
      const dy = o.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d >= best || Math.abs(wrapAngle(Math.atan2(dy, dx) - this.facing)) > CALM_CONE) continue;
      if (!map.lineOfSight(this.x, this.y, o.x, o.y, eye, o.z + 0.15)) continue;
      best = d;
      nearest = o;
    }
    if (!nearest) return;
    this.checkedCorpse = nearest;
    this.investigate(nearest.x, nearest.y, true, best);
  }

  private lookAround() {
    this.searchMode = 'look';
    this.modeT = 0;
    this.lookFor = this.ctx.rng.range(1.5, 3);
    this.scanBase = this.facing;
    this.hurry = false;
  }

  /** Pick a reachable spot near the lead and walk there, or keep looking. */
  private pickWander(map: GameMap) {
    const rng = this.ctx.rng;
    for (let i = 0; i < 5; i++) {
      const a = rng.range(-Math.PI, Math.PI);
      const r = rng.range(1, WANDER_RADIUS);
      const x = this.investX + Math.cos(a) * r;
      const y = this.investY + Math.sin(a) * r;
      const floor = map.floorAt(x, y);
      if (map.collidesCircle(x, y, this.def.wallRadius, floor, this.height) ||
          !map.lineOfSight(this.investX, this.investY, x, y, floor + 0.5, floor + 0.5)) continue;
      this.wanderX = x;
      this.wanderY = y;
      this.searchMode = 'wander';
      this.modeT = 0;
      this.stuckT = 0;
      return;
    }
    this.lookAround();
  }

  /** Alert: turn toward the lead, walk to it, look around, wander nearby, then calm down. */
  private updateSearch(dt: number, map: GameMap) {
    this.modeT += dt;
    if (this.ctx.time - this.investAt > CALM_AFTER) {
      this.awareness = 'calm';
      this.spot = 0;
      this.vx = this.vy = this.moveSpeed = 0;
      this.enter('idle');
      return;
    }
    if (this.searchMode === 'turn' || this.searchMode === 'look') {
      this.vx = this.vy = 0;
      this.moveSpeed = damp(this.moveSpeed, 0, 14, dt);
      if (this.searchMode === 'look') {
        // Sweep the view side to side around the bearing it arrived on.
        this.turnToward(this.scanBase + Math.sin(this.modeT * 1.6) * SCAN, dt, 0.5);
        if (this.modeT >= this.lookFor) this.pickWander(map);
      } else {
        if (this.modeT >= this.reactT) this.turnToward(Math.atan2(this.investY - this.y, this.investX - this.x), dt, 0.6);
        if (this.modeT >= this.reactT + 0.8) {
          this.searchMode = 'go';
          this.modeT = this.stuckT = 0;
        }
      }
      return;
    }
    const gx = this.searchMode === 'wander' ? this.wanderX : this.investX;
    const gy = this.searchMode === 'wander' ? this.wanderY : this.investY;
    const dx = gx - this.x;
    const dy = gy - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.45 || this.stuckT > 1.2) {
      this.lookAround();
      return;
    }
    let wx = dx / dist;
    let wy = dy / dist;
    const waist = this.z + this.height * 0.5;
    if (dist >= DIRECT_DIST || !map.lineOfSight(this.x, this.y, gx, gy, waist, waist) ||
        map.reachBlocked(this.x, this.y, gx, gy, waist)) {
      const field = this.paths.get(map, gx, gy, this.ctx.time);
      if (field.distAt(this.x, this.y) === Infinity) {
        this.lookAround();
        return;
      }
      const d = field.dirAt(this.x, this.y, this.tmp);
      if (d[0] !== 0 || d[1] !== 0) {
        wx = d[0];
        wy = d[1];
      }
    }
    const waiting = this.handleDoors(wx, wy, map);
    const tv = waiting ? 0 : this.speed * (this.hurry ? 1 : SEARCH_SPEED);
    this.vx = damp(this.vx, wx * tv, 6, dt);
    this.vy = damp(this.vy, wy * tv, 6, dt);
    const moved = this.moveAndSlide(this.vx * dt, this.vy * dt, map, true);
    const actual = Math.hypot(moved[0], moved[1]) / dt;
    this.stuckT = !waiting && this.modeT > 0.3 && actual < tv * 0.25 ? this.stuckT + dt : 0;
    this.moveSpeed = damp(this.moveSpeed, actual, 14, dt);
    this.advanceGait(dt);
    if (this.moveSpeed > 0.15) this.turnToward(Math.atan2(this.vy, this.vx), dt);
  }

  private advanceGait(dt: number) {
    const gait = (this.preview.carry ?? this.preview.motion).anims;
    const rate = (gait.run ?? gait.walk).fps / this.speed;
    this.animPhase += this.moveSpeed * dt * rate;
  }

  private updateGroan(dt: number) {
    this.groanT -= dt;
    if (this.groanT > 0) return;
    this.groanT = this.ctx.rng.range(3, 8) + this.ctx.rng.range(-0.5, 0.5);
    this.ctx.sfx.play('zombie_groan', { x: this.x, y: this.y, pitch: this.def.pitch * this.ctx.rng.range(0.92, 1.08) });
  }

  private faceTarget(dt: number, rateMul = 1) {
    const p = this.target;
    this.turnToward(Math.atan2(p.y - this.y, p.x - this.x), dt, rateMul);
  }

  private turnToward(target: number, dt: number, rateMul = 1) {
    const maxStep = this.def.turnRate * rateMul * dt;
    this.facing = wrapAngle(this.facing + clamp(wrapAngle(target - this.facing), -maxStep, maxStep));
  }

  private updateChase(dt: number, map: GameMap) {
    const ctx = this.ctx;
    if (!this.hunter && !this.rival) {
      // Placed enemies only chase what they have seen. Otherwise keep searching.
      if (this.awareness !== 'combat') {
        this.enter('search');
        return;
      }
      // Follow around a corner briefly, then search where the player was last seen.
      if (ctx.time - this.lastSeenT > TRACK_GRACE) {
        this.awareness = 'alert';
        this.spot = 0.5;
        this.investigate(this.lastSeenX, this.lastSeenY, false, 0, true);
        this.enter('search');
        return;
      }
    }
    const p = this.target;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    const targetAlive = p.health > 0;

    const shooter = !!(this.preview.rotary || this.preview.electric);
    // Throttled line-of-sight check.
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.12;
      this.los = (shooter || dist < (this.preview.leap ? 10 : DIRECT_DIST + 1)) &&
        map.lineOfSight(this.x, this.y, p.x, p.y, this.z + this.height * 0.9, p.eyeZ());
      // Seeing through a fence isn't reaching through it: only reachThrough edges allow that.
      this.canReach = this.los && !map.reachBlocked(this.x, this.y, p.x, p.y, this.z + this.height * 0.6);
    }

    const sprinter = !!this.preview.leap;
    // Follow the flow field through blind corners and doors until the first sighting.
    if (sprinter && !this.alerted && this.los && targetAlive) {
      this.alerted = true;
      this.dodgeSide = this.wobblePhase < Math.PI ? 1 : -1;
      this.enter('charge');
      ctx.sfx.play('zombie_groan', { x: this.x, y: this.y, pitch: this.def.pitch });
      return;
    }
    this.visibleTime = shooter && this.los ? this.visibleTime + dt : 0;
    const preferred = this.preview.electric ? CAST_PREFERRED : ROTARY_PREFERRED;
    const approach = this.preview.electric ? CAST_APPROACH : ROTARY_APPROACH;
    const ready = shooter && this.los && (dist <= preferred || this.visibleTime >= approach);
    if (this.preview.rotary && targetAlive && ready) {
      if (this.canBoot(dist)) {
        this.startBoot();
        return;
      }
      if (this.cooldown <= 0) {
        this.startSpin();
        return;
      }
    }
    // A nearby rival can interrupt a cast. Let the Electrician retaliate during orb cooldown.
    const contact = this.preview.electric && this.canReach && this.inShockRange();
    if (contact && (this.cooldown <= 0 || this.rival)) {
      this.enter('attack');
      this.nextShock = SHOCK_WINDUP;
      this.cooldown = 0.45;
      this.moveSpeed = this.vx = this.vy = 0;
      ctx.sfx.play('electric_charge', { x: this.x, y: this.y });
      return;
    }
    const ranged = this.preview.electric && ready;
    const reach = sprinter ? 1.85 : Math.max(REACH, this.radius + (this.rival?.radius ?? 0) + 0.05);
    if (targetAlive && (ranged || (dist < reach && this.canReach)) && this.cooldown <= 0) {
      this.enter(sprinter ? 'leap' : 'attack');
      if (sprinter) {
        this.facing = Math.atan2(dy, dx);
        this.leapSpeed = Math.max(0, dist - 0.75) / (SLASH - TAKEOFF);
      }
      if (ranged) {
        this.extraOrbs = ctx.rng.int(1, 2);
        this.orbOffset = 0;
      } else this.aimAngle = Math.atan2(dy, dx);
      this.cooldown = ranged ? CAST_COOLDOWN : this.def.cooldown;
      this.vx = this.vy = 0;
      this.moveSpeed = 0;
      ctx.sfx.play('zombie_attack', { x: this.x, y: this.y, pitch: this.def.pitch * ctx.rng.range(0.95, 1.05) });
      return;
    }

    let wx = 0;
    let wy = 0;
    let want = true;
    if (!targetAlive || (dist < REACH * 0.85 && this.canReach)) {
      // Close enough: hold position (cooling down) and keep facing.
      want = false;
    } else if ((sprinter || shooter || dist < DIRECT_DIST) && this.canReach) {
      wx = dx / dist;
      wy = dy / dist;
    } else {
      let field = this.field;
      if (this.rival) {
        field = this.pursuit ??= new FlowField();
        field.update(map, p.x, p.y, dt);
        if (field.distAt(this.x, this.y) === Infinity && !(shooter && this.los)) {
          this.setRival();
          return;
        }
      }
      const d = field.dirAt(this.x, this.y, this.tmp);
      wx = d[0];
      wy = d[1];
      if (wx === 0 && wy === 0) {
        // Unreachable / no field: shamble straight at the target.
        wx = dx / (dist || 1);
        wy = dy / (dist || 1);
      }
    }

    if (want && dist > 1.5) {
      // Slight lurching sway so a crowd doesn't move as one.
      const a = sprinter && this.canReach
        ? Math.sin(this.stateT * 5 + 0.6) * 0.55 * this.dodgeSide
        : Math.sin(ctx.time * 0.9 + this.wobblePhase) * 0.22;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = wx * c - wy * s;
      wy = wx * s + wy * c;
      wx = nx;
    }

    if (want && this.handleDoors(wx, wy, map)) {
      wx = wy = 0; // wait for the door
    }

    const tv = want ? this.speed * (sprinter && this.canReach ? 1.28 : 1) : 0;
    this.vx = damp(this.vx, wx * tv, 6, dt);
    this.vy = damp(this.vy, wy * tv, 6, dt);
    const moved = this.moveAndSlide(this.vx * dt, this.vy * dt, map, want);
    const actual = Math.hypot(moved[0], moved[1]) / dt;
    this.moveSpeed = damp(this.moveSpeed, actual, 14, dt);
    this.advanceGait(dt);

    if (this.moveSpeed > 0.15) this.turnToward(Math.atan2(this.vy, this.vx), dt);
    else if (dist < DIRECT_DIST) this.faceTarget(dt);
  }

  /** Commit to the takeoff bearing. The blade cannot track a sidestep in midair. */
  private updateLeap(dt: number, map: GameMap) {
    const p = this.target;
    const t = this.stateT;
    const fx = Math.cos(this.aimAngle);
    const fy = Math.sin(this.aimAngle);
    if (this.state === 'evade') {
      const stride = Math.max(0, Math.min(dt, 0.37 - t + dt)) * 3.8;
      if (stride > 0) {
        const sx = -fy * this.dodgeSide - fx * 0.55;
        const sy = fx * this.dodgeSide - fy * 0.55;
        const moved = this.moveAndSlide(sx * stride, sy * stride, map);
        if (Math.hypot(moved[0], moved[1]) < stride * 0.25) this.moveAndSlide(-fx * stride, -fy * stride, map);
      }
      if (t >= EVADE_TIME) {
        this.losT = 0;
        this.enter('chase');
      }
      return;
    }
    const step = Math.max(0, Math.min(t, SLASH) - Math.max(t - dt, TAKEOFF)) * this.leapSpeed;
    if (step > 0) this.moveAndSlide(fx * step, fy * step, map);
    if (!this.hitDealt && t >= SLASH) {
      this.hitDealt = true;
      const dx = p.x - this.x;
      const dy = p.y - this.y;
      const landed = p.health > 0 && dx * fx + dy * fy > 0 && Math.hypot(dx, dy) <= 1.22 &&
          Math.abs(fx * dy - fy * dx) <= 0.86 && Math.abs(p.z - this.z) <= 0.45 &&
          map.lineOfSight(this.x, this.y, p.x, p.y, this.z + 0.45, p.eyeZ()) &&
          !map.reachBlocked(this.x, this.y, p.x, p.y, this.z + 0.4);
      if (landed) this.strike(this.def.damage, 1.35);
      this.followUps ??= landed ? this.ctx.rng.int(0, 1) : this.ctx.rng.int(1, 3);
    }
    if (t >= 0.68) {
      if (p.health > 0 && this.followUps) {
        this.followUps--;
        this.cooldown = 0;
        this.losT = 0;
        this.enter('chase');
        return;
      }
      this.dodgeSide *= -1;
      const side = this.dodgeSide;
      if (map.collidesCircle(this.x - fy * side * 0.65, this.y + fx * side * 0.65,
          this.def.wallRadius, this.z, this.height)) this.dodgeSide *= -1;
      this.enter('evade');
    }
  }

  /**
   * Opens unlocked closed doors in the way (own cell included, so one never closes on us).
   * Returns true if we should wait because a door ahead is still blocking.
   */
  private handleDoors(wx: number, wy: number, map: GameMap) {
    const r = this.def.wallRadius;
    let wait = false;
    const edge = map.doorInRay(this.x, this.y, this.z + this.height * 0.5, wx, wy, r + 0.35);
    if (edge && edge.edgeSlot !== undefined && !edge.locked) {
      if (edge.open >= 1) edge.hold = Math.max(edge.hold, 1.5);
      else {
        if (edge.dir <= 0) this.ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.door });
        edge.dir = 1;
        wait = true;
      }
    }
    for (let k = 0; k < 2; k++) {
      const reach = k === 0 ? 0 : r + 0.35;
      const cx = Math.floor(this.x + wx * reach);
      const cy = Math.floor(this.y + wy * reach);
      if (!map.inBounds(cx, cy)) continue;
      const di = map.doorAt[cy * map.w + cx];
      if (di < 0) continue;
      const door = map.doors[di];
      if (door.locked) continue;
      if (door.open >= 1) door.hold = Math.max(door.hold, 1.5);
      else if (door.dir <= 0) {
        door.dir = 1;
        this.ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.door });
      }
      if (door.open < 0.85 && k === 1) wait = true;
    }
    return wait;
  }

  private get windup() {
    return this.preview.electric ? CAST_WINDUP : this.def.windup;
  }

  private canBoot(distance: number) {
    const { time, map } = this.ctx;
    const p = this.target;
    return distance <= KICK_REACH && time >= this.nextBoot && p.health > 0 && (p instanceof Zombie ? p.canBeKicked : !p.recovering) &&
      Math.abs(p.z - this.z) <= 0.45 && map.lineOfSight(this.x, this.y, p.x, p.y, this.z + 0.45, p.eyeZ()) &&
      !map.reachBlocked(this.x, this.y, p.x, p.y, this.z + 0.4);
  }

  private startBoot() {
    this.enter('attack');
    this.facing = Math.atan2(this.target.y - this.y, this.target.x - this.x);
    this.ranged = false;
    this.vx = this.vy = this.moveSpeed = 0;
    this.ctx.sfx.play('kick_swing', { x: this.x, y: this.y, pitch: 0.7 });
  }

  private startSpin() {
    const p = this.target;
    this.enter('attack');
    this.ranged = true;
    this.vx = this.vy = this.moveSpeed = 0;
    this.shots = 0;
    this.facing = Math.atan2(p.y - this.y, p.x - this.x);
    this.aimRotary(Math.hypot(p.x - this.x, p.y - this.y));
    this.ctx.sfx.play('minigun_spin', { x: this.x, y: this.y, pitch: 1 / SPIN_UP });
  }

  private aimRotary(dist: number) {
    // Converge the offset barrel on the tracked bearing at the target's depth.
    this.muzzleX = -Math.sin(this.facing) * 0.2;
    this.muzzleY = Math.cos(this.facing) * 0.2;
    this.aimAngle = this.facing - Math.atan2(0.2, dist);
    this.aimSlope = (this.target.eyeZ() - 0.12 - this.z - this.height * 0.53) / Math.max(0.5, Math.hypot(dist, 0.2));
  }

  private updateBruiser(dt: number) {
    const { time } = this.ctx;
    const p = this.target;
    const dist = Math.hypot(p.x - this.x, p.y - this.y);
    if (!this.ranged) {
      if (!this.hitDealt && this.stateT >= KICK_CONTACT) {
        this.hitDealt = true;
        if (this.canBoot(dist)) {
          this.strike(12, 1.6, true);
        }
        this.nextBoot = time + 1.8;
      }
      if (this.stateT >= 0.5) this.startSpin();
      return;
    }
    if (this.canBoot(dist)) {
      this.startBoot();
      return;
    }
    // Keep firing along the last visible bearing when the target takes cover.
    if (this.stateT < LOWER_GUN && this.ctx.map.lineOfSight(this.x, this.y, p.x, p.y, this.z + this.height * 0.9, p.eyeZ())) {
      const step = TRACK_SPEED * dt / Math.max(0.5, dist);
      const delta = wrapAngle(Math.atan2(p.y - this.y, p.x - this.x) - this.facing);
      this.facing = wrapAngle(this.facing + clamp(delta, -step, step));
      this.aimRotary(dist);
    }
    if (this.shots < BURST_SHOTS && this.stateT >= SPIN_UP + this.shots * SHOT_INTERVAL) {
      this.shots++;
      this.fireRotary();
    }
    if (this.stateT >= LOWER_GUN + 0.4) {
      // An interrupted burst must not leave a newly provoked Bruiser waiting for unused shots.
      this.cooldown = 0.45;
      this.enter('chase');
    }
  }

  /** Find the first exposed body between us and the target. */
  private meleeVictim() {
    const { player, map } = this.ctx;
    let victim = this.target;
    const x = victim.x - this.x;
    const y = victim.y - this.y;
    const distance = Math.hypot(x, y) || 0.001;
    const dx = x / distance;
    const dy = y / distance;
    const height = this.z + this.height * 0.55;
    let nearest = distance - (victim instanceof Zombie ? victim.radius : PLAYER_RADIUS);
    for (const other of this.neighbors) {
      if (other === this || !other.alive || other === this.target) continue;
      const base = other.z + other.lift;
      if (height < base || height > base + other.hitHeight) continue;
      const t = rayCircle(this.x, this.y, dx, dy, other.x, other.y, other.radius);
      if (t !== null && t < nearest) {
        nearest = t;
        victim = other;
      }
    }
    if (this.rival && player.health > 0 && Math.abs(player.z - this.z) <= 0.45) {
      const t = rayCircle(this.x, this.y, dx, dy, player.x, player.y, PLAYER_RADIUS);
      if (t !== null && t < nearest) victim = player;
    }
    if (map.reachBlocked(this.x, this.y, victim.x, victim.y, height) ||
        !map.lineOfSight(this.x, this.y, victim.x, victim.y, height, victim.eyeZ())) return;
    return victim;
  }

  private strike(damage: number, force: number, boot = false) {
    const victim = this.meleeVictim();
    if (!victim) return;
    if (victim instanceof Zombie) {
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      victim.hitByEnemy(this, damage, { z: 0.5, dirX: dx / dist, dirY: dy / dist, force });
    } else {
      const blocked = this.ctx.damagePlayer(damage, this.x, this.y, 'melee');
      if (boot && !blocked) victim.knockBackFrom(this.x, this.y);
    }
  }

  private inShockRange() {
    const p = this.target;
    return p.health > 0 && Math.abs(p.z - this.z) <= 0.45 &&
      Math.hypot(p.x - this.x, p.y - this.y) <= SHOCK_REACH;
  }

  private updateShock() {
    const victim = this.inShockRange() && this.meleeVictim();
    if (!victim) {
      this.cooldown = 0.45;
      this.enter('chase');
      return;
    }
    this.facing = Math.atan2(victim.y - this.y, victim.x - this.x);
    if (this.stateT < this.nextShock) return;
    this.nextShock += SHOCK_INTERVAL;
    // No impulse: the discharge itself shouldn't push the victim out of contact.
    if (victim instanceof Zombie) victim.hitByEnemy(this, 4, { z: 0.5, dirX: 0, dirY: 0, force: 0 });
    else this.ctx.damagePlayer(4, this.x, this.y, 'shock');
    const x = (this.x + victim.x) * 0.5;
    const y = (this.y + victim.y) * 0.5;
    this.ctx.addLight({ x, y, radius: 1.8, r: 0.9, g: 0.68, b: 0.12, ttl: SHOCK_INTERVAL, maxTtl: SHOCK_INTERVAL });
    this.ctx.sfx.play('electric_impact', { x, y, volume: 0.65, pitch: 1.2 });
  }

  private updateAttack(dt: number) {
    const ctx = this.ctx;
    const def = this.def;
    this.moveSpeed = 0;
    this.vx = this.vy = 0;
    if (this.preview.rotary) return this.updateBruiser(dt);
    if (this.nextShock) return this.updateShock();
    const windup = this.windup;
    if (this.stateT < windup) this.faceTarget(dt, 2);
    if (this.preview.electric) {
      // Light the hands as the charge forms, then brighten it on the overhead pose.
      const pose = Math.floor(3 * this.stateT / windup);
      if ((pose === 1 || pose === 2) && this.stateT - dt < pose * windup / 3) {
        if (pose === 1) ctx.sfx.play('electric_charge', { x: this.x, y: this.y });
        ctx.addLight({ x: this.x, y: this.y, radius: 1.5, r: 0.35 * pose, g: 0.24 * pose, b: 0.04, ttl: 0.24, maxTtl: 0.24 });
      }
    }
    if (!this.hitDealt && this.stateT >= windup) {
      this.hitDealt = true;
      const p = this.target;
      if (this.preview.electric) {
        if (this.inShockRange()) {
          this.nextShock = this.stateT;
          return this.updateShock();
        }
        // Aim at release on every cast. Once airborne the orb flies straight.
        const dx = p.x - this.x;
        const dy = p.y - this.y;
        const z = this.z + this.height * 0.75;
        const slope = (p.eyeZ() - 0.12 - z) / Math.max(0.5, Math.hypot(dx, dy));
        const stationary = Math.hypot(p.x - this.lastTargetX, p.y - this.lastTargetY) < 0.05;
        const angle = Math.atan2(dy, dx) + (stationary ? this.orbOffset : 0);
        this.facing = angle;
        this.orbs.launch(this.x, this.y, z, angle, slope, def.damage, this);
        this.lastTargetX = p.x;
        this.lastTargetY = p.y;
        this.orbOffset = this.orbOffset === 0 ? ORB_SPREAD : -this.orbOffset;
      } else if (p.health > 0 && Math.hypot(p.x - this.x, p.y - this.y) <= REACH + REACH_SLACK &&
          !ctx.map.reachBlocked(this.x, this.y, p.x, p.y, this.z + this.height * 0.6)) {
        this.strike(def.damage, this.kind === 'bruiser' ? 1.4 : 0.9);
      }
    }
    if (this.stateT < windup + def.recovery) return;
    const p = this.target;
    if (this.preview.electric && this.extraOrbs > 0 && p.health > 0 &&
        ctx.map.lineOfSight(this.x, this.y, p.x, p.y, this.z + this.height * 0.9, p.eyeZ())) {
      this.extraOrbs--;
      this.cooldown = CAST_COOLDOWN;
      this.enter('attack');
      return;
    }
    this.enter('chase');
  }

  private fireRotary() {
    const ctx = this.ctx;
    const x = this.x + this.muzzleX;
    const y = this.y + this.muzzleY;
    ctx.sfx.play('smg_fire', { x: this.x, y: this.y, pitch: 0.8 });
    ctx.noise?.({ x: this.x, y: this.y, radius: NOISE.minigun });
    ctx.addLight({ x, y, radius: 2, r: 1, g: 0.65, b: 0.15, ttl: 0.08, maxTtl: 0.08 });
    const z = this.z + this.height * 0.53;
    if (!ctx.map.lineOfSight(this.x, this.y, x, y, z, z)) return;
    // Keep a tight stream on the target, with every third round spraying wider.
    const spread = this.shots % 3 === 0 ? ROTARY_SPREAD : ROTARY_CORE;
    const angle = this.aimAngle + ctx.rng.range(-spread, spread);
    const { distance } = fireEnemyShot(ctx, this, this.neighbors, x, y, z, angle, this.aimSlope, ctx.map.w + ctx.map.h, 3, 0.2);
    if (this.shots % 3 === 1) {
      ctx.effects.tracers.add(x, y, z, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance,
        z + this.aimSlope * distance, 'incoming');
    }
  }

  /* -------------------------------- movement -------------------------------- */

  private applyKnockback(dt: number, map: GameMap) {
    if (this.kx === 0 && this.ky === 0) return;
    this.moveAndSlide(this.kx * dt, this.ky * dt, map);
    this.kx = damp(this.kx, 0, 9, dt);
    this.ky = damp(this.ky, 0, 9, dt);
    if (Math.abs(this.kx) < 0.02 && Math.abs(this.ky) < 0.02) this.kx = this.ky = 0;
  }

  /** Sweep the whole step, including fast leaps and kick impulses. Allow separating motion. */
  private blocker(dx: number, dy: number, feet: number) {
    if (!this.alive) return;
    const length2 = dx * dx + dy * dy;
    if (!length2) return;
    for (const o of this.neighbors) {
      if (o === this || !o.alive || feet >= o.z + o.height || o.z >= feet + this.height) continue;
      const x = o.x - this.x;
      const y = o.y - this.y;
      const dot = x * dx + y * dy;
      if (dot <= 0) continue;
      const t = Math.min(1, dot / length2);
      const gap = this.radius + o.radius;
      if ((x - t * dx) ** 2 + (y - t * dy) ** 2 < gap * gap) return o;
    }
  }

  private moveAndSlide(dx: number, dy: number, map: GameMap, steer = false): [number, number] {
    const r = this.def.wallRadius;
    const ox = this.x;
    const oy = this.y;
    if (hitsGrid(ox, oy, r, map, this.z, this.height)) {
      // A door closed on us. Drift toward the cell center.
      dx = clamp(Math.floor(ox) + 0.5 - ox, -0.05, 0.05);
      dy = clamp(Math.floor(oy) + 0.5 - oy, -0.05, 0.05);
    } else {
      if (hitsGrid(ox + dx, oy, r, map, this.z, this.height)) dx = 0;
      if (hitsGrid(ox + dx, oy + dy, r, map, this.z, this.height)) dy = 0;
    }
    const other = this.blocker(dx, dy, map.floorAt(ox + dx, oy + dy));
    if (other) {
      if (!steer) return [0, 0];
      // Follow the nearer tangent. Try the opposite side if a wall or another body blocks it.
      const x = other.x - ox;
      const y = other.y - oy;
      const scale = Math.hypot(dx, dy) / Math.hypot(x, y);
      const side = x * dy >= y * dx ? 1 : -1;
      dx = -y * scale * side;
      dy = x * scale * side;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!hitsGrid(ox + dx, oy + dy, r, map, this.z, this.height) &&
            !this.blocker(dx, dy, map.floorAt(ox + dx, oy + dy))) break;
        if (attempt === 1) return [0, 0];
        dx = -dx;
        dy = -dy;
      }
    }
    this.x += dx;
    this.y += dy;
    this.z = map.floorAt(this.x, this.y);
    return [dx, dy];
  }

  /* ---------------------------------- render ---------------------------------- */

  private get usingCombat() {
    return this.state === 'attack' || this.state === 'dead' || this.state === 'spawning' || this.state === 'idle' ||
      (this.walking && this.moveSpeed <= 0.15);
  }

  private get walking() {
    return this.state === 'chase' || this.state === 'search';
  }

  private get bruiserAtlas() {
    if (this.state === 'attack') return this.ranged ? this.preview.rotary : this.preview.boot;
    if (this.walking || this.state === 'spawning' || this.state === 'idle') return this.preview.carry;
  }

  private get leapAtlas() {
    return this.state === 'charge' || this.state === 'leap' || this.state === 'evade' ? this.preview.leap : undefined;
  }

  get hitHeight() {
    if (this.leapAtlas) return this.height;
    if (this.usingCombat || this.walking) return this.height;
    const at = this.preview.motion;
    return this.height * Math.min(1, at.frames[this.previewFrame(this.preview)].h / at.refHeight);
  }

  private previewFrame(preview: EnemyPreview, dir = 0) {
    const leap = this.leapAtlas;
    if (leap) {
      const clip = leap.anims[this.state];
      const t = this.stateT;
      const index = this.state === 'leap'
        ? (t < TAKEOFF ? 0 : t < 0.22 ? 1 : t < SLASH ? 2 : t < 0.5 ? 3 : t < 0.6 ? 4 : 5)
        : Math.floor(t * clip.fps);
      return clip.frames[dir][Math.min(index, clip.frames[dir].length - 1)];
    }
    const gun = this.bruiserAtlas;
    if (gun) {
      if (this.state !== 'attack') {
        const gait = this.moveSpeed > 0.15 ? gun.anims.walk : gun.anims.idle;
        return gait.frames[dir][Math.floor(this.animPhase) % gait.frames[dir].length];
      }
      if (!this.ranged) {
        const boot = gun.anims.kick;
        return boot.frames[dir][Math.min(boot.frames[dir].length - 1, Math.floor(this.stateT * boot.fps))];
      }
      const t = this.stateT;
      const clip = t < SPIN_UP ? gun.anims.spinUp : t < LOWER_GUN ? gun.anims.fire : gun.anims.lower;
      const start = t < SPIN_UP ? 0 : t < LOWER_GUN ? SPIN_UP : LOWER_GUN;
      const frames = clip.frames[dir];
      const fps = t < SPIN_UP ? frames.length / SPIN_UP : t < LOWER_GUN ? 2 / SHOT_INTERVAL : clip.fps;
      return frames[Math.floor((t - start) * fps) % frames.length];
    }
    if (this.state === 'attack') {
      // The first three poses wind up. Pose four is the simulation's hit tick.
      const frames = preview.combat.anims.attack.frames[dir];
      if (this.nextShock) return frames[Math.min(3, Math.floor(3 * this.stateT / SHOCK_WINDUP))];
      const windup = this.windup;
      const phase = this.stateT < windup ? this.stateT / windup : 1 + (this.stateT - windup) / this.def.recovery;
      return frames[Math.min(frames.length - 1, Math.floor(phase * 3))];
    }
    if (this.state === 'dead') {
      const death = preview.combat.anims.death;
      const frames = death.frames[0];
      return frames[Math.min(frames.length - 1, Math.floor(this.deathT * death.fps))];
    }
    if (this.usingCombat) return preview.combat.anims.idle.frames[dir][0];
    if (this.walking) {
      const gait = preview.motion.anims.run ?? preview.motion.anims.walk;
      const frames = gait.frames[dir];
      return frames[Math.floor(this.animPhase) % frames.length];
    }
    const name = this.state === 'pain' ? 'reel' : this.state;
    const anim = preview.motion.anims[name];
    const frames = anim.frames[0];
    return frames[Math.min(frames.length - 1, Math.floor(this.stateT * anim.fps))];
  }

  /** Atlas frame index for the current state as seen from (viewX, viewY). */
  frameFor(viewX: number, viewY: number) {
    const dir = pickDirection(this.x, this.y, this.facing, viewX, viewY, 4);
    return this.previewFrame(this.preview, dir);
  }

  /** Pushes this zombie's world sprite into `out`. */
  collectSprite(out: WorldSprite[], viewX: number, viewY: number) {
    const b = this.brightness;
    let z = this.z + this.lift;
    let fade = 1;
    if (this.state === 'spawning') {
      const t = clamp(this.stateT / SPAWN_TIME, 0, 1);
      const e = t * t * (3 - 2 * t);
      z = this.z - (1 - e) * this.height * 0.9; // rises out of the ground (clipped at the floor line)
      fade = 0.15 + 0.85 * e;
    }
    out.push({
      x: this.x,
      y: this.y,
      z,
      height: this.height,
      atlas: this.leapAtlas ?? this.bruiserAtlas ?? (this.usingCombat ? this.preview.combat : this.preview.motion),
      frame: this.frameFor(viewX, viewY),
      flash: this.flash,
      tint: [b * fade, b * fade, b * fade],
    });
  }
}

function hitsGrid(x: number, y: number, r: number, map: GameMap, feetZ: number, height: number) {
  return map.collidesCircle(x, y, r, feetZ, height);
}
