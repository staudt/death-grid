import type { TextureBank } from './texture';
import { shade, type View } from './view';

const MAX_HITS = 4;
const tmpL = new Float32Array(3);

/**
 * Classic DDA raycaster with a few modern extensions:
 *  - y-shearing pitch (mouse look) and variable eye height (crouch / jump / bob)
 *  - per-cell wall heights with multi-hit for tall walls seen across open sky
 *  - Wolf3D-style sliding doors in the middle of a cell
 *  - baked colored light + dynamic point lights + distance fog
 *  - textured floors / ceilings / sky panorama
 */
export function renderWorld(v: View, bank: TextureBank) {
  v.depth.fill(1e9); // sky and fully fogged pixels stay "infinitely" far
  renderWalls(v, bank);
  renderFloorCeil(v, bank);
}

function renderWalls(v: View, bank: TextureBank) {
  const { W, H, buf, depth, coverTop, coverBot, map, posX, posY, horizon, F, eyeZ } = v;
  const mw = map.w;
  const walls = map.wall;
  const wallH = map.wallH;
  const doorAt = map.doorAt;
  const doors = map.doors;
  const ceil = map.ceil;
  const fogFar = map.fogFar;
  const [fr, fg, fb] = map.fogColor;
  const maxDist = fogFar;
  const tall = map.maxWallH > 1;

  for (let x = 0; x < W; x++) {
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

    let clip = H; // pixels at/above this row (y < clip) are still free for farther walls
    let hits = 0;
    let top = horizon;
    let nearBot = horizon;
    let side = 0;
    let t = 0;

    while (t < maxDist) {
      if (sdx < sdy) {
        t = sdx;
        sdx += ddx;
        mx += sx;
        side = 0;
      } else {
        t = sdy;
        sdy += ddy;
        my += sy;
        side = 1;
      }
      if (t >= maxDist) break;
      if (mx < 0 || my < 0 || mx >= mw || my >= map.h) break;
      const ci = my * mw + mx;

      let texId = 0;
      let u = 0;
      let dist = t;
      let h = 1;
      let hitSide = side;

      const di = doorAt[ci];
      if (di >= 0) {
        // Door plane through the cell center.
        const d = doors[di];
        let td: number;
        let hu: number;
        if (d.planeY) {
          td = (my + 0.5 - posY) / rdy;
          hu = posX + td * rdx - mx;
          hitSide = 1;
        } else {
          td = (mx + 0.5 - posX) / rdx;
          hu = posY + td * rdy - my;
          hitSide = 0;
        }
        if (td < t || hu < 0 || hu >= 1 || hu < d.open) continue; // ray misses the door leaf
        texId = d.tex;
        u = hu - d.open;
        dist = td;
      } else {
        texId = walls[ci];
        if (texId === 0) continue;
        h = wallH[ci];
        u = side === 0 ? posY + t * rdy : posX + t * rdx;
        u -= Math.floor(u);
        if ((side === 0 && rdx > 0) || (side === 1 && rdy < 0)) u = 1 - u;
      }

      if (dist < 0.0001) dist = 0.0001;
      const lineH = F / dist;
      const yBot = horizon + eyeZ * lineH;
      const yTop = horizon - (h - eyeZ) * lineH;
      const drawStart = Math.max(0, Math.ceil(yTop));
      const drawEnd = Math.min(clip, Math.ceil(yBot)); // exclusive
      // Farther walls that don't rise above what's already drawn are invisible (and don't use the hit budget).
      if (hits > 0 && drawStart >= clip) continue;

      if (hits === 0) {
        nearBot = Math.max(0, Math.min(H, Math.ceil(yBot)));
      }

      if (drawStart < drawEnd) {
        const tex = bank.get(texId);
        const tw = tex.w;
        const th = tex.h;
        const tdata = tex.data;
        const tx = Math.min(tw - 1, (u * tw) | 0);
        // Light from the open side of the wall face.
        const hx = posX + dist * rdx - (hitSide === 0 ? sx : 0) * 0.02;
        const hy = posY + dist * rdy - (hitSide === 1 ? sy : 0) * 0.02;
        v.lightAt(hx, hy, tmpL);
        const sideMul = hitSide === 1 ? 0.82 : 1;
        const lr = tmpL[0] * sideMul;
        const lg = tmpL[1] * sideMul;
        const lb = tmpL[2] * sideMul;
        const fog = v.fogAt(dist);
        // World z at the first drawn row, decreasing by 1/lineH per row.
        const invLine = 1 / lineH;
        let wz = eyeZ + (horizon - drawStart) * invLine;
        let idx = drawStart * W + x;
        for (let y = drawStart; y < drawEnd; y++) {
          let fz = wz - Math.floor(wz);
          let ty = ((1 - fz) * th) | 0;
          if (ty >= th) ty = th - 1;
          buf[idx] = shade(tdata[ty * tw + tx], lr, lg, lb, fog, fr, fg, fb);
          depth[idx] = dist;
          idx += W;
          wz -= invLine;
        }
      }
      if (drawStart < clip) clip = drawStart;
      top = Math.min(top, drawStart);
      hits++;
      // Keep going only if something taller could show above this wall across open sky.
      if (!tall || hits >= MAX_HITS || clip <= 0 || h >= map.maxWallH) break;
      // Seen from under a roof, nothing beyond the first wall can show.
      if (hits === 1 && ceil[my * mw + mx - (side === 0 ? sx : sy * mw)] !== 0) break;
    }
    if (hits === 0) {
      coverTop[x] = horizon;
      coverBot[x] = horizon;
    } else {
      coverTop[x] = Math.max(0, top);
      coverBot[x] = nearBot;
    }
  }
}

function renderFloorCeil(v: View, bank: TextureBank) {
  const { W, H, buf, depth, coverTop, coverBot, map, posX, posY, horizon, F, eyeZ } = v;
  const mw = map.w;
  const mh = map.h;
  const floorIds = map.floor;
  const ceilIds = map.ceil;
  const L = map.light;
  const LW = (mw + 1) * 3;
  const dyn = v.dyn;
  const nd = dyn.length;
  const exposure = v.exposure;
  const [fr, fg, fb] = map.fogColor;
  const fogPacked = (0xff000000 | (fb << 16) | (fg << 8) | fr) >>> 0;

  const rdxL = v.dirX - v.planeX;
  const rdyL = v.dirY - v.planeY;
  const rdxR = v.dirX + v.planeX;
  const rdyR = v.dirY + v.planeY;

  // Sky panorama setup
  const sky = map.skyTex ? bank.get(map.skyTex) : null;
  const skyScale = sky ? sky.h / (H * 0.85) : 0;
  const skyOffset = sky ? (((v.angle / (Math.PI * 2)) * sky.w * 2) % sky.w + sky.w) % sky.w : 0;
  const skyColStep = sky ? (sky.w * 2 * (2 * Math.atan(v.halfFovTan))) / (Math.PI * 2) / W : 0;

  for (let y = 0; y < H; y++) {
    if (y === horizon) {
      // Horizon row: distance infinite -> fog / sky
      for (let x = 0; x < W; x++) if (y < coverTop[x] || y >= coverBot[x]) buf[y * W + x] = fogPacked;
      continue;
    }
    const isFloor = y > horizon;
    const p = isFloor ? y - horizon : horizon - y;
    const camH = isFloor ? eyeZ : 1 - eyeZ;
    const rowDist = (camH * F) / p;
    const fog = v.fogAt(rowDist);
    const ids = isFloor ? floorIds : ceilIds;
    const stepX = (rowDist * (rdxR - rdxL)) / W;
    const stepY = (rowDist * (rdyR - rdyL)) / W;
    let wx = posX + rowDist * rdxL;
    let wy = posY + rowDist * rdyL;
    let idx = y * W;
    const fullFog = fog >= 0.999;

    for (let x = 0; x < W; x++, idx++, wx += stepX, wy += stepY) {
      if (isFloor ? y < coverBot[x] : y >= coverTop[x]) continue;
      if (fullFog) {
        buf[idx] = fogPacked;
        continue;
      }
      const cx = Math.floor(wx);
      const cy = Math.floor(wy);
      if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) {
        buf[idx] = fogPacked;
        continue;
      }
      const ci = cy * mw + cx;
      const texId = ids[ci];
      if (texId === 0) {
        if (!isFloor && sky) {
          let sx = ((skyOffset + x * skyColStep) | 0) % sky.w;
          let sy = (sky.h - 1 - p * skyScale) | 0;
          if (sy < 0) sy = 0;
          buf[idx] = sky.data[sy * sky.w + sx];
        } else buf[idx] = fogPacked;
        continue;
      }
      const tex = bank.get(texId);
      const tx = (wx * tex.w) & tex.wm;
      const ty = (wy * tex.h) & tex.hm;
      // Bilinear baked light
      const lx = wx - cx;
      const ly = wy - cy;
      const a = cy * LW + cx * 3;
      const c = a + LW;
      let lr = (L[a] + (L[a + 3] - L[a]) * lx) * (1 - ly) + (L[c] + (L[c + 3] - L[c]) * lx) * ly;
      let lg = (L[a + 1] + (L[a + 4] - L[a + 1]) * lx) * (1 - ly) + (L[c + 1] + (L[c + 4] - L[c + 1]) * lx) * ly;
      let lb = (L[a + 2] + (L[a + 5] - L[a + 2]) * lx) * (1 - ly) + (L[c + 2] + (L[c + 5] - L[c + 2]) * lx) * ly;
      for (let i = 0; i < nd; i++) {
        const l = dyn[i];
        const dx = wx - l.x;
        const dy = wy - l.y;
        const d2 = dx * dx + dy * dy;
        const r2 = l.radius * l.radius;
        if (d2 < r2) {
          const k = 1 - d2 / r2;
          const kk = k * k;
          lr += l.r * kk;
          lg += l.g * kk;
          lb += l.b * kk;
        }
      }
      buf[idx] = shade(tex.data[ty * tex.w + tx], lr * exposure, lg * exposure, lb * exposure, fog, fr, fg, fb);
      depth[idx] = rowDist;
    }
  }
}
