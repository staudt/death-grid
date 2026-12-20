import { describe, expect, it } from 'vitest';
import {
  alignMask,
  chromaKeyImage,
  connectedComponents,
  countHaloPixels,
  createImage,
  despillPixel,
  estimateBackground,
  extractGroup,
  feetAnchor,
  findBestOffset,
  findRuns,
  isLabelComponent,
  keyPixel,
  mergeComponents,
  mirrorRegion,
  shelfPack,
  type Mask,
  type RGB,
  type RGBA,
} from './lib';

const BG: RGB = [250, 2, 250];

it('mirrors only the selected leg pixels, including alpha', () => {
  const img = createImage(5, 2);
  img.data.set(Array.from({ length: 40 }, (_, i) => i));
  const before = img.data.slice();
  mirrorRegion(img, { x: 1, y: 1, w: 3, h: 1 });
  expect([...img.data]).toEqual([
    ...before.slice(0, 24), ...before.slice(32, 36), ...before.slice(28, 32),
    ...before.slice(24, 28), ...before.slice(36),
  ]);
});

function maskFrom(rows: string[]): Mask {
  const h = rows.length,
    w = rows[0].length;
  const m: Mask = { width: w, height: h, data: new Uint8Array(w * h) };
  rows.forEach((row, y) => [...row].forEach((c, x) => (m.data[y * w + x] = c === '#' ? 1 : 0)));
  return m;
}

function solidImage(w: number, h: number, c: RGB): RGBA {
  const img = createImage(w, h);
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  return img;
}

function setPx(img: RGBA, x: number, y: number, c: RGB): void {
  const i = (y * img.width + x) * 4;
  img.data[i] = c[0];
  img.data[i + 1] = c[1];
  img.data[i + 2] = c[2];
  img.data[i + 3] = 255;
}

describe('chroma key', () => {
  it('keys the background colour to alpha 0', () => {
    expect(keyPixel(250, 2, 250, BG)[3]).toBe(0);
    // noisy background
    expect(keyPixel(243, 6, 255, BG)[3]).toBe(0);
  });

  it('keeps a dark pixel opaque and unchanged', () => {
    expect(keyPixel(20, 15, 18, BG)).toEqual([20, 15, 18, 255]);
  });

  it('keeps a red (non-magenta) sprite colour opaque', () => {
    const [r, g, b, a] = keyPixel(210, 30, 60, BG);
    expect(a).toBe(255);
    expect([r, g, b]).toEqual([210, 30, 60]);
  });

  it('gives a 50/50 edge pixel partial alpha and removes the magenta cast', () => {
    // 50% blend of near-black (20,20,20) and the background
    const p: RGB = [135, 11, 135];
    const [r, g, b, a] = keyPixel(p[0], p[1], p[2], BG);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    // no pink cast left: R and B do not exceed G by more than a few levels
    expect(Math.min(r, b) - g).toBeLessThanOrEqual(2);
  });

  it('despillPixel only touches colours where both R and B exceed G', () => {
    expect(despillPixel(200, 150, 100)).toEqual([200, 150, 100]);
    expect(despillPixel(200, 40, 180)).toEqual([60, 40, 40]);
  });

  it('chromaKeyImage: binary alpha, edge pixels are not pink', () => {
    const img = solidImage(8, 8, BG);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) setPx(img, x, y, [30, 25, 20]);
    // anti-aliased rim: 50% blends on the left column
    for (let y = 2; y < 6; y++) setPx(img, 1, y, [140, 12, 135]);
    const out = chromaKeyImage(img, BG);
    expect(out.data[(0 * 8 + 0) * 4 + 3]).toBe(0);
    expect(out.data[(3 * 8 + 3) * 4 + 3]).toBe(255);
    for (let i = 0; i < 64; i++) expect([0, 255]).toContain(out.data[i * 4 + 3]);
    expect(countHaloPixels(out)).toBe(0);
  });

  it('estimates the background from the corners (median)', () => {
    const img = solidImage(64, 64, [197, 2, 162]);
    // contaminate one corner with a white grid line
    for (let y = 0; y < 64; y++) setPx(img, 5, y, [255, 255, 255]);
    expect(estimateBackground(img)).toEqual([197, 2, 162]);
  });
});

describe('connected components + merge', () => {
  const m = maskFrom([
    '##........####',
    '##........####',
    '..............',
    '.....##.......',
    '.....##...#...',
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '#.............',
  ]);

  it('finds components with bboxes and areas', () => {
    const lab = connectedComponents(m);
    expect(lab.components).toHaveLength(5);
    const big = lab.components.find((c) => c.area === 8)!;
    expect(big).toMatchObject({ x0: 10, y0: 0, x1: 13, y1: 1 });
  });

  it('uses 8-connectivity (diagonals join)', () => {
    const d = maskFrom(['#.', '.#']);
    expect(connectedComponents(d, true).components).toHaveLength(1);
    expect(connectedComponents(d, false).components).toHaveLength(2);
  });

  it('merges components closer than the gap and keeps far ones apart', () => {
    const lab = connectedComponents(m);
    const groups = mergeComponents(lab.components, 4);
    // gap 4 merges everything except the lone pixel at (0,10), >4px below the merged cluster
    expect(groups).toHaveLength(2);
    const lone = groups.find((g) => g.area === 1 && g.y0 === 10)!;
    expect(lone).toBeDefined();
    const cluster = groups.find((g) => g !== lone)!;
    expect(cluster.ids.length).toBe(4);
    expect(cluster).toMatchObject({ x0: 0, y0: 0, x1: 13, y1: 4 });
  });

  it('does not merge when the gap is large', () => {
    const lab = connectedComponents(m);
    expect(mergeComponents(lab.components, 1)).toHaveLength(5);
  });

  it('extractGroup copies only the pixels of the group', () => {
    const img = solidImage(14, 7, [10, 20, 30]);
    const lab = connectedComponents(m);
    const g = mergeComponents(lab.components, 1).find((x) => x.area === 8)!;
    const out = extractGroup(img, lab, g);
    expect(out.width).toBe(4);
    expect(out.height).toBe(2);
    expect(out.data[3]).toBe(255);
  });

  it('classifies small whitish components as label text', () => {
    const img = solidImage(10, 10, BG);
    setPx(img, 2, 2, [255, 255, 255]);
    setPx(img, 3, 2, [250, 250, 250]);
    setPx(img, 7, 7, [20, 20, 20]);
    const keyed = chromaKeyImage(img, BG);
    const lab = connectedComponents({
      width: 10,
      height: 10,
      data: Uint8Array.from({ length: 100 }, (_, i) => (keyed.data[i * 4 + 3] ? 1 : 0)),
    });
    const white = lab.components.find((c) => c.x0 === 2)!;
    const dark = lab.components.find((c) => c.x0 === 7)!;
    expect(isLabelComponent(keyed, lab, white)).toBe(true);
    expect(isLabelComponent(keyed, lab, dark)).toBe(false);
  });

  it('findRuns bridges small gaps', () => {
    const profile = [0, 3, 2, 0, 0, 4, 0, 0, 0, 0, 0, 1, 5, 0];
    expect(findRuns(profile, 3)).toEqual([
      [1, 5],
      [11, 12],
    ]);
  });
});

describe('alignment (cross-correlation)', () => {
  function blob(w: number, h: number, x: number, y: number, bw: number, bh: number): Mask {
    const m: Mask = { width: w, height: h, data: new Uint8Array(w * h) };
    for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) m.data[j * w + i] = 1;
    // an asymmetric notch so the match is unique
    m.data[(y + 1) * w + (x + bw - 1)] = 0;
    m.data[(y + 2) * w + (x + bw - 1)] = 0;
    m.data[(y + bh - 1) * w + x] = 0;
    return m;
  }

  it('recovers a known shift', () => {
    const ref = blob(80, 60, 20, 15, 30, 20);
    const cand = blob(80, 60, 20 + 7, 15 - 4, 30, 20); // cand is ref shifted by (+7, -4)
    const r = findBestOffset(ref, cand, { x: 0, y: 0 }, { x: 0, y: 0 }, 15);
    expect(r.dx).toBe(-7);
    expect(r.dy).toBe(4);
    expect(r.score).toBeCloseTo(1, 5);
  });

  it('accounts for the anchors when placing masks', () => {
    const ref = blob(80, 60, 20, 15, 30, 20);
    // candidate cropped to its bbox: anchor at its top-left (0,0) vs ref anchor at the ref top-left (20,15)
    const crop: Mask = { width: 30, height: 20, data: new Uint8Array(30 * 20) };
    for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) crop.data[y * 30 + x] = ref.data[(y + 15) * 80 + x + 20];
    const r = findBestOffset(ref, crop, { x: 20, y: 15 }, { x: 0, y: 0 }, 10);
    expect(r).toMatchObject({ dx: 0, dy: 0 });
    expect(r.score).toBeCloseTo(1, 5);
    // now declare the candidate anchor 3px off -> expect compensation of +3,+2
    const r2 = findBestOffset(ref, crop, { x: 20, y: 15 }, { x: 3, y: 2 }, 10);
    expect(r2.dx).toBe(3);
    expect(r2.dy).toBe(2);
  });

  it('alignMask ignores yellow muzzle-flash pixels', () => {
    const img = solidImage(2, 1, [30, 30, 30]);
    setPx(img, 1, 0, [255, 220, 60]);
    expect(Array.from(alignMask(img).data)).toEqual([1, 0]);
    expect(Array.from(alignMask(img, false).data)).toEqual([1, 1]);
  });
});

describe('anchors and packing', () => {
  it('feetAnchor: bottom row and centre of the bottom strip', () => {
    const img = createImage(20, 30);
    for (let y = 0; y < 30; y++) for (let x = 5; x < 9; x++) setPx(img, x, y, [50, 40, 30]); // torso at left
    for (let y = 27; y < 30; y++) for (let x = 12; x < 16; x++) setPx(img, x, y, [50, 40, 30]); // foot
    const a = feetAnchor(img);
    expect(a.ay).toBe(29);
    // bottom strip contains x=5..8 and 12..15 -> centre 10
    expect(a.ax).toBe(10);
  });

  it('shelfPack: no overlaps, inside bounds, honours padding', () => {
    const sizes = [
      { w: 30, h: 40 },
      { w: 20, h: 50 },
      { w: 60, h: 10 },
      { w: 25, h: 25 },
      { w: 25, h: 25 },
    ];
    const p = shelfPack(sizes, 1);
    p.positions.forEach((pos, i) => {
      expect(pos.x).toBeGreaterThanOrEqual(1);
      expect(pos.y).toBeGreaterThanOrEqual(1);
      expect(pos.x + sizes[i].w + 1).toBeLessThanOrEqual(p.width);
      expect(pos.y + sizes[i].h + 1).toBeLessThanOrEqual(p.height);
      p.positions.forEach((q, j) => {
        if (j <= i) return;
        const sep =
          pos.x + sizes[i].w + 1 <= q.x ||
          q.x + sizes[j].w + 1 <= pos.x ||
          pos.y + sizes[i].h + 1 <= q.y ||
          q.y + sizes[j].h + 1 <= pos.y;
        expect(sep).toBe(true);
      });
    });
  });
});

describe('generic key colour', () => {
  it('keys a flat green background and keeps red/skin art opaque', async () => {
    const { keyPixel: kp } = await import('./lib');
    const G: [number, number, number] = [0, 255, 0];
    expect(kp(5, 250, 8, G)[3]).toBe(0);
    expect(kp(200, 40, 40, G)[3]).toBe(255);
    expect(kp(220, 170, 140, G)[3]).toBe(255);
    // greenish edge gets despilled (G capped to max(R,B))
    const [r, g, b, a] = kp(90, 200, 80, G);
    if (a > 0) expect(g).toBeLessThanOrEqual(Math.max(r, b) + 1);
  });
});
