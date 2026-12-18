import type { Texture, TextureBank } from './texture';
import { shade, type View } from './view';

/** Depth of pixels nothing has been drawn on yet (sky, fog). */
export const FAR = 1e9;
const NEAR = 1e-4;
const tmpL = new Float32Array(3);

/*
 * Height-field raycaster. One front-to-back pass per screen column:
 *  - DDA walks the cells along the ray; each cell has its own floor and ceiling height.
 *  - Per cell: floor and ceiling drawn as vertical spans. At each cell border: the step face
 *    (next floor higher), the upper face (next ceiling lower), thin edge walls and cell doors.
 *  - A pixel is written only while still empty (depth === FAR), so nearer things always win.
 *    [top, bot) is the open row window: spans that touch it shrink it, and the column ends
 *    when it closes, at fog distance or at the map border.
 *  - Leftover pixels get sky (above the horizon, under open sky) or fog.
 * Lighting: baked vertex light + dynamic lights + fog, as before; y-shearing pitch via `horizon`.
 */

// Per-column open window, shared with the helpers to keep the hot path allocation-free.
let top = 0;
let bot = 0;
// Per-frame sky mapping.
let sky: Texture | null = null;
let skyScale = 0;
let skyOffset = 0;
let skyColStep = 0;
let fogPacked = 0;

export function renderWorld(v: View, bank: TextureBank) {
  const map = v.map;
  v.depth.fill(FAR);
  sky = map.skyTex ? bank.get(map.skyTex) : null;
  if (sky) {
    skyScale = sky.h / (v.H * 0.85);
    skyOffset = ((((v.angle / (Math.PI * 2)) * sky.w * 2) % sky.w) + sky.w) % sky.w;
    skyColStep = (sky.w * 2 * (2 * Math.atan(v.halfFovTan))) / (Math.PI * 2) / v.W;
  }
  const [fr, fg, fb] = map.fogColor;
  fogPacked = (0xff000000 | (fb << 16) | (fg << 8) | fr) >>> 0;
  for (let x = 0; x < v.W; x++) renderColumn(v, bank, x);
}

function renderColumn(v: View, bank: TextureBank, x: number) {
  const { W, H, map, posX, posY } = v;
  const mw = map.w;
  const mh = map.h;
  const camX = (2 * x) / W - 1;
  const rdx = v.dirX + v.planeX * camX;
  const rdy = v.dirY + v.planeY * camX;
  let mx = Math.floor(posX);
  let my = Math.floor(posY);
  const ddx = rdx === 0 ? 1e30 : Math.abs(1 / rdx);
  const ddy = rdy === 0 ? 1e30 : Math.abs(1 / rdy);
  const sx = rdx < 0 ? -1 : 1;
  const sy = rdy < 0 ? -1 : 1;
  let sdx = (rdx < 0 ? posX - mx : mx + 1 - posX) * ddx;
  let sdy = (rdy < 0 ? posY - my : my + 1 - posY) * ddy;
  const maxDist = map.fogFar;
  top = 0;
  bot = H;

  if (map.inBounds(mx, my)) {
    let tPrev = NEAR;
    for (;;) {
      const ci = my * mw + mx;
      const tNext = sdx < sdy ? sdx : sdy;
      // Draw the near edge before this cell's floor can close the column below it.
      if (top < bot && map.slabs[ci]) {
        wallVolumes(v, bank, x, ci, mx, my, rdx, rdy, tPrev, Math.min(tNext, maxDist));
      }
      flats(v, bank, x, ci, mx, my, rdx, rdy, tPrev, tNext < maxDist ? tNext : maxDist);
      if (top >= bot || tNext >= maxDist) break;

      // Cross into the next cell. The edge on a shared border belongs to the east / south cell.
      let side: number;
      let edge: number;
      if (sdx < sdy) {
        sdx += ddx;
        edge = map.edgeW[my * (mw + 1) + (sx > 0 ? mx + 1 : mx)];
        mx += sx;
        side = 0;
      } else {
        sdy += ddy;
        edge = map.edgeN[(sy > 0 ? my + 1 : my) * (mw + 1) + mx];
        my += sy;
        side = 1;
      }
      if (mx < 0 || my < 0 || mx >= mw || my >= mh) break;
      const t = tNext;
      const ni = my * mw + mx;

      let u = side === 0 ? posY + t * rdy : posX + t * rdx;
      u -= Math.floor(u);
      if ((side === 0 && rdx > 0) || (side === 1 && rdy < 0)) u = 1 - u;
      // Light from just in front of the border (the open side).
      const hx = posX + t * rdx - (side === 0 ? sx : 0) * 0.02;
      const hy = posY + t * rdy - (side === 1 ? sy : 0) * 0.02;
      const mul = side === 1 ? 0.82 : 1;

      const fzA = map.floorZ[ci];
      const czA = map.ceilZ[ci];
      const fzB = map.floorZ[ni];
      const czB = map.ceilZ[ni];
      // Step face: the next floor rises (seen up to our own ceiling). Textured by the higher cell,
      // or by the lower one when only it has a side texture (pit walls).
      if (fzB > fzA) face(v, bank.get(map.sideLo[ni] || map.sideLo[ci] || map.floor[ni]), x, u, t, fzA, czA < fzB ? czA : fzB, hx, hy, mul, false);
      // Upper face: the next ceiling comes down. Under open sky there is no facade above a covered cell.
      if (czB < czA && czA !== Infinity) {
        face(v, bank.get(map.sideHi[ni] || map.sideLo[ni] || map.ceil[ni]), x, u, t, czB > fzA ? czB : fzA, czA, hx, hy, mul, false);
      }
      if (edge >= 0 && !map.edgeBrushes[edge].thickness) {
        const eb = map.edgeBrushes[edge];
        const du = eb.door ? map.panelOffset(eb.door, posX + t * rdx, posY + t * rdy) : u;
        if (du >= 0 && eb.door?.open !== 1) {
          face(v, bank.get(eb.tex), x, du, t, eb.z0, eb.z1, hx, hy, mul, eb.cutout, eb.z1);
        }
      }
      const di = map.doorAt[ni];
      if (di >= 0) {
        // Door plane through the cell center.
        const d = map.doors[di];
        const td = d.planeY ? (my + 0.5 - posY) / rdy : (mx + 0.5 - posX) / rdx;
        const hu = d.planeY ? posX + td * rdx - mx : posY + td * rdy - my;
        if (td >= t && hu >= d.open && hu < 1) {
          const dx = posX + td * rdx - (d.planeY ? 0 : sx * 0.02);
          const dy = posY + td * rdy - (d.planeY ? sy * 0.02 : 0);
          face(v, bank.get(d.tex), x, hu - d.open, td, fzB, czB < fzB + 1 ? czB : fzB + 1, dx, dy, d.planeY ? 0.82 : 1, false);
        }
      }
      if (top >= bot) break;
      tPrev = t;
    }
  }
  fillRest(v, x);
}

/** Clip against the whole slab, including rays running parallel to its grid line.
 * At corners two slabs can overlap, so let depth choose the nearer surface. */
function wallVolumes(v: View, bank: TextureBank, x: number, ci: number, mx: number, my: number,
  dx: number, dy: number, start: number, end: number) {
  const slabs = v.map.slabs[ci];
  const first = top;
  const last = bot;
  for (let i = 0; i < slabs.length; i++) {
    const slab = slabs[i];
    if (!slab.clip(v.posX, v.posY, dx, dy)) continue;
    const near = Math.max(start, slab.enter);
    const far = Math.min(end, slab.exit);
    if (near >= far) continue;
    const z0 = Math.max(slab.brush.z0, v.map.floorZ[ci]);
    const z1 = Math.min(slab.brush.z1, v.map.ceilZ[ci]);
    if (z1 <= z0) continue;
    const texture = bank.get(slab.brush.tex);
    if (slab.enter >= start - 1e-8) {
      const hx = v.posX + dx * near;
      const hy = v.posY + dy * near;
      const endCap = slab.hitX === slab.horizontal;
      let u = slab.hitX ? hy - slab.north : hx - slab.left;
      if (slab.hitX ? dx > 0 : dy < 0) u = 1 - u;
      const shade = (slab.hitX ? 1 : 0.82) * (endCap ? 0.72 : 1);
      face(v, texture, x, Math.max(0, u), near, z0, z1, hx, hy, shade, false, slab.brush.z1, true);
      top = first;
      bot = last;
    }
    const above = v.eyeZ > z1;
    if (!above && v.eyeZ >= z0) continue;
    const k = (above ? v.eyeZ - z1 : z0 - v.eyeZ) * v.F;
    const a = Math.max(top, Math.ceil(v.horizon + (above ? k / far : -k / near)));
    const b = Math.min(bot, Math.ceil(v.horizon + (above ? k / near : -k / far)));
    if (a < b) flatSpan(v, texture, x, a, b, k, above, mx, my, dx, dy, true);
  }
}

/** Floor and ceiling of one cell between ray distances tP and tN. */
function flats(v: View, bank: TextureBank, x: number, ci: number, mx: number, my: number, rdx: number, rdy: number, tP: number, tN: number) {
  const map = v.map;
  const horizon = v.horizon;
  const fz = map.floorZ[ci];
  if (fz < v.eyeZ) {
    const k = (v.eyeZ - fz) * v.F;
    const a = Math.max(top, horizon + 1, Math.ceil(horizon + k / tN));
    const b = Math.min(bot, Math.ceil(horizon + k / tP));
    if (a < b) {
      flatSpan(v, bank.get(map.floor[ci]), x, a, b, k, true, mx, my, rdx, rdy);
      if (b === bot) bot = a;
      else if (a === top) top = b;
    }
  }
  const cz = map.ceilZ[ci];
  if (cz > v.eyeZ && cz !== Infinity) {
    const k = (cz - v.eyeZ) * v.F;
    const a = Math.max(top, Math.ceil(horizon - k / tP));
    const b = Math.min(bot, horizon, Math.ceil(horizon - k / tN));
    if (a < b) {
      flatSpan(v, bank.get(map.ceil[ci]), x, a, b, k, false, mx, my, rdx, rdy);
      if (a === top) top = b;
      else if (b === bot) bot = a;
    }
  }
}

/** Rows [a, b) of a horizontal plane in cell (mx, my); k = |plane z - eye z| * F. */
function flatSpan(v: View, tex: Texture, x: number, a: number, b: number, k: number, isFloor: boolean, mx: number, my: number, rdx: number, rdy: number, volume = false) {
  const { W, buf, depth, horizon, posX, posY, map, dyn, exposure } = v;
  const L = map.light;
  const LW = (map.w + 1) * 3;
  const la = my * LW + mx * 3;
  const lc = la + LW;
  const nd = dyn.length;
  const fogC = map.fogColor;
  const fr = fogC[0];
  const fg = fogC[1];
  const fb = fogC[2];
  const tw = tex.w;
  const tdata = tex.data;
  let idx = a * W + x;
  for (let y = a; y < b; y++, idx += W) {
    if (!volume && depth[idx] !== FAR) continue;
    const dist = isFloor ? k / (y - horizon) : k / (horizon - y);
    if (volume && dist >= depth[idx]) continue;
    const wx = posX + dist * rdx;
    const wy = posY + dist * rdy;
    const tx = (wx * tw) & tex.wm;
    const ty = (wy * tex.h) & tex.hm;
    let lx = wx - mx;
    let ly = wy - my;
    lx = lx < 0 ? 0 : lx > 1 ? 1 : lx;
    ly = ly < 0 ? 0 : ly > 1 ? 1 : ly;
    let lr = (L[la] + (L[la + 3] - L[la]) * lx) * (1 - ly) + (L[lc] + (L[lc + 3] - L[lc]) * lx) * ly;
    let lg = (L[la + 1] + (L[la + 4] - L[la + 1]) * lx) * (1 - ly) + (L[lc + 1] + (L[lc + 4] - L[lc + 1]) * lx) * ly;
    let lb = (L[la + 2] + (L[la + 5] - L[la + 2]) * lx) * (1 - ly) + (L[lc + 2] + (L[lc + 5] - L[lc + 2]) * lx) * ly;
    for (let i = 0; i < nd; i++) {
      const l = dyn[i];
      const dx = wx - l.x;
      const dy = wy - l.y;
      const d2 = dx * dx + dy * dy;
      const r2 = l.radius * l.radius;
      if (d2 < r2) {
        const kk = (1 - d2 / r2) * (1 - d2 / r2);
        lr += l.r * kk;
        lg += l.g * kk;
        lb += l.b * kk;
      }
    }
    buf[idx] = shade(tdata[ty * tw + tx], lr * exposure, lg * exposure, lb * exposure, v.fogAt(dist), fr, fg, fb);
    depth[idx] = dist;
  }
}

/**
 * A vertical wall slice from zLo to zHi at perpendicular distance dist. Cutout faces skip alpha < 128.
 * The texture's top edge sits at world z = anchor (+ whole units).
 */
function face(v: View, tex: Texture, x: number, u: number, dist: number, zLo: number, zHi: number, hx: number, hy: number, mul: number, cutout: boolean, anchor = 0, volume = false) {
  if (zHi <= zLo) return;
  if (dist < NEAR) dist = NEAR;
  const { W, buf, depth, horizon, eyeZ } = v;
  const lineH = v.F / dist;
  const a = Math.max(top, Math.ceil(horizon - (zHi - eyeZ) * lineH));
  const b = Math.min(bot, Math.ceil(horizon + (eyeZ - zLo) * lineH));
  if (a >= b) return;
  v.lightAt(hx, hy, tmpL);
  const lr = tmpL[0] * mul;
  const lg = tmpL[1] * mul;
  const lb = tmpL[2] * mul;
  const fog = v.fogAt(dist);
  const fogC = v.map.fogColor;
  const fr = fogC[0];
  const fg = fogC[1];
  const fb = fogC[2];
  const tw = tex.w;
  const th = tex.h;
  const tdata = tex.data;
  const tx = Math.min(tw - 1, (u * tw) | 0);
  // World z (relative to the anchor) at the first row, decreasing by 1/lineH per row.
  const inv = 1 / lineH;
  let wz = eyeZ - anchor + (horizon - a) * inv;
  let idx = a * W + x;
  for (let y = a; y < b; y++, idx += W, wz -= inv) {
    if (volume ? depth[idx] <= dist : depth[idx] !== FAR) continue;
    let ty = ((1 - (wz - Math.floor(wz))) * th) | 0;
    if (ty >= th) ty = th - 1;
    const c = tdata[ty * tw + tx];
    if (cutout && c >>> 24 < 128) continue;
    buf[idx] = shade(c, lr, lg, lb, fog, fr, fg, fb);
    depth[idx] = dist;
  }
  if (!cutout) {
    if (a === top) top = b;
    else if (b === bot) bot = a;
  }
}

/** Empty pixels left in the window: sky above the horizon (fogged near it), fog elsewhere. */
function fillRest(v: View, x: number) {
  const { W, buf, depth, horizon } = v;
  // Rows this close to the horizon are beyond fog distance even for a ceiling at height 1.
  const fogRows = ((1 - v.eyeZ) * v.F) / v.map.fogFar;
  let idx = top * W + x;
  for (let y = top; y < bot; y++, idx += W) {
    if (depth[idx] !== FAR) continue;
    const p = horizon - y;
    if (sky && p > fogRows) {
      const s = sky;
      const sxp = ((skyOffset + x * skyColStep) | 0) % s.w;
      let syp = (s.h - 1 - p * skyScale) | 0;
      if (syp < 0) syp = 0;
      buf[idx] = s.data[syp * s.w + sxp];
    } else buf[idx] = fogPacked;
  }
}
