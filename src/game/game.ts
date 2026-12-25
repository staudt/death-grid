import { clamp, damp, lerp } from '../core/math';
import { makeRng } from '../core/rng';
import type { Input } from '../input/input';
import { Presenter, type PostParams } from '../render/postfx';
import { type PropInfo, propLights, propSprite } from '../content/props';
import { renderWorld } from '../render/raycaster';
import { drawScreenFrame, renderSprites, type LoadedAtlas, type WorldSprite } from '../render/sprites';
import type { TextureBank } from '../render/texture';
import { View, type Camera } from '../render/view';
import { Rain } from '../render/weather';
import type { Hud, HudState } from '../ui/hud';
import { CROUCH_HEIGHT, STAND_HEIGHT, GameMap, type Door, type DynamicLight, type LevelData } from '../world/map';
import { Effects } from './effects';
import { NOISE } from './noise';
import { Pickups, type PickupKind } from './pickups';
import { Player, PLAYER_RADIUS } from './player';
import type { Settings } from './settings';
import type { Actor, GameContext, SfxApi, TransientLight } from './types';
import { Route } from './route';
import { Weapons } from './weapons';
import { ZombieManager } from './zombies';
import type { EnemyName } from './roster';
import type { Loadout } from './campaign';
import type { EnemyPreview } from './zombie';

export interface Assets {
  enemyPreview?: EnemyPreview;
  roster?: ReadonlyMap<EnemyName, EnemyPreview>;
  bank: TextureBank;
  props: Record<string, PropInfo>;
  atlases: Map<string, LoadedAtlas>;
}

export type GameState = 'title' | 'playing' | 'paused' | 'dead' | 'victory';

export interface RunStats {
  kills: number;
  score: number;
  time: number;
  /** Placed enemies in the level. */
  enemies: number;
  secrets: number;
  /** Secret areas in the level. */
  secretTotal: number;
}

interface Prop {
  name: string;
  x: number;
  y: number;
}

const tmpLight = new Float32Array(3);

/**
 * Chance that a kill drops a revolver: +6 .38 rounds when one is already owned. The revolver
 * has no other source besides placed pickups, so every enemy can carry one.
 */
export const REVOLVER_DROP: Record<string, number> = { possessed: 0.3, sprinter: 0.5, electrician: 0.5, bruiser: 1 };

/**
 * Integration hub: owns the level, the player and every gameplay system, and runs the
 * render pipeline (world → sprites → rain → viewmodel → post-FX).
 */
export class Game {
  readonly view: View;
  readonly presenter: Presenter;
  readonly cam: Camera = { x: 0, y: 0, angle: 0, pitch: 0, z: 0.6, fov: 1.5 };
  readonly post: PostParams = { damage: 0, heal: 0, flash: 0, aberration: 0, bloom: 0.6, scanlines: 0, time: 0 };
  state: GameState = 'title';

  // Per-run state (rebuilt by start())
  map!: GameMap;
  player!: Player;
  ctx!: GameContext;
  zombies!: ZombieManager;
  weapons!: Weapons;
  effects!: Effects;
  pickups!: Pickups;
  private route?: Route;
  rain: Rain | null = null;
  props: Prop[] = [];
  time = 0;
  stats: RunStats = { kills: 0, score: 0, time: 0, enemies: 0, secrets: 0, secretTotal: 0 };
  /** Kit for start() and restarts: carried from the previous level, else the level's own. */
  loadout?: Loadout;
  /** Secret area cells not yet found. */
  private secrets = new Set<number>();
  private lastCell = -1;

  private readonly sprites: WorldSprite[] = [];
  private readonly dynLights: DynamicLight[] = [];
  private transient: TransientLight[] = [];
  private staticLights: { x: number; y: number; radius: number; r: number; g: number; b: number; flicker: number; phase: number }[] = [];
  private recoilPitch = 0;
  private recoilYaw = 0;
  private kickHeld = 0;
  private trauma = 0;
  private lastStepPhase = 0;
  private wasGrounded = true;
  private streak = 0;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly input: Input,
    readonly assets: Assets,
    readonly level: LevelData,
    readonly settings: Settings,
    readonly sfx: SfxApi,
    readonly hud: Hud,
    private readonly cb: { onDeath(s: RunStats): void; onVictory(s: RunStats): void },
    loadout?: Loadout,
  ) {
    this.loadout = loadout ?? level.loadout;
    this.presenter = new Presenter(canvas);
    this.view = new View(640, 360);
    this.start();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.floor(window.innerWidth * dpr);
    const ch = Math.floor(window.innerHeight * dpr);
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    const H = this.settings.renderHeight;
    this.view.resize(Math.round((H * cw) / ch), H);
  }

  /** (Re)build a fresh run from the level data. */
  start() {
    const level = this.level;
    const propAtlas = this.assets.atlases.get('props');
    // Prop lights (fire barrels, street lamps) join the level's lights; fire flickers.
    const lights = [...level.lights, ...propLights(level.entities, this.assets.props)];
    this.map = new GameMap({ ...level, lights }, this.assets.bank);
    this.player = new Player();
    this.time = 0;
    this.kickHeld = 0;
    this.stats = { kills: 0, score: 0, time: 0, enemies: 0, secrets: 0, secretTotal: 0 };
    this.secrets.clear();
    this.lastCell = -1;
    this.transient = [];
    this.trauma = this.recoilPitch = this.recoilYaw = 0;
    this.streak = 0;
    Object.assign(this.post, { damage: 0, heal: 0, flash: 0, aberration: 0 });

    this.staticLights = this.map.flickerLights.map((l) => ({
      x: l.x,
      y: l.y,
      radius: l.radius,
      r: l.color[0] * l.intensity,
      g: l.color[1] * l.intensity,
      b: l.color[2] * l.intensity,
      flicker: l.flicker ?? 0,
      phase: l.phase,
    }));

    const rng = makeRng((Math.random() * 1e9) | 0);
    this.effects = new Effects(this.map, rng);
    this.pickups = new Pickups();
    this.props = [];
    for (const e of this.map.entities) {
      if (e.type === 'player_start') {
        this.player.x = this.player.prevX = e.x;
        this.player.z = this.player.groundZ = this.map.floorAt(e.x, e.y);
        this.player.y = this.player.prevY = e.y;
        this.player.angle = e.angle ?? 0;
      } else if (e.type === 'prop' && propAtlas && this.assets.props[e.name as string]) {
        this.props.push({ name: e.name as string, x: e.x, y: e.y });
        const info = this.assets.props[e.name as string];
        if (info.solid) this.player.obstacles.push({ x: e.x, y: e.y, r: info.radius });
      } else if (e.type === 'pickup') this.pickups.spawn(e.x, e.y, e.name as PickupKind);
      else if (e.type === 'secret') this.secrets.add(this.map.idx(Math.floor(e.x), Math.floor(e.y)));
      else if (e.type === 'zombie_spawn') this.stats.enemies++;
    }
    this.stats.secretTotal = this.secrets.size;
    if (this.loadout) {
      this.player.health = Math.max(1, Math.min(100, this.loadout.health ?? 100));
      this.player.armor = Math.max(0, Math.min(100, this.loadout.armor ?? 0));
    }

    const actors: Actor[] = [];
    this.ctx = {
      map: this.map,
      player: this.player,
      time: 0,
      rng,
      atlases: this.assets.atlases,
      actors,
      effects: this.effects,
      sfx: this.sfx,
      hud: this.hud,
      post: this.post,
      addLight: (l) => this.transient.push(l),
      shake: (a) => (this.trauma = Math.min(1, this.trauma + a)),
      kick: (pitch, yaw) => {
        this.recoilPitch += pitch;
        this.recoilYaw += yaw;
        // A little of the kick stays (muzzle climb), the rest recovers.
        this.player.pitch = clamp(this.player.pitch + pitch * 0.15, -0.45, 0.45);
      },
      damagePlayer: (dmg, fx, fy, source) => this.damagePlayer(dmg, fx, fy, source),
      onKill: (a, headshot) => this.onKill(a, headshot),
      noise: (n) => this.zombies.hear(n),
    };
    this.zombies = new ZombieManager(this.ctx, this.assets.enemyPreview, this.assets.roster);
    this.route = this.map.entities.some(e => e.type === 'encounter' || e.type === 'exit' || e.type === 'zombie_spawn')
      ? new Route(this.map, this.zombies) : undefined;
    this.weapons = new Weapons(this.ctx);
    if (this.loadout) this.weapons.restore(this.loadout);
    this.rain = level.weather === 'rain' ? new Rain() : null;
    this.hud.setMap(this.map);
  }

  // Leave taps unchanged and reach full power after a one-second hold.
  private get kickCharge() {
    return clamp((this.kickHeld - 0.15) / 0.85, 0, 1);
  }

  private updateKick(dt: number) {
    const input = this.input;
    if (this.player.recovering || this.weapons.blocking || this.weapons.swinging || this.weapons.bladeCharge > 0) {
      this.kickHeld = 0;
      return;
    }
    let released: number | undefined;
    if (input.released('kick') && (this.kickHeld > 0 || input.pressed('kick'))) {
      released = this.kickCharge;
      this.kickHeld = 0;
    }
    if (!input.isDown('kick')) this.kickHeld = 0;
    else if (this.kickHeld > 0 || input.pressed('kick')) this.kickHeld += dt;
    return released;
  }

  /* ------------------------------------------------------------------ simulation */

  update(dt: number) {
    if (this.state !== 'playing') {
      this.kickHeld = 0;
      this.input.endTick();
      return;
    }
    this.time += dt;
    this.stats.time += dt;
    const ctx = this.ctx;
    ctx.time = this.time;
    const p = this.player;

    const kick = this.updateKick(dt);
    p.kneeUp = this.kickCharge > 0;
    p.update(dt, this.input, this.map, this.weapons.aim > 0.5 ? 0.7 : 1, this.weapons.bladeCharge > 0);
    if (this.input.pressed('use')) this.tryUse();
    if (kick !== undefined) this.zombies.kick(kick);
    this.map.updateDoors(dt, (door) => {
      if (this.map.occupiesDoor(door, p.x, p.y, PLAYER_RADIUS, p.z, p.crouching ? CROUCH_HEIGHT : STAND_HEIGHT)) return true;
      return this.zombies.zombies.some((z) => z.alive && this.map.occupiesDoor(door, z.x, z.y, z.radius, z.z, z.height));
    });
    this.weapons.update(dt, this.input, this.zombies.kickTime);
    this.zombies.update(dt);
    this.effects.update(dt);
    if (this.route && this.state === 'playing') {
      const event = this.route.update(p.x, p.y);
      if (event === 'blocked') this.hud.feed('EXIT LOCKED - CLEAR THE AREA');
      if (event === 'victory') {
        this.state = 'victory';
        this.cb.onVictory(this.stats);
      }
    }
    this.pickups.update(dt, p, { apply: (k) => this.applyPickup(k) });
    const cell = this.map.idx(Math.floor(p.x), Math.floor(p.y));
    if (cell !== this.lastCell && this.secrets.delete(cell)) {
      this.stats.secrets++;
      this.hud.announce('SECRET FOUND', `${this.stats.secrets} of ${this.stats.secretTotal}`, 2);
      this.sfx.play('pickup_armor', { pitch: 0.75 });
    }
    this.lastCell = cell;
    if (this.rain) this.rain.update(dt, p.x, p.y);

    // Footsteps synced to the head bob
    if (p.grounded && p.bobAmount > 0.3) {
      const step = Math.floor(p.bobPhase / Math.PI);
      if (step !== this.lastStepPhase) {
        this.sfx.play('footstep', { volume: p.sprinting ? 0.45 : 0.3 });
        const radius = p.crouching ? NOISE.stepCrouch : p.sprinting ? NOISE.stepSprint : NOISE.stepWalk;
        ctx.noise?.({ x: p.x, y: p.y, radius, fromPlayer: true });
      }
      this.lastStepPhase = step;
    }
    if (p.grounded && !this.wasGrounded) ctx.noise?.({ x: p.x, y: p.y, radius: NOISE.land, fromPlayer: true });
    this.wasGrounded = p.grounded;

    for (const l of this.transient) l.ttl -= dt;
    this.transient = this.transient.filter((l) => l.ttl > 0);
    this.input.endTick();
  }

  private tryUse() {
    const target = this.useTarget();
    if (!target) return;
    const d = target.door;
    if (d.switched) {
      if (!target.isSwitch || !d.locked) return;
      d.locked = false;
      this.hud.feed('DOOR OPENED');
    }
    if (d.locked && !(d.key && this.player.keys.has(d.key))) {
      this.hud.feed(`NEED ${d.key?.toUpperCase() ?? ''} KEY`);
      this.sfx.play('dry_fire');
      return;
    }
    d.dir = d.open >= 1 || d.dir > 0 ? -1 : 1;
    const x = d.cx + (d.edgeSlot === undefined || d.planeY ? 0.5 : 0);
    const y = d.cy + (d.edgeSlot === undefined || !d.planeY ? 0.5 : 0);
    this.sfx.play('door_open', { x, y });
    this.ctx.noise?.({ x: this.player.x, y: this.player.y, radius: NOISE.door, fromPlayer: true });
  }

  private doorHint({ door: d, isSwitch }: { door: Door; isSwitch: boolean }) {
    if (isSwitch) return d.locked ? '[F] Activate switch' : 'Switch activated';
    if (d.switched) return d.locked ? 'Find the switch' : undefined;
    if (d.locked && !(d.key && this.player.keys.has(d.key))) return `[F] Locked (${d.key ?? '?'} key)`;
    return d.open >= 1 || d.dir > 0 ? '[F] Close door' : '[F] Open door';
  }

  private useTarget() {
    const p = this.player;
    const door = this.map.doorInRay(p.x, p.y, p.eyeZ(), Math.cos(p.angle), Math.sin(p.angle), 1.1);
    if (door) return { door, isSwitch: false };
    const linked = this.map.switches.get(this.map.hit.edge);
    if (linked) return { door: linked, isSwitch: true };
  }

  private damagePlayer(dmg: number, fx: number, fy: number, source?: 'melee' | 'shock') {
    const p = this.player;
    if (this.state !== 'playing' || p.health <= 0) return;
    const bearing = Math.atan2(fy - p.y, fx - p.x);
    if (source === 'melee' && this.weapons.blocking && Math.cos(bearing - p.angle) >= Math.SQRT1_2) {
      this.sfx.play('impact_wall', { pitch: 1.25 });
      this.recoilPitch = clamp(this.recoilPitch - 0.025, -0.1, 0.1);
      return true;
    }
    const absorbed = Math.min(p.armor, dmg * 0.6);
    p.armor -= absorbed;
    p.health = Math.max(0, p.health - (dmg - absorbed));
    if (source !== 'shock') p.pushFrom(fx, fy, dmg);
    const strength = clamp(dmg / 25, 0, 1);
    const impact = Math.min(1, dmg / 8);
    // Temporary view kick away from the blow. Leave the player's aim unchanged.
    this.recoilPitch = clamp(this.recoilPitch - 0.035 * impact - 0.035 * strength, -0.1, 0.1);
    this.recoilYaw = clamp(this.recoilYaw - Math.sin(bearing - p.angle) * 0.045 * impact, -0.08, 0.08);
    this.post.damage = Math.min(1, this.post.damage + 0.18 * impact + strength);
    this.post.aberration = Math.min(1, this.post.aberration + 0.6 * impact);
    this.hud.damageFrom(bearing);
    this.sfx.play('player_hurt');
    this.trauma = Math.min(1, this.trauma + 0.36 * impact + 0.25 * strength);
    this.streak = 0;
    if (p.health <= 0) {
      this.sfx.play('player_death');
      this.hud.announce('YOU DIED', this.level.name, 3);
      this.state = 'dead';
      setTimeout(() => this.cb.onDeath(this.stats), 1800);
    }
  }

  /** What the player carries out of the level. */
  carry(): Loadout {
    return { ...this.weapons.snapshot(), health: Math.ceil(this.player.health), armor: Math.ceil(this.player.armor) };
  }

  private onKill(a: Actor, headshot: boolean) {
    this.stats.kills++;
    this.streak++;
    this.stats.score += 100 + (headshot ? 50 : 0) + Math.min(this.streak, 10) * 10;
    // Occasional drops keep the fight going between resupplies.
    if (this.ctx.rng.next() < (REVOLVER_DROP[a.enemy ?? 'possessed'] ?? 0)) {
      this.pickups.spawn(a.x + this.ctx.rng.range(-0.15, 0.15), a.y + this.ctx.rng.range(-0.15, 0.15), 'weapon_revolver', 0.4);
    }
    const r = this.ctx.rng.next();
    if (r < 0.1) this.pickups.spawn(a.x, a.y, 'ammo_shells', 0.4);
    else if (r < 0.14) this.pickups.spawn(a.x, a.y, 'medkit', 0.4);
    else if (r < 0.18 && this.weapons.has('smg'))
      this.pickups.spawn(a.x, a.y, 'ammo_9mm', 0.4);
  }

  private applyPickup(kind: PickupKind): boolean {
    const p = this.player;
    switch (kind) {
      case 'weapon_revolver':
      case 'weapon_shotgun':
      case 'weapon_smg': {
        const id = { weapon_revolver: 'pistol', weapon_shotgun: 'shotgun', weapon_smg: 'smg' }[kind];
        const duplicate = this.weapons.has(id);
        const before = this.weapons.snapshot().ammo;
        if (!this.weapons.give(id)) return false;
        this.sfx.play('pickup_ammo');
        if (duplicate) {
          const [type, n] = Object.entries(this.weapons.snapshot().ammo).find(([t, n]) => n > (before[t] ?? 0)) ?? ['', 0];
          this.hud.feed(`+${n - (before[type] ?? 0)} ${type}`);
        } else this.hud.feed(id === 'pistol' ? '.38 REVOLVER' : id.toUpperCase());
        return true;
      }
      case 'medkit':
        if (p.health >= 100) return false;
        p.health = Math.min(100, p.health + 30);
        this.post.heal = 1;
        this.sfx.play('pickup_health');
        this.hud.feed('+30 HEALTH');
        return true;
      case 'armor_vest':
        if (p.armor >= 100) return false;
        p.armor = Math.min(100, p.armor + 50);
        this.sfx.play('pickup_armor');
        this.hud.feed('+50 ARMOR');
        return true;
      case 'ammo_shells':
        if (!this.weapons.addAmmo('SHELLS', 8)) return false;
        this.sfx.play('pickup_ammo');
        this.hud.feed('+8 SHELLS');
        return true;
      case 'ammo_9mm':
        if (!this.weapons.addAmmo('9MM', 30)) return false;
        this.hud.feed('+30 9MM');
        this.sfx.play('pickup_ammo');
        return true;
      default: {
        const color = kind.replace('keycard_', '');
        p.keys.add(color);
        this.sfx.play('pickup_armor');
        this.hud.feed(`${color.toUpperCase()} KEY`);
        return true;
      }
    }
  }


  /* ------------------------------------------------------------------ rendering */

  render(alpha: number, frameDt: number) {
    const p = this.player;
    const playing = this.state === 'playing';
    if (playing) {
      const [mdx, mdy] = this.input.consumeMouse();
      const sens = this.settings.sensitivity * 0.0022 * (1 - this.weapons.aim * 0.35);
      p.look(mdx, mdy, sens);
      this.weapons.addSway(mdx, mdy);
    } else this.input.consumeMouse();

    // Recoil recovery + trauma shake
    this.recoilPitch = damp(this.recoilPitch, 0, 9, frameDt);
    this.recoilYaw = damp(this.recoilYaw, 0, 9, frameDt);
    this.trauma = Math.max(0, this.trauma - frameDt * 1.6);
    const sh = this.trauma * this.trauma;
    const t = this.time * 40;
    const shakeYaw = sh * 0.025 * (Math.sin(t * 1.1) + Math.sin(t * 2.3) * 0.5);
    const shakePitch = sh * 0.03 * (Math.sin(t * 1.7 + 1) + Math.sin(t * 2.9) * 0.5);

    const cam = this.cam;
    cam.x = lerp(p.prevX, p.x, alpha);
    cam.y = lerp(p.prevY, p.y, alpha);
    cam.angle = this.weapons.aimYaw + this.recoilYaw + shakeYaw;
    cam.pitch = clamp(this.weapons.aimPitch + this.recoilPitch + shakePitch, -0.6, 0.6);
    cam.z = p.health > 0 ? p.eyeZ() : Math.max(0.12, p.eyeZ() - 0.3);
    const fov = (this.settings.fov * Math.PI) / 180;
    cam.fov = fov * (1 - this.weapons.aim * 0.25) * (p.sprinting ? 1.05 : 1);

    // Dynamic lights: flickering level lights + transient (muzzle flashes)
    this.dynLights.length = 0;
    for (const l of this.staticLights) {
      const f = 0.8 + Math.sin(this.time * 11 + l.phase) * 0.1 * l.flicker + Math.sin(this.time * 27 + l.phase * 3) * 0.08 * l.flicker;
      this.dynLights.push({ x: l.x, y: l.y, radius: l.radius, r: l.r * f, g: l.g * f, b: l.b * f });
    }
    this.zombies.orbs.collectLights(this.dynLights);
    for (const l of this.transient) {
      const k = clamp(l.ttl / l.maxTtl, 0, 1);
      this.dynLights.push({ x: l.x, y: l.y, radius: l.radius, r: l.r * k, g: l.g * k, b: l.b * k });
    }

    const v = this.view;
    v.begin(cam, this.map, this.dynLights);
    renderWorld(v, this.assets.bank);

    const sprites = this.sprites;
    sprites.length = 0;
    const propAtlas = this.assets.atlases.get('props');
    if (propAtlas) {
      for (const pr of this.props) {
        const s = propSprite(propAtlas, this.assets.props[pr.name], pr.name, pr.x, pr.y, this.time, this.map.floorAt(pr.x, pr.y));
        sprites.push(s);
      }
      this.pickups.collectSprites(sprites, propAtlas, this.assets.props, (x, y) => this.map.floorAt(x, y));
    }
    this.zombies.collectSprites(sprites, cam.x, cam.y);
    this.effects.collectSprites(sprites);
    renderSprites(v, sprites);
    this.effects.tracers.render(v);
    if (this.rain) this.rain.render(v);

    // Viewmodel lit by the world at the player's position
    v.lightAt(cam.x, cam.y, tmpLight);
    this.weapons.setLight([Math.min(1.6, tmpLight[0] + 0.15), Math.min(1.6, tmpLight[1] + 0.15), Math.min(1.6, tmpLight[2] + 0.15)]);
    if (p.health > 0) this.weapons.render(v, p, frameDt);
    const boot = this.assets.atlases.get('kick');
    if (boot && p.health > 0) {
      const clip = boot.anims.kick;
      const phase = p.kneeUp ? 0 : this.zombies.kickTime * clip.fps;
      if (phase < clip.frames[0].length) {
        const frame = clip.frames[0][Math.floor(phase)];
        const rise = p.kneeUp || this.zombies.chargedKick ? 0 : 1 - phase;
        const drop = Math.max(0, rise, phase - 4);
        drawScreenFrame(v, boot, frame, v.W * 0.48, v.H * (1 + drop * 0.24), v.H / 325);
      }
    }

    // Audio listener + ambience (rain louder outdoors)
    this.sfx.setListener(cam.x, cam.y, p.angle);
    const ci = Math.floor(cam.y) * this.map.w + Math.floor(cam.x);
    this.sfx.setAmbience(this.rain ? (this.map.ceil[ci] === 0 ? 1 : 0.45) : 0);

    // Post FX
    this.post.time += frameDt;
    this.post.damage = damp(this.post.damage, p.health > 0 && p.health < 25 ? 0.25 : 0, 3, frameDt);
    this.post.heal = damp(this.post.heal, 0, 3, frameDt);
    this.post.flash = damp(this.post.flash, 0, 12, frameDt);
    this.post.aberration = damp(this.post.aberration, 0, 4, frameDt);
    this.post.bloom = this.settings.bloom ? 0.6 : 0;
    this.post.scanlines = this.settings.scanlines ? 1 : 0;
    this.presenter.present(v.buf, v.W, v.H, this.post);

    this.updateHud(frameDt);
  }

  private updateHud(dt: number) {
    const p = this.player;
    const w = this.weapons.hud();
    const door = this.useTarget();
    const state: HudState = {
      health: Math.ceil(p.health),
      armor: Math.ceil(p.armor),
      ammoMag: w.ammoMag,
      ammoReserve: w.ammoReserve,
      ammoType: w.ammoType,
      weapons: w.weapons,
      objective: {
        title: this.level.name,
        detail: this.route?.objective() ?? this.level.objective ?? 'Explore',
      },
      keys: [...p.keys],
      score: this.stats.score,
      kills: this.stats.kills,
      reloading: w.reloading,
      lowAmmo: w.lowAmmo,
      meleeCharge: Math.max(this.kickCharge, this.weapons.bladeCharge),
      player: { x: p.x, y: p.y, angle: p.angle },
      enemies: this.zombies.zombies.filter((z) => z.alive).map((z) => ({ x: z.x, y: z.y })),
      interactHint: door ? this.doorHint(door) : undefined,
    };
    this.hud.setSpread(4 + this.weapons.spread * 260);
    this.hud.setCrosshairOpacity(1 - Math.min(1, this.weapons.aim * 2));
    this.hud.update(state, dt);
  }
}
