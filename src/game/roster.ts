import type { ZombieKind } from './zombie';

const specials = ['possessed', 'sprinter', 'electrician', 'bruiser'] as const;
export type Special = typeof specials[number];
export type EnemyName = ZombieKind | Special;

export function isSpecial(name: unknown): name is Special {
  return specials.some(id => id === name);
}

export function isEnemy(name: unknown): name is EnemyName {
  return name === 'walker' || name === 'runner' || name === 'brute' || isSpecial(name);
}
