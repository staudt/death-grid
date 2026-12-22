import { NOISE } from './noise';
import type { Actor, GameContext, HitInfo } from './types';

interface Contact {
  actor: Actor;
  distance: number;
  x: number;
  y: number;
  z: number;
  hit: HitInfo;
}

export function macheteHit(ctx: GameContext, attack: 'left' | 'right' | 'chop', damage: number, range: number, force: number, pitchScale = 1, macheteDropChance?: number) {
  const { player, map, actors, effects, sfx, hud } = ctx;
  const chop = attack === 'chop';
  const halfArc = chop ? Math.PI / 12 : Math.PI / 3;
  const eye = player.eyeZ();
  const facingX = Math.cos(player.angle);
  const facingY = Math.sin(player.angle);
  const contacts: Contact[] = [];

  for (const actor of actors) {
    if (!actor.alive) continue;
    const dx = actor.x - player.x;
    const dy = actor.y - player.y;
    const forward = dx * facingX + dy * facingY;
    if (forward < 0) continue;
    const angle = Math.atan2(dy * facingX - dx * facingY, forward);
    const ray = Math.min(halfArc, Math.max(-halfArc, angle)) + player.angle;
    const dirX = Math.cos(ray);
    const dirY = Math.sin(ray);
    const lateral = dx * dirY - dy * dirX;
    const radiusSquared = actor.radius ** 2;
    if (lateral ** 2 > radiusSquared) continue;
    const distance = Math.max(0, dx * dirX + dy * dirY - Math.sqrt(radiusSquared - lateral ** 2));
    if (distance > range) continue;

    const feet = (actor.z ?? 0) + (actor.lift ?? 0);
    const top = feet + (actor.hitHeight ?? actor.height);
    const aimHeight = eye + player.pitch * pitchScale * distance;
    const low = Math.max(feet, aimHeight - (chop ? 0.55 : 0.24));
    const high = Math.min(top, aimHeight + (chop ? 0.18 : 0.08));
    if (low >= high) continue;
    const z = (low + high) / 2;
    const x = player.x + dirX * distance;
    const y = player.y + dirY * distance;
    if (map.reachBlocked(player.x, player.y, x, y, z) ||
        !map.lineOfSight(player.x, player.y, x, y, z, z)) continue;

    contacts.push({
      actor, distance, x, y, z,
      hit: { z: (z - feet) / actor.height, force, dirX, dirY, macheteDropChance, melee: true },
    });
  }

  contacts.sort((a, b) => a.distance - b.distance);
  let hitAny = false;
  let killed = false;
  let headshot = false;
  for (const contact of contacts) {
    const { actor, x, y, z, hit } = contact;
    if (!actor.alive) continue;
    // A sneak attack gets the same strong marker as a headshot.
    const head = actor.hitZone?.(hit.z) === 'head' || actor.unaware === true;
    killed = actor.hurt(damage, hit) || killed;
    headshot ||= head;
    effects.blood(x, y, z, hit.dirX, hit.dirY, head ? 10 : 5);
    if (!hitAny) sfx.play('impact_flesh', { x, y });
    hitAny = true;
    if (chop) break;
  }

  if (hitAny) {
    ctx.noise?.({ x: player.x, y: player.y, radius: NOISE.macheteHit, fromPlayer: true });
    hud.hitMarker(killed, headshot);
    ctx.shake(chop ? 0.22 : 0.16);
  }
}
