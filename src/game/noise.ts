/**
 * Sounds that enemies can hear. Each radius is in tiles: an enemy with line of sight to the
 * source hears it within the radius. Walls muffle it (see `ZombieManager.hear`).
 */
export const NOISE = {
  stepCrouch: 0.8,
  stepWalk: 3,
  stepSprint: 7,
  land: 4,
  macheteSwing: 1.5,
  macheteHit: 3,
  kick: 3,
  revolver: 20,
  shotgun: 24,
  smg: 16,
  bulletImpact: 4,
  glassBreak: 10,
  door: 4,
  shout: 10,
  enemyHurt: 5,
  enemyDeath: 6,
  minigun: 22,
  orbImpact: 6,
  /** Reserved for explosive props. */
  explosion: 30,
} as const;

export interface Noise {
  x: number;
  y: number;
  radius: number;
  /** The player made it. Path distance through the player flow field decides muffling. */
  fromPlayer?: boolean;
  /** Where the player was last seen, carried by an enemy's shout. */
  knownX?: number;
  knownY?: number;
}
