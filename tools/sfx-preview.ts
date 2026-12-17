import { Sfx } from '../src/audio/sfx';
import type { SfxName } from '../src/game/types';

const NAMES: SfxName[] = [
  'shotgun_fire',
  'shotgun_pump',
  'shell_insert',
  'pistol_fire',
  'smg_fire',
  'dry_fire',
  'weapon_switch',
  'zombie_groan',
  'zombie_attack',
  'zombie_hurt',
  'zombie_death',
  'player_hurt',
  'player_death',
  'pickup_health',
  'pickup_ammo',
  'pickup_armor',
  'door_open',
  'footstep',
  'wave_start',
  'wave_clear',
  'impact_flesh',
  'impact_wall',
  'headshot',
];

const sfx = new Sfx();
sfx.setListener(0, 0, 0);

function el(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node;
}

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener('click', () => {
    // unlock() is idempotent; the first click creates the AudioContext and synthesizes sounds.
    sfx.unlock();
    onClick();
  });
  return b;
}

for (const name of NAMES) {
  el('sounds').append(button(name, () => sfx.play(name)));
}

// Positional tests: source placed relative to the listener at (0,0) facing +x. World y grows
// downward, so +y is the listener's right and -y is its left.
el('positional').append(
  button('left (3,-3)', () => sfx.play('zombie_groan', { x: 3, y: -3 }), 'pos'),
  button('right (3,3)', () => sfx.play('zombie_groan', { x: 3, y: 3 }), 'pos'),
  button('far (16,0)', () => sfx.play('zombie_groan', { x: 16, y: 0 }), 'pos'),
  button('shotgun left (3,-3)', () => sfx.play('shotgun_fire', { x: 3, y: -3 }), 'pos'),
  button('shotgun far (16,0)', () => sfx.play('shotgun_fire', { x: 16, y: 0 }), 'pos'),
);

el('ambience').append(
  button('rain on', () => sfx.setAmbience(1)),
  button('rain off', () => sfx.setAmbience(0)),
  button('volume 0.3', () => sfx.setVolume(0.3)),
  button('volume 0.8', () => sfx.setVolume(0.8)),
);
