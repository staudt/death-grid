import { describe, expect, it, vi } from 'vitest';
import sheet from '../../tools/sprites/manifests/machete.json';
import type { Input } from '../input/input';
import { Machete } from './machete';
import { Player } from './player';
import type { GameContext } from './types';
import { WEAPON_DEFS } from './weapons';

function setup() {
  const def = WEAPON_DEFS.find(d => d.id === 'machete')!;
  const blade = new Machete();
  const play = vi.fn();
  const ctx = { actors: [], player: new Player(), sfx: { play } } as unknown as GameContext;
  function tick(count: number, pressed = false, guard = false) {
    for (let i = 0; i < count; i++) blade.update(ctx, def, 1 / 120, {
      pressed: () => pressed && i === 0,
      released: () => pressed && i === 0,
      isDown: (key: string) => key === 'aim' && guard,
    } as unknown as Input);
  }
  return { blade, tick, play, ctx, def };
}

describe('machete sequence', () => {
  it('holds the raised chop until release and lets guard cancel it', () => {
    const { blade, ctx, def, play } = setup();
    const input = { pressed: () => true, released: () => false, isDown: (key: string) => key === 'fire' };
    for (let i = 0; i < 60; i++) blade.update(ctx, def, 1 / 60, input as unknown as Input);
    expect(blade.charge).toBe(1);
    expect(blade.pose()).toMatchObject({ anim: 'chop', y: 129 / 400 });
    expect(blade.swinging).toBe(false);
    blade.update(ctx, def, 1 / 60, { ...input, isDown: () => true } as unknown as Input);
    expect(blade.pose().anim).toBe('guard');
    expect(blade.charge).toBe(0);
    blade.update(ctx, def, 1 / 60, {
      pressed: () => false, released: () => true, isDown: () => false,
    } as unknown as Input);
    expect(blade.swinging).toBe(false);
    expect(play).not.toHaveBeenCalled();
  });

  it('requires one click per attack and plays both sweeps before the chop', () => {
    const { blade, tick, play } = setup();
    const changes: string[] = [];
    for (let i = 0; i < 160; i++) {
      tick(1, i === 0 || i === 30 || i === 80);
      const pose = blade.pose();
      if (pose.anim !== changes.at(-1)) changes.push(pose.anim);
    }
    expect(changes).toEqual(['left', 'right', 'chop', 'idle']);
    expect(play).toHaveBeenCalledTimes(3);
  });

  it('matches the 90 ms reference poses at both reversals and the overhead finish', () => {
    const { blade, tick } = setup();
    // X and Y use the reference panel's pixels. Angles are clockwise from vertical.
    const checkpoints = [
      [2, 234, 275, 1.14], [4, 5, 394, 0.18], [7, 345, 210, -1.42],
      [9, 696, 256, -0.88], [12, 431, 129, -0.12], [13, 378, 377, -0.18],
    ];
    const tilt = { '1,1': 0.66, '2,0': -0.05, '1,4': -1.53, '0,2': -0.69, '0,4': 0.42 };
    let elapsed = 0;
    for (const [frame, x, y, angle] of checkpoints) {
      while (elapsed < Math.round(frame * 0.09 * 120)) {
        tick(1, elapsed === 0 || elapsed === 30 || elapsed === 80);
        elapsed++;
      }
      const pose = blade.pose();
      const cells = sheet.anims[pose.anim as keyof typeof sheet.anims].cells[0];
      const key = cells[Math.floor(pose.progress * cells.length)].join(',') as keyof typeof tilt;
      expect(Math.abs((pose.x + 0.5) * 600 - x)).toBeLessThan(12);
      expect(Math.abs(pose.y * 400 - y)).toBeLessThan(14);
      expect(Math.abs(pose.roll + tilt[key] - angle)).toBeLessThan(0.08);
    }
    tick(11);
    expect(blade.pose().y).toBeGreaterThan(1.7);
    tick(80);
    expect(blade.pose().y).toBeCloseTo(346 / 400);
  });

  it('stops after one click and returns to the left sweep after the chain window', () => {
    const { blade, tick, play } = setup();
    const idle = blade.pose();
    tick(84, true);
    expect(blade.pose()).toEqual(idle);
    expect(play).toHaveBeenCalledTimes(1);
    expect(blade.swinging).toBe(false);
    tick(1, true);
    expect(blade.pose().anim).toBe('left');
  });

  it('buffers one follow-up and resets after a pause following the second swing', () => {
    const { blade, tick } = setup();
    tick(30, true);
    tick(20, true);
    expect(blade.pose().anim).toBe('right');
    tick(100);
    expect(blade.swinging).toBe(false);
    tick(1, true);
    expect(blade.pose().anim).toBe('left');
  });

  it('allows a late tap, then guards after recovery and cancels the next request', () => {
    const { blade, tick } = setup();
    tick(75, true);
    expect(blade.swinging).toBe(false);
    tick(1, true);
    expect(blade.pose().anim).toBe('right');
    tick(10, true, true);
    expect(blade.blocking).toBe(false);
    tick(90, false, true);
    expect(blade.pose().anim).toBe('guard');
    tick(1);
    expect(blade.pose().anim).toBe('idle');
  });
});
