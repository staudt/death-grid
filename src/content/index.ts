import { validateLevel, type LevelData } from '../world/levelFormat';
import type { ContentPack } from './catalog';
import { textures } from './procedural';
import { createPropAtlas, PROP_INFO } from './props';
import { sounds } from './sounds';

const files = import.meta.glob<LevelData>('./levels/*.json', { eager: true, import: 'default' });
const levels = new Map(Object.entries(files).map(([path, level]) => [path.slice('./levels/'.length, -5), level]));

export const pack: ContentPack = {
  textures,
  // Editor presets use heights relative to the chosen floor.
  edgePresets: {
    'Thin wall': { tex: 'brick_red' },
    'Railing': { tex: 'metal_shutter', z1: 0.4 },
    'Chainlink fence': { tex: 'chainlink_fence', z1: 1.3, cutout: true },
    'Glass window': {
      tex: 'window_glass', cutout: true, blocksSight: true, breakable: true, breaksTo: 'Broken frame',
    },
    'Broken frame': { tex: 'window_broken', cutout: true, reachThrough: true },
    'Sliding door': { tex: 'door_safe', door: {} },
  },
  props: PROP_INFO,
  createPropAtlas,
  sprites: [
    { name: 'zombie' },
    { name: 'shotgun' },
    { name: 'pistol', optional: true },
    { name: 'smg', optional: true },
  ],
  sounds,
  levels,
  defaultLevel: 'alley',
  entities: ['player_start', 'zombie_spawn', 'pickup', 'prop'],
  validateLevel: (level) => validateLevel(level, 'zombie_spawn'),
};

export function selectLevel(name: string | null): LevelData {
  const level = pack.levels.get(name ?? pack.defaultLevel) ?? pack.levels.get(pack.defaultLevel);
  if (!level) throw new Error(`Missing default level: ${pack.defaultLevel}`);
  return level;
}
