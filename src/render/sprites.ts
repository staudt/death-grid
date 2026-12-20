import type { AtlasFrame, SpriteAtlas } from '../assets/atlas';
import { TAU } from '../core/math';
import { loadImage } from './texture';
import { shade, type View } from './view';

/** An atlas with its pixels decoded for software rendering. */
export interface LoadedAtlas extends SpriteAtlas {
  pw: number;
  ph: number;
  pixels: Uint32Array;
}

export async function loadAtlas(baseUrl: string, name: string): Promise<LoadedAtlas> {
  const json = (await (await fetch(`${baseUrl}sprites/${name}.json`)).json()) as SpriteAtlas;
  const img = await loadImage(`${baseUrl}sprites/${json.image}`);
  return { ...json, ...decode(img) };
}

/** Wrap procedurally drawn canvas art as a one-frame-per-anim atlas. */
export function atlasFromCanvas(
  name: string,
  canvas: HTMLCanvasElement,
  frames: AtlasFrame[],
  anims: SpriteAtlas['anims'],
  refHeight: number,
): LoadedAtlas {
  const ctx = canvas.getContext('2d')!;
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    name,
    image: '',
    directions: 1,
    refHeight,
    frames,
    anims,
    pw: canvas.width,
    ph: canvas.height,
    pixels: new Uint32Array(d.data.buffer.slice(0)),
  };
}

function decode(img: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, img.width, img.height);
  return { pw: img.width, ph: img.height, pixels: new Uint32Array(d.data.buffer) };
}

/**
 * Pick the atlas direction column for a sprite.
 * Direction 0 = sprite faces the viewer; indices increase as the viewer orbits the sprite
 * (see docs/ART_SPEC.md). `dirSign` lets an atlas whose columns rotate the other way be used as-is.
 */
export function pickDirection(
  spriteX: number,
  spriteY: number,
  facing: number,
  viewX: number,
  viewY: number,
  directions: number,
  dirSign = 1,
) {
  if (directions <= 1) return 0;
  const toViewer = Math.atan2(viewY - spriteY, viewX - spriteX);
  // With world y pointing "down", facing - toViewer grows as the character turns toward screen-left,
  // matching the sheet order: 0 front, 2 faces screen-left, 4 back, 6 faces screen-right.
  let rel = (facing - toViewer) * dirSign;
  rel = ((rel % TAU) + TAU) % TAU;
  return Math.round(rel / (TAU / directions)) % directions;
}

export interface WorldSprite {
  x: number;
  y: number;
  /** Height of the sprite's anchor above the floor (world units). */
  z: number;
  /** World height that `atlas.refHeight` source pixels map to. */
  height: number;
  atlas: LoadedAtlas;
  frame: number;
  flipX?: boolean;
  /** 0..1 white flash (hit feedback). */
  flash?: number;
  /** Ignore lighting (muzzle flashes, fire, glowing eyes). */
  fullbright?: boolean;
  /** Per-channel color multiplier (enemy variants). */
  tint?: [number, number, number];
  /** Internal: depth, set during sorting. */
  _d?: number;
}

const tmpL = new Float32Array(3);

/** Draw world sprites back-to-front, clipped per column against the wall depth buffer. */
export function renderSprites(v: View, sprites: WorldSprite[]) {
  const { W, H, buf, depth, posX, posY, dirX, dirY, planeX, planeY, horizon, F, eyeZ } = v;
  const invDet = 1 / (planeX * dirY - dirX * planeY);
  const [fr, fgc, fb] = v.map.fogColor;

  for (const s of sprites) {
    const rx = s.x - posX;
    const ry = s.y - posY;
    s._d = rx * dirX + ry * dirY;
  }
  sprites.sort((a, b) => b._d! - a._d!);

  for (const s of sprites) {
    const rx = s.x - posX;
    const ry = s.y - posY;
    const tX = invDet * (dirY * rx - dirX * ry);
    const tY = invDet * (-planeY * rx + planeX * ry); // depth
    if (tY < 0.08 || tY >= v.map.fogFar) continue;

    const at = s.atlas;
    const fr0 = at.frames[s.frame];
    if (!fr0) continue;
    const scale = (s.height * F) / tY / at.refHeight; // screen px per source px
    // tX is the lateral offset in camera-plane units (+ = right of view), tY the forward depth.
    const screenX = (W / 2) * (1 + tX / tY);
    const feetY = horizon + (eyeZ - s.z) * (F / tY);

    const dw = fr0.w * scale;
    const dh = fr0.h * scale;
    const left = s.flipX ? screenX - (fr0.w - fr0.ax) * scale : screenX - fr0.ax * scale;
    const topY = feetY - fr0.ay * scale;

    let x0 = Math.max(0, Math.ceil(left));
    const x1 = Math.min(W, Math.ceil(left + dw));
    const y0 = Math.max(0, Math.ceil(topY));
    // Sprites below the floor (z < 0) are clipped at the floor line.
    const floorY = s.z < 0 ? Math.ceil(horizon + eyeZ * (F / tY)) : H;
    const y1 = Math.min(H, floorY, Math.ceil(topY + dh));
    if (x0 >= x1 || y0 >= y1) continue;

    if (s.fullbright) {
      tmpL[0] = tmpL[1] = tmpL[2] = 1;
    } else v.lightAt(s.x, s.y, tmpL);
    const fog = v.fogAt(tY);
    const flash = s.flash ?? 0;
    const tint = s.tint;
    const lr = (tmpL[0] + flash * 3) * (tint ? tint[0] : 1);
    const lg = (tmpL[1] + flash * 3) * (tint ? tint[1] : 1);
    const lb = (tmpL[2] + flash * 3) * (tint ? tint[2] : 1);
    const inv = 1 / scale;
    const pix = at.pixels;
    const pw = at.pw;

    for (; x0 < x1; x0++) {
      let sxp = ((x0 + 0.5 - left) * inv) | 0;
      if (sxp >= fr0.w) sxp = fr0.w - 1;
      if (s.flipX) sxp = fr0.w - 1 - sxp;
      const col = fr0.x + sxp;
      let idx = y0 * W + x0;
      for (let y = y0; y < y1; y++, idx += W) {
        let syp = ((y + 0.5 - topY) * inv) | 0;
        if (syp >= fr0.h) syp = fr0.h - 1;
        const c = pix[(fr0.y + syp) * pw + col];
        if (c >>> 24 < 128 || tY >= depth[idx]) continue;
        buf[idx] = shade(c, lr, lg, lb, fog, fr, fgc, fb);
      }
    }
  }
}

/**
 * Draw an atlas frame in screen space (viewmodel / HUD-in-world effects).
 * (ax, ay) of the frame is placed at (px, py). Light multiplies color (1 = unlit art).
 */
export function drawScreenFrame(
  v: View,
  at: LoadedAtlas,
  frameIdx: number,
  px: number,
  py: number,
  scale: number,
  light: [number, number, number] = [1, 1, 1],
  /** Repeat the frame's last row down to the screen bottom (viewmodels whose forearm/stock ends in a flat cut). */
  extendBottom = false,
  roll = 0,
) {
  const f = at.frames[frameIdx];
  if (!f) return;
  const { W, H, buf } = v;
  if (roll) {
    // Inverse sample a rigid viewmodel around its atlas anchor. Increment the
    // source coordinates along each scanline to keep trig out of the pixel loop.
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const cx = (f.w / 2 - f.ax) * scale;
    const cy = (f.h / 2 - f.ay) * scale;
    const mx = px + cx * c - cy * s;
    const my = py + cx * s + cy * c;
    const rx = (f.w * Math.abs(c) + f.h * Math.abs(s)) * scale / 2;
    const ry = (f.w * Math.abs(s) + f.h * Math.abs(c)) * scale / 2;
    const x0 = Math.max(0, Math.floor(mx - rx));
    const x1 = Math.min(W, Math.ceil(mx + rx));
    const y1 = Math.min(H, Math.ceil(my + ry));
    const du = c / scale;
    const dv = s / scale;
    for (let y = Math.max(0, Math.floor(my - ry)); y < y1; y++) {
      let u = f.ax + (x0 + 0.5 - px) * du + (y + 0.5 - py) * dv;
      let v = f.ay - (x0 + 0.5 - px) * dv + (y + 0.5 - py) * du;
      for (let x = x0; x < x1; x++, u += du, v -= dv) {
        if (u < 0 || v < 0 || u >= f.w || v >= f.h) continue;
        const pixel = at.pixels[(f.y + (v | 0)) * at.pw + f.x + (u | 0)];
        if (pixel >>> 24 >= 128) buf[y * W + x] = shade(pixel, light[0], light[1], light[2], 0, 0, 0, 0);
      }
    }
    return;
  }
  const left = px - f.ax * scale;
  const top = py - f.ay * scale;
  const x0 = Math.max(0, Math.ceil(left));
  const x1 = Math.min(W, Math.ceil(left + f.w * scale));
  const y0 = Math.max(0, Math.ceil(top));
  const y1 = extendBottom ? H : Math.min(H, Math.ceil(top + f.h * scale));
  const inv = 1 / scale;
  const pix = at.pixels;
  const pw = at.pw;
  for (let y = y0; y < y1; y++) {
    const sy = Math.min(f.h - 1, ((y + 0.5 - top) * inv) | 0);
    const rowBase = (f.y + sy) * pw + f.x;
    let idx = y * W + x0;
    for (let x = x0; x < x1; x++, idx++) {
      const sx = Math.min(f.w - 1, ((x + 0.5 - left) * inv) | 0);
      const c = pix[rowBase + sx];
      if (c >>> 24 < 128) continue;
      buf[idx] = shade(c, light[0], light[1], light[2], 0, 0, 0, 0);
    }
  }
}
