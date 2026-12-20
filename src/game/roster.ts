const enemies = ['possessed', 'sprinter', 'electrician', 'bruiser'] as const;
export type EnemyName = typeof enemies[number];

export function isEnemy(name: unknown): name is EnemyName {
  return enemies.some(id => id === name);
}
