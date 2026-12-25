import type { WeaponLoadout } from './weapons';

/** What the player brings into a level. Missing fields keep the fresh-run defaults. */
export interface Loadout extends Partial<WeaponLoadout> {
  health?: number;
  armor?: number;
}

export interface Campaign {
  name: string;
  levels: readonly string[];
}

const KEY = 'dg-campaign-carry';

/** Position of a level within the first episode that lists it, or undefined when none does. */
export function campaignStep(episodes: readonly Campaign[], level: string | null) {
  for (const episode of episodes) {
    const index = level === null ? -1 : episode.levels.indexOf(level);
    if (index >= 0) return { episode, index, count: episode.levels.length, next: episode.levels[index + 1] as string | undefined };
  }
  return undefined;
}

/** Remember the loadout for the next level. Only that level will pick it up. */
export function saveCarry(store: Pick<Storage, 'setItem'>, level: string, loadout: Loadout) {
  store.setItem(KEY, JSON.stringify({ level, loadout }));
}

/** Forget any carried loadout, e.g. when a level is picked from the title screen. */
export function clearCarry(store: Pick<Storage, 'removeItem'>) {
  store.removeItem(KEY);
}

/** The loadout carried into `level`, if the previous level was finished with it in view. */
export function readCarry(store: Pick<Storage, 'getItem'>, level: string | null): Loadout | undefined {
  try {
    const carry = JSON.parse(store.getItem(KEY) ?? 'null') as { level?: unknown; loadout?: Loadout } | null;
    if (carry && carry.level === level && carry.loadout && typeof carry.loadout === 'object') return carry.loadout;
  } catch {
    // A damaged record falls back to the level's own loadout.
  }
  return undefined;
}
