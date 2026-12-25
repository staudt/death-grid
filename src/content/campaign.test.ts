import { describe, expect, it } from 'vitest';
import { campaignStep, readCarry, saveCarry } from '../game/campaign';
import { CROUCH_HEIGHT, GameMap, STAND_HEIGHT } from '../world/map';
import { toV2, type LevelDataV2 } from '../world/levelFormat';
import { createBank } from './catalog';
import { pack } from './index';

const bank = createBank(pack.textures);
const campaign = pack.episodes[0];

/**
 * Walk the level as a player who never jumps: collect keys and press switches as they come into
 * reach, opening what they unlock, until nothing changes. Returns the cells reachable at the end.
 */
function explore(map: GameMap, height = STAND_HEIGHT) {
  const start = map.entities.find(e => e.type === 'player_start')!;
  const keys = new Set<string>();
  const levelEdges = map.data.edges ?? [];
  let reach = new Set<number>();
  for (;;) {
    reach = new Set([map.idx(Math.floor(start.x), Math.floor(start.y))]);
    for (const i of reach) {
      const x = i % map.w;
      const y = Math.floor(i / map.w);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!map.inBounds(nx, ny) || !map.canStep(x, y, nx, ny, height)) continue;
        const d = map.doorAt[map.idx(nx, ny)];
        if (d >= 0 && map.doors[d].locked) continue;
        reach.add(map.idx(nx, ny));
      }
    }
    let changed = false;
    for (const e of map.entities) {
      if (e.type === 'pickup' && String(e.name).startsWith('keycard_') && reach.has(map.idx(Math.floor(e.x), Math.floor(e.y)))) {
        const color = String(e.name).slice('keycard_'.length);
        if (!keys.has(color)) changed = true;
        keys.add(color);
      }
    }
    for (const d of map.doors) {
      if (d.locked && !d.switched && d.key && keys.has(d.key)) {
        d.locked = false;
        changed = true;
      }
    }
    for (const e of levelEdges) {
      if (!e.opens) continue;
      const door = map.switches.get(map.edgeSlot(e.x, e.y, e.side));
      const [ox, oy] = e.side === 'n' ? [e.x, e.y - 1] : [e.x - 1, e.y];
      if (door?.locked && (reach.has(map.idx(e.x, e.y)) || reach.has(map.idx(ox, oy)))) {
        door.locked = false;
        changed = true;
      }
    }
    if (!changed) return { reach, keys };
  }
}

const cellOf = (map: GameMap, e: { x: number; y: number }) => map.idx(Math.floor(e.x), Math.floor(e.y));

describe('episodes', () => {
  it('starts on Blackout by default and keeps every other shipped level in the test episode', () => {
    expect(pack.defaultLevel).toBe(campaign.levels[0]);
    const listed = pack.episodes.flatMap(ep => ep.levels);
    for (const id of listed) expect(pack.levels.has(id), id).toBe(true);
    expect(new Set(listed)).toEqual(new Set(pack.levels.keys()));
  });
});

describe('Episode 1 campaign', () => {
  it('lists five shipped levels in order', () => {
    expect(campaign.levels).toHaveLength(5);
    for (const name of campaign.levels) expect(pack.levels.has(name), name).toBe(true);
  });

  for (const [index, name] of campaign.levels.entries()) {
    describe(name, () => {
      const level = pack.levels.get(name);
      const data = (level ? toV2(level) : { entities: [] }) as LevelDataV2;

      it('validates', () => {
        expect(pack.validateLevel(data)).toEqual([]);
      });

      it('can be finished: every encounter group, key and exit is reachable without jumps', () => {
        const map = new GameMap(data, bank, { deferLighting: true });
        const { reach } = explore(map);
        const exits = map.entities.filter(e => e.type === 'exit');
        expect(exits.length).toBeGreaterThan(0);
        expect(exits.some(e => reach.has(cellOf(map, e))), 'exit').toBe(true);
        const groups = new Set(map.entities.filter(e => e.type === 'encounter').map(e => e.group ?? ''));
        for (const group of groups) {
          const triggers = map.entities.filter(e => e.type === 'encounter' && (e.group ?? '') === group);
          expect(triggers.some(e => reach.has(cellOf(map, e))), 'encounter ' + group).toBe(true);
        }
      });

      it('puts every pickup and secret within reach of a crouching player', () => {
        const map = new GameMap(data, bank, { deferLighting: true });
        const { reach } = explore(map, CROUCH_HEIGHT);
        for (const e of map.entities) {
          if (e.type !== 'pickup' && e.type !== 'secret') continue;
          expect(reach.has(cellOf(map, e)), `${e.type} ${String(e.name ?? '')} at ${e.x}, ${e.y}`).toBe(true);
        }
      });

      it('gives every enemy standing room', () => {
        const map = new GameMap(data, bank, { deferLighting: true });
        for (const e of map.entities.filter(e => e.type === 'zombie_spawn')) {
          expect(map.isOpen(Math.floor(e.x), Math.floor(e.y)), `enemy at ${e.x}, ${e.y}`).toBe(true);
        }
      });

      it('starts with the kit the previous levels hand out', () => {
        const kit = data.loadout?.weapons ?? [];
        expect(kit).toContain('pistol');
        expect(campaignStep(pack.episodes, name)?.index).toBe(index);
      });
    });
  }

  it('introduces one enemy type per map and hands out a new firearm on the way', () => {
    const rosters = campaign.levels.map(name => new Set(
      pack.levels.get(name)!.entities.filter(e => e.type === 'zombie_spawn').map(e => String(e.enemy ?? 'possessed')),
    ));
    expect([...rosters[0]]).toEqual(['possessed']);
    expect(rosters[1].has('sprinter')).toBe(true);
    expect(rosters[2].has('electrician')).toBe(true);
    expect(rosters[3].has('bruiser')).toBe(true);
    expect(rosters[4]).toEqual(new Set(['possessed', 'sprinter', 'electrician', 'bruiser']));
    const weapons = (name: string) => pack.levels.get(name)!.entities
      .filter(e => e.type === 'pickup' && String(e.name).startsWith('weapon_')).map(e => String(e.name));
    expect(weapons(campaign.levels[1])).toContain('weapon_shotgun');
    expect(weapons(campaign.levels[3])).toContain('weapon_smg');
    expect(pack.levels.get(campaign.levels[4])!.loadout?.weapons).toEqual(['pistol', 'shotgun', 'smg']);
  });
});

describe('campaign carry', () => {
  it('hands the loadout only to the level it was saved for', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveCarry(storage, 'blackout2', { weapons: ['machete', 'pistol', 'shotgun'], health: 64 });
    expect(readCarry(storage, 'blackout2')).toEqual({ weapons: ['machete', 'pistol', 'shotgun'], health: 64 });
    expect(readCarry(storage, 'blackout3')).toBeUndefined();
    store.set('dg-campaign-carry', '{oops');
    expect(readCarry(storage, 'blackout2')).toBeUndefined();
  });

  it('knows the next level and the last one', () => {
    expect(campaignStep(pack.episodes, 'blackout1')).toMatchObject({ episode: campaign, index: 0, count: 5, next: 'blackout2' });
    expect(campaignStep(pack.episodes, 'blackout5')?.next).toBeUndefined();
    expect(campaignStep(pack.episodes, 'mercado')?.episode.name).toBe('Test levels');
    expect(campaignStep(pack.episodes, 'nowhere')).toBeUndefined();
  });
});
