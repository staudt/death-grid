import type { LoadedAtlas, WorldSprite } from '../render/sprites';
import type { Player } from './player';

export type PickupKind =
  | 'weapon_revolver'
  | 'weapon_shotgun'
  | 'weapon_smg'
  | 'medkit'
  | 'ammo_shells'
  | 'ammo_9mm'
  | 'armor_vest'
  | 'keycard_red'
  | 'keycard_blue'
  | 'keycard_yellow';

interface Pickup {
  x: number;
  y: number;
  kind: PickupKind;
  phase: number;
  /** Seconds before it can be collected (dropped items). */
  delay: number;
}

export interface PickupEffects {
  /** Returns false if the player can't use it right now (e.g. full health) so it stays. */
  apply(kind: PickupKind): boolean;
}

export class Pickups {
  items: Pickup[] = [];

  spawn(x: number, y: number, kind: PickupKind, delay = 0) {
    this.items.push({ x, y, kind, phase: Math.random() * 6, delay });
  }

  clear() {
    this.items.length = 0;
  }

  update(dt: number, player: Player, fx: PickupEffects) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.phase += dt * 3;
      if (it.delay > 0) {
        it.delay -= dt;
        continue;
      }
      if (Math.hypot(it.x - player.x, it.y - player.y) < 0.55 && fx.apply(it.kind)) this.items.splice(i, 1);
    }
  }

  collectSprites(out: WorldSprite[], atlas: LoadedAtlas | undefined, heights: Record<string, { height: number; fullbright?: boolean }>, floorAt: (x: number, y: number) => number = () => 0) {
    if (!atlas) return;
    for (const it of this.items) {
      const anim = atlas.anims[it.kind];
      if (!anim) continue;
      const frame = anim.frames[0][0];
      // WorldSprite.height is the world size of atlas.refHeight px; convert from this prop's own height.
      const h = heights[it.kind]?.height ?? 0.25;
      out.push({
        x: it.x,
        y: it.y,
        z: floorAt(it.x, it.y) + 0.04 + Math.sin(it.phase) * 0.03,
        height: (h * atlas.refHeight) / atlas.frames[frame].h,
        atlas,
        frame,
        fullbright: heights[it.kind]?.fullbright,
        // gentle pulse so pickups read in the dark
        flash: 0.05 + (Math.sin(it.phase * 1.3) * 0.5 + 0.5) * 0.08,
      });
    }
  }
}
