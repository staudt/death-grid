import { describe, expect, it } from 'vitest';
import { createTexture, TextureBank } from '../render/texture';
import { decodeHeight, encodeHeight, validateLevel, type LevelDataV2 } from './levelFormat';
import { FlowField } from '../game/pathing';
import { CROUCH_HEIGHT, GameMap, STAND_HEIGHT } from './map';

/** A bank holding a dummy texture for every name a level mentions. */
function bankFor(...names: (string | null | undefined)[]) {
  const bank = new TextureBank();
  for (const n of new Set(names)) if (n) bank.add(createTexture(n, 1, 1));
  return bank;
}

describe('height layers', () => {
  it('round-trips quarter steps', () => {
    for (const z of [0, 0.25, 1, 2.5, 8.75]) expect(decodeHeight(encodeHeight(z))).toBe(z);
    expect(decodeHeight('~')).toBe(Infinity);
    expect(decodeHeight('.')).toBeUndefined();
    expect(decodeHeight('4', -2)).toBe(-1);
    expect(() => encodeHeight(9)).toThrow();
  });
});

/**
 * 5x5 test room (walls 2 high, ceiling 2):
 *   - (2,1) raised to 0.25 (a step), (3,1) raised to 0.5
 *   - (1,3) is a vent with the ceiling at 0.6
 *   - a 0.4-high railing on the north edge of (2,3), a full-height chainlink on the west edge of (3,3)
 */
function room(): LevelDataV2 {
  return {
    version: 2,
    name: 'room',
    mode: 'explore',
    rows: ['#####', '#...#', '#...#', '#...#', '#####'],
    floorZ: ['.....', '..12.', '.....', '.....', '.....'],
    ceilZ: ['.....', '.....', '.....', '.....', '.....'],
    brushes: { '#': { side: 'w', floorZ: 2 }, '.': { ceilZ: 2 } },
    edgeBrushes: { r: { tex: 'w', z0: 0, z1: 0.4 }, f: { tex: 'w', z1: 2, cutout: true } },
    edges: [
      { x: 2, y: 3, side: 'n', brush: 'r' },
      { x: 3, y: 3, side: 'w', brush: 'f' },
    ],
    defaultFloor: 'f',
    defaultCeil: 'c',
    ambient: [1, 1, 1],
    fog: { color: [0, 0, 0], far: 20 },
    lights: [],
    entities: [{ type: 'player_start', x: 1.5, y: 1.5 }],
  };
}

it('requires a spawn only in waves mode, from a placed brush or explicit entity', () => {
  const level = room();
  expect(validateLevel(level, 'spawn')).toEqual([]);
  level.mode = 'waves';
  level.brushes.Z = { entity: { type: 'spawn' } };
  expect(validateLevel(level, 'spawn')).toEqual(['Waves require at least one spawn']);
  level.rows[2] = '#.Z.#';
  expect(validateLevel(level, 'spawn')).toEqual([]);
  level.rows[2] = '#...#';
  level.entities.push({ type: 'spawn', x: 2.5, y: 2.5 });
  expect(validateLevel(level, 'spawn')).toEqual([]);
});

it('reports malformed border heights without throwing during startup validation', () => {
  const level = room();
  level.floorZ = ['!....'];
  expect(validateLevel(level, 'spawn')).toEqual(['floorZ row 0: bad height char "!"']);
});

it('validates edges linked by opens', () => {
  const level = room();
  level.edgeBrushes = {
    ...(level.edgeBrushes ?? {}),
    s: { tex: 'w', door: {} },
    wall: { tex: 'w', solid: true },
  };
  level.edges = [
    { x: 1, y: 2, side: 'n', brush: 'wall', opens: '2,2n' },
    { x: 2, y: 2, side: 'n', brush: 's' },
  ];
  expect(validateLevel(level, 'spawn')).toEqual([]);

  level.edges[0].opens = '3,3w';
  expect(validateLevel(level, 'spawn')).toEqual([
    'Switch 1,2n needs an unkeyed, unlocked edge door at 3,3w',
  ]);

  level.edges[0].opens = '2,2n';
  level.edgeBrushes.wall.solid = false;
  expect(validateLevel(level, 'spawn')).toEqual(['Switch 1,2n requires a solid wall']);
});

function roomMap(mut?: (l: LevelDataV2) => void) {
  const level = room();
  mut?.(level);
  return new GameMap(level, bankFor('w', 'f', 'c'));
}

describe('height-aware solidity', () => {
  it('lets walkers climb small steps but not big ones', () => {
    const map = roomMap();
    expect(map.isSolid(2, 1)).toBe(false); // 0.25 step
    expect(map.isSolid(3, 1)).toBe(true); // 0.5 rise
    expect(map.isSolidAt(3, 1, 0.25, STAND_HEIGHT)).toBe(false); // from the step it's 0.25 up
    expect(map.floorAt(2.5, 1.5)).toBe(0.25);
  });

  it('checks headroom', () => {
    const map = roomMap((l) => (l.ceilZ![3] = '.2...'.replace('2', encodeHeight(0.75))));
    expect(map.isSolidAt(1, 3, 0, STAND_HEIGHT)).toBe(true);
    expect(map.isSolidAt(1, 3, 0, CROUCH_HEIGHT)).toBe(false);
  });
});

describe('raycast3d', () => {
  it('hits the floor when aiming down', () => {
    const map = roomMap();
    const t = map.raycast3d(1.5, 2.5, 0.6, 1, 0, -0.6, 10);
    expect(map.hit.kind).toBe('floor');
    expect(t).toBeCloseTo(1);
  });

  it('hits the ceiling when aiming up', () => {
    const map = roomMap();
    const t = map.raycast3d(1.5, 2.5, 0.6, 1, 0, 1.4, 10);
    expect(map.hit.kind).toBe('ceil');
    expect(t).toBeCloseTo(1);
  });

  it('hits the side of a raised cell, and passes over it when high enough', () => {
    const map = roomMap();
    // Low shot east along row 1 hits the 0.25 step face at x = 2.
    expect(map.raycast3d(1.5, 1.5, 0.1, 1, 0, 0, 10)).toBeCloseTo(0.5);
    expect(map.hit.kind).toBe('wall');
    // Shot at 0.6 clears both steps and hits the outer wall at x = 4.
    expect(map.raycast3d(1.5, 1.5, 0.6, 1, 0, 0, 10)).toBeCloseTo(2.5);
    expect(map.hit).toMatchObject({ kind: 'wall', cx: 4, cy: 1 });
  });

  it('stops at a railing only below its top', () => {
    const map = roomMap();
    expect(map.raycast3d(2.5, 2.5, 0.2, 0, 1, 0, 10)).toBeCloseTo(0.44);
    expect(map.hit.kind).toBe('edge');
    expect(map.raycast3d(2.5, 2.5, 0.6, 0, 1, 0, 10)).toBeCloseTo(1.5);
    expect(map.hit.kind).toBe('wall');
  });

  it('sees through cutout edges', () => {
    const map = roomMap();
    expect(map.raycast3d(1.5, 3.5, 0.6, 1, 0, 0, 10)).toBeCloseTo(2.5);
    expect(map.hit.kind).toBe('wall');
  });

  it('reports no hit within range', () => {
    const map = roomMap();
    expect(map.raycast3d(1.5, 2.5, 0.6, 1, 0, 0, 1)).toBe(1);
    expect(map.hit.kind).toBe('none');
  });
});

describe('movement over heights and edges', () => {
  it('canStep: small rises, drops, railings', () => {
    const map = roomMap();
    expect(map.canStep(1, 1, 2, 1)).toBe(true); // 0 -> 0.25
    expect(map.canStep(2, 1, 3, 1)).toBe(true); // 0.25 -> 0.5
    expect(map.canStep(1, 2, 2, 1)).toBe(true);
    expect(map.canStep(2, 2, 3, 1)).toBe(false); // not adjacent orthogonally is the caller's job; 0 -> 0.5 is too high
    expect(map.canStep(3, 1, 3, 2)).toBe(true); // drop
    expect(map.canStep(2, 2, 2, 3)).toBe(false); // railing on the north edge of (2,3)
    expect(map.canStep(2, 3, 3, 3)).toBe(false); // chainlink on the west edge of (3,3)
  });

  it('collidesCircle: edges block bodies unless low enough to step over', () => {
    const map = roomMap();
    expect(map.collidesCircle(2.5, 3.1, 0.22, 0, STAND_HEIGHT)).toBe(true);
    expect(map.collidesCircle(2.5, 3.4, 0.22, 0, STAND_HEIGHT)).toBe(false);
    expect(map.collidesCircle(2.5, 3.1, 0.22, 0.2, STAND_HEIGHT)).toBe(false); // railing top 0.4 <= feet + step
    expect(map.collidesCircle(2.9, 3.5, 0.22, 0, STAND_HEIGHT)).toBe(true); // fence
  });

  it('flow field routes around a railing', () => {
    const map = roomMap();
    const ff = new FlowField();
    ff.update(map, 2.5, 3.5);
    expect(ff.dist[map.idx(2, 2)]).toBeCloseTo(3); // (2,2) -> (1,2) -> (1,3) -> (2,3)
    expect(ff.dist[map.idx(1, 3)]).toBeCloseTo(1);
  });
});
