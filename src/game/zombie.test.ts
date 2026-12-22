import { describe, expect, it, vi } from 'vitest';
import { makeRng } from '../core/rng';
import type { LoadedAtlas } from '../render/sprites';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import { FlowField } from './pathing';
import type { GameContext } from './types';
import { NOISE, type Noise } from './noise';
import { Zombie, type EnemyPreview } from './zombie';
import { ZombieManager } from './zombies';
import type { Input } from '../input/input';
import type { EnemyName } from './roster';
import sprinterCombat from '../../public/sprites/sprinter-combat.json';
import sprinterMotion from '../../public/sprites/sprinter-motion.json';
import sprinterLeap from '../../public/sprites/sprinter-leap.json';
import { tracePellet, Weapons } from './weapons';
import possessed from '../../public/sprites/possessed-motion.json';
import combatSheet from '../../public/sprites/possessed-combat.json';
import { Player } from './player';
import { Game } from './game';
import heavySheet from '../../public/sprites/bruiser-heavy.json';
import bootSheet from '../../public/sprites/bruiser-kick.json';
import carrySheet from '../../public/sprites/bruiser-carry.json';
import rotarySheet from '../../public/sprites/bruiser-rotary.json';

/** Minimal GameMap stand-in built from ASCII rows: '#' wall, 'D' closed door, 'L' locked door. */
function makeMap(rows: string[]) {
  const h = rows.length;
  const w = rows[0].length;
  const doors: { cx: number; cy: number; locked: boolean; open: number; dir: number; hold: number }[] = [];
  const doorAt = new Int16Array(w * h).fill(-1);
  const wall = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      if (c === '#') wall[y * w + x] = 1;
      if (c === 'D' || c === 'L') {
        doorAt[y * w + x] = doors.length;
        doors.push({ cx: x, cy: y, locked: c === 'L', open: 0, dir: 0, hold: 0 });
      }
    }
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const map = {
    w,
    h,
    wall,
    doorInRay: () => undefined,
    doorAt,
    doors,
    fogFar: 30,
    inBounds,
    isWall: (x: number, y: number) => !inBounds(x, y) || wall[y * w + x] !== 0,
    isSolid(x: number, y: number) {
      if (!inBounds(x, y)) return true;
      if (wall[y * w + x]) return true;
      const d = doorAt[y * w + x];
      return d >= 0 && doors[d].open < 0.85;
    },
    floorAt: () => 0,
    collidesCircle(x: number, y: number, r: number) {
      for (let cy = Math.floor(y - r); cy <= Math.floor(y + r); cy++)
        for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++) {
          if (!map.isSolid(cx, cy)) continue;
          const px = Math.min(Math.max(x, cx), cx + 1);
          const py = Math.min(Math.max(y, cy), cy + 1);
          if ((x - px) ** 2 + (y - py) ** 2 < r * r) return true;
        }
      return false;
    },
    reachBlocked() {
      return false;
    },
    lineOfSight(x0: number, y0: number, x1: number, y1: number) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.05);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const cx = Math.floor(x0 + (x1 - x0) * t);
        const cy = Math.floor(y0 + (y1 - y0) * t);
        if (map.isWall(cx, cy)) return false;
        const d = doorAt[cy * w + cx];
        if (d >= 0 && doors[d].open < 0.5) return false;
      }
      return true;
    },
  };
  return map;
}

describe('FlowField', () => {
  const rows = [
    '#########',
    '#.......#',
    '#.#####.#',
    '#.#...#.#',
    '#.#.#.#.#',
    '#.....#.#',
    '#########',
  ];
  const map = makeMap(rows);

  it('computes path distances with diagonals and walls', () => {
    const f = new FlowField();
    f.update(map, 1.5, 1.5);
    expect(f.distAt(1.5, 1.5)).toBe(0);
    expect(f.distAt(2.5, 1.5)).toBeCloseTo(1);
    expect(f.distAt(2.5, 2.5)).toBe(Infinity); // wall cell
    expect(f.distAt(3.5, 1.5)).toBeCloseTo(2);
    // The room at the bottom is reachable only via the left corridor.
    expect(f.distAt(1.5, 5.5)).toBeCloseTo(4);
    expect(f.distAt(5.5, 5.5)).toBeCloseTo(8);
    expect(f.distAt(7.5, 5.5)).toBeCloseTo(6 + 4 /* around the top: 6 right,4 down */, 0);
    // diagonal costs sqrt(2), no corner cutting past wall corners
    const open = makeMap(['#####', '#...#', '#...#', '#...#', '#####']);
    const g = new FlowField();
    g.update(open, 1.5, 1.5);
    expect(g.distAt(3.5, 3.5)).toBeCloseTo(2 * Math.SQRT2);
    const f2 = new FlowField();
    f2.update(makeMap(['#####', '#.#.#', '#..##', '#####']), 1.5, 1.5);
    // (3,1) is only reachable... it is isolated by walls -> unreachable
    expect(f2.distAt(3.5, 1.5)).toBe(Infinity);
  });

  it('does not cut corners diagonally between two walls', () => {
    const m = makeMap(['#####', '#.#.#', '##.##', '#####']);
    const f = new FlowField();
    f.update(m, 1.5, 1.5);
    // (2,2) touches (1,1) only diagonally with walls on both orthogonals -> unreachable
    expect(f.distAt(2.5, 2.5)).toBe(Infinity);
  });

  it('treats unlocked doors as passable and locked doors as blocked', () => {
    const m = makeMap(['#######', '#..D..#', '#######']);
    const f = new FlowField();
    f.update(m, 1.5, 1.5);
    expect(f.distAt(5.5, 1.5)).toBeCloseTo(4);
    const l = makeMap(['#######', '#..L..#', '#######']);
    const g = new FlowField();
    g.update(l, 1.5, 1.5);
    expect(g.distAt(5.5, 1.5)).toBe(Infinity);
  });

  it('recomputes only on target cell change or after the interval', () => {
    const f = new FlowField();
    expect(f.update(map, 1.5, 1.5, 0.016)).toBe(true);
    expect(f.update(map, 1.9, 1.2, 0.016)).toBe(false);
    expect(f.update(map, 2.5, 1.5, 0.016)).toBe(true);
    expect(f.update(map, 2.5, 1.5, 0.1)).toBe(false);
    expect(f.update(map, 2.5, 1.5, 0.25)).toBe(true);
  });

  it('steers around a wall corner and can be followed to the target', () => {
    const f = new FlowField();
    // Target at the bottom-left room; start in the top-right corridor, wall between by the row.
    f.update(map, 1.5, 5.5);
    // From the right of the wall block going left along the top, direction should not point into the wall.
    const d = f.dirAt(4.5, 1.5);
    expect(d[0]).toBeLessThan(-0.5);
    // Follow the field with a sliding point agent: must arrive.
    let x = 7.5;
    let y = 4.5;
    let steps = 0;
    while (f.distAt(x, y) > 0.9 && steps < 2000) {
      const v = f.dirAt(x, y);
      expect(Math.hypot(v[0], v[1])).toBeGreaterThan(0.5);
      // point agent with axis-separated wall sliding (like the zombies' collision)
      if (!map.isWall(Math.floor(x + v[0] * 0.05), Math.floor(y))) x += v[0] * 0.05;
      if (!map.isWall(Math.floor(x), Math.floor(y + v[1] * 0.05))) y += v[1] * 0.05;
      steps++;
    }
    expect(steps).toBeLessThan(2000);
    // smoothness: direction varies continuously (no jump > ~50deg between 0.05 steps) along open ground
    const a = f.dirAt(4.5, 1.5);
    const b = f.dirAt(4.55, 1.5);
    expect(a[0] * b[0] + a[1] * b[1]).toBeGreaterThan(0.9);
  });

  it('is fast on a 128x128 map', () => {
    const big: string[] = [];
    for (let y = 0; y < 128; y++) {
      let r = '';
      for (let x = 0; x < 128; x++) r += x === 0 || y === 0 || x === 127 || y === 127 || (x % 8 === 4 && y % 16 !== 2) ? '#' : '.';
      big.push(r);
    }
    const m = makeMap(big);
    const f = new FlowField();
    f.update(m, 1.5, 1.5);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      f.invalidate();
      f.update(m, 1.5 + (i % 5), 1.5, 0);
    }
    const per = (performance.now() - t0) / 20;
    expect(f.distAt(126.5, 126.5)).toBeLessThan(Infinity);
    expect(per).toBeLessThan(25);
  });
});

/* ---------------------------------- FSM ---------------------------------- */

function mockAtlas(): LoadedAtlas {
  return { ...combatSheet, pw: 1, ph: 1, pixels: new Uint32Array(1) };
}

function manager(ctx: GameContext) {
  const atlas = mockAtlas();
  const heavy = { ...atlas, ...heavySheet };
  return new ZombieManager(ctx, undefined, new Map<EnemyName, EnemyPreview>([
    ['possessed', { kind: 'possessed', motion: { ...atlas, ...possessed }, combat: atlas }],
    ['sprinter', { kind: 'sprinter', motion: { ...atlas, ...sprinterMotion }, combat: { ...atlas, ...sprinterCombat }, leap: { ...atlas, ...sprinterLeap } }],
    ['bruiser', { kind: 'bruiser', motion: heavy, combat: heavy, carry: { ...atlas, ...carrySheet },
      rotary: { ...atlas, ...rotarySheet }, boot: { ...atlas, ...bootSheet } }],
  ]));
}

function mockCtx(rows: string[], px: number, py: number) {
  const map = makeMap(rows);
  const ctx = {
    map: map as unknown as GameMap,
    player: Object.assign(new Player(), { x: px, y: py }),
    time: 0,
    rng: makeRng(7),
    atlases: new Map<string, LoadedAtlas>(),
    actors: [] as unknown[],
    effects: { tracers: { add: vi.fn() }, blood: vi.fn(), bloodPool: vi.fn(), impact: vi.fn(), shell: vi.fn(), update: vi.fn(), collectSprites: vi.fn() },
    sfx: { play: vi.fn(), setListener: vi.fn(), setAmbience: vi.fn(), setVolume: vi.fn(), unlock: vi.fn() },
    hud: {},
    damagePlayer: vi.fn(),
    addLight: vi.fn(),
    onKill: vi.fn(),
  };
  return { ctx: ctx as unknown as GameContext, raw: ctx, map };
}

function run(mgr: ZombieManager, ctx: { time: number }, secs: number, dt = 1 / 60) {
  for (let t = 0; t < secs; t += dt) {
    ctx.time += dt;
    mgr.update(dt);
  }
}

describe('player melee guard', () => {
  it.each([
    [0, 'melee', true, true],
    [Math.PI, 'melee', true, false],
    [Math.PI / 2, 'melee', true, false],
    [0, undefined, true, false],
    [0, 'shock', true, false],
    [0, 'melee', false, false],
  ] as const)('checks bearing %f, source %s and guard %s', (bearing, source, blocking, blocked) => {
    const player = Object.assign(new Player(), { x: 0, y: 0, angle: 0, health: 100, armor: 10 });
    const game: Game = Object.assign(Object.create(Game.prototype), {
      state: 'playing', player, weapons: { blocking },
      recoilPitch: 0, recoilYaw: 0, trauma: 0,
      post: { damage: 0, aberration: 0 }, hud: { damageFrom: vi.fn() }, sfx: { play: vi.fn() },
    });
    const push = vi.spyOn(player, 'pushFrom');
    expect(Boolean(game['damagePlayer'](10, Math.cos(bearing), Math.sin(bearing), source))).toBe(blocked);
    expect(player.health).toBe(blocked ? 100 : 96);
    expect(player.armor).toBe(blocked ? 10 : 4);
    expect(push).toHaveBeenCalledTimes(blocked || source === 'shock' ? 0 : 1);
    expect(game.sfx.play).toHaveBeenCalledWith(...(blocked ? ['impact_wall', { pitch: 1.25 }] as const : ['player_hurt'] as const));
  });
});

/** Two rooms separated by a solid wall at x = 8. */
const walled = [
  '#################',
  '#.......#.......#',
  '#.......#.......#',
  '#.......#.......#',
  '#################',
];
/** The same rooms joined by a gap at the bottom of the wall. */
const joined = [
  '#################',
  '#.......#.......#',
  '#.......#.......#',
  '#.......#.......#',
  '#...............#',
  '#################',
];

describe('Zombie FSM', () => {
  const room = ['###########', '#.........#', '#.........#', '#.........#', '###########'];

  function revolverHit(height: number, distance = 2, kind: 'possessed' | 'bruiser' = 'possessed') {
    const { ctx, raw } = mockCtx(room, 7.5, 6.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    const hitMarker = vi.fn();
    Object.assign(raw, { shake: vi.fn(), kick: vi.fn(), hud: { hitMarker } });
    const mgr = manager(ctx);
    const z = mgr.spawn(7.5 + distance, 6.5, kind);
    run(mgr, raw, 0.62);
    z.x = 7.5 + distance;
    const gun = equipGun(ctx, 'pistol');
    const tap = (action: string) => gun.update(1 / 60, {
      pressed: (key: string) => key === action, isDown: () => false,
    } as unknown as Input);
    // Aim at the cylinder's near surface using the default 640x360 projection.
    raw.player.pitch = (z.z + height * z.height - raw.player.eyeZ()) * 320 / (360 * (distance - z.radius));
    expect(Math.abs(raw.player.pitch)).toBeLessThan(0.45);
    tap('fire');
    return { mgr, raw, z, hitMarker };
  }

  it('uses the same head cutoff for .38 damage, feedback and kill credit', () => {
    const head = revolverHit(0.86);
    expect(head.z.hp).toBeCloseTo(60 - 90);
    expect(head.hitMarker).toHaveBeenCalledWith(true, true);
    expect(head.raw.onKill).toHaveBeenCalledWith(head.z, true);
    expect(head.raw.sfx.play).toHaveBeenCalledWith('headshot', expect.anything());
    const torso = revolverHit(0.765);
    expect(torso.z.hp).toBeCloseTo(60 - 36);
    const surviving = revolverHit(0.86, 2, 'bruiser');
    expect(surviving.z.alive).toBe(true);
    expect(surviving.raw.effects.blood.mock.calls[0][5]).toBeGreaterThan(torso.raw.effects.blood.mock.calls[0][5]);
    expect(head.raw.effects.blood.mock.calls[0][5]).toBe(20);
    expect(torso.hitMarker).toHaveBeenCalledWith(false, false);
    torso.z.hurt(30, { z: 0.765, force: 1, dirX: 1, dirY: 0 });
    expect(torso.raw.onKill).toHaveBeenCalledWith(torso.z, false);
  });

  it('trades leg damage for a longer interruption and more displacement', () => {
    const legs = revolverHit(0.26);
    const chest = revolverHit(0.55);
    expect(legs.z.hp).toBeCloseTo(60 - 21.6);
    for (const shot of [legs, chest]) run(shot.mgr, shot.raw, 0.36);
    expect(legs.z.x).toBeGreaterThan(chest.z.x);
    expect(legs.z.state).toBe('pain');
    expect(chest.z.state).toBe('chase');
    run(legs.mgr, legs.raw, 0.2);
    expect(legs.z.state).toBe('chase');
  });

  it('drops light targets at close range without restarting a fall on follow-up hits', () => {
    const { mgr, raw, z } = revolverHit(0.26, 1.5);
    expect(z.state).toBe('knockdown');
    run(mgr, raw, 0.4);
    expect(z.state).toBe('down');
    expect(z.hitZone(0.2)).toBe('body');
    z.hurt(30, { z: 0.2, force: 1, dirX: 1, dirY: 0 });
    expect(z.state).toBe('down');
    run(mgr, raw, 1);
    expect(z.state).toBe('getUp');
    run(mgr, raw, 0.25);
    expect(z.state).toBe('chase');
    expect(revolverHit(0.26, 1.51).z.state).toBe('pain');
    expect(revolverHit(0.26, 1.3, 'bruiser').z.state).toBe('pain');
  });

  function sprinterPreview() {
    const { ctx, raw } = mockCtx(room, 9.5, 6.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    Object.assign(raw.player, { z: 0, angle: Math.PI, pitch: 0, speedFrac: 0 });
    Object.assign(raw, { shake: vi.fn(), kick: vi.fn(), hud: { hitMarker: vi.fn() } });
    const motion = { ...mockAtlas(), ...sprinterMotion };
    const leap = { ...mockAtlas(), ...sprinterLeap };
    const mgr = new ZombieManager(ctx, { kind: 'sprinter', motion, combat: mockAtlas(), leap });
    const z = mgr.spawn(8.5, 6.5);
    run(mgr, raw, 0.65);
    return { mgr, raw, z, ctx };
  }

  function equipGun(ctx: GameContext, id: 'pistol' | 'shotgun') {
    const gun = new Weapons(ctx);
    gun.give(id);
    for (let tick = 0; tick < 36; tick++) {
      gun.update(1 / 60, {
        pressed: () => false, isDown: () => false,
      } as unknown as Input);
    }
    expect(gun.currentId).toBe(id);
    return gun;
  }

  it('uses the standing leg multiplier for the entire blast that starts a fall', () => {
    const { ctx, raw, z } = sprinterPreview();
    raw.player.eyeZ = () => 0.16;
    const gun = equipGun(ctx, 'shotgun');
    gun.update(1 / 60, { pressed: (key: string) => key === 'fire', isDown: () => false } as unknown as Input);
    expect(z.state).toBe('knockdown');
    expect(z.hp).toBeCloseTo(120 - 8 * 11 * 0.6);
  });

  it.each([0.6, 0.36])('takes two close shotgun blasts at aim height %f', eye => {
    const { ctx, raw, z } = sprinterPreview();
    raw.player.eyeZ = () => eye;
    const gun = equipGun(ctx, 'shotgun');
    const fire = { pressed: (key: string) => key === 'fire', isDown: () => false } as unknown as Input;
    const idle = { pressed: () => false, isDown: () => false } as unknown as Input;
    gun.update(1 / 60, fire);
    expect(z.hp).toBeCloseTo(eye === 0.6 ? 10 : 32);
    for (let i = 0; i < 60; i++) gun.update(1 / 60, idle);
    gun.update(1 / 60, fire);
    expect(z.alive).toBe(false);
  });

  it.each([[0.75, 1], [1, 0]])('checks a strafe of %f against the locked slash', (offset, hits) => {
    const { mgr, raw, z } = sprinterPreview();
    run(mgr, raw, 0.4);
    expect(z.state).toBe('leap');
    raw.player.y += offset;
    run(mgr, raw, 0.4);
    expect(raw.damagePlayer).toHaveBeenCalledTimes(hits);
  });

  it.each([1, 2, 3])('re-aims for %i follow-ups after a dodge, then evades', count => {
    const { mgr, raw, z } = sprinterPreview();
    const roll = vi.spyOn(raw.rng, 'int').mockReturnValue(count);
    run(mgr, raw, 0.4);
    raw.player.y += 1;
    run(mgr, raw, 0.62);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    expect(roll).toHaveBeenCalledWith(1, 3);
    for (let i = 1; i <= count; i++) {
      expect(z.state).toBe('leap');
      run(mgr, raw, 0.7);
      expect(raw.damagePlayer).toHaveBeenCalledTimes(i);
    }
    expect(roll).toHaveBeenCalledOnce();
    expect(z.state).toBe('evade');
  });

  it.each([0, 1])('allows %i extra slashes after a successful opener', count => {
    const { mgr, raw, z } = sprinterPreview();
    const roll = vi.spyOn(raw.rng, 'int').mockReturnValue(count);
    run(mgr, raw, 1.1 + 0.7 * count);
    expect(roll).toHaveBeenCalledWith(0, 1);
    expect(raw.damagePlayer).toHaveBeenCalledTimes(1 + count);
    expect(z.state).toBe('evade');
  });

  it('kicks a leaping sprinter into a second one who reels without falling or taking damage', () => {
    const { mgr, raw, z } = sprinterPreview();
    run(mgr, raw, 0.5);
    expect(z.lift).toBeGreaterThan(0);
    const second = mgr.spawn(z.x - 0.6, z.y);
    second.state = 'chase';
    mgr.kick();
    run(mgr, raw, 1 / 60);
    expect(z.state).toBe('knockdown');
    expect(second.state).toBe('pain');
    expect(second.hp).toBe(second.maxHp);
  });

  function motionPreview(playerX = 5.5, weapon?: 'rotary' | 'electric') {
    const { ctx, raw } = mockCtx(room, playerX, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    const motion = { ...mockAtlas(), ...(weapon === 'rotary' ? heavySheet : possessed) };
    const combat = weapon === 'rotary' ? motion : { ...mockAtlas(), ...combatSheet };
    const rotary = weapon === 'rotary' ? { ...mockAtlas(), ...rotarySheet } : undefined;
    const boot = rotary ? { ...mockAtlas(), ...bootSheet } : undefined;
    const carry = rotary ? { ...mockAtlas(), ...carrySheet } : undefined;
    const mgr = new ZombieManager(ctx, { kind: rotary ? 'bruiser' : 'possessed', motion, combat, rotary, boot, carry, electric: weapon === 'electric' });
    const z = mgr.spawn(1.4, 1.5);
    run(mgr, raw, 0.62);
    return { mgr, raw, z, ctx };
  }

  it.each([
    ['electric', 1.4, 2], ['electric', 3, 2], ['electric', 6, 3],
    ['rotary', 2, 3], ['rotary', 6, 4],
  ] as const)('drops %s at %f tiles after %i .38 leg hits', (weapon, distance, count) => {
    const { ctx, raw, z, mgr } = motionPreview(1.4 + distance, weapon);
    Object.assign(raw, { shake: vi.fn(), kick: vi.fn(), hud: { hitMarker: vi.fn() } });
    raw.player.angle = Math.PI;
    raw.player.eyeZ = () => 0.16;
    const gun = equipGun(ctx, 'pistol');
    for (let shot = 1; shot <= count; shot++) {
      // Keep range fixed across shots despite shove and movement.
      z.x = 1.4;
      z.y = 1.5;
      for (let tick = 0; tick < 22; tick++) {
        gun.update(1 / 60, {
          pressed: (key: string) => tick === 0 && key === 'fire', isDown: () => false,
        } as unknown as Input);
        run(mgr, raw, 1 / 60);
      }
      expect(z.hp).toBeCloseTo(z.maxHp - shot * 21.6);
      expect(['knockdown', 'down'].includes(z.state)).toBe(shot === count);
    }
    run(mgr, raw, 0.3);
    expect(z.state).toBe('down');
  });

  it('counts only leg hits and clears the accumulated damage on a fall', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    const low = { z: 0.2, force: 1, dirX: -1, dirY: 0 };
    z.hurt(50, low);
    z.hurt(20, { ...low, z: 0.5 });
    expect(z.state).toBe('pain');
    z.hurt(15, low);
    expect(z.state).toBe('knockdown');
    run(mgr, raw, 2.5);
    z.hurt(15, low);
    expect(z.state).toBe('pain');
  });

  it('shows four views of the same stride, then a single front-facing hit reaction', () => {
    const { mgr, raw, z } = motionPreview();
    run(mgr, raw, 0.25);
    z.facing = 0;
    const walk = possessed.anims.walk.frames;
    const phase = walk[0].indexOf(z.frameFor(z.x + 1, z.y));
    expect(phase).toBeGreaterThanOrEqual(0);
    expect(z.frameFor(z.x, z.y - 1)).toBe(walk[1][phase]);
    expect(z.frameFor(z.x - 1, z.y)).toBe(walk[2][phase]);
    expect(z.frameFor(z.x, z.y + 1)).toBe(walk[3][phase]);
    z.hurt(15, { z: 0.5, force: 1, dirX: -1, dirY: 0 });
    expect(z.frameFor(z.x - 1, z.y)).toBe(possessed.anims.reel.frames[0][0]);
  });

  it('plays a full melee swing and deals damage only on the contact pose', () => {
    const { mgr, raw, z } = motionPreview(2.05);
    const seen = new Set<number>();
    for (let i = 0; i < 50; i++) {
      if (z.state === 'attack') seen.add(z.frameFor(2, 1));
      run(mgr, raw, 1 / 60);
      if (raw.damagePlayer.mock.calls.length && seen.size < 4) {
        expect(z.frameFor(2, 1)).toBe(combatSheet.anims.attack.frames[0][3]);
      }
    }
    expect([...seen]).toEqual(combatSheet.anims.attack.frames[0]);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
  });

  it('intercepts an orb, drops, then fights its caster instead of pursuing the player', () => {
    const { ctx, raw } = mockCtx(room, 6, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    const variant = { kind: 'possessed' as const, motion: { ...mockAtlas(), ...possessed }, combat: { ...mockAtlas(), ...combatSheet } };
    const mgr = new ZombieManager(ctx, undefined, new Map<'electrician' | 'possessed', EnemyPreview>([
      ['electrician', { ...variant, electric: true }], ['possessed', variant],
    ]));
    const caster = mgr.spawn(1.5, 1.5, 'electrician');
    const victim = mgr.spawn(3, 1.5, 'possessed');
    run(mgr, raw, 1.5);
    expect(victim.hp).toBeLessThan(victim.maxHp);
    expect(['knockdown', 'down']).toContain(victim.state);
    expect(victim['target']).toBe(caster);
    expect(caster['target']).toBe(raw.player);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    for (let i = 0; i < 600 && caster.hp === caster.maxHp; i++) run(mgr, raw, 1 / 60);
    expect(caster.hp).toBeLessThan(caster.maxHp);
    expect(caster.state).toBe('pain');
    expect(caster['target']).toBe(victim);
    expect(victim.frameFor(6, 1.5)).toBe(combatSheet.anims.attack.frames[2][3]);
    expect(victim.frameFor(caster.x, caster.y)).toBe(combatSheet.anims.attack.frames[0][3]);
    const beforeShock = victim.hp;
    const afterSwipe = caster.hp;
    run(mgr, raw, 0.95);
    expect(victim.hp).toBeLessThan(beforeShock);
    expect(caster.hp).toBe(afterSwipe);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('a Bruiser round reels the enemy in front of the player', () => {
    const { mgr, raw } = motionPreview(4, 'rotary');
    run(mgr, raw, 0.5);
    const blocker = mgr.spawn(2.8, 1.5);
    blocker.state = 'chase';
    run(mgr, raw, 0.13);
    expect(blocker.hp).toBe(blocker.maxHp - 3);
    expect(blocker.state).toBe('pain');
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('can clip an off-axis bystander without switching the gun away from the player', () => {
    const { mgr, raw, z } = motionPreview(13.6, 'rotary');
    run(mgr, raw, 1.39);
    expect(raw.addLight).toHaveBeenCalledTimes(2);
    raw.addLight.mockClear();
    raw.damagePlayer.mockClear();
    const bystander = mgr.spawn(9, 2.1);
    bystander.state = 'chase';
    vi.spyOn(raw.rng, 'range').mockImplementation((_min, max) => max);
    run(mgr, raw, 0.065);
    expect(raw.addLight).toHaveBeenCalledOnce();
    expect(bystander.hp).toBeLessThan(bystander.maxHp);
    expect(bystander['target']).toBe(z);
    expect(z['target']).toBe(raw.player);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('retaliates in melee, then returns to the player without awarding an infighting kill', () => {
    const { mgr, raw, z } = motionPreview(5.5);
    const enemy = mgr.spawn(3, 1.5);
    enemy.state = 'chase';
    enemy.hitByEnemy(z, 12, { z: 0.5, dirX: 1, dirY: 0, force: 0.9 });
    expect(enemy.state).toBe('pain');
    run(mgr, raw, 10);
    expect(mgr.aliveCount).toBe(1);
    expect(raw.onKill).not.toHaveBeenCalled();
    run(mgr, raw, 6);
    expect(raw.damagePlayer).toHaveBeenCalled();
  });

  it('holds the contact pose and shocks repeatedly until the player backs away', () => {
    const { mgr, raw, z } = motionPreview(4, 'electric');
    const launch = vi.spyOn(mgr.orbs, 'launch');
    run(mgr, raw, 0.4);
    raw.player.x = z.x + 0.9;
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    run(mgr, raw, 0.91);
    expect(raw.damagePlayer).toHaveBeenCalledTimes(6);
    expect(raw.damagePlayer).toHaveBeenCalledWith(4, z.x, z.y, 'shock');
    expect(z.frameFor(raw.player.x, raw.player.y)).toBe(combatSheet.anims.attack.frames[0][3]);
    raw.player.x += 1;
    run(mgr, raw, 0.3);
    expect(raw.damagePlayer).toHaveBeenCalledTimes(6);
    expect(z.state).toBe('chase');
    expect(launch).not.toHaveBeenCalled();
  });

  it.each(['cover', 'stagger'])('cuts off a close shock on %s', reason => {
    const { mgr, raw, z } = motionPreview(2.3, 'electric');
    run(mgr, raw, 0.22);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    if (reason === 'cover') vi.spyOn(raw.map, 'reachBlocked').mockReturnValue(true);
    else z.hurt(25, { z: 0.5, dirX: -1, dirY: 0, force: 1 });
    run(mgr, raw, 0.3);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    expect(raw.sfx.play).not.toHaveBeenCalledWith('electric_release', expect.anything());
  });

  it('shocks a nearby rival without pushing it away or launching an orb', () => {
    const { mgr, raw, z } = motionPreview(5, 'electric');
    const rival = mgr.spawn(z.x + 0.9, z.y);
    z.hitByEnemy(rival, 1, { z: 0.5, force: 0, dirX: 0, dirY: 0 });
    const launch = vi.spyOn(mgr.orbs, 'launch');
    for (let i = 0; i < 210; i++) z.update(1 / 60, [z, rival]);
    expect(rival.maxHp - rival.hp).toBeGreaterThanOrEqual(12);
    expect(rival['target']).toBe(z);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it('telegraphs the electrical throw and releases it on the contact pose', () => {
    const { mgr, raw, z } = motionPreview(4, 'electric');
    run(mgr, raw, 0.45);
    expect(raw.addLight).toHaveBeenCalledTimes(2);
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_charge', expect.anything());
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    run(mgr, raw, 0.12);
    expect(z.frameFor(4, 1.5)).toBe(combatSheet.anims.attack.frames[0][3]);
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_release', expect.anything());
    expect(z.hp).toBe(105);
    run(mgr, raw, 0.2);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    run(mgr, raw, 0.15);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_impact', expect.anything());
  });

  it.each([1, 2])('re-aims at release for each of %i extra orbs, then pauses', count => {
    const { mgr, raw, z } = motionPreview(4, 'electric');
    const roll = vi.spyOn(raw.rng, 'int').mockReturnValue(count);
    const launch = vi.spyOn(mgr.orbs, 'launch');
    for (let i = 0; i <= count; i++) {
      run(mgr, raw, i === 0 ? 0.35 : 0.6);
      expect(z.state).toBe('attack');
      raw.player.y = i % 2 ? 1.5 : 2;
      run(mgr, raw, 0.25);
      expect(launch).toHaveBeenCalledTimes(i + 1);
      expect(launch.mock.calls[i][3]).toBeCloseTo(Math.atan2(raw.player.y - z.y, raw.player.x - z.x));
    }
    run(mgr, raw, 1);
    expect(roll).toHaveBeenCalledWith(1, 2);
    expect(launch).toHaveBeenCalledTimes(count + 1);
    expect(z.state).toBe('chase');
  });

  it('alternates a small spread around a stationary player and centers the next opener', () => {
    const { mgr, raw } = motionPreview(4, 'electric');
    vi.spyOn(raw.rng, 'int').mockReturnValue(2);
    const launch = vi.spyOn(mgr.orbs, 'launch');
    run(mgr, raw, 2.7);
    const angles = launch.mock.calls.map(call => call[3]);
    expect(angles[0]).toBeCloseTo(0);
    expect(angles[1]).toBeGreaterThan(0);
    expect(angles[2]).toBeCloseTo(-angles[1]);
    expect(raw.damagePlayer).toHaveBeenCalledTimes(3);
    run(mgr, raw, 1.8);
    const [x, y, , angle] = launch.mock.calls[3];
    expect(angle).toBeCloseTo(Math.atan2(raw.player.y - y, raw.player.x - x), 6);
  });

  it('moves an orb at 7.03125 tiles per second and continues a volley beyond six tiles', () => {
    const { mgr, raw } = motionPreview(4, 'electric');
    const launch = vi.spyOn(mgr.orbs, 'launch');
    run(mgr, raw, 0.6);
    raw.player.x = 8.5;
    const ray = vi.spyOn(raw.map, 'raycast3d');
    mgr.orbs.update(0.1);
    expect(ray.mock.calls[0][6]).toBeCloseTo(0.703125, 6);
    run(mgr, raw, 1);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it.each(['electric', 'rotary'] as const)('%s approaches briefly, then shoots across the testbed', weapon => {
    const { mgr, raw, z } = motionPreview(13.6, weapon);
    const start = z.x;
    run(mgr, raw, 0.5);
    expect(z.state).toBe('chase');
    expect(z.x).toBeGreaterThan(start);
    run(mgr, raw, 1);
    expect(z.state).toBe('attack');
    expect(raw.player.x - z.x).toBeGreaterThan(10);
    run(mgr, raw, 3);
    expect(raw.damagePlayer).toHaveBeenCalled();
    if (weapon === 'rotary') expect(raw.damagePlayer.mock.calls.length).toBeLessThan(raw.addLight.mock.calls.length);
  });

  it.each(['electric', 'rotary'] as const)('%s needs a fresh approach after losing sight', weapon => {
    const { mgr, raw, z } = motionPreview(13.6, weapon);
    run(mgr, raw, 0.5);
    const sight = vi.spyOn(raw.map, 'lineOfSight').mockReturnValue(false);
    run(mgr, raw, 0.6);
    expect(z.state).toBe('chase');
    sight.mockRestore();
    run(mgr, raw, 0.6);
    expect(z.state).toBe('chase');
    run(mgr, raw, 0.9);
    expect(z.state).toBe('attack');
  });

  it('lets the player sidestep a released orb and keeps it flying after the caster dies', () => {
    const { mgr, raw, z } = motionPreview(8.5, 'electric');
    z.x = 4;
    run(mgr, raw, 0.9);
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_release', expect.anything());
    z.hurt(999, { z: 0.5, force: 0, dirX: 1, dirY: 0 });
    raw.player.y += 1;
    run(mgr, raw, 1);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    expect(raw.sfx.play).not.toHaveBeenCalledWith('electric_impact', expect.anything());
    run(mgr, raw, 2);
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_impact', expect.anything());
  });

  it('stops an orb at a closed testbed door even in a single long step', () => {
    const { mgr, raw } = motionPreview();
    Object.assign(raw.player, { x: 5.5, y: 10.5, z: 0 });
    mgr.orbs.launch(8.5, 10.5, 0.45, Math.PI, 0, 12);
    mgr.orbs.update(1);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    expect(raw.sfx.play).toHaveBeenCalledWith('electric_impact', expect.objectContaining({ x: expect.any(Number) }));
  });

  it('carries an orb beyond twelve tiles across the open north corridor', () => {
    const { mgr, raw } = motionPreview(13.7);
    mgr.orbs.launch(1.2, 1.5, 0.45, 0, 0, 12);
    mgr.orbs.update(2);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
  });

  it('returns fire promptly when a rival interrupts the burst', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 0.8);
    const rival = mgr.spawn(2.8, 1.5);
    z.hitByEnemy(rival, 12, { z: 0.5, force: 0.9, dirX: -1, dirY: 0 });
    expect(z.state).toBe('pain');
    raw.damagePlayer.mockClear();
    run(mgr, raw, 1.25);
    expect(z['target']).toBe(rival);
    expect(rival.hp).toBeLessThan(rival.maxHp);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('keeps most of a distant burst on target through repeated short sidesteps', () => {
    const { mgr, raw } = motionPreview(13.6, 'rotary');
    run(mgr, raw, 1.2);
    for (let tick = 0; tick < 120; tick++) {
      raw.player.y += tick % 30 < 15 ? 0.05 : -0.05;
      run(mgr, raw, 1 / 60);
    }
    expect(raw.addLight.mock.calls.length).toBeGreaterThan(24);
    expect(raw.effects.tracers.add).toHaveBeenCalledTimes(Math.ceil(raw.addLight.mock.calls.length / 3));
    expect(raw.damagePlayer.mock.calls.length).toBeGreaterThan(raw.addLight.mock.calls.length * 0.6);
  });

  it('audibly spins up before a four-second burst and checks cover again during the burst', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 0.5);
    expect(raw.sfx.play).toHaveBeenCalledWith('minigun_spin', expect.anything());
    expect(z.state).toBe('attack');
    expect(raw.damagePlayer).not.toHaveBeenCalled();
    run(mgr, raw, 0.13);
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    vi.spyOn(raw.map, 'lineOfSight').mockReturnValue(false);
    run(mgr, raw, 4.5);
    expect(raw.addLight).toHaveBeenCalledTimes(56);
    expect(raw.effects.tracers.add).toHaveBeenCalledOnce();
    expect(z.state).toBe('chase');
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
  });

  it('interrupts fire to kick, reels a bystander and leaves time to strafe after getting up', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 1.1);
    raw.addLight.mockClear();
    raw.damagePlayer.mockClear();
    const p = raw.player;
    p.x = z.x + 0.8;
    const other = mgr.spawn(p.x + 1.2, p.y);
    other.state = 'chase';
    run(mgr, raw, 0.25);
    expect(z.frameFor(p.x, p.y)).toBe(bootSheet.anims.kick.frames[0][2]);
    expect(p.recovering).toBe(true);
    const idle = { pressed: () => false, isDown: () => false } as unknown as Input;
    const right = { pressed: () => false, isDown: (key: string) => key === 'right' } as unknown as Input;
    const tick = (input: Input) => {
      p.update(1 / 60, input, raw.map);
      run(mgr, raw, 1 / 60);
    };
    for (let i = 0; i < 12; i++) tick(idle);
    expect(other.state).toBe('pain');
    expect(other.hp).toBe(other.maxHp);
    expect(p.eyeZ()).toBeLessThan(0.3);
    for (let i = 0; i < 38; i++) tick(idle);
    expect(p.recovering).toBe(false);
    expect(p.x).toBeGreaterThan(z.x + 2.5);
    expect(raw.addLight).not.toHaveBeenCalled();
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    for (let i = 0; i < 33; i++) tick(right);
    expect(raw.addLight).toHaveBeenCalled();
    expect(p.y).toBeGreaterThan(z.y + 0.2);
  });

  it('does not knock the player down on a blocked Bruiser kick', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 1.1);
    raw.damagePlayer.mockClear().mockReturnValue(true);
    raw.player.x = z.x + 0.8;
    run(mgr, raw, 0.25);
    expect(raw.damagePlayer).toHaveBeenCalledWith(12, z.x, z.y, 'melee');
    expect(raw.player.recovering).toBe(false);
  });

  it.each([[2, 'knockdown'], [2.1, 'pain']] as const)(
    'checks Bruiser knockdown for a full shotgun blast at %f tiles', (distance, expected) => {
      const { ctx, raw, z } = motionPreview(1.4 + distance, 'rotary');
      Object.assign(raw, { shake: vi.fn(), kick: vi.fn(), hud: { hitMarker: vi.fn() } });
      raw.player.angle = Math.PI;
      const gun = equipGun(ctx, 'shotgun');
      const fire = { pressed: (key: string) => key === 'fire', isDown: () => false } as unknown as Input;
      gun.update(1 / 60, fire);
      expect(z.hp).toBeLessThan(z.maxHp);
      expect(z.state).toBe(expected);
    });

  it('requires five shotgun pellets from the same tick, even after other impacts', () => {
    const { mgr, raw, z } = motionPreview(3, 'rotary');
    const hit = { force: 0.7, z: 0.4, dirX: -1, dirY: 0, shotgunPellet: true };
    z.kickAway(-1, 0, 0.6);
    expect(z.state).toBe('pain');
    z.hurt(0, { ...hit, shotgunPellet: false, force: 4 });
    for (let i = 0; i < 4; i++) z.hurt(11, hit);
    expect(z.state).toBe('pain');
    run(mgr, raw, 1 / 60);
    for (let i = 0; i < 4; i++) z.hurt(11, hit);
    expect(z.state).toBe('pain');
    z.hurt(11, hit);
    expect(z.state).toBe('knockdown');
    run(mgr, raw, 0.45);
    expect(z.state).toBe('down');
    const seated = heavySheet.anims.down.frames[0][0];
    expect(z.frameFor(3, 1.5)).toBe(seated);
    expect(heavySheet.anims.knockdown.frames[0].at(-1)).toBe(seated);
    expect(heavySheet.anims.getUp.frames[0][0]).toBe(seated);
    expect(z.hitHeight / z.height).toBeCloseTo(0.79, 1);
    z.hurt(999, hit);
    expect(z.frameFor(3, 1.5)).toBe(heavySheet.anims.death.frames[0][2]);
    run(mgr, raw, 0.35);
    expect(z.frameFor(3, 1.5)).toBe(heavySheet.anims.death.frames[0].at(-1));
  });

  it('tracks a small sidestep and stops firing on knockdown', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 0.35);
    raw.player.y += 0.4;
    run(mgr, raw, 0.28);
    expect(raw.addLight).toHaveBeenCalledOnce();
    expect(raw.damagePlayer).toHaveBeenCalledOnce();
    raw.player.x = z.x + 1.5;
    for (let i = 0; i < 5; i++) z.hurt(11, { force: 0.7, z: 0.4, dirX: -1, dirY: 0, shotgunPellet: true });
    run(mgr, raw, 0.7);
    expect(z.state).toBe('down');
    expect(raw.addLight).toHaveBeenCalledOnce();
  });

  it('tracks just behind full strafe during fire and catches up when the player stops', () => {
    const { mgr, raw, z } = motionPreview(4, 'rotary');
    run(mgr, raw, 1.1);
    for (let i = 0; i < 10; i++) {
      raw.player.y += 3 / 60;
      run(mgr, raw, 1 / 60);
    }
    const bearing = Math.atan2(raw.player.y - z.y, raw.player.x - z.x);
    expect(z.facing).toBeGreaterThan(0.93 * bearing);
    expect(z.facing).toBeLessThan(0.99 * bearing);
    run(mgr, raw, 0.15);
    expect(z.facing).toBeCloseTo(bearing);
  });

  it('combines pellets within a tick, stays inside walls and recovers from a knockdown', () => {
    const { mgr, raw, z } = motionPreview();
    const pellet = { z: 0.4, force: 0.7, dirX: -1, dirY: 0 };
    z.hurt(11, pellet);
    run(mgr, raw, 0.05);
    z.hurt(11, pellet);
    expect(z.state).toBe('chase');
    z.hurt(11, pellet);
    expect(z.state).toBe('knockdown');
    run(mgr, raw, 0.45);
    expect(z.state).toBe('down');
    expect(z.x).toBeGreaterThanOrEqual(1.25);
    expect(z.x).toBeLessThan(1.4);
    const trace = (height: number) => tracePellet(raw.map, [z], 3.5, 1.5, height, -1, 0, 0, 4);
    expect(trace(0.6).actor).toBeUndefined();
    expect(trace(0.1).actor).toBe(z);
    run(mgr, raw, 0.65);
    expect(z.state).toBe('getUp');
    run(mgr, raw, 0.65);
    expect(z.state).toBe('chase');
    expect(z.hitHeight).toBe(z.height);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('reels on a light hit and stays on the ground after a lethal follow-up', () => {
    const { mgr, raw, z } = motionPreview();
    const hit = { z: 0.4, force: 1, dirX: -1, dirY: 0 };
    z.hurt(22, hit);
    expect(z.state).toBe('pain');
    run(mgr, raw, 0.4);
    expect(z.state).toBe('chase');
    z.hurt(10, { ...hit, force: 4 });
    run(mgr, raw, 0.4);
    const death = combatSheet.anims.death.frames[0];
    expect(z.hurt(100, hit)).toBe(true);
    expect(z.frameFor(5, 1)).toBe(death[3]);
    run(mgr, raw, 2);
    expect(z.frameFor(5, 1)).toBe(death[5]);
    expect(z.state).toBe('dead');
    expect(raw.onKill).toHaveBeenCalledOnce();
  });

  it('spawns, chases, attacks, damages the player once per swing, and returns to chase', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const z = mgr.spawn(2.5, 2.5, 'possessed');
    expect(z.state).toBe('spawning');
    expect(ctx.actors).toContain(z);
    const seen = new Set<string>();
    const order: string[] = [];
    for (let t = 0; t < 14; t += 1 / 60) {
      raw.time += 1 / 60;
      mgr.update(1 / 60);
      if (order[order.length - 1] !== z.state) order.push(z.state);
      seen.add(z.state);
    }
    expect(order.slice(0, 4)).toEqual(['spawning', 'chase', 'attack', 'chase']);
    expect(order.filter((s) => s === 'attack').length).toBeGreaterThanOrEqual(2);
    const calls = raw.damagePlayer.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls[0][0]).toBe(12);
    expect(raw.sfx.play).toHaveBeenCalledWith('zombie_attack', expect.anything());
    // never overlaps the player
    expect(Math.hypot(z.x - 8.5, z.y - 2.5)).toBeGreaterThan(0.4);
  });

  it('stands idle facing its placement until the player enters its sight cone', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    expect(z.state).toBe('idle');
    expect(z.facing).toBeCloseTo(Math.PI);
    run(mgr, raw, 2);
    expect(z.state).toBe('idle');
    expect([z.x, z.y]).toEqual([2.5, 2.5]);
    expect(z.facing).toBeCloseTo(Math.PI);
    // A silent player just behind it goes unnoticed.
    raw.player.x = 3.8;
    run(mgr, raw, 1);
    expect(z.state).toBe('idle');
    expect(z.awareness).toBe('calm');

    const seen = mgr.spawn(2.5, 3.5, 'possessed', 0);
    raw.player.x = 8.5;
    raw.player.y = 3.5;
    run(mgr, raw, 0.7);
    expect(seen.state).not.toBe('idle');
  });

  it('turns a hit idle enemy toward the shooter and alerts on an explicit rouse', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const shot = mgr.spawn(2.5, 1.5, 'possessed', Math.PI);
    expect(shot.hurt(5, { z: 0.5, force: 0, dirX: -1, dirY: 0 })).toBe(false);
    expect(shot.state).toBe('search');
    expect(Math.cos(shot.facing)).toBeGreaterThan(0.9);
    run(mgr, raw, 0.3);
    expect(shot.awareness).toBe('combat');

    const { ctx: ctx2, raw: raw2 } = mockCtx(walled, 13.5, 2.5);
    const mgr2 = manager(ctx2);
    const called = mgr2.spawn(2.5, 2.5, 'bruiser', Math.PI);
    called.wake();
    expect(called.awareness).toBe('alert');
    run(mgr2, raw2, 2);
    expect(called.state).toBe('search');
    expect(raw2.damagePlayer).not.toHaveBeenCalled();
  });

  it('no damage if the player steps out of reach before the claws land', () => {
    const { ctx, raw } = mockCtx(room, 3.4, 2.5);
    const mgr = manager(ctx);
    const z = mgr.spawn(2.5, 2.5, 'possessed');
    run(mgr, raw, 0.7); // spawn done, probably attacking soon
    let guard = 0;
    while (z.state !== 'attack' && guard++ < 300) run(mgr, raw, 1 / 60);
    expect(z.state).toBe('attack');
    raw.player.x = 9.5; // teleport away mid-windup
    run(mgr, raw, 0.5);
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('dies, reports the kill, leaves a corpse, and ignores further hits', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const z = mgr.spawn(5.5, 2.5, 'possessed');
    expect(z.hurt(30, { z: 0.5, force: 1, dirX: 1, dirY: 0 })).toBe(false);
    expect(raw.sfx.play).toHaveBeenCalledWith('zombie_hurt', expect.anything());
    expect(z.hurt(100, { z: 0.9, force: 3, dirX: 1, dirY: 0 })).toBe(true);
    expect(z.alive).toBe(false);
    expect(z.state).toBe('dead');
    expect(raw.onKill).toHaveBeenCalledWith(z, true);
    expect(raw.effects.bloodPool).not.toHaveBeenCalled();
    expect(raw.effects.blood).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), 1, 0, 40);
    expect(z.hurt(10, { z: 0.5, force: 0, dirX: 0, dirY: 0 })).toBe(false);
    expect(mgr.aliveCount).toBe(0);
    run(mgr, raw, 2);
    expect(z.frameFor(0, 0)).toBe(combatSheet.anims.death.frames[0].at(-1));
  });

  it('culls the oldest corpses beyond the cap and removes them from ctx.actors', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const first = mgr.spawn(2.5, 2.5, 'possessed');
    first.hurt(999, { z: 0.5, force: 0, dirX: 0, dirY: 0 });
    for (let i = 0; i < 45; i++) mgr.spawn(3 + (i % 5) * 0.4, 2.5, 'possessed').hurt(999, { z: 0.5, force: 0, dirX: 0, dirY: 0 });
    run(mgr, raw, 0.05);
    expect(mgr.zombies.length).toBe(40);
    expect(ctx.actors.length).toBe(40);
    expect(mgr.zombies).not.toContain(first);
    expect(ctx.actors).not.toContain(first);
    mgr.clear();
    expect(ctx.actors.length).toBe(0);
  });

  it('opens and crosses the testbed sliding edge door', () => {
    const { ctx, raw } = mockCtx(room, 4.5, 10.5);
    const bank = createBank(textures);
    raw.map = new GameMap(testbed as unknown as LevelData, bank);
    const mgr = manager(ctx);
    const sprinter = mgr.spawn(9.5, 10.5, 'sprinter');
    for (let i = 0; i < 600 && sprinter.x > 6.5; i++) {
      raw.map.updateDoors(1 / 60);
      run(mgr, raw, 1 / 60);
    }
    expect(raw.map.doors[0].open).toBe(1);
    expect(sprinter.x).toBeLessThanOrEqual(6.5);
  });

  it('opens a closed door in the way and reaches the player behind it', () => {
    const rows = ['###########', '#....#....#', '#....D....#', '#....#....#', '###########'];
    const { ctx, raw, map } = mockCtx(rows, 8.5, 2.5);
    const mgr = manager(ctx);
    const z = mgr.spawn(1.5, 2.5, 'sprinter');
    let reached = false;
    for (let t = 0; t < 15 && !reached; t += 1 / 60) {
      raw.time += 1 / 60;
      mgr.update(1 / 60);
      // doors animate like GameMap.updateDoors
      for (const d of map.doors) {
        if (d.dir !== 0) {
          d.open = Math.min(1, Math.max(0, d.open + d.dir * (1 / 60) * 1.6));
          if (d.open >= 1 && d.dir > 0) {
            d.dir = 0;
            d.hold = 4;
          }
        } else if (d.open >= 1) {
          d.hold -= 1 / 60;
          if (d.hold <= 0) d.dir = -1;
        }
      }
      if (z.x > 6.5) reached = true;
    }
    expect(reached).toBe(true);
  });

  it.each(['pain', 'knockdown', 'down', 'getUp'] as const)('steers around a living %s body without moving it', state => {
    const { ctx } = mockCtx(room, 7, 2.5);
    const mgr = manager(ctx);
    const body = mgr.spawn(5, 2.5, 'bruiser');
    body.state = state;
    const sprinter = mgr.spawn(4.3, 2.5, 'sprinter');
    sprinter.state = 'chase';
    // Freeze the blocker in this pose while the pursuer completes its detour.
    for (let frame = 0; frame < 150; frame++) {
      ctx.time += 1 / 60;
      sprinter.update(1 / 60, mgr.zombies);
      expect(Math.hypot(body.x - sprinter.x, body.y - sprinter.y)).toBeGreaterThanOrEqual(body.radius + sprinter.radius - 1e-8);
    }
    expect(sprinter.x).toBeGreaterThan(body.x + body.radius);
  });

  it('waits in a choke point until a downed enemy dies, including for spawns', () => {
    const { ctx } = mockCtx(['#########', '#.......#', '#########'], 6.5, 1.5);
    const mgr = manager(ctx);
    const body = mgr.spawn(4, 1.5);
    body.state = 'down';
    const sprinter = mgr.spawn(3.4, 1.5, 'sprinter');
    sprinter.state = 'chase';
    for (let frame = 0; frame < 90; frame++) sprinter.update(1 / 60, mgr.zombies);
    expect(sprinter.x).toBeLessThan(4);
    expect(mgr.canSpawn(4.4, 1.5, 'possessed')).toBe(false);
    body.hurt(999, { z: 0.5, force: 0, dirX: 1, dirY: 0 });
    expect(mgr.canSpawn(4.4, 1.5, 'possessed')).toBe(true);
    run(mgr, ctx, 2);
    expect(sprinter.x).toBeGreaterThan(4.5);
  });

  it('keeps zombies from stacking on each other', () => {
    const { ctx, raw } = mockCtx(room, 9, 2.5);
    const mgr = manager(ctx);
    for (let i = 0; i < 6; i++) mgr.spawn(2.5 + i * 0.02, 2.5, 'possessed');
    run(mgr, raw, 4);
    let minD = Infinity;
    const zs = mgr.zombies;
    for (let i = 0; i < zs.length; i++)
      for (let j = i + 1; j < zs.length; j++) minD = Math.min(minD, Math.hypot(zs[i].x - zs[j].x, zs[i].y - zs[j].y));
    expect(minD).toBeGreaterThanOrEqual(0.6 - 1e-8);
  });

  it('exposes Zombie as an Actor with kind stats', () => {
    const { ctx } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    const b = mgr.spawn(5, 2, 'bruiser');
    const r = mgr.spawn(4, 2, 'sprinter');
    expect(b).toBeInstanceOf(Zombie);
    expect(b.hp).toBe(220);
    expect(b.height).toBeCloseTo(0.88, 1);
    expect(r.hp).toBe(120);
    expect(mgr.nearest(4.1, 2)).toBe(r);
    const out: import('../render/sprites').WorldSprite[] = [];
    mgr.collectSprites(out, 0, 0);
    expect(out.length).toBe(2);
    expect(out[0].tint).toBeDefined();
  });

  it('merges nearby noises from the same source within a tick', () => {
    const { ctx } = mockCtx(room, 8.5, 2.5);
    const mgr = manager(ctx);
    mgr.hear({ x: 8.5, y: 2.5, radius: 3, fromPlayer: true });
    mgr.hear({ x: 8.7, y: 2.5, radius: 16, fromPlayer: true });
    mgr.hear({ x: 8.6, y: 2.5, radius: 5 });
    mgr.hear({ x: 2.5, y: 2.5, radius: 4, fromPlayer: true });
    expect(mgr.pendingNoises.map(n => n.radius)).toEqual([16, 5, 4]);
    mgr.update(1 / 60);
    expect(mgr.pendingNoises.length).toBe(0);
  });
});

describe('enemy perception', () => {
  const room = ['###########', '#.........#', '#.........#', '#.........#', '###########'];

  /** A manager whose context forwards noises to it, as the game does. */
  function listening(rows: string[], px: number, py: number) {
    const { ctx, raw } = mockCtx(rows, px, py);
    const mgr = manager(ctx);
    Object.assign(raw, { noise: (n: Noise) => mgr.hear(n) });
    return { ctx, raw, mgr };
  }

  it('turns to walking footsteps behind it, then attacks', () => {
    const { raw, mgr } = listening(room, 4, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    run(mgr, raw, 2);
    expect(z.state).toBe('idle');
    mgr.hear({ x: 4, y: 2.5, radius: NOISE.stepWalk, fromPlayer: true });
    run(mgr, raw, 0.1);
    expect(z.awareness).toBe('alert');
    run(mgr, raw, 1.5);
    expect(z.awareness).toBe('combat');
    expect(['chase', 'attack']).toContain(z.state);
  });

  it('does not hear crouched footsteps behind it', () => {
    const { raw, mgr } = listening(room, 4, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    for (let i = 0; i < 6; i++) {
      mgr.hear({ x: 4, y: 2.5, radius: NOISE.stepCrouch, fromPlayer: true });
      run(mgr, raw, 0.3);
    }
    expect(z.state).toBe('idle');
    expect(z.awareness).toBe('calm');
  });

  it('walks slowly toward a gunshot heard around a wall without attacking', () => {
    const { raw, mgr } = listening(joined, 11.5, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    mgr.hear({ x: 11.5, y: 2.5, radius: NOISE.revolver, fromPlayer: true });
    run(mgr, raw, 1.5);
    expect(z.awareness).toBe('alert');
    expect(z.state).toBe('search');
    const x0 = z.x;
    const y0 = z.y;
    run(mgr, raw, 1);
    const moved = Math.hypot(z.x - x0, z.y - y0);
    expect(moved).toBeGreaterThan(0.2);
    expect(moved).toBeLessThan(1.3 * 0.6);
    expect(z.state).toBe('search');
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('ignores a shot that the wall muffles beyond its reach', () => {
    const { raw, mgr } = listening(walled, 14.5, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    // No path: an enemy sound is heard at 45% of its radius through the wall.
    mgr.hear({ x: 14.5, y: 2.5, radius: 20 });
    run(mgr, raw, 0.5);
    expect(z.awareness).toBe('calm');
    mgr.hear({ x: 9.5, y: 2.5, radius: 20 });
    run(mgr, raw, 0.5);
    expect(z.awareness).toBe('alert');
  });

  it('searches where the player vanished, then calms down', () => {
    const { raw, mgr } = listening(walled, 5.5, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', 0);
    let guard = 0;
    while (z.awareness !== 'combat' && guard++ < 120) run(mgr, raw, 1 / 60);
    expect(z.awareness).toBe('combat');
    raw.player.x = 12.5;
    const states = new Set<string>();
    for (let t = 0; t < 40; t += 0.25) {
      run(mgr, raw, 0.25);
      states.add(z.state);
      if (z.state === 'search') expect(z.lead).toEqual({ x: 5.5, y: 2.5 });
    }
    expect(states.has('search')).toBe(true);
    expect(z.awareness).toBe('calm');
    expect(z.state).toBe('idle');
    expect(raw.damagePlayer).not.toHaveBeenCalled();
  });

  it('alerts listeners with a shout that carries the player position', () => {
    const { raw, mgr } = listening(room, 7.5, 2.5);
    const spotter = mgr.spawn(3.5, 2.5, 'possessed', 0);
    const listener = mgr.spawn(2.5, 1.5, 'possessed', Math.PI);
    let guard = 0;
    while (spotter.awareness !== 'combat' && guard++ < 120) run(mgr, raw, 1 / 60);
    run(mgr, raw, 2 / 60);
    expect(listener.awareness).toBe('alert');
    expect(listener.lead).toEqual({ x: 7.5, y: 2.5 });
  });

  it('notices a player that bumps into it', () => {
    const { raw, mgr } = listening(room, 3.0, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    run(mgr, raw, 0.5);
    expect(z.awareness).toBe('combat');
  });

  it('lets a machete sneak attack kill an unaware Possessed outright', () => {
    const { mgr } = listening(walled, 14.5, 2.5);
    const hit = { z: 0.5, force: 0, dirX: 1, dirY: 0, melee: true };
    const unaware = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    expect(unaware.hurt(46, hit)).toBe(true);
    const hunter = mgr.spawn(2.5, 1.5, 'possessed');
    expect(hunter.hurt(46, hit)).toBe(false);
  });

  it('knocks an unaware enemy down with a plain kick', () => {
    const { mgr } = listening(walled, 14.5, 2.5);
    const unaware = mgr.spawn(2.5, 2.5, 'possessed', Math.PI);
    unaware.kickAway(1, 0, 0, 1.2);
    expect(unaware.state).toBe('knockdown');
    const bruiser = mgr.spawn(5.5, 2.5, 'bruiser', Math.PI);
    bruiser.kickAway(1, 0, 0, 1.2);
    expect(bruiser.state).toBe('pain');
  });

  it('goes to look at a fresh body it can see, once', () => {
    // No noise hook: the death cry must not be what alerts it.
    const { ctx, raw } = mockCtx(walled, 14.5, 2.5);
    const mgr = manager(ctx);
    const watcher = mgr.spawn(2.5, 2.5, 'possessed', 0);
    const away = mgr.spawn(2.5, 1.5, 'possessed', Math.PI);
    const victim = mgr.spawn(5.5, 2.5, 'possessed', 0);
    victim.hurt(999, { z: 0.5, force: 0, dirX: 1, dirY: 0 });
    run(mgr, raw, 0.5);
    expect(watcher.awareness).toBe('alert');
    expect(watcher.lead).toEqual({ x: 5.5, y: 2.5 });
    expect(away.awareness).toBe('calm');
  });

  it('keeps hunter spawns hunting without sight', () => {
    const { raw, mgr } = listening(joined, 12.5, 2.5);
    const z = mgr.spawn(2.5, 2.5, 'possessed');
    run(mgr, raw, 3);
    expect(z.hunter).toBe(true);
    expect(z.state).toBe('chase');
    expect(z.y).toBeGreaterThan(2.7);
  });
});

describe('machete attacks', () => {
  it.each([
    ['standing', 0.5, 46, 'pain'],
    ['sprint', 0.5, 46, 'knockdown'],
    ['sprint', 0.8, 46, 'pain'],
    ['jump', 0.8, 54, 'knockdown'],
    ['jump', 0.98, 54, 'pain'],
    ['jump vs Bruiser', 0, 54, 'pain'],
    ['charged', 0.99, 80, 'knockdown'],
  ] as const)('%s attack with roll %f', (attack, roll, damage, reaction) => {
    const { ctx, raw } = mockCtx(['#####'], 2.25, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    Object.assign(raw, { shake: vi.fn(), hud: { hitMarker: vi.fn() } });
    const heavy = attack === 'jump vs Bruiser';
    const mgr = new ZombieManager(ctx, {
      kind: heavy ? 'bruiser' : 'possessed', electric: attack === 'charged',
      motion: { ...mockAtlas(), ...possessed }, combat: { ...mockAtlas(), ...combatSheet },
    });
    const target = mgr.spawn(3.4, 1.5);
    target.state = 'chase';
    vi.spyOn(raw.rng, 'next').mockReturnValue(roll);
    const gun = new Weapons(ctx);
    let down = false;
    const tick = (press = '', release = '') => gun.update(1 / 60, {
      pressed: (key: string) => key === press,
      released: (key: string) => key === release,
      isDown: (key: string) => key === 'fire' && down,
    } as unknown as Input);
    tick('slot1');
    for (let i = 0; i < 60; i++) tick();
    if (attack === 'charged') {
      down = true;
      tick('fire');
      for (let i = 0; i < 70; i++) tick();
      expect(gun.bladeCharge).toBe(1);
      expect(target.hp).toBe(target.maxHp);
      down = false;
      tick('', 'fire');
    } else {
      raw.player.sprinting = attack === 'sprint';
      if (attack.startsWith('jump')) raw.player.z = 0.25;
      tick('fire', 'fire');
      raw.player.z = 0; // Landing before contact keeps the jump bonus.
    }
    for (let i = 0; i < 30; i++) tick();
    expect(target.maxHp - target.hp).toBe(damage);
    expect(target.state).toBe(reaction);
  });
});

describe('player kick', () => {
  it.each([
    ['possessed', 0.5, 33, 'knockdown'],
    ['possessed', 1, 45, 'knockdown'],
    ['bruiser', 0.5, 33, 'pain'],
    ['bruiser', 1, 45, 'knockdown'],
  ] as const)('charges against a %s at power %f', (kind, charge, damage, reaction) => {
    const { ctx, raw } = mockCtx(['#####'], 2.25, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    ctx.shake = vi.fn();
    const mgr = manager(ctx);
    const z = mgr.spawn(3.4, 1.5, kind);
    z.state = 'chase';
    mgr.kick(charge);
    expect(z.hp).toBe(z.maxHp - damage);
    expect(z.state).toBe(reaction);
    run(mgr, raw, 0.2);
    if (kind === 'possessed') expect(z.x - 3.4).toBeGreaterThan(charge === 1 ? 1.5 : 1);
  });

  function kickPossessed(sprinting: boolean, jumping: boolean, charge = 0) {
    const { ctx, raw } = mockCtx(['#####'], 2.25, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    ctx.shake = vi.fn();
    Object.assign(raw.player, { sprinting, vx: sprinting ? 4 : 0, z: jumping ? 0.3 : 0 });
    const mgr = new ZombieManager(ctx, { kind: 'possessed', motion: { ...mockAtlas(), ...possessed }, combat: { ...mockAtlas(), ...combatSheet } });
    const z = mgr.spawn(3.4, 1.5);
    z.state = 'chase';
    mgr.kick(charge);
    const reaction = z.state;
    run(mgr, raw, 0.2);
    return { damage: z.maxHp - z.hp, reaction, travel: z.x - 3.4 };
  }

  it('puts sprint and jump kicks between a standing tap and a full charge', () => {
    const tap = kickPossessed(false, false);
    const sprint = kickPossessed(true, false);
    const jump = kickPossessed(false, true);
    const flying = kickPossessed(true, true);
    const full = kickPossessed(false, true, 1);
    expect(tap).toMatchObject({ damage: 20, reaction: 'pain' });
    expect(sprint).toMatchObject({ damage: 35, reaction: 'knockdown' });
    expect(jump).toEqual(sprint);
    expect(flying).toMatchObject({ damage: 40, reaction: 'knockdown' });
    expect(full).toMatchObject({ damage: 45, reaction: 'knockdown' });
    expect(sprint.travel).toBeGreaterThan(tap.travel);
    expect(flying.travel).toBeGreaterThan(sprint.travel);
    expect(full.travel).toBeGreaterThan(flying.travel);
  });

  it('knocks down a close Possessed and kills it in three kicks', () => {
    const { ctx, raw } = mockCtx(['#####'], 2.25, 1.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    ctx.shake = vi.fn();
    const variant = { kind: 'possessed' as const, motion: { ...mockAtlas(), ...possessed }, combat: { ...mockAtlas(), ...combatSheet } };
    const mgr = new ZombieManager(ctx, undefined, new Map([['possessed', variant]]));
    const z = mgr.spawn(3, 1.5, 'possessed');
    z.state = 'chase';
    mgr.kick();
    expect(z.hp).toBe(40);
    expect(z.state).toBe('knockdown');

    raw.time += 1;
    mgr.kick();
    expect(z.hp).toBe(40);

    for (const hp of [20, 0]) {
      raw.time += 1;
      z.state = 'chase';
      mgr.kick();
      expect(z.hp).toBe(hp);
    }
    expect(z.state).toBe('dead');
    expect(raw.onKill).toHaveBeenCalledExactlyOnceWith(z, false);
  });
});

