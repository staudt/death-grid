/**
 * Sprite sheet extraction tool.
 *
 *   npm run sprites                 # every manifest in tools/sprites/manifests
 *   npm run sprites -- props       # one manifest (name or path)
 *
 * Reads a manifest + the concept PNG, chroma-keys the magenta background, splits the sheet into
 * frames (grid or horizontal bands), computes anchors and writes:
 *   public/sprites/<name>.png + .json     (SpriteAtlas, see src/assets/atlas.ts)
 *   tools/sprites/out/<name>-debug.png    (contact sheet, gitignored)
 *   tools/sprites/out/<name>-overlay-*.png
 */
import sharp from 'sharp';
import { extractHud, itemArt } from './hud';
import { addRearSight, shotgunSights } from './shotgun';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AtlasAnim, AtlasFrame, SpriteAtlas } from '../../src/assets/atlas';
import {
  alignMask,
  alphaMask,
  bodyCenterX,
  blit,
  chromaKeyImage,
  connectedComponents,
  countHaloPixels,
  countPinkPixels,
  createImage,
  cropImage,
  drawCross,
  estimateBackground,
  extractGroup,
  feetAnchor,
  fillChecker,
  findBestOffset,
  findRuns,
  isLabelComponent,
  mergeComponents,
  opaqueBBox,
  removeSmallComponents,
  scaleNearest,
  torsoCenterX,
  shelfPack,
  strokeRect,
  type Manifest,
  type RGBA,
  mirrorRegion,
} from './lib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MANIFEST_DIR = join(ROOT, 'tools/sprites/manifests');
const OUT_DIR = join(ROOT, 'tools/sprites/out');
const PUBLIC_DIR = join(ROOT, 'public/sprites');

/** A frame during extraction, with source-space info for diagnostics. */
interface WorkFrame {
  img: RGBA;
  ax: number;
  ay: number;
  /** Cell-relative baseline (bottom opaque row) and anchor x in the source cell (grid mode). */
  srcBase?: number;
  srcAx?: number;
  /** Viewmodel alignment result. */
  align?: { dx: number; dy: number; score: number; skipped?: string };
}

interface WorkAnim {
  name: string;
  fps: number;
  loop: boolean;
  /** frames[direction][i] -> index into the frame list */
  frames: number[][];
}

interface Extraction {
  frames: WorkFrame[];
  anims: WorkAnim[];
  warnings: string[];
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const spread = (a: number[]) => (a.length ? Math.max(...a) - Math.min(...a) : 0);

async function loadRGBA(path: string): Promise<RGBA> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

async function savePNG(img: RGBA, path: string): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), {
    raw: { width: img.width, height: img.height, channels: 4 },
  })
    .png()
    .toFile(path);
}

/* ------------------------------------------------------------------ */
/* Grid mode                                                           */
/* ------------------------------------------------------------------ */

function extractGrid(m: Manifest, keyed: RGBA): Extraction {
  const grid = m.grid!;
  const inset = grid.inset ?? 5;
  const minArea = grid.minComponentArea ?? 12;
  const frames: WorkFrame[] = [];
  const cache = new Map<string, number>();
  const warnings: string[] = [];
  const scale = m.scale ?? 1;

  const cell = (col: number, row: number): number => {
    const key = `${col},${row}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const adjustment = m.cellAdjustments?.[key];
    const x0 = adjustment?.columns?.[0] ?? grid.splits?.[col - 1] ?? Math.floor((col * keyed.width) / grid.cols);
    const x1 = adjustment?.columns?.[1] ?? grid.splits?.[col] ?? Math.floor(((col + 1) * keyed.width) / grid.cols);
    const y0 = Math.floor((row * keyed.height) / grid.rows);
    const y1 = Math.floor(((row + 1) * keyed.height) / grid.rows);
    const sub = cropImage(keyed, { x: x0 + inset, y: y0 + inset, w: x1 - x0 - inset * 2, h: y1 - y0 - inset * 2 });
    if (adjustment?.mirror) mirrorRegion(sub, adjustment.mirror);
    removeSmallComponents(sub, adjustment?.minComponentArea ?? minArea);
    const bb = opaqueBBox(sub);
    if (!bb) {
      warnings.push(`cell (${col},${row}) is empty`);
      const empty = createImage(1, 1);
      frames.push({ img: empty, ax: 0, ay: 0 });
      cache.set(key, frames.length - 1);
      return frames.length - 1;
    }
    let img = cropImage(sub, bb);
    let { ax, ay } = feetAnchor(img);
    if (m.anchorX === 'body') ax = bodyCenterX(img);
    else if (m.anchorX === 'torso') ax = torsoCenterX(img);
    // source-space numbers (relative to the cell origin, before scaling)
    if (adjustment?.anchorX !== undefined) ax = adjustment.anchorX - bb.x - inset;
    if (adjustment?.anchorY !== undefined) ay = adjustment.anchorY - bb.y - inset;
    const srcBase = bb.y + inset + ay;
    const srcAx = bb.x + inset + ax;
    if (scale !== 1) {
      img = scaleNearest(img, scale);
      ax = Math.round(ax * scale);
      ay = Math.min(img.height - 1, Math.round(ay * scale));
    }
    ay += adjustment?.lift ?? 0;
    frames.push({ img, ax, ay, srcBase, srcAx });
    cache.set(key, frames.length - 1);
    return frames.length - 1;
  };

  const anims: WorkAnim[] = [];
  for (const [name, a] of Object.entries(m.anims ?? {})) {
    let cells: Array<Array<[number, number]>>;
    if (a.cells) cells = a.cells;
    else {
      const rows = a.rows ?? [0];
      const dirCols = a.dirCols ?? [0];
      cells = dirCols.map((c) => rows.map((r) => [c, r] as [number, number]));
    }
    anims.push({ name, fps: a.fps, loop: a.loop, frames: cells.map((dir) => dir.map(([c, r]) => cell(c, r))) });
  }
  return { frames, anims, warnings };
}

/* ------------------------------------------------------------------ */
/* Bands mode                                                          */
/* ------------------------------------------------------------------ */

function extractBands(m: Manifest, keyed: RGBA): Extraction {
  const warnings: string[] = [];
  const mergeGap = m.mergeGap ?? 20;
  const radius = m.alignRadius ?? 30;
  const scale = m.scale ?? 1;
  const bands = m.bands ?? [];

  const lab = connectedComponents(alphaMask(keyed, 128), true);
  const art = new Uint8Array(lab.components.length + 1);
  let labelPieces = 0,
    specks = 0;
  for (const c of lab.components) {
    if (isLabelComponent(keyed, lab, c)) labelPieces++;
    else if (c.area < 30) specks++;
    else art[c.id] = 1;
  }
  console.log(`  components: ${lab.components.length} total, ${labelPieces} label glyphs discarded, ${specks} specks discarded`);

  const profile = new Int32Array(keyed.height);
  for (let i = 0; i < lab.labels.length; i++) if (art[lab.labels[i]]) profile[(i / keyed.width) | 0]++;
  const runs = findRuns(profile, 10, 300);
  if (runs.length !== bands.length) {
    warnings.push(`FOUND ${runs.length} BANDS but manifest lists ${bands.length}`);
  }
  console.log(`  bands (y ranges): ${runs.map((r) => `${r[0]}-${r[1]}`).join(', ')}`);

  const frames: WorkFrame[] = [];
  const anims: WorkAnim[] = [];
  const alignFlags: boolean[] = []; // per frame: should be aligned

  for (let b = 0; b < Math.min(runs.length, bands.length); b++) {
    const [y0, y1] = runs[b];
    const comps = lab.components.filter((c) => art[c.id] && (c.y0 + c.y1) / 2 >= y0 && (c.y0 + c.y1) / 2 <= y1);
    const groups = mergeComponents(comps, mergeGap);
    const expected = bands[b].reduce((s, e) => s + e.count, 0);
    if (groups.length !== expected) {
      warnings.push(`BAND ${b} (${bands[b].map((e) => e.anim).join('+')}): found ${groups.length} frames, expected ${expected}`);
    }
    let gi = 0;
    for (const entry of bands[b]) {
      const idx: number[] = [];
      for (let k = 0; k < entry.count && gi < groups.length; k++, gi++) {
        let img = extractGroup(keyed, lab, groups[gi]);
        const w = img.width,
          h = img.height;
        if (scale !== 1) img = scaleNearest(img, scale);
        // base anchor: bottom-right corner of the bbox
        frames.push({ img, ax: Math.round((w - 1) * scale), ay: Math.round((h - 1) * scale) });
        alignFlags.push(entry.align !== false);
        idx.push(frames.length - 1);
      }
      anims.push({ name: entry.anim, fps: entry.fps, loop: entry.loop, frames: [idx] });
    }
  }

  // Refine anchors by mask correlation against the first frame of the first band (IDLE frame 0).
  if (frames.length > 0) {
    const ref = frames[0];
    const refMask = alignMask(ref.img);
    const refArea = refMask.data.reduce((s, v) => s + v, 0);
    ref.align = { dx: 0, dy: 0, score: 1 };
    for (let i = 1; i < frames.length; i++) {
      const f = frames[i];
      if (!alignFlags[i]) {
        f.align = { dx: 0, dy: 0, score: 0, skipped: 'align disabled' };
        continue;
      }
      const cm = alignMask(f.img);
      const area = cm.data.reduce((s, v) => s + v, 0);
      if (area < refArea * 0.2) {
        f.align = { dx: 0, dy: 0, score: 0, skipped: 'too small' };
        continue;
      }
      const r = findBestOffset(refMask, cm, { x: ref.ax, y: ref.ay }, { x: f.ax, y: f.ay }, radius);
      f.align = r;
      f.ax -= r.dx;
      f.ay -= r.dy;
    }
  }
  return { frames, anims, warnings };
}

/* ------------------------------------------------------------------ */
/* Atlas + debug output                                                */
/* ------------------------------------------------------------------ */

function buildAtlas(m: Manifest, ex: Extraction): { atlas: SpriteAtlas; image: RGBA } {
  const pack = shelfPack(
    ex.frames.map((f) => ({ w: f.img.width, h: f.img.height })),
    1,
  );
  const image = createImage(pack.width, pack.height);
  const atlasFrames: AtlasFrame[] = ex.frames.map((f, i) => {
    const p = pack.positions[i];
    for (let y = 0; y < f.img.height; y++) {
      for (let x = 0; x < f.img.width; x++) {
        const si = (y * f.img.width + x) * 4;
        const di = ((p.y + y) * pack.width + (p.x + x)) * 4;
        image.data[di] = f.img.data[si];
        image.data[di + 1] = f.img.data[si + 1];
        image.data[di + 2] = f.img.data[si + 2];
        image.data[di + 3] = f.img.data[si + 3];
      }
    }
    return { x: p.x, y: p.y, w: f.img.width, h: f.img.height, ax: f.ax, ay: f.ay };
  });

  const anims: Record<string, AtlasAnim> = {};
  for (const a of ex.anims) anims[a.name] = { frames: a.frames, fps: a.fps, loop: a.loop };

  let refHeight: number;
  if (m.anchor === 'viewmodel') {
    refHeight = Math.max(...ex.frames.map((f) => f.img.height));
  } else {
    const idle = ex.anims.find((a) => a.name === 'idle') ?? ex.anims[0];
    const reference = m.views ? idle.frames[0] : idle.frames.flat();
    refHeight = median(reference.map((i) => ex.frames[i].img.height));
  }
  const atlas: SpriteAtlas = {
    name: m.name,
    image: `${m.name}.png`,
    directions: m.directions,
    refHeight,
    frames: atlasFrames,
    anims,
  };
  return { atlas, image };
}

async function writeDebugImages(m: Manifest, ex: Extraction): Promise<void> {
  const MARGIN = 14;
  // ---- contact sheet: one row per anim/direction ----
  interface Row {
    ids: number[];
  }
  const rows: Row[] = [];
  for (const a of ex.anims) {
    // single-frame directional anims (e.g. idle): put every direction in one row
    if (a.frames.length > 1 && a.frames.every((d) => d.length === 1)) rows.push({ ids: a.frames.map((d) => d[0]) });
    else for (const dir of a.frames) rows.push({ ids: dir });
  }
  const rowW = (r: Row) => r.ids.reduce((s, i) => s + ex.frames[i].img.width + MARGIN * 2, 0);
  const rowH = (r: Row) => Math.max(...r.ids.map((i) => ex.frames[i].img.height)) + MARGIN * 2;
  const W = Math.max(...rows.map(rowW));
  const H = rows.reduce((s, r) => s + rowH(r), 0);
  const sheet = createImage(W, H);
  fillChecker(sheet);
  let y = 0;
  for (const r of rows) {
    const h = rowH(r);
    let x = 0;
    for (const i of r.ids) {
      const f = ex.frames[i];
      const ox = x + MARGIN,
        oy = y + MARGIN;
      blit(sheet, f.img, ox, oy);
      strokeRect(sheet, { x: ox, y: oy, w: f.img.width, h: f.img.height }, [255, 255, 0]);
      drawCross(sheet, ox + f.ax, oy + f.ay, 5, [255, 0, 0]);
      x += f.img.width + MARGIN * 2;
    }
    // row separator
    for (let sx = 0; sx < W; sx++) {
      const di = ((y + h - 1) * W + sx) * 4;
      sheet.data[di] = 40;
      sheet.data[di + 1] = 40;
      sheet.data[di + 2] = 40;
    }
    y += h;
  }
  await savePNG(sheet, join(OUT_DIR, `${m.name}-debug.png`));

  // ---- overlays: all frames of an anim aligned on their anchors at 30% ----
  for (const a of ex.anims) {
    const dirs = m.mode === 'grid' ? a.frames.map((_, d) => d) : [0];
    for (const d of dirs) {
      const ids = a.frames[d];
      if (!ids || ids.length === 0) continue;
      const fs = ids.map((i) => ex.frames[i]);
      const left = Math.max(...fs.map((f) => f.ax)) + MARGIN;
      const right = Math.max(...fs.map((f) => f.img.width - f.ax)) + MARGIN;
      const top = Math.max(...fs.map((f) => f.ay)) + MARGIN;
      const bottom = Math.max(...fs.map((f) => f.img.height - f.ay)) + MARGIN;
      const img = createImage(left + right, top + bottom);
      fillChecker(img);
      for (const f of fs) blit(img, f.img, left - f.ax, top - f.ay, 0.3);
      // baseline + anchor
      for (let x = 0; x < img.width; x += 2) {
        const di = (top * img.width + x) * 4;
        img.data[di] = 255;
        img.data[di + 1] = 255;
        img.data[di + 2] = 0;
      }
      drawCross(img, left, top, 6, [255, 0, 0]);
      const suffix = d === 0 ? '' : `-d${d}`;
      await savePNG(scaleNearest(img, 3), join(OUT_DIR, `${m.name}-overlay-${a.name}${suffix}.png`));
    }
  }
}

/* ------------------------------------------------------------------ */
/* Diagnostics                                                         */
/* ------------------------------------------------------------------ */

function printDiagnostics(m: Manifest, ex: Extraction, atlas: SpriteAtlas): void {
  console.log(`  atlas ${atlas.frames.length} frames, refHeight=${atlas.refHeight}`);
  let pinkTotal = 0,
    haloTotal = 0;
  for (const a of ex.anims) {
    const nDirs = a.frames.length;
    const perDir = a.frames[0].length;
    console.log(`  anim ${a.name}: ${nDirs} dir x ${perDir} frames @ ${a.fps}fps ${a.loop ? 'loop' : 'once'}`);
    for (let d = 0; d < nDirs; d++) {
      const fs = a.frames[d].map((i) => ex.frames[i]);
      const sizes = fs.map((f) => `${f.img.width}x${f.img.height}`).join(' ');
      let line = `    d${d}: ${sizes}`;
      if (m.mode === 'grid') {
        const base = fs.map((f) => f.srcBase ?? 0);
        const cx = fs.map((f) => f.srcAx ?? 0);
        const hs = fs.map((f) => f.img.height);
        line += ` | baseline spread ${spread(base)}px, centre spread ${spread(cx)}px, height spread ${spread(hs)}px | torso-vs-anchor jitter ${spread(fs.map((f) => torsoCenterX(f.img) - f.ax))}px`;
      } else {
        const ax = fs.map((f) => f.ax),
          ay = fs.map((f) => f.ay);
        const al = fs.map((f) => (f.align ? `${f.align.skipped ? 'skip' : `(${f.align.dx},${f.align.dy}) iou ${f.align.score.toFixed(2)}`}` : '-'));
        line += ` | anchor spread x ${spread(ax)} y ${spread(ay)} | align ${al.join(' ')}`;
      }
      console.log(line);
      for (const f of fs) {
        pinkTotal += countPinkPixels(f.img);
        haloTotal += countHaloPixels(f.img);
      }
    }
  }
  console.log(`  leftover pink pixels after despill: ${haloTotal} on edges (halo), ${pinkTotal - haloTotal} interior (legit art, e.g. sight lens)`);
  if (m.mode === 'grid') {
    // per-anim worst-case drift summary
    for (const a of ex.anims) {
      let b = 0,
        c = 0;
      for (const dir of a.frames) {
        const fs = dir.map((i) => ex.frames[i]);
        b = Math.max(b, spread(fs.map((f) => f.srcBase ?? 0)));
        c = Math.max(c, spread(fs.map((f) => f.srcAx ?? 0)));
      }
      console.log(`  drift ${a.name}: worst baseline spread ${b}px, worst centre spread ${c}px (within a direction)`);
    }
  }
  for (const w of ex.warnings) console.warn(`  !!! WARNING: ${w}`);
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

// Keep a common anchor across cells so the receiver stays still as the hand moves.
async function replacePoses(ex: Extraction, sheet: NonNullable<Manifest['poseSheet']>) {
  const src = await loadRGBA(resolve(ROOT, sheet.source));
  const keyed = chromaKeyImage(src, estimateBackground(src));
  const w = src.width / sheet.cols;
  const h = src.height / sheet.rows;
  const cells = [];
  const originals = [];
  for (let i = 0; i < sheet.cols * sheet.rows; i++) {
    const cell = cropImage(keyed, {
      x: Math.round((i % sheet.cols) * w) + sheet.inset,
      y: Math.round(Math.floor(i / sheet.cols) * h) + sheet.inset,
      w: Math.floor(w) - 2 * sheet.inset,
      h: Math.floor(h) - 2 * sheet.inset,
    });
    originals.push(cell);
    cells.push(scaleNearest(cell, sheet.scale));
  }
  for (const [name, poses] of Object.entries(sheet.poses)) {
    const indices = ex.anims.find(a => a.name === name)?.frames[0];
    for (const pose of poses) {
      const index = indices?.[pose.frame];
      const img = cells[pose.cell];
      if (index === undefined || !img) throw new Error('Invalid pose for ' + name);
      ex.frames[index] = { img, ax: pose.ax, ay: pose.ay };
    }
  }
  return originals;
}

async function addViews(m: Manifest, ex: Extraction, views: NonNullable<Manifest['views']>) {
  const src = await loadRGBA(resolve(ROOT, views.source));
  const anims: Manifest['anims'] = {};
  for (const [name, poses] of Object.entries(views.poses)) {
    const front = ex.anims.find(a => a.name === name);
    if (!front || front.frames[0].length !== poses.length || poses.some(i => i < 0 || i > 7)) {
      throw new Error('Invalid directional poses for ' + name);
    }
    anims[name] = {
      fps: front.fps, loop: front.loop,
      cells: [0, 2].map(row => poses.map(i => [i % 4, row + Math.floor(i / 4)])),
    };
  }
  const extra = extractGrid({
    ...m, anims, scale: views.scale, anchorX: 'torso', cellAdjustments: views.cellAdjustments,
    grid: { cols: 4, rows: 4, inset: 0 },
  }, chromaKeyImage(src, estimateBackground(src), m.key));
  if (extra.warnings.length) throw new Error(extra.warnings.join(', '));
  const offset = ex.frames.length;
  ex.frames.push(...extra.frames);
  const mirrored = new Map<number, number>();
  for (const clip of extra.anims) {
    const [right, rear] = clip.frames.map(row => row.map(i => i + offset));
    const left = right.map(i => {
      const cached = mirrored.get(i);
      if (cached !== undefined) return cached;
      const f = ex.frames[i];
      const img = { ...f.img, data: f.img.data.slice() };
      mirrorRegion(img, { x: 0, y: 0, w: img.width, h: img.height });
      const index = ex.frames.push({ ...f, img, ax: img.width - f.ax }) - 1;
      mirrored.set(i, index);
      return index;
    });
    ex.anims.find(a => a.name === clip.name)!.frames.push(left, rear, right);
  }
}

async function runManifest(path: string): Promise<void> {
  const m = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
  console.log(`\n== ${m.name} (${m.mode}, ${m.anchor}) from ${m.source}`);
  let src = await loadRGBA(resolve(ROOT, m.source));
  const sheets = typeof m.appendSheet === 'string' ? [m.appendSheet] : m.appendSheet ?? [];
  for (const file of sheets) {
    const sheet = await loadRGBA(resolve(ROOT, file));
    // Match the main grid's cell width before stacking additional rows.
    const extra = scaleNearest(sheet, src.width / sheet.width);
    const joined = createImage(src.width, src.height + extra.height);
    joined.data.set(src.data);
    joined.data.set(extra.data, src.data.length);
    src = joined;
  }
  const bg = m.keyColor ?? estimateBackground(src);
  console.log(`  source ${src.width}x${src.height}, bg estimate rgb(${bg.join(',')})`);
  const keyed = m.sourceAlpha ? src : chromaKeyImage(src, bg, m.key);
  if (m.sourceAlpha) {
    for (let i = 3; i < keyed.data.length; i += 4) keyed.data[i] = keyed.data[i] >= 128 ? 255 : 0;
  }
  const ex = m.mode === 'grid' ? extractGrid(m, keyed) : extractBands(m, keyed);
  if (m.name === 'props') {
    for (const [i, name] of ['weapon_revolver', 'weapon_shotgun', 'weapon_smg'].entries()) {
      const art = await itemArt(ROOT, i + 1, 112);
      const { data, info } = await art.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const img = { width: info.width, height: info.height, data: new Uint8Array(data) };
      const index = ex.frames.push({ img, ax: Math.round(img.width / 2), ay: img.height - 1 }) - 1;
      ex.anims.push({ name, frames: [[index]], fps: 1, loop: false });
    }
  }
  if (m.views) await addViews(m, ex, m.views);
  if (m.poseSheet) {
    const cells = await replacePoses(ex, m.poseSheet);
    if (m.name === 'shotgun') {
      const ids = (name: string) => ex.anims.find(a => a.name === name)!.frames[0];
      const empty = ids('reload_insert')[3];
      const { ads, lit } = shotgunSights(cells[3], ex.frames[empty].img, ex.frames[ids('fire')[1]].img);
      for (const image of new Set(ex.frames.map(f => f.img))) addRearSight(image);
      for (const [name, img, ay] of [['ads', ads, 0], ['ads_fire', lit, 40]] as const) {
        const index = ex.frames.push({ img, ax: 72, ay }) - 1;
        ex.anims.push({ name, frames: [[index]], fps: 1, loop: true });
      }
      const lift = ids('reload_start');
      const inspect = [ids('idle')[0], lift[1], lift[2], lift[3], empty, empty, empty, empty, empty];
      ex.anims.push({ name: 'inspect', frames: [[...inspect, ...inspect.slice(0, 4).reverse()]], fps: 12, loop: false });
    }
  }
  const { atlas, image } = buildAtlas(m, ex);

  mkdirSync(PUBLIC_DIR, { recursive: true });
  await savePNG(image, join(PUBLIC_DIR, `${m.name}.png`));
  writeFileSync(join(PUBLIC_DIR, `${m.name}.json`), JSON.stringify(atlas, null, 2) + '\n');
  await writeDebugImages(m, ex);
  printDiagnostics(m, ex, atlas);
  console.log(`  wrote public/sprites/${m.name}.png|json and tools/sprites/out/${m.name}-*.png`);
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  if (!arg || arg === 'hud') await extractHud(ROOT);
  if (arg === 'hud') return;
  let files: string[];
  if (arg) {
    const direct = existsSync(arg) ? resolve(arg) : join(MANIFEST_DIR, extname(arg) ? arg : `${arg}.json`);
    files = [direct];
  } else {
    files = readdirSync(MANIFEST_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => join(MANIFEST_DIR, f));
  }
  if (files.length === 0) throw new Error(`no manifests found in ${MANIFEST_DIR}`);
  for (const f of files) {
    try {
      await runManifest(f);
    } catch (e) {
      console.error(`failed: ${basename(f)}`, e);
      process.exitCode = 1;
    }
  }
}

main();
