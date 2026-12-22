import type { Input } from '../input/input';
import { macheteHit } from './macheteHit';
import type { GameContext } from './types';
import type { WeaponDef } from './weapons';

const CHAIN_WINDOW = 0.32;
const FRAME = 0.09;

// Measured in the reference GIF's 600 x 400 first-person panel. Angles are
// clockwise from upright. Subtract the sprite's own tilt after interpolation.
type Key = [x: number, y: number, angle: number, tilt: number, scale: number];
const rest: Key = [370, 346, 0.34, 0.20, 1.24];
const farLeft: Key = [5, 394, 0.18, -0.05, 1.32];
const farRight: Key = [696, 256, -0.88, -0.69, 0.68];
const low: Key = [389, 720, 0.02, 0.20, 1.30];
const swings: { anim: 'left' | 'right' | 'chop'; contact: number; pitch: number; keys: Key[] }[] = [
  {
    anim: 'left', contact: 2.6, pitch: 1.08,
    keys: [
      rest,
      [335, 310, 0.74, 0.20, 1.33],
      [234, 275, 1.14, 0.66, 1.44],
      [72, 293, 0.91, -0.05, 1.43],
      farLeft,
    ],
  },
  {
    anim: 'right', contact: 2.95, pitch: 0.98,
    keys: [
      farLeft,
      [5, 382, -2.07, -2.33, 1.18],
      [132, 250, -1.90, -2.33, 1.19],
      [345, 210, -1.42, -1.53, 1.74],
      [638, 310, -1.04, -0.69, 1.14],
      farRight,
    ],
  },
  {
    anim: 'chop', contact: 3.85, pitch: 0.88,
    keys: [
      farRight,
      [678, 220, -0.55, -0.69, 0.93],
      [561, 196, -0.35, 0.42, 1.38],
      [431, 129, -0.12, 0.42, 1.37],
      [378, 377, -0.18, -0.69, 1.53],
      low,
    ],
  },
];

// The point reappears first, then the grip settles over seven frames.
const recovery: Key[] = [
  low, [390, 702, 0.02, 0.20, 1.30], [391, 667, 0.04, 0.20, 1.30],
  [392, 586, 0.07, 0.20, 1.29], [393, 492, 0.11, 0.20, 1.28],
  [390, 415, 0.17, 0.20, 1.27], [380, 365, 0.27, 0.20, 1.25], rest,
];

function poseAt(anim: string, keys: Key[], t: number) {
  const i = Math.floor(t);
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const u = t - i;
  // At the left edge the blade turns away from the camera. Keep the
  // foreshortened pose until the wrist has turned over.
  const turning = anim === 'right' && i === 0;
  const frame = Math.round(t);
  const lerp = (n: number) => a[n] + u * (b[n] - a[n]);
  return {
    anim, progress: (frame + 0.5) / keys.length,
    x: lerp(0) / 600 - 0.5, y: lerp(1) / 400,
    roll: (turning ? keys[frame][2] : lerp(2)) - keys[frame][3], scale: lerp(4),
  };
}

export class Machete {
  blocking = false;
  private step = 0;
  private time = -1;
  private held = 0;
  private power = 0;
  private jumping = false;
  private running = false;
  private queued: number | undefined;
  private recoveryTime = Infinity;

  get charge() { return this.swinging ? 0 : Math.max(0, Math.min(1, (this.held - 0.15) / 0.85)); }
  get swinging() { return this.time >= 0; }

  reset() {
    this.blocking = false;
    this.queued = undefined;
    this.held = this.power = 0;
    this.time = -1;
    this.step = 0;
    this.recoveryTime = Infinity;
  }

  private start(ctx: GameContext, def: WeaponDef, power: number, elapsed = 0) {
    this.power = power;
    this.jumping = !ctx.player.grounded;
    this.running = ctx.player.sprinting;
    if (power > 0) {
      this.step = 2;
      // Release directly from the raised chop, past its usual swing sound.
      elapsed += 3 * FRAME;
      ctx.sfx.play(def.sfx.fire, { pitch: 0.88 - 0.18 * power });
      ctx.noise?.({ x: ctx.player.x, y: ctx.player.y, radius: def.noise, fromPlayer: true });
    }
    this.time = elapsed;
  }

  update(ctx: GameContext, def: WeaponDef, dt: number, input: Input, pitchScale = 1) {
    const guard = input.isDown('aim') && !ctx.player.sprinting;
    if (guard) this.queued = undefined;
    else if (input.released('fire') && (this.held > 0 || input.pressed('fire'))) this.queued = this.charge;
    if (guard || !input.isDown('fire')) this.held = 0;
    else if (input.pressed('fire') || this.held > 0) this.held += dt;

    if (!this.swinging) {
      this.recoveryTime += dt;
      this.blocking = guard;
      if (this.queued === undefined) return;
      if (this.recoveryTime >= CHAIN_WINDOW) this.step = 0;
      this.start(ctx, def, this.queued);
      this.queued = undefined;
    }

    const swing = swings[this.step];
    const before = this.time / FRAME;
    this.time += dt;
    const after = this.time / FRAME;
    if (before < swing.contact - 1.15 && after >= swing.contact - 1.15) {
      ctx.sfx.play(def.sfx.fire, { pitch: swing.pitch });
      ctx.noise?.({ x: ctx.player.x, y: ctx.player.y, radius: def.noise, fromPlayer: true });
    }
    if (before < swing.contact && after >= swing.contact) {
      // Keep a jump attack through landing and a running cut through a collision.
      const jump = this.jumping || !ctx.player.grounded;
      const run = this.running || ctx.player.sprinting;
      const bonus = Math.max(jump ? 8 : 0, Math.round(34 * this.power));
      const chance = Math.max(jump ? 0.95 : run ? 0.75 : 0.35, 0.35 + 0.65 * this.power);
      macheteHit(ctx, swing.anim, def.damage + bonus, def.range, def.force, pitchScale, chance);
    }
    if (after >= swing.keys.length - 1) {
      // Advance directly to the next wind-up without flashing the idle pose.
      this.recoveryTime = this.time - (swing.keys.length - 1) * FRAME;
      this.time = -1;
      this.step = (this.step + 1) % swings.length;
      if (this.queued !== undefined) {
        this.start(ctx, def, this.queued, this.recoveryTime);
        this.queued = undefined;
      }
      this.blocking = guard;
    }
  }

  pose() {
    if (this.blocking) return { anim: 'guard', scale: 1, progress: 0, roll: 0, x: 0.10, y: 0.61 };
    const swing = swings[this.step];
    if (this.swinging) return poseAt(swing.anim, swing.keys, this.time / FRAME);
    if (this.charge > 0) {
      const pose = poseAt('chop', swings[2].keys, 3);
      pose.y += 0.22 * Math.max(0, 1 - this.charge * 5);
      return pose;
    }
    if (this.step === 0) return poseAt('idle', recovery, Math.min(recovery.length - 1, this.recoveryTime / FRAME));

    // If the next click never comes, withdraw at the edge before lifting to idle.
    const u = Math.min(1, this.recoveryTime / CHAIN_WINDOW);
    if (u < 0.4) {
      const previous = swings[this.step - 1];
      const pose = poseAt(previous.anim, previous.keys, previous.keys.length - 1);
      pose.y += u * 1.7;
      return pose;
    }
    return poseAt('idle', recovery, (recovery.length - 1) * (u - 0.4) / 0.6);
  }
}
