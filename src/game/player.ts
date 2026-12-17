import { clamp, damp, wrapAngle } from '../core/math';
import type { Input } from '../input/input';
import type { GameMap } from '../world/map';

export const PLAYER_RADIUS = 0.22;
const WALK = 3.0;
const SPRINT = 4.8;
const CROUCH = 1.6;
const ACCEL = 14;
const AIR_ACCEL = 3;
const FRICTION = 10;
// Jump apex = JUMP_V^2 / (2*GRAVITY) ≈ 0.32 units (eye stays below the 1.0 ceiling).
const GRAVITY = 5.2;
const JUMP_V = 1.82;
const EYE_STAND = 0.6;
const EYE_CROUCH = 0.38;

export class Player {
  x = 2.5;
  y = 2.5;
  prevX = 2.5;
  prevY = 2.5;
  vx = 0;
  vy = 0;
  angle = 0;
  /** Fraction of screen height; + = look up. */
  pitch = 0;
  /** Jump height above the floor. */
  jumpZ = 0;
  jumpV = 0;
  eyeBase = EYE_STAND;
  bobPhase = 0;
  bobAmount = 0;
  /** Landing dip (spring), negative = camera squashed down. */
  land = 0;
  landV = 0;
  health = 100;
  armor = 0;
  sprinting = false;
  crouching = false;
  keys = new Set<string>();
  /** Solid round obstacles (props like barrels, crates). */
  obstacles: { x: number; y: number; r: number }[] = [];
  /** Speed 0..1 relative to sprint, for weapon sway. */
  speedFrac = 0;

  get grounded() {
    return this.jumpZ <= 0;
  }

  /** Eye height including crouch, jump and bob. */
  eyeZ() {
    return this.eyeBase + this.jumpZ + this.land + Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmount;
  }

  look(dx: number, dy: number, sens: number) {
    this.angle = wrapAngle(this.angle + dx * sens);
    this.pitch = clamp(this.pitch - dy * sens * 0.6, -0.45, 0.45);
  }

  update(dt: number, input: Input, map: GameMap, speedMul = 1) {
    this.prevX = this.x;
    this.prevY = this.y;

    this.crouching = input.isDown('crouch');
    this.eyeBase = damp(this.eyeBase, this.crouching ? EYE_CROUCH : EYE_STAND, 14, dt);

    let fw = 0;
    let st = 0;
    if (input.isDown('forward')) fw += 1;
    if (input.isDown('back')) fw -= 1;
    if (input.isDown('right')) st += 1;
    if (input.isDown('left')) st -= 1;
    const len = Math.hypot(fw, st);
    this.sprinting = input.isDown('sprint') && fw > 0 && !this.crouching;
    const maxSpeed = (this.crouching ? CROUCH : this.sprinting ? SPRINT : WALK) * speedMul;

    const ca = Math.cos(this.angle);
    const sa = Math.sin(this.angle);
    let wx = 0;
    let wy = 0;
    if (len > 0) {
      // forward = (ca, sa), right = (-sa, ca)
      wx = (ca * fw - sa * st) / len;
      wy = (sa * fw + ca * st) / len;
    }

    const accel = this.grounded ? ACCEL : AIR_ACCEL;
    const tvx = wx * maxSpeed;
    const tvy = wy * maxSpeed;
    if (len > 0) {
      this.vx = damp(this.vx, tvx, accel, dt);
      this.vy = damp(this.vy, tvy, accel, dt);
    } else if (this.grounded) {
      this.vx = damp(this.vx, 0, FRICTION, dt);
      this.vy = damp(this.vy, 0, FRICTION, dt);
    }

    this.moveAndSlide(this.vx * dt, this.vy * dt, map);

    // Jump (visual eye-height only: the raycaster renders it correctly via eye z).
    if (input.pressed('jump') && this.grounded && !this.crouching) this.jumpV = JUMP_V;
    if (!this.grounded || this.jumpV > 0) {
      this.jumpZ += this.jumpV * dt;
      this.jumpV -= GRAVITY * dt;
      if (this.jumpZ <= 0) {
        // Landing: kick the camera down proportional to fall speed.
        this.landV = Math.min(0, this.jumpV) * 0.55;
        this.jumpZ = 0;
        this.jumpV = 0;
      }
    }
    // Critically-damped-ish spring back to 0
    this.landV += (-this.land * 120 - this.landV * 16) * dt;
    this.land += this.landV * dt;

    const speed = Math.hypot(this.vx, this.vy);
    this.speedFrac = clamp(speed / SPRINT, 0, 1);
    if (this.grounded && speed > 0.2) this.bobPhase += dt * (5 + speed * 1.6);
    this.bobAmount = damp(this.bobAmount, this.grounded ? clamp(speed / WALK, 0, 1.4) : 0, 10, dt);
  }

  /** Axis-separated circle-vs-grid collision so you slide along walls. */
  moveAndSlide(dx: number, dy: number, map: GameMap) {
    const r = PLAYER_RADIUS;
    const nx = this.x + dx;
    if (!this.collides(nx, this.y, r, map)) this.x = nx;
    else this.vx = 0;
    const ny = this.y + dy;
    if (!this.collides(this.x, ny, r, map)) this.y = ny;
    else this.vy = 0;
  }

  private collides(x: number, y: number, r: number, map: GameMap) {
    for (const o of this.obstacles) {
      const rr = r + o.r;
      if ((x - o.x) ** 2 + (y - o.y) ** 2 < rr * rr) return true;
    }
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r);
    const y1 = Math.floor(y + r);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!map.isSolid(cx, cy)) continue;
        // closest point on cell to circle center
        const px = clamp(x, cx, cx + 1);
        const py = clamp(y, cy, cy + 1);
        if ((x - px) ** 2 + (y - py) ** 2 < r * r) return true;
      }
    return false;
  }
}
