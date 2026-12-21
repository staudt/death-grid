import { describe, expect, it } from 'vitest';
import { Tracers } from './tracers';
import { View } from './view';

function scene() {
  const v = new View(100, 60);
  v.F = 50;
  v.horizon = 30;
  v.depth.fill(100);
  return { v, tracers: new Tracers() };
}

describe('bullet tracers', () => {
  it('tapers from a bright core to a soft glow and clips each side independently', () => {
    const v = new View(640, 360);
    v.F = 300;
    v.horizon = 180;
    v.depth.fill(100);
    const tracers = new Tracers();
    tracers.add(5, 0, 1.5, 5, 0, -0.5, 'round');
    const center = 170 * v.W + 320;
    v.depth[center - 1] = 2;
    tracers.update(0.015);
    tracers.render(v);
    expect(v.buf[center - 1]).toBe(0);
    expect(v.buf[center] & 255).toBeGreaterThan(v.buf[center + 1] & 255);
    expect(v.buf[center + 1] & 255).toBeGreaterThan(v.buf[center + 2] & 255);
    expect(v.buf[center + 2] & 255).toBeGreaterThan(0);
    expect(v.buf[center + 4] & 255).toBeLessThan(15);
    expect(v.buf[center + 5]).toBe(0);
  });

  it('moves the bright tip toward the endpoint and leaves no pixels after expiry', () => {
    const { v, tracers } = scene();
    tracers.add(5, -3, 0.5, 5, 3, 0.5, 'round');
    tracers.update(0.015);
    tracers.render(v);
    const row = v.buf.subarray(3000, 3100);
    expect(row[20]).toBeTruthy();
    expect(row[46] & 255).toBeGreaterThan(row[20] & 255);
    expect(row[47]).toBe(0);
    v.buf.fill(0);
    tracers.update(0.025);
    tracers.render(v);
    expect(row[46]).toBe(0);
    expect(row[80] & 255).toBeLessThan(255);
    expect(row[80]).toBeTruthy();
    expect(row[81]).toBe(0);
    v.buf.fill(0);
    tracers.update(0.02);
    tracers.render(v);
    expect(v.buf.some(Boolean)).toBe(false);
  });

  it('clips incoming rounds at the camera and tests cover without writing depth', () => {
    const { v, tracers } = scene();
    tracers.add(1, 0.05, 0.5, -1, 0.05, 0.5, 'incoming');
    tracers.update(0.02);
    v.depth[3055] = 0.25;
    tracers.render(v);
    expect(v.buf[3055]).toBe(0);
    expect(v.buf[3060]).toBeTruthy();
    expect(v.depth[3060]).toBe(100);
    expect(v.buf[3076]).toBe(0);
    expect(v.buf[3040]).toBe(0);
  });
});
