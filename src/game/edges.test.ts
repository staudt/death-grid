import { describe, expect, it } from 'vitest';
import { registerProceduralTextures } from '../render/procedural';
import { TextureBank } from '../render/texture';
import testbed from '../world/levels/testbed.json';
import { GameMap, type LevelData } from '../world/map';
import { tracePellet } from './weapons';

function testbedMap() {
  const bank = new TextureBank();
  registerProceduralTextures(bank);
  return new GameMap(testbed as unknown as LevelData, bank);
}

const WEST = Math.PI;

describe('thin edges in play (testbed)', () => {
  it('bullets pass through the chainlink fence', () => {
    const map = testbedMap();
    // Fence on the west edge of x=14, rows 1..4; shoot east from x=12.5 at chest height.
    const r = tracePellet(map, [], 12.5, 2.5, 0.6, 1, 0, 0, 10);
    expect(r.kind).toBe('wall');
    expect(r.edge).toBe(-1);
    expect(r.t).toBeGreaterThan(2); // the outer wall at x=15, not the fence at x=14
  });

  it('a shot breaks the window into its empty frame, which then lets shots through', () => {
    const map = testbedMap();
    // Window on the west edge of x=7, row 9; shoot west from x=9.5.
    const slot = map.edgeSlot(7, 9, 'w');
    const glass = map.edgeAtSlot(slot);
    expect(map.edgeBrushes[glass].breakable).toBe(true);

    const r = tracePellet(map, [], 9.5, 9.5, 0.6, Math.cos(WEST), Math.sin(WEST), 0, 10);
    expect(r.edge).toBe(slot);
    expect(r.t).toBeCloseTo(2.5, 5);
    expect(map.edgeEnds(slot)).toEqual([7, 9, 7, 10]);

    expect(map.breakEdge(slot)).toBe(glass);
    const frame = map.edgeAtSlot(slot);
    expect(frame).toBeGreaterThanOrEqual(0);
    expect(map.edgeBrushes[frame].breakable).toBe(false);
    expect(map.breakEdge(slot)).toBe(-1); // the frame doesn't break again

    const after = tracePellet(map, [], 9.5, 9.5, 0.6, Math.cos(WEST), Math.sin(WEST), 0, 10);
    expect(after.edge).toBe(-1);
    expect(after.t).toBeGreaterThan(2.5);
    // The frame is still solid: nobody walks through it.
    expect(map.canStep(7, 9, 6, 9)).toBe(false);
  });

  it('zombies reach through the broken window but not through the fence or intact glass', () => {
    const map = testbedMap();
    // Fence: west edge of x=14, rows 1..4.
    expect(map.reachBlocked(13.6, 2.5, 14.4, 2.5, 0.5)).toBe(true);
    expect(map.reachBlocked(13.6, 2.5, 13.9, 2.5, 0.5)).toBe(false); // doesn't cross it
    expect(map.reachBlocked(13.6, 2.5, 14.4, 2.5, 1.5)).toBe(false); // above it
    // Window: west edge of x=7, row 9.
    expect(map.reachBlocked(7.4, 9.5, 6.6, 9.5, 0.5)).toBe(true);
    map.breakEdge(map.edgeSlot(7, 9, 'w'));
    expect(map.reachBlocked(7.4, 9.5, 6.6, 9.5, 0.5)).toBe(false);
    expect(map.reachBlocked(6.6, 9.5, 7.4, 9.5, 0.5)).toBe(false);
    // Low railing (north edge of row 6, x 9..12) stops a reach at its height only.
    expect(map.reachBlocked(10.5, 6.3, 10.5, 5.7, 0.3)).toBe(true);
    expect(map.reachBlocked(10.5, 6.3, 10.5, 5.7, 0.5)).toBe(false);
  });

  it('slides the same panel for collision, bullets, sight and melee from either side', () => {
    const map = testbedMap();
    const d = map.doorInRay(7.8, 10.5, 0.6, -1, 0, 1.1)!;
    expect(d.edgeSlot).toBe(map.edgeSlot(7, 10, 'w'));
    expect(map.collidesCircle(7, 10.25, 0.2, 0, 0.8)).toBe(true);
    d.dir = 1;
    map.updateDoors(0.3125);
    expect(d.open).toBe(0.5);
    for (const sign of [-1, 1]) {
      const x = 7 - sign * 0.8;
      for (const y of [10.25, 10.75]) {
        const blocked = y > 10.5;
        expect(map.collidesCircle(7, y, 0.2, 0, 0.8)).toBe(blocked);
        expect(map.reachBlocked(x, y, 14 - x, y, 0.6)).toBe(blocked);
        expect(map.lineOfSight(x, y, 14 - x, y, 0.6, 0.6)).toBe(!blocked);
        expect(tracePellet(map, [], x, y, 0.6, sign, 0, 0, 1.6).edge).toBe(blocked ? d.edgeSlot : -1);
      }
    }
    expect(map.collidesCircle(7, 10.4, 0.2, 0, 0.8)).toBe(true);
  });

  it('keeps an occupied threshold clear, then closes automatically', () => {
    const map = testbedMap();
    const d = map.doors[0];
    d.dir = 1;
    map.updateDoors(1);
    expect(map.doorInRay(6.5, 10.5, 0.6, 1, 0, 1)).toBe(d);
    map.updateDoors(5, (door) => map.occupiesDoor(door, 7.1, 10.5, 0.22, 0, 0.8));
    expect(d.dir).toBe(0);
    expect(d.open).toBe(1);
    map.updateDoors(5);
    map.updateDoors(1);
    expect(d.open).toBe(0);
  });

  it('gives each placement its own state and routes walkers through unlocked doors', () => {
    const level = structuredClone(testbed);
    level.edges.push({ x: 8, y: 7, side: 'n', brush: 'D' });
    const bank = new TextureBank();
    registerProceduralTextures(bank);
    const map = new GameMap(level as unknown as LevelData, bank);
    const d = map.doorInRay(8.5, 6.5, 0.6, 0, 1, 1)!;
    expect(map.canStep(8, 6, 8, 7)).toBe(true);
    d.locked = true;
    expect(map.canStep(8, 7, 8, 6)).toBe(false);
    d.open = 0.5;
    expect(map.collidesCircle(8.25, 7, 0.2, 0, 0.8)).toBe(false);
    expect(map.collidesCircle(8.75, 7, 0.2, 0, 0.8)).toBe(true);
    expect(map.doors[0].open).toBe(0);
  });

  it('breaksTo must name an edge brush', () => {
    const bad = structuredClone(testbed) as unknown as LevelData & { edgeBrushes: Record<string, { breaksTo?: string }> };
    bad.edgeBrushes.g.breaksTo = 'nope';
    const bank = new TextureBank();
    registerProceduralTextures(bank);
    expect(() => new GameMap(bad, bank)).toThrow(/nope/);
  });
});
