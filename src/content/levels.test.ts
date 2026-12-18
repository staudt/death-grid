import { describe, expect, it } from 'vitest';
import { migrateV1, type LevelDataV1 } from '../world/levelFormat';
import { GameMap } from '../world/map';
import { createBank } from './catalog';
import { pack, selectLevel } from './index';

const alley = selectLevel('alley') as LevelDataV1;

describe('v1 migration', () => {
  it('turns walls into raised cells', () => {
    const v2 = migrateV1(alley);
    expect(v2.version).toBe(2);
    expect(v2.brushes['#']).toEqual({ side: 'brick_red', floorZ: 2.6 });
    expect(v2.brushes['C']).toEqual({ side: 'concrete_stripe', floorZ: 1 });
    expect(v2.brushes['.']).toEqual({});
    expect(v2.brushes['D'].door?.tex).toBe('door_safe');
    expect('legend' in v2).toBe(false);
    expect(pack.validateLevel(v2)).toEqual([]);
  });

  it('gives the renderer the same walls as the v1 loader did', () => {
    const bank = createBank(pack.textures);
    const map = new GameMap(alley, bank);
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const i = map.idx(x, y);
        const t = alley.legend[alley.rows[y][x]] ?? {};
        expect(map.wall[i]).toBe(t.wall ? bank.id(t.wall) : 0);
        expect(map.isWall(x, y)).toBe(!!t.wall);
      }
    expect(map.floorZ[map.idx(0, 0)]).toBeCloseTo(2.6);
    expect(map.doors).toHaveLength(1);
    expect(map.doors[0].planeY).toBe(true);
    expect(map.entities.find((e) => e.type === 'player_start')).toMatchObject({ x: 16.5, y: 12.5, z: 0 });
  });
});

it('automatically discovers the explore testbed', () => {
  expect(pack.levels.get('testbed')?.mode).toBe('explore');
});
