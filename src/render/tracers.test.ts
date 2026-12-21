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
