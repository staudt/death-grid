import type { View } from '../render/view';

/**
 * Procedural aim-down-sights views, drawn straight into the framebuffer.
 *
 * Side-view weapon sprites can't be "aimed" (their sight isn't on the barrel axis), so ADS swaps
 * to a rear view looking down the sight with the aim point exactly at screen center, where
 * bullets go. Real art can replace this: give the weapon atlas an `ads` anim whose anchor is
 * the aim point (see docs/ART_SPEC.md).
 */
export type SightKind = 'reddot' | 'barrel' | 'iron';

export interface AdsParams {
  kind: SightKind;
  /** Screen-space offset of the whole assembly (rise-in, recoil, sway), in px. */
  ox: number;
  oy: number;
  /** World light on the gun (per channel). */
  light: ArrayLike<number>;
  /** 0..1 muzzle flash. */
  flash: number;
  /** For the flash flicker. */
  time: number;
}

type RGB = [number, number, number];

export function drawAdsSight(v: View, p: AdsParams) {
  const u = v.H / 360;
  const cx = v.W / 2 + p.ox;
  const cy = v.H / 2 + p.oy;
  const L = p.light;
  const d = new Draw(v, L);
  if (p.kind === 'iron') drawIron(d, cx, cy, u, p);
  else drawLongGun(d, cx, cy, u, p);
}

function drawLongGun(d: Draw, cx: number, cy: number, u: number, p: AdsParams) {
  const bare = p.kind === 'barrel';
  const H = d.v.H;
  // Muzzle blast seen through/over the sight, before the housing so the frame occludes it.
  if (p.flash > 0.05) {
    const r = (18 + 26 * p.flash) * u;
    d.glow(cx, cy - 6 * u, r, [255, 190, 90], p.flash * 0.9);
    d.glow(cx, cy - 6 * u, r * 0.45, [255, 240, 200], p.flash);
  }

  // Receiver seen from behind: tapered dark block from the sight base down off-screen.
  const topW = (bare ? 66 : 54) * u;
  const botW = (bare ? 190 : 160) * u;
  const rTop = cy + 38 * u;
  d.trapezoid(cx, rTop, topW, botW, H + 4 * u, [40, 41, 46], [70, 72, 80]);
  // Center ridge / rail line on the receiver
  d.rect(cx - 2 * u, rTop, 4 * u, H - rTop, [58, 60, 67]);
  // Charging-handle grooves / receiver panel lines
  d.rect(cx - 22 * u, rTop + 14 * u, 3 * u, H - rTop, [26, 27, 31]);
  d.rect(cx + 19 * u, rTop + 14 * u, 3 * u, H - rTop, [26, 27, 31]);
  if (bare) {
    // The upper edge of the bare barrel meets the aim point.
    d.trapezoid(cx, cy, 16 * u, 52 * u, rTop, [41, 36, 47], [114, 99, 105]);
    d.trapezoid(cx, cy + 2 * u, 5 * u, 15 * u, rTop, [85, 76, 88], [135, 119, 119]);
    d.rect(cx - 31 * u, rTop, 62 * u, 3 * u, [116, 101, 109]);
    d.rect(cx - 33 * u, rTop + 4 * u, 66 * u, 2 * u, [19, 16, 25]);
  } else {
    drawOptic(d, cx, cy, u);
  }

  hand(d, cx - 70 * u, H - 58 * u, u, -1);
  hand(d, cx + 78 * u, H - 40 * u, u, 1);
}

function drawOptic(d: Draw, cx: number, cy: number, u: number) {
  // Picatinny rail the sight sits on
  const railW = 60 * u;
  d.rect(cx - railW / 2, cy + 32 * u, railW, 7 * u, [30, 31, 35]);
  for (let x = -railW / 2 + 2 * u; x < railW / 2 - 3 * u; x += 7 * u) d.rect(cx + x, cy + 32 * u, 3 * u, 2 * u, [62, 64, 72]);

  // Sight housing (outer frame)
  // Compact holographic sight: hooded window on a base, aim point in the upper-middle of the glass.
  const ow = 40 * u;
  const top = cy - 30 * u;
  const bot = cy + 33 * u;
  const side = 7 * u;
  const roof = 9 * u;
  const base = 22 * u;
  // Glass first: tint whatever is behind it, plus a soft reflection streak.
  d.tint(cx - ow + side, top + roof, (ow - side) * 2, bot - base - top - roof, [0.86, 0.9, 1.0], [6, 4, 14]);
  d.streak(cx - ow + side, top + roof, (ow - side) * 2, bot - base - top - roof);
  // Frame
  const frame: RGB = [30, 31, 36];
  const hi: RGB = [78, 80, 90];
  d.rect(cx - ow, top, ow * 2, roof, frame); // roof
  d.rect(cx - ow, top, side, bot - top, frame); // left post
  d.rect(cx + ow - side, top, side, bot - top, frame); // right post
  d.rect(cx - ow, bot - base, ow * 2, base, frame); // base
  d.rect(cx - ow, top, ow * 2, 2 * u, hi); // roof highlight
  d.rect(cx - ow, top, 2 * u, bot - top, hi); // left edge highlight
  d.rect(cx - ow + side - 1.5 * u, top + roof, 1.5 * u, bot - base - top - roof, [16, 16, 20]); // inner shadow
  // Brightness knob + screws on the base
  d.rect(cx + ow - side - 14 * u, bot - base + 5 * u, 10 * u, 8 * u, [52, 54, 60]); // brightness buttons
  d.rect(cx - ow + side + 4 * u, bot - base + 5 * u, 10 * u, 8 * u, [52, 54, 60]);
  d.rect(cx - ow, bot - base, ow * 2, 1.5 * u, [60, 62, 70]); // base top edge
  // Hood ears over the window
  d.rect(cx - ow - 3 * u, top - 3 * u, 8 * u, 16 * u, frame);
  d.rect(cx + ow - 5 * u, top - 3 * u, 8 * u, 16 * u, frame);

  // The dot: fullbright, slightly bloomed by the post pass.
  // Holographic reticle: ring + center dot, emissive so it pops on dark and bloody targets.
  d.glow(cx, cy, 7 * u, [255, 30, 20], 0.55);
  d.ring(cx, cy, 9 * u, Math.max(1, 0.9 * u), [255, 60, 45]);
  d.disc(cx, cy, Math.max(1.2, 1.8 * u), [255, 90, 70]);
  d.disc(cx, cy, Math.max(0.6, 0.7 * u), [255, 230, 220]);
}

function drawIron(d: Draw, cx: number, cy: number, u: number, p: AdsParams) {
  const H = d.v.H;
  if (p.flash > 0.05) {
    const r = (14 + 20 * p.flash) * u;
    d.glow(cx, cy - 4 * u, r, [255, 190, 90], p.flash * 0.9);
    d.glow(cx, cy - 4 * u, r * 0.4, [255, 240, 200], p.flash);
  }
  const metal: RGB = [38, 39, 44];
  const hi: RGB = [80, 82, 92];
  // Front post: its top is the aim point (cy).
  d.rect(cx - 3 * u, cy, 6 * u, 16 * u, [30, 30, 34]);
  d.disc(cx, cy + 3 * u, Math.max(1, 1.6 * u), [120, 255, 140]); // tritium dot
  // Slide rear face
  const sw = 24 * u;
  const sTop = cy + 10 * u;
  d.rect(cx - sw, sTop, sw * 2, H - sTop, metal);
  d.rect(cx - sw, sTop, sw * 2, 2 * u, hi);
  for (let y = sTop + 10 * u; y < sTop + 46 * u; y += 6 * u) d.rect(cx - sw + 4 * u, y, sw * 2 - 8 * u, 2 * u, [26, 26, 30]); // serrations
  // Rear sight blocks with the notch the front post sits in
  const notch = 7 * u;
  d.rect(cx - sw, cy + 2 * u, sw - notch, 10 * u, [28, 28, 32]);
  d.rect(cx + notch, cy + 2 * u, sw - notch, 10 * u, [28, 28, 32]);
  d.rect(cx - sw, cy + 2 * u, sw - notch, 1.5 * u, hi);
  d.rect(cx + notch, cy + 2 * u, sw - notch, 1.5 * u, hi);
  d.disc(cx - 16 * u, cy + 7 * u, Math.max(1, 1.5 * u), [120, 255, 140]);
  d.disc(cx + 16 * u, cy + 7 * u, Math.max(1, 1.5 * u), [120, 255, 140]);
  // Two-handed grip below the slide
  // Frame + grip below the slide, wrapped by both hands (kept above the HUD bar)
  d.rect(cx - sw * 0.8, sTop + 52 * u, sw * 1.6, H - sTop, [30, 30, 34]);
  hand(d, cx - 30 * u, H - 52 * u, u, -1);
  hand(d, cx + 30 * u, H - 44 * u, u, 1);
}

/**
 * Hand gripping from below (matches the shotgun art: fingerless gloves, dark jacket sleeve).
 * `side` = -1 for the left hand, 1 for the right; (x, y) is the back of the hand.
 */
function hand(d: Draw, x: number, y: number, u: number, side: number) {
  // Sleeve running down and outward off the bottom edge
  d.quad(x - 20 * u, y + 6 * u, x + 20 * u, y + 6 * u, x + side * 70 * u + 34 * u, y + 120 * u, x + side * 70 * u - 34 * u, y + 120 * u, [46, 42, 38]);
  // Back of the glove
  d.ellipse(x, y + 4 * u, 27 * u, 21 * u, [40, 33, 30]);
  d.ellipse(x - side * 4 * u, y - 4 * u, 21 * u, 10 * u, [54, 44, 39]); // knuckle highlight
  // Four fingers wrapping over the top/inner side: glove band + exposed skin tips
  for (let i = 0; i < 4; i++) {
    const fx = x - side * (14 - i * 9) * u;
    const fy = y - 14 * u + Math.abs(i - 1.5) * 2 * u;
    d.ellipse(fx, fy, 5 * u, 9 * u, [44, 36, 32]);
    d.ellipse(fx, fy - 8 * u, 4.2 * u, 4 * u, [190, 136, 108]);
    d.rect(fx - 4 * u, fy - 9 * u, 1 * u, 3 * u, [150, 104, 82]); // knuckle crease shadow
  }
  // Thumb along the side
  d.ellipse(x + side * 22 * u, y - 2 * u, 7 * u, 13 * u, [190, 136, 108]);
}

/* ------------------------------------------------------------------ raster helpers */

class Draw {
  constructor(
    readonly v: View,
    private readonly L: ArrayLike<number>,
  ) {}

  private put(i: number, c: RGB) {
    const r = Math.min(255, c[0] * this.L[0]);
    const g = Math.min(255, c[1] * this.L[1]);
    const b = Math.min(255, c[2] * this.L[2]);
    this.v.buf[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }

  rect(x: number, y: number, w: number, h: number, c: RGB) {
    const { W, H } = this.v;
    const x0 = Math.max(0, Math.round(x));
    const x1 = Math.min(W, Math.round(x + w));
    const y0 = Math.max(0, Math.round(y));
    const y1 = Math.min(H, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.put(yy * W + xx, c);
  }

  /** Symmetric trapezoid centered on cx, with a lighter top edge. */
  trapezoid(cx: number, y0: number, topW: number, botW: number, y1: number, c: RGB, edge: RGB) {
    const { W, H } = this.v;
    const ya = Math.max(0, Math.round(y0));
    const yb = Math.min(H, Math.round(y1));
    for (let y = ya; y < yb; y++) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      const hw = (topW + (botW - topW) * t) / 2;
      const xa = Math.max(0, Math.round(cx - hw));
      const xb = Math.min(W, Math.round(cx + hw));
      const col = y - ya < 2 ? edge : c;
      for (let x = xa; x < xb; x++) {
        // subtle vertical shading: darker toward the sides
        const k = 1 - (Math.abs(x - cx) / hw) * 0.35;
        this.put(y * W + x, [col[0] * k, col[1] * k, col[2] * k]);
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB) {
    const { W, H } = this.v;
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, Math.ceil(cy + ry)); y++)
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(W, Math.ceil(cx + rx)); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) {
          const k = 1.1 - 0.35 * (dy + 1) * 0.5; // lit from above
          this.put(y * W + x, [c[0] * k, c[1] * k, c[2] * k]);
        }
      }
  }

  /** Unlit solid disc (emissive). */
  disc(cx: number, cy: number, r: number, c: RGB) {
    const { W, H, buf } = this.v;
    const px = (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, Math.ceil(cx + r)); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) buf[y * W + x] = px;
  }

  /** Filled convex quad (a, b, c, d in order), lit. */
  quad(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, c: RGB) {
    const { W, H } = this.v;
    const xs = [ax, bx, cx, dx];
    const ys = [ay, by, cy, dy];
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(H, Math.ceil(Math.max(...ys)));
    for (let y = y0; y < y1; y++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < 4; k++) {
        const x1 = xs[k], y1e = ys[k], x2 = xs[(k + 1) % 4], y2 = ys[(k + 1) % 4];
        const yy = y + 0.5;
        if ((yy < y1e) === (yy < y2)) continue;
        const t = (yy - y1e) / (y2 - y1e);
        const xi = x1 + (x2 - x1) * t;
        lo = Math.min(lo, xi);
        hi = Math.max(hi, xi);
      }
      for (let x = Math.max(0, Math.round(lo)); x < Math.min(W, Math.round(hi)); x++) this.put(y * W + x, c);
    }
  }

  /** Unlit ring outline (emissive). */
  ring(cx: number, cy: number, r: number, thick: number, c: RGB) {
    const { W, H, buf } = this.v;
    const px = (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
    const ro = r + thick / 2;
    const ri = r - thick / 2;
    for (let y = Math.max(0, Math.floor(cy - ro)); y < Math.min(H, Math.ceil(cy + ro)); y++)
      for (let x = Math.max(0, Math.floor(cx - ro)); x < Math.min(W, Math.ceil(cx + ro)); x++) {
        const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (d2 <= ro * ro && d2 >= ri * ri) buf[y * W + x] = px;
      }
  }

  /** Additive radial glow (emissive, unlit). */
  glow(cx: number, cy: number, r: number, c: RGB, strength: number) {
    const { W, H, buf } = this.v;
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, Math.ceil(cx + r)); x++) {
        const d2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const k = (1 - d2) * (1 - d2) * strength;
        const i = y * W + x;
        const o = buf[i];
        const rr = Math.min(255, (o & 255) + c[0] * k);
        const gg = Math.min(255, ((o >> 8) & 255) + c[1] * k);
        const bb = Math.min(255, ((o >> 16) & 255) + c[2] * k);
        buf[i] = (0xff000000 | (bb << 16) | (gg << 8) | rr) >>> 0;
      }
  }

  /** Multiply + add over what's already there (sight glass coating). */
  tint(x: number, y: number, w: number, h: number, mul: [number, number, number], add: RGB) {
    const { W, H, buf } = this.v;
    for (let yy = Math.max(0, Math.round(y)); yy < Math.min(H, Math.round(y + h)); yy++)
      for (let xx = Math.max(0, Math.round(x)); xx < Math.min(W, Math.round(x + w)); xx++) {
        const i = yy * W + xx;
        const o = buf[i];
        const rr = Math.min(255, (o & 255) * mul[0] + add[0]);
        const gg = Math.min(255, ((o >> 8) & 255) * mul[1] + add[1]);
        const bb = Math.min(255, ((o >> 16) & 255) * mul[2] + add[2]);
        buf[i] = (0xff000000 | (bb << 16) | (gg << 8) | rr) >>> 0;
      }
  }

  /** Faint diagonal reflection across the glass. */
  streak(x: number, y: number, w: number, h: number) {
    const { W, H, buf } = this.v;
    for (let yy = Math.max(0, Math.round(y)); yy < Math.min(H, Math.round(y + h)); yy++)
      for (let xx = Math.max(0, Math.round(x)); xx < Math.min(W, Math.round(x + w)); xx++) {
        const t = (xx - x) / w + (yy - y) / h; // 0..2 along the diagonal
        const band = Math.abs(t - 0.55);
        if (band > 0.12) continue;
        const k = (1 - band / 0.12) * 18;
        const i = yy * W + xx;
        const o = buf[i];
        const rr = Math.min(255, (o & 255) + k);
        const gg = Math.min(255, ((o >> 8) & 255) + k);
        const bb = Math.min(255, ((o >> 16) & 255) + k * 1.2);
        buf[i] = (0xff000000 | (bb << 16) | (gg << 8) | rr) >>> 0;
      }
  }
}
