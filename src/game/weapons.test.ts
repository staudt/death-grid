import { describe, expect, it, vi } from 'vitest';
import { makeRng } from '../core/rng';
import type { Input } from '../input/input';
import { GameMap, type LevelData } from '../world/map';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { Player } from './player';
import {
  AmmoPool,
  WEAPON_DEFS,
  WeaponCore,
  Weapons,
  damageFalloff,
  rayCircle,
  reloadPose,
  tracePellet,
  type WeaponCmd,
  type WeaponDef,
  type WeaponEvent,
} from './weapons';
import type { Actor, GameContext } from './types';

const def = (id: string): WeaponDef => WEAPON_DEFS.find((d) => d.id === id)!;
const IDLE: WeaponCmd = { fire: false, fireHeld: false, reload: false };
const FIRE: WeaponCmd = { fire: true, fireHeld: true, reload: false };

/** Run a core for `secs` in fixed steps; the cmd is applied on the first step only (edge input). */
function run(core: WeaponCore, secs: number, first: WeaponCmd = IDLE, held = IDLE) {
  const ev: WeaponEvent[] = [];
  const dt = 1 / 120;
  let cmd = first;
  for (let t = 0; t < secs - 1e-9; t += dt) {
    core.update(dt, cmd, ev);
    cmd = held;
  }
  return ev;
}

function shotgun(mag = 6, shells = 24) {
  const pool = new AmmoPool({ SHELLS: 48, '9MM': 180 });
  pool.set('SHELLS', shells);
  return { core: new WeaponCore(def('shotgun'), pool, mag), pool };
}

describe('rayCircle', () => {
  it('hits a circle straight ahead at the near surface', () => {
    expect(rayCircle(0, 0, 1, 0, 5, 0, 1)).toBeCloseTo(4);
  });
  it('misses a circle off to the side', () => {
    expect(rayCircle(0, 0, 1, 0, 5, 2, 1)).toBeNull();
  });
  it('misses a circle behind the origin', () => {
    expect(rayCircle(0, 0, 1, 0, -5, 0, 1)).toBeNull();
  });
  it('grazes at the tangent', () => {
    expect(rayCircle(0, 0, 1, 0, 5, 1, 1)).toBeCloseTo(5);
  });
  it('returns 0 when the origin is inside', () => {
    expect(rayCircle(5, 0.2, 1, 0, 5, 0, 1)).toBe(0);
  });
  it('works on a diagonal', () => {
    const s = Math.SQRT1_2;
    expect(rayCircle(0, 0, s, s, 3, 3, 0.5)).toBeCloseTo(Math.hypot(3, 3) - 0.5);
  });
});

describe('damageFalloff', () => {
  it('is full up close and bottoms out at range', () => {
    expect(damageFalloff(1, 30, 0.1, 0.2)).toBe(1);
    expect(damageFalloff(30, 30, 0.1, 0.2)).toBeCloseTo(0.2);
    expect(damageFalloff(100, 30, 0.1, 0.2)).toBeCloseTo(0.2);
  });
  it('is monotonic in between', () => {
    expect(damageFalloff(10, 30, 0.1, 0.2)).toBeGreaterThan(damageFalloff(20, 30, 0.1, 0.2));
  });
});

describe('tracePellet', () => {
  /** Flat room: floor at 0, ceiling at 1, optional wall at distance d. */
  const room = (d = Infinity) => {
    const m = {
      hit: { kind: 'none' as 'none' | 'wall' | 'floor' | 'ceil', cx: 0, cy: 0, edge: -1 },
      raycast3d(_x: number, _y: number, z: number, _dx: number, _dy: number, s: number, max: number) {
        const f = s < 0 ? z / -s : Infinity;
        const c = s > 0 ? (1 - z) / s : Infinity;
        const t = Math.min(f, c, d, max);
        m.hit.kind = t >= max ? 'none' : t === d ? 'wall' : t === f ? 'floor' : 'ceil';
        return t;
      },
    };
    return m;
  };
  const open = room();
  const wallAt = (d: number) => room(d);
  const actor = (x: number, y: number, extra: Partial<Actor> = {}): Actor => ({ x, y, radius: 0.3, height: 0.95, alive: true, hurt: () => false, ...extra });

  it('hits the nearest actor', () => {
    const near = actor(3, 0);
    const far = actor(6, 0);
    const r = tracePellet(open, [far, near], 0, 0, 0.5, 1, 0, 0, 30);
    expect(r.kind).toBe('actor');
    expect(r.actor).toBe(near);
    expect(r.t).toBeCloseTo(2.7);
  });
  it('ignores dead actors and actors behind a wall', () => {
    expect(tracePellet(open, [actor(3, 0, { alive: false })], 0, 0, 0.5, 1, 0, 0, 30).kind).toBe('none');
    expect(tracePellet(wallAt(2), [actor(3, 0)], 0, 0, 0.5, 1, 0, 0, 30).kind).toBe('wall');
  });
  it('passes over an actor when aiming too high', () => {
    // eye 0.5, slope 0.2/unit: at t=2.7 z = 1.04 > height 0.95
    expect(tracePellet(open, [actor(3, 0)], 0, 0, 0.5, 1, 0, 0.2, 30).kind).not.toBe('actor');
  });
  it('reports the height of the hit', () => {
    const r = tracePellet(open, [actor(3, 0)], 0, 0, 0.5, 1, 0, 0.1, 30);
    expect(r.kind).toBe('actor');
    expect(r.z).toBeCloseTo(0.5 + 0.1 * 2.7);
  });
  it('hits the floor when aimed down before reaching anything', () => {
    const r = tracePellet(open, [], 0, 0, 0.5, 1, 0, -0.25, 30);
    expect(r.kind).toBe('floor');
    expect(r.t).toBeCloseTo(2);
  });
  it('returns none past range', () => {
    expect(tracePellet(open, [], 0, 0, 0.5, 1, 0, 0, 30).kind).toBe('none');
  });
});

describe('ammo pool', () => {
  it('adds up to the cap and reports what fit', () => {
    const p = new AmmoPool({ SHELLS: 48 });
    expect(p.add('SHELLS', 40)).toBe(40);
    expect(p.add('SHELLS', 20)).toBe(8);
    expect(p.amount('SHELLS')).toBe(48);
    expect(p.add('SHELLS', 1)).toBe(0);
  });
  it('takes at most what it has', () => {
    const p = new AmmoPool({ '9MM': 100 });
    p.set('9MM', 5);
    expect(p.take('9MM', 8)).toBe(5);
    expect(p.amount('9MM')).toBe(0);
  });
  it('unknown ammo types have no capacity', () => {
    expect(new AmmoPool({}).add('NUKES', 3)).toBe(0);
  });
});

describe('shotgun state machine', () => {
  it('fire -> pump -> idle with ~0.85s total, consuming one shell from the mag', () => {
    const { core } = shotgun();
    const ev = run(core, 1 / 60, FIRE);
    expect(ev).toEqual(['fire']);
    expect(core.mag).toBe(5);
    expect(core.phase).toBe('fire');
    const ev2 = run(core, 0.4);
    expect(ev2).toEqual(['pump']);
    expect(core.phase).toBe('pump');
    run(core, 0.5);
    expect(core.phase).toBe('idle');
  });

  it('cannot fire again until the pump finishes, but buffers an early press', () => {
    const { core } = shotgun();
    run(core, 0.05, FIRE);
    expect(core.mag).toBe(5);
    run(core, 0.65); // t = 0.7: still pumping (cycle ends at 0.85)
    const ev = run(core, 0.05, FIRE); // early press gets buffered (0.2s)
    expect(core.mag).toBe(5);
    expect(ev).not.toContain('fire');
    const ev2 = run(core, 0.3);
    expect(ev2).toContain('fire');
    expect(core.mag).toBe(4);
  });

  it('reload adds shells one at a time and stops at a full mag', () => {
    const { core, pool } = shotgun(3, 24);
    const ev = run(core, 1 / 60, { fire: false, fireHeld: false, reload: true });
    expect(ev).toEqual(['reloadStart']);
    expect(core.phase).toBe('reloadStart');
    const inserts: number[] = [];
    const dt = 1 / 120;
    const all: WeaponEvent[] = [];
    for (let t = 0; t < 5; t += dt) {
      const e: WeaponEvent[] = [];
      core.update(dt, IDLE, e);
      for (const x of e) {
        all.push(x);
        if (x === 'insert') inserts.push(core.mag);
      }
      if (core.phase === 'idle') break;
    }
    expect(inserts).toEqual([4, 5, 6]);
    expect(core.mag).toBe(6);
    expect(pool.amount('SHELLS')).toBe(21);
    expect(all[all.length - 1]).toBe('reloadDone');
    expect(core.phase).toBe('idle');
  });

  it('stops early when the reserve runs out', () => {
    const { core, pool } = shotgun(4, 2);
    run(core, 5, { fire: false, fireHeld: false, reload: true });
    expect(core.mag).toBe(6);
    expect(pool.amount('SHELLS')).toBe(0);
    const { core: c2, pool: p2 } = shotgun(4, 1);
    run(c2, 5, { fire: false, fireHeld: false, reload: true });
    expect(c2.mag).toBe(5);
    expect(p2.amount('SHELLS')).toBe(0);
    expect(c2.phase).toBe('idle');
  });

  it('firing interrupts the reload after at least one shell, ending it then shooting', () => {
    const { core } = shotgun(3, 24);
    run(core, 1.0, { fire: false, fireHeld: false, reload: true }); // start (0.28) + first insert cycle
    expect(core.mag).toBeGreaterThanOrEqual(4);
    const before = core.mag;
    const ev = run(core, 1.2, FIRE);
    expect(core.phase === 'reloadEnd' || ev.includes('reloadDone') || ev.includes('fire')).toBe(true);
    expect(ev).toContain('fire');
    expect(core.mag).toBe(before - 1);
  });

  it('does not interrupt a reload with an empty gun (auto-reload on empty fire)', () => {
    const { core } = shotgun(0, 24);
    const ev = run(core, 0.1, FIRE);
    expect(ev).toContain('reloadStart');
    expect(ev).not.toContain('fire');
    expect(core.phase).not.toBe('reloadEnd');
    run(core, 1.5);
    expect(core.mag).toBeGreaterThanOrEqual(1);
  });

  it('clicks dry once per pull when completely empty', () => {
    const { core } = shotgun(0, 0);
    expect(run(core, 0.1, FIRE, { fire: false, fireHeld: true, reload: false })).toEqual(['dry']);
  });
});

describe('magazine weapons', () => {
  it('revolver is semi-auto: holding the trigger fires once', () => {
    const pool = new AmmoPool({ '9MM': 180 });
    const core = new WeaponCore(def('pistol'), pool);
    run(core, 1, FIRE, { fire: false, fireHeld: true, reload: false });
    expect(core.mag).toBe(5);
  });

  it('reloads all six chambers together and keeps seated rounds through a switch', () => {
    const pool = new AmmoPool({ '.38': 48 });
    pool.set('.38', 18);
    const core = new WeaponCore(def('pistol'), pool);
    expect(core.mag).toBe(6);
    for (let i = 0; i < 5; i++) expect(run(core, 0.4, FIRE)).toEqual(['fire']);
    expect(run(core, 0.4, FIRE)).toEqual(['fire', 'reloadStart']);
    expect(core.mag).toBe(0);
    core.cancel();
    expect(core.mag).toBe(0);
    expect(run(core, 1.1, { ...IDLE, reload: true })).toEqual(['reloadStart', 'insert']);
    expect(core.mag).toBe(6);
    expect(pool.amount('.38')).toBe(12);
    expect(core.reloading).toBe(true);
    core.cancel();
    expect(core.mag).toBe(6);
    expect(core.canReload()).toBe(false);
  });

  it('finishes a partial cylinder with a single loader and no extra shot', () => {
    const pool = new AmmoPool({ '.38': 48 });
    pool.set('.38', 18);
    const core = new WeaponCore(def('pistol'), pool, 4);
    expect(run(core, 2, { ...IDLE, reload: true })).toEqual(['reloadStart', 'insert', 'reloadDone']);
    expect(core.mag).toBe(6);
    expect(pool.amount('.38')).toBe(16);
  });

  it('smg is full auto at its fire interval', () => {
    const pool = new AmmoPool({ '9MM': 180 });
    pool.set('9MM', 90);
    const core = new WeaponCore(def('smg'), pool);
    run(core, 0.5, FIRE, FIRE);
    // 0.075s interval -> shots at t=0, .075, ... = 7 shots in 0.5s
    expect(30 - core.mag).toBeGreaterThanOrEqual(6);
    expect(30 - core.mag).toBeLessThanOrEqual(7);
  });

  it('smg bloom grows while firing and recovers', () => {
    const pool = new AmmoPool({ '9MM': 180 });
    pool.set('9MM', 90);
    const core = new WeaponCore(def('smg'), pool);
    run(core, 0.6, FIRE, { fire: false, fireHeld: true, reload: false });
    const peak = core.bloom;
    expect(peak).toBeGreaterThan(0.3);
    run(core, 2);
    expect(core.bloom).toBe(0);
  });

  it('mag reload moves ammo from the pool and keeps the totals consistent', () => {
    const pool = new AmmoPool({ '9MM': 180 });
    pool.set('9MM', 50);
    const core = new WeaponCore(def('smg'), pool, 7);
    const ev = run(core, 3, { fire: false, fireHeld: false, reload: true });
    expect(ev).toEqual(['reloadStart', 'reloadDone']);
    expect(core.mag).toBe(30);
    expect(pool.amount('9MM')).toBe(27);
    expect(core.mag + pool.amount('9MM')).toBe(57);
  });

  it('reload with a short reserve only moves what exists', () => {
    const pool = new AmmoPool({ '9MM': 180 });
    pool.set('9MM', 10);
    const core = new WeaponCore(def('smg'), pool, 0);
    run(core, 3, { fire: false, fireHeld: false, reload: true });
    expect(core.mag).toBe(10);
    expect(pool.amount('9MM')).toBe(0);
  });

  it('revolver reloads only what its own .38 pool holds', () => {
    const pool = new AmmoPool({ '9MM': 180, '.38': 48 });
    pool.set('9MM', 20);
    pool.set('.38', 4);
    const core = new WeaponCore(def('pistol'), pool, 0);
    expect(core.reserve).toBe(4);
    run(core, 3, { fire: false, fireHeld: false, reload: true });
    expect(core.mag).toBe(4);
    expect(pool.amount('.38')).toBe(0);
    expect(pool.amount('9MM')).toBe(20);
    expect(core.canReload()).toBe(false);
  });
});

describe('last round auto-reload', () => {
  it.each(WEAPON_DEFS.filter((weapon) => weapon.magSize > 0))(
    'starts reloading the $name as soon as its final shot cycles',
    (weapon) => {
      const pool = new AmmoPool({ [weapon.ammoType]: weapon.magSize });
      pool.set(weapon.ammoType, weapon.magSize);
      const core = new WeaponCore(weapon, pool, 1);
      expect(run(core, 1 / 120, FIRE)).toEqual(['fire']);
      expect(core.mag).toBe(0);
      expect(core.phase).toBe('fire');
      expect(run(core, 1)).toEqual(weapon.times.pump > 0 ? ['pump', 'reloadStart'] : ['reloadStart']);
      expect(core.reloading).toBe(true);
      const events = run(core, 5);
      expect(events).toContain('reloadDone');
      expect(events).not.toContain('fire');
      expect(core.mag).toBe(weapon.magSize);
    },
  );

  it('finishes an empty shotgun cycle quietly when the reserve is depleted', () => {
    const { core } = shotgun(1, 0);
    expect(run(core, 1, FIRE, { ...IDLE, fireHeld: true })).toEqual(['fire', 'pump']);
    expect(core.phase).toBe('idle');
    expect(core.mag).toBe(0);
    expect(run(core, 0.1, FIRE)).toEqual(['dry']);
  });
});

describe('weapon pickups', () => {
  it('resets ownership and ammo, and leaves unusable duplicates for later', () => {
    const guns = new Weapons({} as GameContext);
    expect(guns.currentId).toBe('machete');
    expect(guns.hud().weapons.filter(w => w.owned).map(w => w.slot)).toEqual([1]);
    expect(guns.give('pistol')).toBe(true);
    expect(guns.snapshot().ammo['.38']).toBe(18);
    // Each further revolver adds six rounds until the 48-round reserve is full.
    let extra = 0;
    while (guns.give('pistol')) extra++;
    expect(extra).toBe(5);
    expect(guns.snapshot().ammo['.38']).toBe(48);
    expect(guns.give('smg')).toBe(true);
    expect(guns.give('smg')).toBe(true);
    expect(guns.give('smg')).toBe(false);
    expect(guns.give('shotgun')).toBe(true);
    expect(guns.hud().weapons.every(w => w.owned)).toBe(true);
    guns.reset();
    expect(guns.hud().weapons.filter(w => w.owned).map(w => w.slot)).toEqual([1]);
    expect(guns.addAmmo('9MM', 1)).toBe(true);
    expect(guns.has('smg')).toBe(false);
  });
});

describe('SMG recoil', () => {
  function burst(aiming: boolean) {
    const map = new GameMap(testbed as unknown as LevelData, createBank(textures));
    const ray = vi.spyOn(map, 'raycast3d');
    const player = Object.assign(new Player(), { x: 1.5, y: 1.5 });
    const rng = makeRng(7);
    vi.spyOn(rng, 'next').mockReturnValue(0.5); // center the random spread
    const add = vi.fn();
    const gun = new Weapons({
      player, map, rng, actors: [], effects: { tracers: { add }, impact: vi.fn(), shell: vi.fn() },
      sfx: { play: vi.fn() }, addLight: vi.fn(),
    } as unknown as GameContext);
    let firing = false;
    const input = { pressed: () => false, isDown: (key: string) => key === 'aim' ? aiming : firing && key === 'fire' } as unknown as Input;
    gun.give('smg');
    for (let i = 0; i < 60; i++) gun.update(1 / 60, input);
    expect(gun.aim).toBe(aiming ? 1 : 0);
    firing = true;
    for (let i = 0; i < 180 && ray.mock.calls.length < 28; i++) gun.update(1 / 60, input);
    const shots = ray.mock.calls;
    expect(shots).toHaveLength(28);
    expect(add).toHaveBeenCalledTimes(10);
    expect(shots[0][5]).toBe(0);
    expect(shots[10][5]).toBeGreaterThan(shots[1][5]);
    expect(shots[10][4]).toBeGreaterThan(0);
    expect(shots[21][4]).toBeLessThan(0);
    expect(shots[27][4]).toBeGreaterThan(shots[21][4]);
    expect(gun.aimPitch).toBeGreaterThan(0.27);
    expect(shots[27][5]).toBeGreaterThan(shots[10][5] * 2);
    player.pitch = 0.45;
    expect(gun.aimPitch).toBe(0.6);
    firing = false;
    player.angle = 0.5;
    player.pitch = -0.1;
    for (let i = 0; i < 60; i++) gun.update(1 / 60, input);
    expect(gun.aimPitch).toBeCloseTo(player.pitch, 4);
    expect(gun.aimYaw).toBeCloseTo(player.angle, 4);
    return shots.map(shot => shot.slice(3, 6));
  }

  it('matches hip-fire climb, drift and recovery when aiming down sights', () => {
    expect(burst(true)).toEqual(burst(false));
  });
});

describe('reloadPose', () => {
  it('is raised for the whole shell reload and eases down during reload_end', () => {
    const { core } = shotgun(4, 24);
    expect(reloadPose(core)).toBe(0);
    run(core, 1 / 60, { fire: false, fireHeld: false, reload: true });
    expect(core.phase).toBe('reloadStart');
    expect(reloadPose(core)).toBe(1);
    run(core, 0.5);
    expect(core.phase).toBe('reloadInsert');
    expect(reloadPose(core)).toBe(1);
    while (core.phase !== 'reloadEnd') run(core, 1 / 120);
    run(core, 0.15);
    expect(reloadPose(core)).toBeGreaterThan(0.3);
    expect(reloadPose(core)).toBeLessThan(0.7);
    run(core, 0.5);
    expect(core.phase).toBe('idle');
    expect(reloadPose(core)).toBe(0);
  });
});

describe('campaign loadout', () => {
  it('carries owned guns, loaded rounds, spare ammo and the drawn weapon', () => {
    const guns = new Weapons({} as GameContext);
    guns.give('pistol');
    guns.give('shotgun');
    const kit = guns.snapshot();
    expect(kit).toMatchObject({ weapons: ['machete', 'pistol', 'shotgun'], current: 'shotgun', ammo: { '.38': 18, SHELLS: 6 } });
    const next = new Weapons({} as GameContext);
    next.restore({ ...kit, mags: { ...kit.mags, shotgun: 2 } });
    expect(next.currentId).toBe('shotgun');
    expect(next.has('smg')).toBe(false);
    expect(next.hud()).toMatchObject({ ammoMag: 2, ammoReserve: 6 });
  });

  it('fills a level loadout that names only weapons and caps ammo at the reserve size', () => {
    const guns = new Weapons({} as GameContext);
    guns.restore({ weapons: ['pistol', 'smg', 'rocket'], ammo: { SHELLS: 999 } });
    expect(guns.currentId).toBe('smg');
    expect(guns.has('machete')).toBe(true);
    expect(guns.hud().ammoReserve).toBe(90);
    expect(guns.snapshot().ammo).toEqual({ '.38': 18, '9MM': 90 });
    expect(guns.addAmmo('SHELLS', 1)).toBe(false);
  });
});
