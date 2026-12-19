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
  entities: ['player_start', 'zombie_spawn', 'encounter', 'exit', 'pickup', 'prop'],
  validateLevel(level) {
    const errors = validateLevel(level, 'zombie_spawn');
    const groups = new Set<string>();
    const spawns = new Set<string>();
    const check = (e: { type?: unknown; group?: unknown }, x: number, y: number) => {
      if (e.type !== 'encounter' && e.type !== 'exit' && e.type !== 'zombie_spawn') return;
      if (e.type !== 'zombie_spawn' && level.mode !== 'explore') errors.push(e.type + ' requires Explore mode');
      if (level.mode !== 'explore') return;
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x >= (level.rows[Math.floor(y)]?.length ?? 0)) {
        errors.push(e.type + ' outside the map at ' + x + ', ' + y);
      }
      if (e.type === 'exit') return;
      if (e.group !== undefined && typeof e.group !== 'string') {
        errors.push(e.type + ' group must be a string');
        return;
      }
      (e.type === 'encounter' ? groups : spawns).add(e.group ?? '');
    };
    for (const e of level.entities) check(e, e.x, e.y);
    level.rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const e = level.brushes[row[x]]?.entity;
        if (e) check(e, x, y);
      }
    });
    for (const group of groups) {
      if (!spawns.has(group)) errors.push('Encounter needs an enemy spawn in group ' + (group || '(default)'));
    }
    return errors;
  },
};

export function selectLevel(name: string | null): LevelData {
  const level = pack.levels.get(name ?? pack.defaultLevel) ?? pack.levels.get(pack.defaultLevel);
  if (!level) throw new Error(`Missing default level: ${pack.defaultLevel}`);
  return level;
}
