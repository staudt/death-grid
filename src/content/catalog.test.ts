import { describe, expect, it } from 'vitest';
import { toV2 } from '../world/levelFormat';
import { GameMap } from '../world/map';
import { createBank } from './catalog';
import { pack, selectLevel } from './index';
import props from '../../public/sprites/props.json';
import smg from '../../public/sprites/smg.json';
import { PROP_INFO, propSprite } from './props';
import type { LoadedAtlas } from '../render/sprites';

describe('Dead Grid content', () => {
  const bank = createBank(pack.textures);

  it('resolves URL names and falls back to the default level', () => {
    expect(selectLevel(null)).toBe(pack.levels.get('blackout1'));
    expect(selectLevel('missing')).toBe(selectLevel(null));
    expect(selectLevel('testbed')).toBe(pack.levels.get('testbed'));
  });

  it('registers unique assets and preserves texture names and IDs', () => {
    Object.keys(pack.textures).forEach((name, i) => expect(bank.id(name)).toBe(i + 1));
    expect(new Set(pack.sounds).size).toBe(pack.sounds.length);
    expect(new Set(pack.sprites.map((s) => s.name)).size).toBe(pack.sprites.length);
  });

  it('packs every prop and pickup and keeps the burning drum at a fixed scale', () => {
    expect(Object.keys(props.anims).sort()).toEqual(Object.keys(PROP_INFO).sort());
    const atlas: LoadedAtlas = { ...props, pw: 0, ph: 0, pixels: new Uint32Array() };
    const fire = props.anims.barrel_fire;
    const poses = fire.frames[0].map((_, i) => propSprite(atlas, PROP_INFO.barrel_fire, 'barrel_fire', 0, 0, i / fire.fps));
    expect(new Set(poses.map(p => p.frame)).size).toBe(4);
    expect(new Set(poses.map(p => p.height)).size).toBe(1);
    for (const frame of props.frames) {
      expect(frame.w).toBeGreaterThan(1);
      expect(frame.ay).toBe(frame.h - 1);
    }
  });

  it('loads the SMG with magazine changes and aligned iron sights', () => {
    expect(pack.sprites).toContainEqual({ name: 'smg' });
    expect(new Set(smg.anims.reload.frames[0]).size).toBeGreaterThan(3);
    const sight = smg.frames[smg.anims.ads.frames[0][0]];
    const flash = smg.frames[smg.anims.ads_fire.frames[0][0]];
    expect(flash.ax).toBe(sight.ax);
    expect(flash.h - flash.ay).toBe(sight.h - sight.ay);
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
