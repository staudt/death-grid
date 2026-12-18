import { describe, expect, it } from 'vitest';
import { toV2 } from '../world/levelFormat';
import { GameMap } from '../world/map';
import { createBank } from './catalog';
import { pack, selectLevel } from './index';

describe('Dead Grid content', () => {
  const bank = createBank(pack.textures);

  it('resolves URL names and falls back to the default level', () => {
    expect(selectLevel(null)).toBe(pack.levels.get('alley'));
    expect(selectLevel('missing')).toBe(selectLevel(null));
    expect(selectLevel('testbed')).toBe(pack.levels.get('testbed'));
  });

  it('registers unique assets and preserves texture names and IDs', () => {
    Object.keys(pack.textures).forEach((name, i) => expect(bank.id(name)).toBe(i + 1));
    expect(new Set(pack.sounds).size).toBe(pack.sounds.length);
    expect(new Set(pack.sprites.map((s) => s.name)).size).toBe(pack.sprites.length);
  });

  for (const [name, level] of pack.levels) {
    it(`resolves the textures, entities and props in ${name}`, () => {
      expect(pack.validateLevel(toV2(level))).toEqual([]);
      const map = new GameMap(level, bank);
      for (const e of map.entities) {
        expect(pack.entities).toContain(e.type);
        if (e.type === 'prop') expect(pack.props[String(e.name)]).toBeDefined();
      }
    });
  }
});
