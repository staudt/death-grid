import { clamp, damp, TAU, wrapAngle } from '../core/math';
import { pickDirection, type LoadedAtlas, type WorldSprite } from '../render/sprites';
import type { GameMap } from '../world/map';
import { PLAYER_RADIUS } from './player';
import type { FlowField } from './pathing';
import type { Actor, GameContext, HitInfo, HitZone } from './types';

export type ZombieKind = 'walker' | 'runner' | 'brute';
export type ZombieState = 'spawning' | 'chase' | 'attack' | 'pain' | 'knockdown' | 'down' | 'getUp' | 'dead';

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
  tint: [number, number, number] | null;
  poolSize: number;
  /** Voice pitch multiplier. */
  pitch: number;
}

export const ZOMBIE_KINDS: Record<ZombieKind, KindDef> = {
  walker: {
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
    tint: null,
    poolSize: 0.7,
    pitch: 1,
  },
  runner: {
    hp: 40,
    speed: [2.2, 2.4],
    scale: 0.92,
    radius: 0.26,
    wallRadius: 0.22,
    damage: 8,
    cooldown: 0.8,
    windup: 0.25,
    recovery: 0.25,
    knockResist: 1.2,
    painDmg: 20,
    turnRate: 10,
    tint: [0.92, 1.12, 0.95],
    poolSize: 0.55,
    pitch: 1.25,
  },
  brute: {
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
    tint: [1.1, 0.58, 0.52],
    poolSize: 1.1,
    pitch: 0.7,
  },
};

// Walls are 1.0 (~2.7 m) and the eye is 0.6 (~1.6 m), so a ~1.85 m person is ~0.7 units.
const BASE_HEIGHT = 0.7;

export function zombieHeight(kind: ZombieKind) {
  return BASE_HEIGHT * ZOMBIE_KINDS[kind].scale;
}
const SPAWN_TIME = 0.6;
const REACH = 0.75;
const REACH_SLACK = 0.2;
/** Steer straight at the player when within this distance and in sight. */
const DIRECT_DIST = 3;
const PAIN_TIME = 0.3;
const LEG_REEL_EXTRA = 0.2;
const LEG_DROP_RANGE = 1.5;
const DOWN_TIME = 0.65;
/** Walk-cycle frames advanced per world unit travelled (at scale 1). */
const FRAMES_PER_UNIT = 5;
const SEP_RADIUS = 0.3;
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
  private flipX = false;
  private readonly deathFlip = Math.random() < 0.5;
  alive = true;
  hp: number;
  readonly maxHp: number;
  readonly kind: ZombieKind;
  state: ZombieState = 'spawning';
  facing: number;
  flash = 0;
  /** Order in which zombies died (for oldest-corpse culling). */
  deathSeq = 0;

  private readonly def: KindDef;
  private readonly speed: number;
  private vx = 0;
  private vy = 0;
  private kx = 0;
  private ky = 0;
  private stateT = 0;
  private animPhase: number;
  private cooldown: number;
  private hitDealt = false;
  private reelExtra = 0;
  private groanT: number;
  private hurtSfxT = 0;
  private los = false;
  /** Line of sight and no solid edge (except reachThrough ones) in the way of an attack. */
  private canReach = false;
  private losT: number;
  private moveSpeed = 0;
  private deathT = 0;
  private readonly wobblePhase: number;
  private readonly brightness: number;
  private readonly tmp: [number, number] = [0, 0];

  constructor(
    private readonly ctx: GameContext,
    private readonly atlas: LoadedAtlas,
    private readonly field: FlowField,
    kind: ZombieKind,
    x: number,
    y: number,
  ) {
    const rng = ctx.rng;
    this.kind = kind;
    const def = (this.def = ZOMBIE_KINDS[kind]);
    this.x = x;
    this.y = y;
    this.radius = def.radius;
    this.height = zombieHeight(kind);
    this.hp = this.maxHp = def.hp;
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

  get hitHeight() {
    return this.state === 'down' ? this.height * 0.35 : this.height;
  }

  hitZone(heightFraction: number): HitZone {
    // A horizontal target has no reliable vertical head/leg split. Pellets
    // from the blast that starts a fall still see the original upright pose.
    if (this.state === 'down' || this.state === 'getUp' ||
        (this.state === 'knockdown' && this.stateT > 0)) return 'body';
    if (heightFraction > 0.78) return 'head';
    return heightFraction < 0.36 ? 'legs' : 'body';
  }

  hurt(dmg: number, hit: HitInfo): boolean {
    if (!this.alive) return false;
    const ctx = this.ctx;
    const zone = this.hitZone(hit.z);
    const legs = zone === 'legs';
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

    if (this.hp <= 0) {
      this.die(hit, zone === 'head');
      return true;
    }
    if (this.hurtSfxT <= 0) {
      ctx.sfx.play('zombie_hurt', { x: this.x, y: this.y, pitch: this.def.pitch });
      this.hurtSfxT = 0.25;
    }
    if (this.state === 'spawning' || this.state === 'knockdown' || this.state === 'down' || this.state === 'getUp') return false;
    const closeLegHit = legs && Math.hypot(ctx.player.x - this.x, ctx.player.y - this.y) <= LEG_DROP_RANGE;
    if (closeLegHit && this.kind !== 'brute') this.enter('knockdown');
    else if (legs || dmg >= this.def.painDmg) {
      if (this.state !== 'pain' || !legs) this.enter('pain');
      if (legs) this.reelExtra = LEG_REEL_EXTRA;
    }
    return false;
  }

  private die(hit: HitInfo, headshot: boolean) {
    const ctx = this.ctx;
    this.alive = false;
    this.state = 'dead';
    this.stateT = 0;
    this.deathT = 0;
    this.deathSeq = ++deathCounter;
    ctx.sfx.play('zombie_death', { x: this.x, y: this.y, pitch: this.def.pitch });
    // Shotgun-class impacts (big force) to the head: gib burst.
    const gib = headshot && hit.force >= 2;
    ctx.effects.blood(this.x, this.y, clamp(hit.z * this.height, 0.15, this.height), hit.dirX, hit.dirY, gib ? 40 : 12);
    ctx.effects.bloodPool(this.x, this.y, this.def.poolSize);
    ctx.onKill(this, headshot);
  }

  /* ---------------------------------- update ---------------------------------- */

  update(dt: number, others: readonly Zombie[]) {
    this.flash = Math.max(0, this.flash - dt * 7);
    this.hurtSfxT -= dt;
    const map = this.ctx.map;

    if (this.state === 'dead') {
      this.deathT += dt;
      this.applyKnockback(dt, map);
      return;
    }

    this.stateT += dt;
    this.cooldown -= dt;
    this.updateGroan(dt);

    switch (this.state) {
      case 'spawning':
        if (this.stateT >= SPAWN_TIME) this.enter('chase');
        this.moveSpeed = 0;
        this.facePlayer(dt, 3);
        break;
      case 'chase':
        this.updateChase(dt, map);
        break;
      case 'attack':
        this.updateAttack(dt);
        break;
      case 'knockdown':
      case 'down':
      case 'getUp':
      case 'pain':
        this.vx = this.vy = 0;
        this.moveSpeed = 0;
        if (this.state === 'knockdown') {
          if (this.stateT >= 0.33) this.enter('down');
        } else if (this.state === 'down') {
          if (this.stateT >= DOWN_TIME) this.enter('getUp');
        } else if (this.stateT >= PAIN_TIME * (this.kind === 'brute' ? 0.6 : 1) + this.reelExtra) this.enter('chase');
        break;
    }

    // Soft pushes: zombie separation, player push-out, knockback. All collision-checked.
    let px = 0;
    let py = 0;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      if (o === this || !o.alive) continue;
      const dx = this.x - o.x;
      const dy = this.y - o.y;
      const min = SEP_RADIUS + SEP_RADIUS;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-4) {
        const a = this.wobblePhase + i;
        px += Math.cos(a) * 2;
        py += Math.sin(a) * 2;
      } else {
        const s = ((min - d) / min) * 3.5;
        px += (dx / d) * s;
        py += (dy / d) * s;
      }
    }
    const pl = this.ctx.player;
    const pdx = this.x - pl.x;
    const pdy = this.y - pl.y;
    const pd = Math.hypot(pdx, pdy);
    const pmin = PLAYER_RADIUS + this.def.wallRadius;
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
    this.reelExtra = 0;
    this.state = s;
    this.stateT = 0;
    this.hitDealt = false;
  }

  private updateGroan(dt: number) {
    this.groanT -= dt;
    if (this.groanT > 0) return;
    this.groanT = this.ctx.rng.range(3, 8) + this.ctx.rng.range(-0.5, 0.5);
    this.ctx.sfx.play('zombie_groan', { x: this.x, y: this.y, pitch: this.def.pitch * this.ctx.rng.range(0.92, 1.08) });
  }

  private facePlayer(dt: number, rateMul = 1) {
    const p = this.ctx.player;
    this.turnToward(Math.atan2(p.y - this.y, p.x - this.x), dt, rateMul);
  }

  private turnToward(target: number, dt: number, rateMul = 1) {
    const maxStep = this.def.turnRate * rateMul * dt;
    this.facing = wrapAngle(this.facing + clamp(wrapAngle(target - this.facing), -maxStep, maxStep));
  }

  private updateChase(dt: number, map: GameMap) {
    const ctx = this.ctx;
    const p = ctx.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    const playerAlive = p.health > 0;

    // Throttled line-of-sight check.
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.12;
      this.los = dist < DIRECT_DIST + 1 && map.lineOfSight(this.x, this.y, p.x, p.y, this.z + this.height * 0.9, p.eyeZ());
      // Seeing through a fence isn't reaching through it: only reachThrough edges allow that.
      this.canReach = this.los && !map.reachBlocked(this.x, this.y, p.x, p.y, this.z + this.height * 0.6);
    }

    if (playerAlive && dist < REACH && this.cooldown <= 0 && this.canReach) {
      this.enter('attack');
      this.cooldown = this.def.cooldown;
      this.vx = this.vy = 0;
      this.moveSpeed = 0;
      ctx.sfx.play('zombie_attack', { x: this.x, y: this.y, pitch: this.def.pitch * ctx.rng.range(0.95, 1.05) });
      return;
    }

    let wx = 0;
    let wy = 0;
    let want = true;
    if (!playerAlive || (dist < REACH * 0.85 && this.canReach)) {
      // Close enough: hold position (cooling down) and keep facing.
      want = false;
    } else if (dist < DIRECT_DIST && this.canReach) {
      wx = dx / dist;
      wy = dy / dist;
    } else {
      const d = this.field.dirAt(this.x, this.y, this.tmp);
      wx = d[0];
      wy = d[1];
      if (wx === 0 && wy === 0) {
        // Unreachable / no field: shamble straight at the player.
        wx = dx / (dist || 1);
        wy = dy / (dist || 1);
      }
    }

    if (want && dist > 1.5) {
      // Slight lurching sway so a crowd doesn't move as one.
      const a = Math.sin(ctx.time * 0.9 + this.wobblePhase) * 0.22;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = wx * c - wy * s;
      wy = wx * s + wy * c;
      wx = nx;
    }

    if (want && this.handleDoors(wx, wy, map)) {
      wx = wy = 0; // wait for the door
    }

    const tv = want ? this.speed : 0;
    this.vx = damp(this.vx, wx * tv, 6, dt);
    this.vy = damp(this.vy, wy * tv, 6, dt);
    const moved = this.moveAndSlide(this.vx * dt, this.vy * dt, map);
    const actual = Math.hypot(moved[0], moved[1]) / dt;
    this.moveSpeed = damp(this.moveSpeed, actual, 14, dt);
    this.animPhase += (this.moveSpeed * dt * FRAMES_PER_UNIT) / this.def.scale;

    if (this.moveSpeed > 0.15) this.turnToward(Math.atan2(this.vy, this.vx), dt);
    else if (dist < DIRECT_DIST) this.facePlayer(dt);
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
      else if (door.dir <= 0) door.dir = 1;
      if (door.open < 0.85 && k === 1) wait = true;
    }
    return wait;
  }

  private updateAttack(dt: number) {
    const ctx = this.ctx;
    const def = this.def;
    this.moveSpeed = 0;
    this.vx = this.vy = 0;
    if (this.stateT < def.windup) this.facePlayer(dt, 2);
    if (!this.hitDealt && this.stateT >= def.windup) {
      this.hitDealt = true;
      const p = ctx.player;
      if (p.health > 0 && Math.hypot(p.x - this.x, p.y - this.y) <= REACH + REACH_SLACK) {
        ctx.damagePlayer(def.damage, this.x, this.y);
      }
    }
    if (this.stateT >= def.windup + def.recovery) this.enter('chase');
  }

  /* -------------------------------- movement -------------------------------- */

  private applyKnockback(dt: number, map: GameMap) {
    if (this.kx === 0 && this.ky === 0) return;
    this.moveAndSlide(this.kx * dt, this.ky * dt, map);
    this.kx = damp(this.kx, 0, 9, dt);
    this.ky = damp(this.ky, 0, 9, dt);
    if (Math.abs(this.kx) < 0.02 && Math.abs(this.ky) < 0.02) this.kx = this.ky = 0;
  }

  /** Axis-separated circle-vs-grid movement; returns the displacement actually applied. */
  private moveAndSlide(dx: number, dy: number, map: GameMap): [number, number] {
    const r = this.def.wallRadius;
    const ox = this.x;
    const oy = this.y;
    if (hitsGrid(this.x, this.y, r, map, this.z, this.height)) {
      // Stuck inside a solid (e.g. door closed on us): drift toward our cell center.
      const cx = Math.floor(this.x) + 0.5;
      const cy = Math.floor(this.y) + 0.5;
      this.x += clamp(cx - this.x, -0.05, 0.05);
      this.y += clamp(cy - this.y, -0.05, 0.05);
      return [this.x - ox, this.y - oy];
    }
    const nx = this.x + dx;
    if (!hitsGrid(nx, this.y, r, map, this.z, this.height)) this.x = nx;
    const ny = this.y + dy;
    if (!hitsGrid(this.x, ny, r, map, this.z, this.height)) this.y = ny;
    this.z = map.floorAt(this.x, this.y);
    return [this.x - ox, this.y - oy];
  }

  /* ---------------------------------- render ---------------------------------- */

  /** Atlas frame index for the current state as seen from (viewX, viewY). */
  frameFor(viewX: number, viewY: number) {
    const at = this.atlas;
    this.flipX = false;
    const dirOf = () => pickDirection(this.x, this.y, this.facing, viewX, viewY, at.directions);
    const pick = (name: string, i: number, dir = dirOf()) => {
      const anim = at.anims[name];
      const set = anim.frames[Math.min(dir, anim.frames.length - 1)];
      return set[clamp(Math.floor(i), 0, set.length - 1)];
    };
    switch (this.state) {
      case 'knockdown':
      case 'down':
      case 'getUp': {
        // Legacy sheets only have a fall. Reverse that strip to get back up.
        const phase = this.state === 'down' ? 1 : this.state === 'getUp' ? 1 - this.stateT / PAIN_TIME : this.stateT / 0.33;
        return pick('death', phase * (at.anims.death.frames[0].length - 1), 0);
      }
      case 'dead': {
        const anim = at.anims.death;
        this.flipX = this.deathFlip;
        return pick('death', this.deathT * anim.fps, 0);
      }
      case 'attack':
        return pick('attack', this.stateT < this.def.windup ? 0 : 1);
      case 'chase': {
        if (this.moveSpeed > 0.15) {
          // The source walk rows are half a cycle (the same leg leads in every frame).
          // Front/back views are near-symmetric, so mirroring the second half swaps legs -> full cycle.
          const n = at.anims.walk.frames[0].length;
          const dir = dirOf();
          const i = ((Math.floor(this.animPhase) % (2 * n)) + 2 * n) % (2 * n);
          if (dir === 0 || dir === 4) this.flipX = i >= n;
          return pick('walk', i % n, dir);
        }
        return pick('idle', 0);
      }
      default:
        return pick('idle', 0);
    }
  }

  /** Pushes this zombie's world sprite into `out`. */
  collectSprite(out: WorldSprite[], viewX: number, viewY: number) {
    const def = this.def;
    const base = def.tint;
    const b = this.brightness;
    let z = this.z;
    let fade = 1;
    if (this.state === 'spawning') {
      const t = clamp(this.stateT / SPAWN_TIME, 0, 1);
      const e = t * t * (3 - 2 * t);
      z = this.z - (1 - e) * this.height * 0.9; // rises out of the ground (clipped at the floor line)
      fade = 0.15 + 0.85 * e;
    }
    const tint: [number, number, number] = base
      ? [base[0] * b * fade, base[1] * b * fade, base[2] * b * fade]
      : [b * fade, b * fade, b * fade];
    out.push({
      x: this.x,
      y: this.y,
      z,
      height: this.height,
      atlas: this.atlas,
      frame: this.frameFor(viewX, viewY),
      flipX: this.flipX,
      flash: this.flash,
      tint,
    });
  }
}

function hitsGrid(x: number, y: number, r: number, map: GameMap, feetZ: number, height: number) {
  return map.collidesCircle(x, y, r, feetZ, height);
}
