import { buildAtlas, type Draw } from './props';

// A hot sodium core surrounded by a cooler corona. Each frame re-strikes the forks.
const arc: Draw = (s, frame, rng) => {
  const core = 8 + Math.sin(frame * Math.PI / 4);
  for (let y = -15; y <= 15; y++) {
    for (let x = -15; x <= 15; x++) {
      const r = Math.hypot(x, y) + rng.range(-0.7, 0.7);
      if (r > core + 2 && ((x + y) % 2 || r > core + 5)) continue;
      s.px(24 + x, 24 + y, r < core - 3 ? [255, 255, 236] : r < core ? [255, 202, 46]
        : r < core + 2 ? [107, 247, 255] : [45, 97, 255]);
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = (i + rng.range(-0.2, 0.2)) * Math.PI * 2 / 7 + frame * 0.23;
    let x = 24 + Math.round(Math.cos(a) * 6);
    let y = 24 + Math.round(Math.sin(a) * 6);
    const length = rng.range(15, 23);
    for (let j = 1; j <= 4; j++) {
      const r = 6 + (length - 6) * j / 4;
      const angle = a + rng.range(-0.28, 0.28);
      const nx = 24 + Math.round(r * Math.cos(angle));
      const ny = 24 + Math.round(r * Math.sin(angle));
      s.line(x, y + 1, nx, ny + 1, [54, 94, 255]);
      s.line(x, y, nx, ny, j < 4 ? [221, 255, 255] : [81, 213, 255]);
      if (j === 3) s.line(x, y, nx + rng.int(-4, 4), ny + rng.int(-4, 4), [73, 191, 255]);
      x = nx;
      y = ny;
    }
  }
};

export function electricAtlas() {
  return buildAtlas('electric', [{ name: 'arc', w: 49, h: 49, ay: 24.5, frames: 8, draw: arc }], 49);
}
