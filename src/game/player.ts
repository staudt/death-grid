import { clamp, damp, wrapAngle } from '../core/math';
import type { Input } from '../input/input';
import { CROUCH_HEIGHT, STAND_HEIGHT, STEP_UP, type GameMap } from '../world/map';

export const PLAYER_RADIUS = 0.22;
const GET_UP = 0.8;
const WALK = 3.0;
const SPRINT = 4.8;
const CROUCH = 1.6;
const ACCEL = 14;
const AIR_ACCEL = 3;
const FRICTION = 10;
// Jump apex = JUMP_V^2 / (2*GRAVITY) ≈ 0.32 units.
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
  private recovery = 0;
  private pushX = 0;
  private pushY = 0;
  angle = 0;
  /** Fraction of screen height; + = look up. */
  pitch = 0;
  /** Feet height (world z) and vertical speed. */
  z = 0;
  vz = 0;
  private readonly space = { floor: 0, ceiling: Infinity };
  /** Highest support under the player's footprint. */
  groundZ = 0;
  eyeBase = EYE_STAND;
  bobPhase = 0;
  bobAmount = 0;
  /** Landing dip (spring), negative = camera squashed down. */
  land = 0;
  landV = 0;
  health = 100;
  armor = 0;
  sprinting = false;
  kneeUp = false;
  crouching = false;
  keys = new Set<string>();
  /** Solid round obstacles (props like barrels, crates). */
  obstacles: { x: number; y: number; r: number }[] = [];
  /** Speed 0..1 relative to sprint, for weapon sway. */
  speedFrac = 0;

  get recovering() {
    return this.recovery > 0;
  }

  get fallingBack() {
    return this.recovery > GET_UP - 0.38;
  }

  get fallPose() {
    const t = clamp(Math.min((GET_UP - this.recovery) / 0.18, this.recovery / 0.34), 0, 1);
    return t * t * (3 - 2 * t);
  }

  knockBackFrom(x: number, y: number) {
    const angle = Math.atan2(this.y - y, this.x - x);
    this.vx = this.vy = 0;
    this.pushX = 12 * Math.cos(angle);
    this.pushY = 12 * Math.sin(angle);
    this.recovery = GET_UP;
  }

  get grounded() {
    return this.z <= this.groundZ + 1e-4 && this.vz <= 0;
  }

  /** Eye height (world z) including crouch, jump, step easing and bob. */
  eyeZ() {
    return this.z + this.eyeBase * (1 - 0.65 * this.fallPose) + this.land + Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmount;
  }

  look(dx: number, dy: number, sens: number) {
    this.angle = wrapAngle(this.angle + dx * sens);
    this.pitch = clamp(this.pitch - dy * sens * 0.6, -0.45, 0.45);
  }

  /** Separate from voluntary movement so a hit doesn't trigger footsteps or sprint bob. */
  pushFrom(x: number, y: number, damage: number) {
    const dx = this.x - x;
    const dy = this.y - y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1e-5 || damage <= 0) return;
    const impulse = Math.min(5, damage * 0.32, 1.6 + damage * 0.15);
    this.pushX += dx / distance * impulse;
    this.pushY += dy / distance * impulse;
    const scale = Math.min(1, 5 / Math.hypot(this.pushX, this.pushY));
    this.pushX *= scale;
    this.pushY *= scale;
  }

  update(dt: number, input: Input, map: GameMap, speedMul = 1, chargingBlade = false) {
    this.recovery = Math.max(0, this.recovery - dt);
    this.prevX = this.x;
    this.prevY = this.y;

    // Check headroom over the whole body before standing. Keep these bounds if both
    // axes are blocked. Each successful slide replaces them at the accepted position.
    this.crouching = input.isDown('crouch') ||
      map.collidesCircle(this.x, this.y, PLAYER_RADIUS, this.z, STAND_HEIGHT, this.space);
    if (this.crouching) map.collidesCircle(this.x, this.y, PLAYER_RADIUS, this.z, CROUCH_HEIGHT, this.space);
    this.eyeBase = damp(this.eyeBase, this.crouching ? EYE_CROUCH : EYE_STAND, 14, dt);

    let fw = 0;
    let st = 0;
    if (input.isDown('forward')) fw += 1;
    if (input.isDown('back')) fw -= 1;
    if (input.isDown('right')) st += 1;
    if (input.isDown('left')) st -= 1;
    if (this.recovering) fw = st = 0;
    const len = Math.hypot(fw, st);
    const charging = this.kneeUp || chargingBlade;
    this.sprinting = input.isDown('sprint') && fw > 0 && !this.crouching && !charging;
    const maxSpeed = charging ? WALK * 0.3 : (this.crouching ? CROUCH : this.sprinting ? SPRINT : WALK) * speedMul;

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

    // Cut sprint momentum immediately, without weakening external knockback.
    if (charging) {
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > maxSpeed) {
        this.vx *= maxSpeed / speed;
        this.vy *= maxSpeed / speed;
      }
    }

    const wasGrounded = this.grounded;
    this.moveAndSlide((this.vx + this.pushX) * dt, (this.vy + this.pushY) * dt, map);
    const drag = this.fallingBack ? 5 : 10;
    this.pushX = damp(this.pushX, 0, drag, dt);
    this.pushY = damp(this.pushY, 0, drag, dt);

    // Steps: snap the feet to small rises and drops, and let the camera ease after them.
    this.groundZ = this.space.floor;
    const rise = this.groundZ - this.z;
    if (rise > 0 || (wasGrounded && rise >= -STEP_UP)) {
      this.land -= rise;
      this.z = this.groundZ;
      this.vz = Math.max(0, this.vz);
    }

    if (!this.recovering && input.pressed('jump') && this.grounded && !this.crouching) this.vz = JUMP_V;
    if (!this.grounded || this.vz > 0) {
      this.z += this.vz * dt;
      this.vz -= GRAVITY * dt;
      const head = this.space.ceiling - (this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT);
      if (this.z > head) {
        this.z = head;
        this.vz = Math.min(0, this.vz);
      }
      if (this.z <= this.groundZ) {
        // Landing: kick the camera down proportional to fall speed.
        this.landV = Math.min(0, this.vz) * 0.55;
        this.z = this.groundZ;
        this.vz = 0;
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
    else this.vx = this.pushX = 0;
    const ny = this.y + dy;
    if (!this.collides(this.x, ny, r, map)) this.y = ny;
    else this.vy = this.pushY = 0;
  }

  private collides(x: number, y: number, r: number, map: GameMap) {
    for (const o of this.obstacles) {
      const rr = r + o.r;
      if ((x - o.x) ** 2 + (y - o.y) ** 2 < rr * rr) return true;
    }
    return map.collidesCircle(x, y, r, this.z, this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT, this.space);
  }
}
