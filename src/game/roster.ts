export const ENEMY_NAMES = ['possessed', 'sprinter', 'electrician', 'bruiser'] as const;
export type EnemyName = typeof ENEMY_NAMES[number];

export function isEnemy(name: unknown): name is EnemyName {
  return ENEMY_NAMES.some(id => id === name);
}
