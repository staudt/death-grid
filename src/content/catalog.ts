import type { Campaign } from '../game/campaign';
import { applyTextureOverrides } from '../assets/overrides';
import type { SfxName } from '../game/types';
import { loadAtlas, type LoadedAtlas } from '../render/sprites';
import { TextureBank, type Texture } from '../render/texture';
import type { EdgeBrushDef, LevelData, LevelDataV2 } from '../world/levelFormat';
import type { PropInfo } from './props';

export type TextureCategory = 'wall' | 'floor' | 'ceiling' | 'edge' | 'sky';
export type TextureCatalog = Record<string, { category: TextureCategory; create: () => Texture }>;

export interface ContentPack {
  textures: TextureCatalog;
  edgePresets: Record<string, EdgeBrushDef>;
  props: Record<string, PropInfo>;
  sprites: readonly { name: string; optional?: boolean }[];
  sounds: readonly SfxName[];
  levels: ReadonlyMap<string, LevelData>;
  defaultLevel: string;
  /** Episodes of ordered levels played one after another, carrying the loadout. The first is the default. */
  episodes: readonly Campaign[];
  entities: readonly string[];
  validateLevel(level: LevelDataV2): string[];
}

export function createBank(textures: TextureCatalog) {
  const bank = new TextureBank();
  for (const texture of Object.values(textures)) bank.add(texture.create());
  return bank;
}

export async function loadAssets(pack: ContentPack, base: string) {
  const bank = createBank(pack.textures);
  await applyTextureOverrides(bank, base, Object.keys(pack.textures));
  const atlases = new Map<string, LoadedAtlas>();
  for (const { name, optional } of pack.sprites) {
    try {
      atlases.set(name, await loadAtlas(base, name));
    } catch {
      if (!optional) console.warn(`Sprite atlas "${name}" missing - run npm run sprites`);
    }
  }
  return { bank, atlases, props: pack.props };
}
