import { describe, expect, it, vi } from 'vitest';
import { makeRng } from '../core/rng';
import type { LoadedAtlas } from '../render/sprites';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import { FlowField } from './pathing';
import type { GameContext } from './types';
import { Zombie } from './zombie';
import type { Input } from '../input/input';
import { Player } from './player';
import { Weapons } from './weapons';
import { ZombieManager } from './zombies';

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
  const frames = Array.from({ length: 61 }, () => ({ x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 0 }));
  const dirs = (start: number, n: number) => Array.from({ length: 8 }, (_, d) => Array.from({ length: n }, (_, i) => start + d * n + i));
  return {
    name: 'zombie',
    image: '',
    directions: 8,
    refHeight: 120,
    frames,
    anims: {
      idle: { frames: dirs(0, 1), fps: 4, loop: true },
      walk: { frames: dirs(8, 4), fps: 6, loop: true },
      attack: { frames: dirs(40, 2), fps: 6, loop: false },
      death: { frames: [[56, 57, 58, 59, 60]], fps: 6, loop: false },
    },
    pw: 1,
    ph: 1,
    pixels: new Uint32Array(1),
  };
}

function mockCtx(rows: string[], px: number, py: number) {
  const map = makeMap(rows);
  const ctx = {
    map: map as unknown as GameMap,
    player: Object.assign(new Player(), { x: px, y: py }),
    time: 0,
    rng: makeRng(7),
    atlases: new Map([['zombie', mockAtlas()]]),
    actors: [] as unknown[],
    effects: { blood: vi.fn(), bloodPool: vi.fn(), impact: vi.fn(), shell: vi.fn(), update: vi.fn(), collectSprites: vi.fn() },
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

describe('Zombie FSM', () => {
  const room = ['###########', '#.........#', '#.........#', '#.........#', '###########'];

  function revolverHit(height: number, distance = 2, kind: 'walker' | 'brute' = 'walker') {
    const { ctx, raw } = mockCtx(room, 7.5, 6.5);
    raw.map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    const hitMarker = vi.fn();
    Object.assign(raw, { shake: vi.fn(), kick: vi.fn(), hud: { hitMarker } });
    const mgr = new ZombieManager(ctx);
    const z = mgr.spawn(7.5 + distance, 6.5, kind);
    run(mgr, raw, 0.62);
    z.x = 7.5 + distance;
    const gun = new Weapons(ctx);
    const tap = (action: string) => gun.update(1 / 60, {
      pressed: (key: string) => key === action, isDown: () => false,
    } as unknown as Input);
    tap('slot2');
    for (let i = 0; i < 36; i++) tap('');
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
    expect(z.state).toBe('chase');
    expect(revolverHit(0.26, 1.51).z.state).toBe('pain');
    expect(revolverHit(0.26, 1.3, 'brute').z.state).toBe('pain');
  });

  it('spawns, chases, attacks, damages the player once per swing, and returns to chase', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = new ZombieManager(ctx);
    const z = mgr.spawn(2.5, 2.5, 'walker');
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

  it('no damage if the player steps out of reach before the claws land', () => {
    const { ctx, raw } = mockCtx(room, 3.4, 2.5);
    const mgr = new ZombieManager(ctx);
    const z = mgr.spawn(2.5, 2.5, 'walker');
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
    const mgr = new ZombieManager(ctx);
    const z = mgr.spawn(5.5, 2.5, 'walker');
    expect(z.hurt(30, { z: 0.5, force: 1, dirX: 1, dirY: 0 })).toBe(false);
    expect(raw.sfx.play).toHaveBeenCalledWith('zombie_hurt', expect.anything());
    expect(z.hurt(100, { z: 0.9, force: 3, dirX: 1, dirY: 0 })).toBe(true);
    expect(z.alive).toBe(false);
    expect(z.state).toBe('dead');
    expect(raw.onKill).toHaveBeenCalledWith(z, true);
    expect(raw.effects.bloodPool).toHaveBeenCalledTimes(1);
    expect(raw.effects.blood).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), 1, 0, 40);
    expect(z.hurt(10, { z: 0.5, force: 0, dirX: 0, dirY: 0 })).toBe(false);
    expect(mgr.aliveCount).toBe(0);
    run(mgr, raw, 2);
    expect(z.frameFor(0, 0)).toBe(60); // last death frame
  });

  it('culls the oldest corpses beyond the cap and removes them from ctx.actors', () => {
    const { ctx, raw } = mockCtx(room, 8.5, 2.5);
    const mgr = new ZombieManager(ctx);
    const first = mgr.spawn(2.5, 2.5, 'walker');
    first.hurt(999, { z: 0.5, force: 0, dirX: 0, dirY: 0 });
    for (let i = 0; i < 45; i++) mgr.spawn(3 + (i % 5) * 0.4, 2.5, 'walker').hurt(999, { z: 0.5, force: 0, dirX: 0, dirY: 0 });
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
    const mgr = new ZombieManager(ctx);
    const runner = mgr.spawn(9.5, 10.5, 'runner');
    for (let i = 0; i < 600 && runner.x > 6.5; i++) {
      raw.map.updateDoors(1 / 60);
      run(mgr, raw, 1 / 60);
    }
    expect(raw.map.doors[0].open).toBe(1);
    expect(runner.x).toBeLessThanOrEqual(6.5);
  });

  it('opens a closed door in the way and reaches the player behind it', () => {
    const rows = ['###########', '#....#....#', '#....D....#', '#....#....#', '###########'];
    const { ctx, raw, map } = mockCtx(rows, 8.5, 2.5);
    const mgr = new ZombieManager(ctx);
    const z = mgr.spawn(1.5, 2.5, 'runner');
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

  it('keeps zombies from stacking on each other', () => {
    const { ctx, raw } = mockCtx(room, 9, 2.5);
    const mgr = new ZombieManager(ctx);
    for (let i = 0; i < 6; i++) mgr.spawn(2.5 + i * 0.02, 2.5, 'walker');
    run(mgr, raw, 4);
    let minD = Infinity;
    const zs = mgr.zombies;
    for (let i = 0; i < zs.length; i++)
      for (let j = i + 1; j < zs.length; j++) minD = Math.min(minD, Math.hypot(zs[i].x - zs[j].x, zs[i].y - zs[j].y));
    expect(minD).toBeGreaterThan(0.25);
  });

  it('exposes Zombie as an Actor with kind stats', () => {
    const { ctx } = mockCtx(room, 8.5, 2.5);
    const mgr = new ZombieManager(ctx);
    const b = mgr.spawn(5, 2, 'brute');
    const r = mgr.spawn(4, 2, 'runner');
    expect(b).toBeInstanceOf(Zombie);
    expect(b.hp).toBe(220);
    expect(b.height).toBeCloseTo(0.88, 1);
    expect(r.hp).toBe(40);
    expect(mgr.nearest(4.1, 2)).toBe(r);
    const out: import('../render/sprites').WorldSprite[] = [];
    mgr.collectSprites(out, 0, 0);
    expect(out.length).toBe(2);
    expect(out[0].tint).toBeDefined();
  });
});

