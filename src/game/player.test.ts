import { describe, expect, it } from 'vitest';
import type { Input } from '../input/input';
import { createBank } from '../content/catalog';
import { textures } from '../content/procedural';
import testbed from '../content/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import { Player } from './player';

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
    walk(p, map, 1.2);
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
