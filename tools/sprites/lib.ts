/**
 * Pure, dependency-free helpers for the sprite extraction tool.
 * Everything here works on plain typed arrays so it can be unit-tested without sharp.
 */

export interface RGBA {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

export interface Mask {
  width: number;
  height: number;
  /** 1 = set, 0 = clear. */
  data: Uint8Array;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type RGB = [number, number, number];

/** Mirror part of a keyed cell, e.g. the legs without swapping weapon hands. */
export function mirrorRegion(img: RGBA, r: Rect): void {
  if (r.x < 0 || r.y < 0 || r.x + r.w > img.width || r.y + r.h > img.height) {
    throw new RangeError('Mirror region outside sprite cell');
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    let left = 4 * (y * img.width + r.x);
    let right = left + 4 * (r.w - 1);
    for (; left < right; left += 4, right -= 4) {
      for (let c = 0; c < 4; c++) {
        const tmp = img.data[left + c];
        img.data[left + c] = img.data[right + c];
        img.data[right + c] = tmp;
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Image basics                                                        */
/* ------------------------------------------------------------------ */

export function createImage(width: number, height: number): RGBA {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function cropImage(img: RGBA, r: Rect): RGBA {
  const out = createImage(r.w, r.h);
  for (let y = 0; y < r.h; y++) {
    const sy = y + r.y;
    if (sy < 0 || sy >= img.height) continue;
    for (let x = 0; x < r.w; x++) {
      const sx = x + r.x;
      if (sx < 0 || sx >= img.width) continue;
      const si = (sy * img.width + sx) * 4;
      const di = (y * r.w + x) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

/** Bounding box of pixels with alpha >= threshold, or null if none. */
export function opaqueBBox(img: RGBA, threshold = 1): Rect | null {
  let x0 = img.width,
    y0 = img.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] >= threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function alphaMask(img: RGBA, threshold = 128): Mask {
  const m: Mask = { width: img.width, height: img.height, data: new Uint8Array(img.width * img.height) };
  for (let i = 0; i < m.data.length; i++) m.data[i] = img.data[i * 4 + 3] >= threshold ? 1 : 0;
  return m;
}

/** Nearest-neighbour resize (used for the manifest `scale` option). */
export function scaleNearest(img: RGBA, scale: number): RGBA {
  if (scale === 1) return img;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = createImage(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) / scale));
      const si = (sy * img.width + sx) * 4;
      const di = (y * w + x) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Background estimation + chroma key                                  */
/* ------------------------------------------------------------------ */

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Estimate the background colour from small patches near the four corners
 * (inset a few px so white grid lines / borders at the very edge are skipped).
 * Per-channel median.
 */
export function estimateBackground(img: RGBA, inset = 5, size = 10): RGB {
  const rs: number[] = [],
    gs: number[] = [],
    bs: number[] = [];
  const xs = [inset, img.width - inset - size];
  const ys = [inset, img.height - inset - size];
  for (const px of xs) {
    for (const py of ys) {
      for (let y = py; y < py + size; y++) {
        for (let x = px; x < px + size; x++) {
          const i = (y * img.width + x) * 4;
          rs.push(img.data[i]);
          gs.push(img.data[i + 1]);
          bs.push(img.data[i + 2]);
        }
      }
    }
  }
  return [median(rs), median(gs), median(bs)];
}

/** "Magenta-ness": how much both R and B exceed G. ~0 for neutral/brown/red/yellow/blue/green. */
export function magentaness(r: number, g: number, b: number): number {
  return Math.min(r, b) - g;
}

/**
 * Which channels define the key colour: channels above the bg's mean are "high".
 * Magenta -> [R,B] high, G low. Green -> G high. Blue -> B high. Works for any saturated flat key.
 */
export type KeySig = [boolean, boolean, boolean];
export const MAGENTA_SIG: KeySig = [true, false, true];
export function keySignature(bg: RGB): KeySig {
  const mean = (bg[0] + bg[1] + bg[2]) / 3;
  return [bg[0] > mean, bg[1] > mean, bg[2] > mean];
}
/** Generalised "key-ness": min of the high channels minus max of the low channels. */
export function keyness(r: number, g: number, b: number, sig: KeySig): number {
  let hi = 255;
  let lo = 0;
  const c = [r, g, b];
  for (let k = 0; k < 3; k++) {
    if (sig[k]) hi = Math.min(hi, c[k]);
    else lo = Math.max(lo, c[k]);
  }
  return hi - lo;
}

export function hueDeg(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export interface KeyOptions {
  /** Fraction of the bg magenta-ness below which a pixel is fully opaque. Default 0.3. */
  opaqueBelow: number;
  /** Fraction of the bg magenta-ness above which a pixel is fully transparent. Default 0.8. */
  transparentAbove: number;
  /** Pixels whose hue differs from the bg hue by more than this are never keyed (e.g. a red sight lens). */
  hueTolerance: number;
  /** After the key, opaque pixels touching transparency get their magenta cast clamped away. */
  despillEdges: boolean;
  /** Output hard 0/255 alpha (pixel-art look). Alpha >= 0.5 is opaque. */
  binaryAlpha: boolean;
}

export const DEFAULT_KEY: KeyOptions = {
  opaqueBelow: 0.3,
  transparentAbove: 0.8,
  hueTolerance: 22,
  despillEdges: true,
  binaryAlpha: true,
};

/**
 * Remove the magenta cast from a colour: cap R and B to (G + slack).
 * Neutral/brown/red/yellow colours (where min(R,B) <= G) are unchanged.
 */
export function despillPixel(r: number, g: number, b: number, slack = 0, sig: KeySig = MAGENTA_SIG): RGB {
  const m = keyness(r, g, b, sig) - slack;
  if (m <= 0) return [r, g, b];
  return [sig[0] ? r - m : r, sig[1] ? g - m : g, sig[2] ? b - m : b];
}

/**
 * Key a single pixel against a background colour.
 * Returns [r, g, b, a]. `a` is 0..255 (soft); partially transparent pixels are
 * un-mixed from the background and despilled so they carry no pink cast.
 */
export function keyPixel(
  r: number,
  g: number,
  b: number,
  bg: RGB,
  opts: Partial<KeyOptions> = {},
): [number, number, number, number] {
  const o = { ...DEFAULT_KEY, ...opts };
  const sig = keySignature(bg);
  const bgM = Math.max(1, keyness(bg[0], bg[1], bg[2], sig));
  const m = keyness(r, g, b, sig);
  let a = 1 - (m - o.opaqueBelow * bgM) / ((o.transparentAbove - o.opaqueBelow) * bgM);
  a = Math.min(1, Math.max(0, a));
  if (a < 1 && m > 0.25 * bgM) {
    // Pixel looks magenta-ish but if its hue is far from the bg hue it is real art (pink/red), keep it.
    const bgHue = hueDeg(bg[0], bg[1], bg[2]);
    if (hueDiff(hueDeg(r, g, b), bgHue) > o.hueTolerance) a = 1;
  }
  if (a <= 0) return [0, 0, 0, 0];
  let cr = r,
    cg = g,
    cb = b;
  if (a < 1) {
    // p = a*c + (1-a)*bg  ->  c = (p - (1-a)*bg) / a
    cr = (r - (1 - a) * bg[0]) / a;
    cg = (g - (1 - a) * bg[1]) / a;
    cb = (b - (1 - a) * bg[2]) / a;
    cr = Math.min(255, Math.max(0, cr));
    cg = Math.min(255, Math.max(0, cg));
    cb = Math.min(255, Math.max(0, cb));
    [cr, cg, cb] = despillPixel(cr, cg, cb, 0, sig);
  }
  return [Math.round(cr), Math.round(cg), Math.round(cb), Math.round(a * 255)];
}

/** Key a whole image. Returns a new RGBA image. */
export function chromaKeyImage(img: RGBA, bg: RGB, opts: Partial<KeyOptions> = {}): RGBA {
  const o = { ...DEFAULT_KEY, ...opts };
  const out = createImage(img.width, img.height);
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    const [r, g, b, a] = keyPixel(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2], bg, o);
    const oa = o.binaryAlpha ? (a >= 128 ? 255 : 0) : a;
    if (oa === 0) continue;
    out.data[i * 4] = r;
    out.data[i * 4 + 1] = g;
    out.data[i * 4 + 2] = b;
    out.data[i * 4 + 3] = oa;
  }
  if (o.despillEdges) despillEdges(out, 2, keySignature(bg));
  return out;
}

/** Clamp the magenta cast on opaque pixels within `radius` px (4-neighbour steps) of a transparent pixel. */
export function despillEdges(img: RGBA, radius: number, sig: KeySig = MAGENTA_SIG): void {
  const { width: w, height: h, data } = img;
  // distance-to-transparent via a small BFS limited by radius
  const dist = new Uint8Array(w * h).fill(255);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] === 0) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const d = dist[i];
    if (d >= radius) continue;
    const x = i % w,
      y = (i / w) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of nb) {
      if (j >= 0 && dist[j] === 255) {
        dist[j] = d + 1;
        queue.push(j);
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (dist[i] > 0 && dist[i] <= radius && data[i * 4 + 3] > 0) {
      const [r, g, b] = despillPixel(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], 6, sig);
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
    }
  }
}

/** Opaque pixels that still look magenta/pink (a residual halo). */
export function countPinkPixels(img: RGBA, minAlpha = 128): number {
  let n = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    if (img.data[i * 4 + 3] < minAlpha) continue;
    const r = img.data[i * 4],
      g = img.data[i * 4 + 1],
      b = img.data[i * 4 + 2];
    if (Math.min(r, b) > 90 && magentaness(r, g, b) > 35) n++;
  }
  return n;
}

/**
 * Halo check: opaque pink pixels within `radius` px of transparency (or the image border).
 * Interior pink (e.g. a red-pink sight lens) is legitimate art and not counted.
 */
export function countHaloPixels(img: RGBA, radius = 2, minAlpha = 128): number {
  const { width: w, height: h, data } = img;
  const clear = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || data[(y * w + x) * 4 + 3] < minAlpha;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < minAlpha) continue;
      if (!(Math.min(data[i], data[i + 2]) > 90 && magentaness(data[i], data[i + 1], data[i + 2]) > 35)) continue;
      let near = false;
      for (let dy = -radius; dy <= radius && !near; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (clear(x + dx, y + dy)) {
            near = true;
            break;
          }
        }
      }
      if (near) n++;
    }
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Connected components                                                */
/* ------------------------------------------------------------------ */

export interface Component {
  id: number;
  x0: number;
  y0: number;
  /** inclusive */
  x1: number;
  y1: number;
  area: number;
}

export interface Labeling {
  width: number;
  height: number;
  /** 0 = background, otherwise component id (1-based, equals index+1 into `components`). */
  labels: Int32Array;
  components: Component[];
}

export function connectedComponents(mask: Mask, eight = true): Labeling {
  const { width: w, height: h } = mask;
  const labels = new Int32Array(w * h);
  const components: Component[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask.data[start] || labels[start]) continue;
    const id = components.length + 1;
    const c: Component = { id, x0: w, y0: h, x1: -1, y1: -1, area: 0 };
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w,
        y = (i / w) | 0;
      c.area++;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!eight && dx !== 0 && dy !== 0)) continue;
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask.data[j] && !labels[j]) {
            labels[j] = id;
            stack.push(j);
          }
        }
      }
    }
    components.push(c);
  }
  return { width: w, height: h, labels, components };
}

export interface ComponentGroup {
  /** Component ids in this group. */
  ids: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  area: number;
}

/** Distance between two inclusive bboxes (0 if they overlap), Chebyshev-style: max of the per-axis gaps. */
export function bboxGap(a: Component | ComponentGroup, b: Component | ComponentGroup): number {
  const gx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) - 1);
  const gy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) - 1);
  return Math.max(gx, gy);
}

/** Merge components whose bboxes are closer than `gap` px. Returns groups sorted left-to-right. */
export function mergeComponents(components: Component[], gap: number): ComponentGroup[] {
  const groups: ComponentGroup[] = components.map((c) => ({
    ids: [c.id],
    x0: c.x0,
    y0: c.y0,
    x1: c.x1,
    y1: c.y1,
    area: c.area,
  }));
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (bboxGap(groups[i], groups[j]) < gap) {
          const a = groups[i],
            b = groups[j];
          a.ids.push(...b.ids);
          a.x0 = Math.min(a.x0, b.x0);
          a.y0 = Math.min(a.y0, b.y0);
          a.x1 = Math.max(a.x1, b.x1);
          a.y1 = Math.max(a.y1, b.y1);
          a.area += b.area;
          groups.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return groups.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
}

/** Copy only the pixels belonging to `ids` out of `img` (cropped to bbox); everything else transparent. */
export function extractGroup(img: RGBA, lab: Labeling, group: ComponentGroup): RGBA {
  const w = group.x1 - group.x0 + 1,
    h = group.y1 - group.y0 + 1;
  const out = createImage(w, h);
  const idSet = new Set(group.ids);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y + group.y0) * img.width + (x + group.x0);
      if (!idSet.has(lab.labels[si])) continue;
      const di = (y * w + x) * 4;
      out.data[di] = img.data[si * 4];
      out.data[di + 1] = img.data[si * 4 + 1];
      out.data[di + 2] = img.data[si * 4 + 2];
      out.data[di + 3] = img.data[si * 4 + 3];
    }
  }
  return out;
}

/** Remove components with fewer than `minArea` pixels from an image (sets alpha to 0). Returns removed pixel count. */
export function removeSmallComponents(img: RGBA, minArea: number): number {
  const lab = connectedComponents(alphaMask(img, 1), true);
  const small = new Set(lab.components.filter((c) => c.area < minArea).map((c) => c.id));
  if (small.size === 0) return 0;
  let n = 0;
  for (let i = 0; i < lab.labels.length; i++) {
    if (small.has(lab.labels[i])) {
      img.data[i * 4 + 3] = 0;
      n++;
    }
  }
  return n;
}

/** Whether a pixel looks like near-white label text. */
export function isWhitish(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  return min > 150 && max - min < 70;
}

/** A small component made mostly of whitish pixels is label text, not art. */
export function isLabelComponent(img: RGBA, lab: Labeling, c: Component, maxArea = 700, minWhiteFrac = 0.3): boolean {
  if (c.area > maxArea) return false;
  let white = 0;
  for (let y = c.y0; y <= c.y1; y++) {
    for (let x = c.x0; x <= c.x1; x++) {
      const i = y * img.width + x;
      if (lab.labels[i] !== c.id) continue;
      if (isWhitish(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])) white++;
    }
  }
  return white / c.area >= minWhiteFrac;
}

/** Find runs of rows with any content, bridging gaps shorter than `minGap`. Inclusive ranges. */
export function findRuns(profile: ArrayLike<number>, minGap: number, minTotal = 1): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1,
    last = -1,
    total = 0;
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] > 0) {
      if (start < 0) {
        start = i;
        total = 0;
      } else if (i - last > minGap) {
        if (total >= minTotal) runs.push([start, last]);
        start = i;
        total = 0;
      }
      last = i;
      total += profile[i];
    }
  }
  if (start >= 0 && total >= minTotal) runs.push([start, last]);
  return runs;
}

/* ------------------------------------------------------------------ */
/* Anchors                                                             */
/* ------------------------------------------------------------------ */

/**
 * Feet anchor for a (trimmed) world sprite: ax = horizontal centre of the opaque pixels in the bottom
 * `bottomFrac` of the figure, ay = bottom-most opaque row. Coordinates relative to the image's top-left.
 */
export function feetAnchor(img: RGBA, bottomFrac = 0.06): { ax: number; ay: number } {
  const bb = opaqueBBox(img);
  if (!bb) return { ax: 0, ay: 0 };
  const ay = bb.y + bb.h - 1;
  const rows = Math.max(3, Math.round(bb.h * bottomFrac));
  let minX = img.width,
    maxX = -1;
  for (let y = Math.max(bb.y, ay - rows + 1); y <= ay; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] >= 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  if (maxX < 0) return { ax: Math.round(bb.x + bb.w / 2), ay };
  return { ax: Math.round((minX + maxX) / 2), ay };
}

/**
 * Median x of opaque pixels in the torso/head band (10%..50% of the figure height).
 * Barely moves during a walk cycle (unlike the feet), so it is a good reference for body jitter.
 */
export function torsoCenterX(img: RGBA): number {
  const bb = opaqueBBox(img);
  if (!bb) return 0;
  const y0 = bb.y + Math.floor(bb.h * 0.1),
    y1 = bb.y + Math.floor(bb.h * 0.5);
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 128) xs.push(x);
  }
  xs.sort((a, b) => a - b);
  return xs.length ? xs[xs.length >> 1] : Math.round(bb.x + bb.w / 2);
}

/** Horizontal centre of the whole opaque silhouette (alternative, more stable for side views). */
export function bodyCenterX(img: RGBA): number {
  const bb = opaqueBBox(img);
  return bb ? Math.round(bb.x + bb.w / 2) : 0;
}

/** Bright yellow/orange muzzle-flash pixels (excluded from alignment). */
export function isFlashPixel(r: number, g: number, b: number): boolean {
  return r > 200 && g > 110 && b < 170 && r - b > 70 && g - b > 20;
}

/** Mask of opaque, non-flash pixels. */
export function alignMask(img: RGBA, ignoreFlash = true): Mask {
  const m: Mask = { width: img.width, height: img.height, data: new Uint8Array(img.width * img.height) };
  for (let i = 0; i < m.data.length; i++) {
    if (img.data[i * 4 + 3] < 128) continue;
    if (ignoreFlash && isFlashPixel(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])) continue;
    m.data[i] = 1;
  }
  return m;
}

export interface OffsetResult {
  dx: number;
  dy: number;
  /** IoU of the aligned masks, 0..1. */
  score: number;
}

/**
 * Find the translation (dx, dy), |d| <= radius, to apply to `cand` so its mask best overlaps `ref`
 * (maximum IoU). Both masks are first placed so that their anchors coincide (refAnchor/candAnchor
 * are in each mask's own pixel coordinates). Ties prefer the smallest displacement.
 * Coarse (stride 2) then fine (stride 1) search.
 */
export function findBestOffset(
  ref: Mask,
  cand: Mask,
  refAnchor: { x: number; y: number },
  candAnchor: { x: number; y: number },
  radius: number,
): OffsetResult {
  const refArea = ref.data.reduce((s, v) => s + v, 0);
  const candPts: number[] = []; // flat x,y pairs
  for (let y = 0; y < cand.height; y++) {
    for (let x = 0; x < cand.width; x++) if (cand.data[y * cand.width + x]) candPts.push(x, y);
  }
  const candArea = candPts.length / 2;
  const baseX = refAnchor.x - candAnchor.x;
  const baseY = refAnchor.y - candAnchor.y;

  const iou = (dx: number, dy: number, stride: number): number => {
    let inter = 0,
      n = 0;
    for (let k = 0; k < candPts.length; k += 2) {
      const cx = candPts[k],
        cy = candPts[k + 1];
      if (stride > 1 && (cx % stride !== 0 || cy % stride !== 0)) continue;
      n++;
      const rx = cx + baseX + dx,
        ry = cy + baseY + dy;
      if (rx >= 0 && ry >= 0 && rx < ref.width && ry < ref.height && ref.data[ry * ref.width + rx]) inter++;
    }
    const f = stride * stride;
    const refN = refArea / f;
    const union = refN + n - inter;
    return union > 0 ? inter / union : 0;
  };

  const better = (s: number, dx: number, dy: number, best: OffsetResult): boolean =>
    s > best.score + 1e-9 || (Math.abs(s - best.score) <= 1e-9 && Math.hypot(dx, dy) < Math.hypot(best.dx, best.dy));

  let best: OffsetResult = { dx: 0, dy: 0, score: -1 };
  if (candArea === 0 || refArea === 0) return { dx: 0, dy: 0, score: 0 };
  const stride = candArea > 400 ? 2 : 1;
  for (let dy = -radius; dy <= radius; dy += stride) {
    for (let dx = -radius; dx <= radius; dx += stride) {
      const s = iou(dx, dy, stride);
      if (better(s, dx, dy, best)) best = { dx, dy, score: s };
    }
  }
  if (stride > 1) {
    const c = best;
    best = { dx: c.dx, dy: c.dy, score: -1 };
    for (let dy = c.dy - stride; dy <= c.dy + stride; dy++) {
      for (let dx = c.dx - stride; dx <= c.dx + stride; dx++) {
        if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
        const s = iou(dx, dy, 1);
        if (better(s, dx, dy, best)) best = { dx, dy, score: s };
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Packing                                                             */
/* ------------------------------------------------------------------ */

export interface PackResult {
  width: number;
  height: number;
  /** Top-left position of each input rect (same order as input). */
  positions: Array<{ x: number; y: number }>;
}

/** Simple shelf packer (tallest first). `padding` px of empty space around every rect. */
export function shelfPack(sizes: Array<{ w: number; h: number }>, padding = 1, maxWidth?: number): PackResult {
  const totalArea = sizes.reduce((s, r) => s + (r.w + padding) * (r.h + padding), 0);
  const widest = sizes.reduce((m, r) => Math.max(m, r.w), 0) + padding * 2;
  const target = maxWidth ?? Math.max(widest, Math.ceil(Math.sqrt(totalArea * 1.25)));
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || sizes[b].w - sizes[a].w);
  const positions = new Array<{ x: number; y: number }>(sizes.length);
  let x = padding,
    y = padding,
    shelfH = 0,
    usedW = 0;
  for (const i of order) {
    const { w, h } = sizes[i];
    if (x + w + padding > target && x > padding) {
      y += shelfH + padding;
      x = padding;
      shelfH = 0;
    }
    positions[i] = { x, y };
    x += w + padding;
    shelfH = Math.max(shelfH, h);
    usedW = Math.max(usedW, x);
  }
  return { width: usedW, height: y + shelfH + padding, positions };
}

/* ------------------------------------------------------------------ */
/* Drawing helpers for debug images                                    */
/* ------------------------------------------------------------------ */

export function fillChecker(img: RGBA, size = 8, a: RGB = [120, 120, 120], b: RGB = [138, 138, 138]): void {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const c = ((x / size) | 0) + ((y / size) | 0);
      const col = c % 2 === 0 ? a : b;
      const i = (y * img.width + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
}

/** Alpha-composite `src` onto `dst` at (ox, oy) with global opacity. */
export function blit(dst: RGBA, src: RGBA, ox: number, oy: number, opacity = 1): void {
  for (let y = 0; y < src.height; y++) {
    const dy = y + oy;
    if (dy < 0 || dy >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const dx = x + ox;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (y * src.width + x) * 4;
      const a = (src.data[si + 3] / 255) * opacity;
      if (a <= 0) continue;
      const di = (dy * dst.width + dx) * 4;
      for (let c = 0; c < 3; c++) dst.data[di + c] = Math.round(src.data[si + c] * a + dst.data[di + c] * (1 - a));
      dst.data[di + 3] = 255;
    }
  }
}

export function strokeRect(img: RGBA, r: Rect, color: RGB): void {
  const put = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const i = (y * img.width + x) * 4;
    img.data[i] = color[0];
    img.data[i + 1] = color[1];
    img.data[i + 2] = color[2];
    img.data[i + 3] = 255;
  };
  for (let x = r.x; x < r.x + r.w; x++) {
    put(x, r.y);
    put(x, r.y + r.h - 1);
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    put(r.x, y);
    put(r.x + r.w - 1, y);
  }
}

export function drawCross(img: RGBA, cx: number, cy: number, arm: number, color: RGB): void {
  for (let d = -arm; d <= arm; d++) {
    for (const [x, y] of [
      [cx + d, cy],
      [cx, cy + d],
    ]) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * 4;
      img.data[i] = color[0];
      img.data[i + 1] = color[1];
      img.data[i + 2] = color[2];
      img.data[i + 3] = 255;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Manifest types                                                      */
/* ------------------------------------------------------------------ */

export interface GridAnim {
  fps: number;
  loop: boolean;
  /** Row indices, one per frame (used together with dirCols). */
  rows?: number[];
  /** Column index for each direction (used together with rows). */
  dirCols?: number[];
  /** Explicit cells: cells[direction][frame] = [col, row]. Overrides rows/dirCols. */
  cells?: Array<Array<[number, number]>>;
}

export interface BandAnim {
  anim: string;
  count: number;
  fps: number;
  loop: boolean;
  /** Viewmodel only: refine offset by mask correlation (default true). Disable for anims with intentional motion. */
  align?: boolean;
}

export interface Manifest {
  /** Four-column profile and rear sheet. Pose numbers 0–7 repeat two rows below. */
  views?: {
    source: string;
    scale: number;
    poses: Record<string, number[]>;
    cellAdjustments?: Manifest['cellAdjustments'];
  };
  /** Source PNG, relative to the repo root. */
  source: string;
  /** Alternate viewmodel cells with explicit anchors for a moving weapon. */
  poseSheet?: {
    source: string;
    cols: number;
    rows: number;
    inset: number;
    scale: number;
    poses: Record<string, { frame: number; cell: number; ax: number; ay: number }[]>;
  };
  /** Output name -> public/sprites/<name>.png/json */
  name: string;
  mode: 'grid' | 'bands';
  anchor: 'feet' | 'viewmodel';
  directions: number;
  scale?: number;
  /** Chroma-key overrides. */
  key?: Partial<KeyOptions>;
  /** Fix the key color when appended rows change the corner samples. */
  keyColor?: RGB;
  /** Use the sheet's own transparency instead of chroma keying. */
  sourceAlpha?: boolean;
  /** Extra rows from a grid with the same column count and cell proportions. */
  appendSheet?: string | string[];
  grid?: {
    cols: number;
    rows: number;
    inset?: number;
    minComponentArea?: number;
    /** Optional pixel positions of the gaps between adjacent columns. */
    splits?: number[];
  };
  /** "col,row" overrides. Bounds are source columns, mirror is cell-local, lift is in output pixels. */
  cellAdjustments?: Record<string, {
    anchorX?: number;
    anchorY?: number;
    columns?: [number, number];
    minComponentArea?: number;
    mirror?: Rect;
    lift?: number;
  }>;
  anims?: Record<string, GridAnim>;
  /** bands[bandIndex] = ordered anims that live in that band, left to right. */
  bands?: BandAnim[][];
  /** Merge components closer than this many px into one frame (bands mode). Default 20. */
  mergeGap?: number;
  /** Viewmodel alignment search radius in px. Default 30. */
  alignRadius?: number;
  /** Feet anchor: "feet" uses the bottom strip centre (default), "body" uses the silhouette centre. */
  anchorX?: 'feet' | 'body' | 'torso';
}
