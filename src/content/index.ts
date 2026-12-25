import { isEnemy, type EnemyName } from '../game/roster';
import { validateLevel, type LevelDataV2, type LevelData } from '../world/levelFormat';
import type { ContentPack } from './catalog';
import { textures } from './procedural';
import { PROP_INFO } from './props';
import { sounds } from './sounds';
import { loadAtlas } from '../render/sprites';

/** The preview override replaces the entire roster, including named encounters. */
export async function loadEnemies(level: LevelDataV2, override: string | null, base: string) {
  if (isEnemy(override)) return { enemyPreview: await loadEnemy(override, base) };
  const names = new Set<EnemyName>();
  for (const e of [...level.entities, ...Object.values(level.brushes).map(b => b.entity)]) {
    if (e?.type === 'zombie_spawn') names.add(isEnemy(e.enemy) ? e.enemy : 'possessed');
  }
  const entries = await Promise.all([...names].map(async name => [name, await loadEnemy(name, base)] as const));
  return { roster: new Map(entries) };
}

async function loadEnemy(name: EnemyName, base: string) {
  const [motion, combat, rotary, leap, carry, boot] = await Promise.all([
    loadAtlas(base, name === 'bruiser' ? 'bruiser-heavy' : name + '-motion'),
    name === 'bruiser' ? undefined : loadAtlas(base, name + '-combat'),
    name === 'bruiser' ? loadAtlas(base, 'bruiser-rotary') : undefined,
    name === 'sprinter' ? loadAtlas(base, 'sprinter-leap') : undefined,
    name === 'bruiser' ? loadAtlas(base, 'bruiser-carry') : undefined,
    name === 'bruiser' ? loadAtlas(base, 'bruiser-kick') : undefined,
  ]);
  const kind = name === 'electrician' ? 'possessed' : name;
  return { motion, combat: combat ?? motion, kind, rotary, leap, carry, boot, electric: name === 'electrician' } as const;
}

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
    'Favela wood door': { tex: 'favela_wood_door', door: {} },
    'Favela shop shutter': { tex: 'favela_shutter', door: {} },
    'Favela garage gate': { tex: 'favela_gate', door: {} },
    'Sliding door': { tex: 'door_safe', door: {} },
  },
  props: PROP_INFO,
  sprites: [
    { name: 'props' },
    { name: 'kick' },
    { name: 'machete' },
    { name: 'shotgun' },
    { name: 'revolver' },
    { name: 'smg' },
  ],
  sounds,
  levels,
  defaultLevel: 'blackout1',
  episodes: [
    { name: 'Episode 1: Blackout', levels: ['blackout1', 'blackout2', 'blackout3', 'blackout4', 'blackout5'] },
    { name: 'Test levels', levels: ['mercado', 'freight', 'rooftops', 'courtyard', 'favela', 'testbed', 'alley'] },
  ],
  entities: ['player_start', 'zombie_spawn', 'encounter', 'exit', 'secret', 'pickup', 'prop'],
  validateLevel(level) {
    const errors = validateLevel(level);
    const groups = new Set<string>();
    const spawns = new Set<string>();
    // Groups whose every spawn is an ambush can only be sprung by an encounter trigger.
    const placed = new Set<string>();
    const ambushes = new Set<string>();
    const check = (e: { type?: unknown; group?: unknown; enemy?: unknown; ambush?: unknown }, x: number, y: number) => {
      if (e.type !== 'encounter' && e.type !== 'exit' && e.type !== 'zombie_spawn') return;
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x >= (level.rows[Math.floor(y)]?.length ?? 0)) {
        errors.push(e.type + ' outside the map at ' + x + ', ' + y);
      }
      if (e.type === 'exit') return;
      if (e.type === 'zombie_spawn' && e.enemy !== undefined && !isEnemy(e.enemy)) {
        errors.push('Unknown enemy at ' + x + ', ' + y);
      }
      if (e.group !== undefined && typeof e.group !== 'string') {
        errors.push(e.type + ' group must be a string');
        return;
      }
      (e.type === 'encounter' ? groups : spawns).add(e.group ?? '');
      if (e.type === 'zombie_spawn') (e.ambush === true ? ambushes : placed).add(e.group ?? '');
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
    for (const group of ambushes) {
      if (!groups.has(group) && !placed.has(group)) errors.push('Ambush needs an encounter trigger in group ' + (group || '(default)'));
    }
    return errors;
  },
};

export function selectLevel(name: string | null): LevelData {
  const level = pack.levels.get(name ?? pack.defaultLevel) ?? pack.levels.get(pack.defaultLevel);
  if (!level) throw new Error(`Missing default level: ${pack.defaultLevel}`);
  return level;
}
