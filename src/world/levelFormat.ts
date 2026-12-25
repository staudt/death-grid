/**
 * Level file formats.
 *
 * v2 (current): cells have a floor height and a ceiling height, and thin walls ("edges") sit on the
 * borders between cells. A "wall" is just a cell whose floor reaches its ceiling. See docs/ROADMAP.md.
 * v1 (legacy): `legend` + `wall`/`wallHeight`. Loaded through {@link migrateV1}.
 */

export type RGB = [number, number, number];
export type KeyColor = 'red' | 'blue' | 'yellow';

/** Heights snap to this step (the height layers store multiples of it). */
export const HEIGHT_STEP = 0.25;
/** Default ceiling height of a covered cell. */
export const DEFAULT_CEIL_Z = 1;

export interface LightDef {
  x: number;
  y: number;
  radius: number;
  /** 0..1 per channel. */
  color: RGB;
  intensity: number;
  /** Flickering lights are evaluated per frame instead of baked. */
  flicker?: number;
}

export interface EntityDef {
  type: string;
  /** Encounter and spawn markers with the same group activate together. */
  group?: string;
  x: number;
  y: number;
  /** Height of the entity's feet; defaults to the floor it stands on. */
  z?: number;
  angle?: number;
  [prop: string]: unknown;
}

export interface DoorDef {
  tex: string;
  key?: KeyColor;
  locked?: boolean;
}

/** A reusable cell material: textures plus default heights. */
export interface BrushDef {
  floor?: string;
  /** Ceiling texture; null = open sky. Defaults to level.defaultCeil. */
  ceil?: string | null;
  /** Floor height (default 0). May be negative (pits). */
  floorZ?: number;
  /** Ceiling height (default 1). Ignored under open sky. */
  ceilZ?: number;
  /** Texture of the faces below this cell's floor top (step faces, or the whole wall). */
  side?: string;
  /** Texture of the faces above this cell's ceiling (soffits). Defaults to `side`. */
  sideUpper?: string;
  /** Sliding door centered in the cell. Axis auto-detected from neighbouring walls. */
  door?: DoorDef;
  /** Entity placed at the cell center (e.g. player start, spawn zone). */
  entity?: Omit<EntityDef, 'x' | 'y'>;
}

/** A thin wall on a cell edge. */
export interface EdgeBrushDef {
  /** Opaque wall depth in world units, centered on the edge. Zero keeps a flat panel. */
  thickness?: number;
  /** Slide toward +x (north edge) or +y (west edge). Each placement has its own state. */
  door?: Omit<DoorDef, 'tex'>;
  tex: string;
  /** Bottom and top of the wall (absolute heights). Default 0..1. */
  z0?: number;
  z1?: number;
  /** Blocks movement (default true). */
  solid?: boolean;
  /** Blocks sight and bullets (default true; cutout edges let them through the holes). */
  blocksSight?: boolean;
  /** Texture has alpha holes (chainlink, grates). */
  cutout?: boolean;
  /** Shooting it breaks it (glass). */
  breakable?: boolean;
  /** Edge brush that replaces it when broken (e.g. an empty frame). Default: the edge is removed. */
  breaksTo?: string;
  /** Zombies can attack through it. */
  reachThrough?: boolean;
}

export function wallThickness(b: EdgeBrushDef) {
  if (b.door || b.cutout || b.breakable || b.solid === false) return 0;
  return Math.min(0.5, Math.max(0, b.thickness ?? 0.12));
}

export function edgeId(e: EdgeDef) {
  return e.x + ',' + e.y + e.side;
}

export interface EdgeDef {
  /** Switch target, encoded as the door's canonical edge ID (e.g. 14,10n). */
  opens?: string;
  /** Cell that owns the edge. */
  x: number;
  y: number;
  /** 'n' = the cell's north border (y = cell y), 'w' = its west border (x = cell x). */
  side: 'n' | 'w';
  brush: string;
}

interface LevelCommon {
  name: string;
  /** Every level plays as Explore. Kept so older files, including legacy 'waves' maps, still load. */
  mode?: 'explore' | 'waves';
  objective?: string;
  /**
   * Starting kit when the level isn't entered from the previous campaign level. Interpreted by the
   * game: weapon ids, spare ammo by type, health and armor. Omitted = machete only.
   */
  loadout?: { weapons?: string[]; ammo?: Record<string, number>; health?: number; armor?: number };
  rows: string[];
  defaultFloor: string;
  defaultCeil: string | null;
  /** Ambient light 0..1+ per channel. */
  ambient: RGB;
  /** Fog color (0-255) and the distance at which fog is total. */
  fog: { color: RGB; far: number };
  sky?: string;
  weather?: 'rain' | null;
  lights: LightDef[];
  entities: EntityDef[];
}

export interface LevelDataV2 extends LevelCommon {
  version: 2;
  /** Cell brush per char of `rows`. */
  brushes: Record<string, BrushDef>;
  /**
   * Optional per-cell floor height overrides, same shape as `rows`.
   * Base-36 digit n = zBase + n * HEIGHT_STEP; '.' (or a missing char) = brush default.
   */
  floorZ?: string[];
  /** Like floorZ, for ceilings; '~' = open sky. */
  ceilZ?: string[];
  /** Added to every height-layer value, so layers can go below 0. Default 0. */
  zBase?: number;
  edgeBrushes?: Record<string, EdgeBrushDef>;
  edges?: EdgeDef[];
}

/** v1 tile definition (legacy). */
export interface TileDefV1 {
  wall?: string;
  wallHeight?: number;
  floor?: string;
  ceil?: string | null;
  door?: DoorDef;
  entity?: Omit<EntityDef, 'x' | 'y'>;
}

export interface LevelDataV1 extends LevelCommon {
  version?: 1;
  legend: Record<string, TileDefV1>;
}

export type LevelData = LevelDataV1 | LevelDataV2;

/** Any level file -> v2. v2 input is returned as is. */
export function toV2(level: LevelData): LevelDataV2 {
  return level.version === 2 ? level : migrateV1(level);
}

/** v1 -> v2: a wall becomes a cell raised to the wall's height, textured on its sides. */
export function migrateV1(v1: LevelDataV1): LevelDataV2 {
  const brushes: Record<string, BrushDef> = {};
  const convert = (t: TileDefV1): BrushDef => {
    const b: BrushDef = {};
    if (t.wall) {
      b.side = t.wall;
      b.floorZ = t.wallHeight ?? 1;
    }
    if (t.floor !== undefined) b.floor = t.floor;
    if (t.ceil !== undefined) b.ceil = t.ceil;
    if (t.door) b.door = t.door;
    if (t.entity) b.entity = t.entity;
    return b;
  };
  for (const [ch, t] of Object.entries(v1.legend)) brushes[ch] = convert(t);
  // v1 treats unknown chars as '#'-walls and '.'/' ' as open floor.
  const fallbackWall = v1.legend['#']?.wall;
  for (const row of v1.rows)
    for (const ch of row) {
      if (brushes[ch]) continue;
      brushes[ch] = ch === '.' || ch === ' ' || !fallbackWall ? {} : convert({ wall: fallbackWall });
    }
  const { legend: _legend, version: _version, ...common } = v1;
  return { ...common, version: 2, brushes };
}

/** Decode one height-layer char. Returns undefined for "use brush default", Infinity for sky. */
export function decodeHeight(ch: string | undefined, zBase = 0): number | undefined {
  if (ch === undefined || ch === '.' || ch === ' ') return undefined;
  if (ch === '~') return Infinity;
  const n = parseInt(ch, 36);
  if (Number.isNaN(n)) throw new Error(`Bad height char "${ch}"`);
  return zBase + n * HEIGHT_STEP;
}

/** Encode a height for a layer (inverse of decodeHeight; the editor will use it). */
export function encodeHeight(z: number | undefined, zBase = 0): string {
  if (z === undefined) return '.';
  if (z === Infinity) return '~';
  const n = Math.round((z - zBase) / HEIGHT_STEP);
  if (n < 0 || n > 35) throw new Error(`Height ${z} out of layer range (zBase ${zBase})`);
  return n.toString(36);
}

/** Problems that make a level unplayable. Empty array = valid. */
export function validateLevel(level: LevelDataV2): string[] {
  const errors: string[] = [];
  const h = level.rows.length;
  const w = Math.max(0, ...level.rows.map((r) => r.length));
  const brushAt = (x: number, y: number) => level.brushes[level.rows[y]?.[x] ?? ' '] ?? {};

  for (let y = 0; y < h; y++)
    for (const ch of level.rows[y]) if (!level.brushes[ch]) errors.push(`Row ${y}: no brush for "${ch}"`);

  for (const [name, layer] of [
    ['floorZ', level.floorZ],
    ['ceilZ', level.ceilZ],
  ] as const) {
    if (!layer) continue;
    if (layer.length > h) errors.push(`${name} has ${layer.length} rows, map has ${h}`);
    layer.forEach((row, y) => {
      for (const ch of row) {
        try {
          decodeHeight(ch);
        } catch {
          errors.push(`${name} row ${y}: bad height char "${ch}"`);
        }
      }
    });
  }

  const hasEntity = (type: string) =>
    level.entities.some((e) => e.type === type) ||
    level.rows.some((row) => [...row].some((ch) => level.brushes[ch]?.entity?.type === type));
  if (!hasEntity('player_start')) errors.push('No player_start');

  // Border cells must not be walkable from the ground: raised to at least 1, or closed.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) continue;
      const b = brushAt(x, y);
      let fz: number;
      try {
        fz = decodeHeight(level.floorZ?.[y]?.[x], level.zBase) ?? b.floorZ ?? 0;
      } catch {
        continue; // The layer check above already reported this invalid character.
      }
      if (fz < 1 && !b.door) errors.push(`Border cell ${x},${y} is open`);
    }

  const edges = level.edges ?? [];
  const byId = new Map(edges.map(e => [edgeId(e), e]));
  for (const e of edges) {
    if (e.opens !== undefined) {
      const source = level.edgeBrushes?.[e.brush];
      const target = byId.get(e.opens);
      const door = target && level.edgeBrushes?.[target.brush]?.door;
      if (!source || !wallThickness(source)) errors.push('Switch ' + edgeId(e) + ' requires a solid wall');
      if (!door || door.locked || door.key) errors.push('Switch ' + edgeId(e) + ' needs an unkeyed, unlocked edge door at ' + e.opens);
    }
    if (!level.edgeBrushes?.[e.brush]) errors.push(`Edge ${e.x},${e.y}${e.side}: no edge brush "${e.brush}"`);
    if (e.x < 0 || e.y < 0 || e.x > w || e.y > h) errors.push(`Edge ${e.x},${e.y}${e.side} is outside the map`);
  }
  return errors;
}
