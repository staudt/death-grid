import { describe, expect, it } from 'vitest';
import type { Input } from '../input/input';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import { Player, PLAYER_RADIUS } from './player';

const bank = createBank(textures);

function setup(x: number, y: number, angle: number) {
  const map = new GameMap(testbed as unknown as LevelData, bank);
  const p = new Player();
  p.x = p.prevX = x;
  p.y = p.prevY = y;
  p.angle = angle;
  p.z = p.groundZ = map.floorAt(x, y);
  return { map, p };
}

const holding = (...actions: string[]) => ({ isDown: (a: string) => actions.includes(a), pressed: () => false }) as unknown as Input;

function walk(p: Player, map: GameMap, seconds: number, input = holding('forward')) {
  for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, input, map);
}

const NORTH = -Math.PI / 2;

describe('player over heights (testbed)', () => {
  it('pushes away from a hit, settles without footsteps and stops at walls', () => {
    const { p, map } = setup(2.5, 1.5, 0);
    p.pushFrom(3.5, 1.5, 12);
    walk(p, map, 0.6, holding());
    expect(p.x).toBeLessThan(2.25);
    expect(p.x).toBeGreaterThan(2);
    expect(p.bobPhase).toBe(0);
    const settled = p.x;
    walk(p, map, 0.3, holding());
    expect(p.x).toBeCloseTo(settled, 2);
    p.x = 1.4;
    for (let i = 0; i < 5; i++) p.pushFrom(2, 1.5, 25);
    walk(p, map, 0.4, holding());
    expect(p.x).toBeGreaterThanOrEqual(1 + PLAYER_RADIUS);
    expect(p.x).toBeLessThan(1.4);
  });

  it('limits sprint momentum and diagonal movement while the knee is raised', () => {
    const { p, map } = setup(2.5, 1.5, 0);
    const sprint = holding('forward', 'right', 'sprint');
    p.vx = 4.8;
    p.kneeUp = true;
    for (let i = 0; i < 15; i++) {
      p.update(1 / 60, sprint, map);
      expect(p.sprinting).toBe(false);
      expect(Math.hypot(p.vx, p.vy)).toBeLessThanOrEqual(0.901);
    }
    p.kneeUp = false;
    p.update(1 / 60, sprint, map);
    expect(p.sprinting).toBe(true);
    expect(Math.hypot(p.vx, p.vy)).toBeGreaterThan(0.9);
  });

  it('climbs the stairs one 0.25 step at a time', () => {
    // Stairs at x 2..5: rows 5, 4, 3, 2 = 0.25, 0.5, 0.75, 1.0.
    const { map, p } = setup(3.5, 6.5, NORTH);
    for (let t = 0; t < 3 && p.y > 2.6; t += 1 / 60) p.update(1 / 60, holding('forward'), map);
    for (let i = 0; i < 30; i++) p.update(1 / 60, holding(), map); // settle on the top step
    expect(p.y).toBeLessThan(3);
    expect(p.z).toBeCloseTo(1);
    expect(p.grounded).toBe(true);
  });

  it('is stopped by a block taller than a step', () => {
    // Block B (1.25 high) at (7, 3); walking north from (7.5, 6.5).
    const { map, p } = setup(7.5, 6.5, NORTH);
    walk(p, map, 3);
    expect(p.y).toBeGreaterThan(4 - 0.01);
    expect(p.z).toBeCloseTo(0);
  });

  it('is stopped by the railing on the north edge of row 6', () => {
    const { map, p } = setup(10.5, 7.5, NORTH);
    walk(p, map, 2);
    expect(p.y).toBeGreaterThan(6);
  });

  it('jumps onto the railing, stays on the cap and can walk off it', () => {
    const { map, p } = setup(10.5, 6.35, NORTH);
    p.update(1 / 60, { isDown: () => false, pressed: (a: string) => a === 'jump' } as unknown as Input, map);
    walk(p, map, 3 / 60); // A short forward tap drifts onto the cap.
    walk(p, map, 1.2, holding());
    expect(Math.abs(p.y - 6)).toBeLessThan(PLAYER_RADIUS + 0.06);
    expect(p.grounded).toBe(true);
    expect(p.z).toBeCloseTo(0.4);
    expect(p.crouching).toBe(false);
    walk(p, map, 0.8, holding('back'));
    expect(p.y).toBeGreaterThan(7);
    expect(p.z).toBeCloseTo(0);
  });

  it('can stop over the pit lip, then fall and walk along the bottom', () => {
    const { map, p } = setup(9.9, 3.5, 0);
    p.moveAndSlide(0.2, 0, map);
    walk(p, map, 1, holding());
    expect(p.x).toBeCloseTo(10.1);
    expect(p.z).toBeCloseTo(0);
    expect(p.crouching).toBe(false);
    walk(p, map, 1);
    expect(p.x).toBeGreaterThan(12);
    expect(p.z).toBeCloseTo(-1);
    expect(p.grounded).toBe(true);
  });

  it('uses the circular footprint at a pit corner', () => {
    const { map, p } = setup(10.18, 3.18, 0);
    p.z = p.groundZ = 0;
    walk(p, map, 0.8, holding());
    expect(p.z).toBe(0);
    p.moveAndSlide(0.1, 0.1, map);
    walk(p, map, 0.8, holding());
    expect(p.z).toBe(-1);
  });

  it('stops at a closed door, then crosses as the moving panel clears the player', () => {
    const { map, p } = setup(7.6, 10.5, Math.PI);
    walk(p, map, 0.5);
    expect(p.x).toBeGreaterThan(7);
    const door = map.doorInRay(p.x, p.y, p.eyeZ(), -1, 0, 1.1)!;
    door.dir = 1;
    const forward = holding('forward');
    for (let i = 0; i < 60; i++) {
      map.updateDoors(1 / 60);
      p.update(1 / 60, forward, map);
      if (door.open < 0.5) expect(p.x).toBeGreaterThan(7);
    }
    expect(p.x).toBeLessThan(6.7);
  });

  it('falls into the pit and lands on its floor', () => {
    // Pit (floor -1) at x 10..13, rows 3..4; enter it from the north side (row 2).
    const { map, p } = setup(11.5, 1.5, Math.PI / 2);
    // The fall starts once the trailing side of the circle clears the rim.
    walk(p, map, 1.4);
    expect(p.z).toBeCloseTo(-1);
    expect(p.grounded).toBe(true);
  });

  it('stays crouched until clear of a low ceiling, so it can walk out without holding crouch', () => {
    // Ceiling 0.75 (too low to stand) over (4..6, 8); normal covered area south of it.
    const { map, p } = setup(5.5, 8.5, Math.PI / 2);
    walk(p, map, 1.5);
    expect(p.y).toBeGreaterThan(9.5);
    expect(p.crouching).toBe(false);
  });
});
