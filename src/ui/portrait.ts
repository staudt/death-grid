/** Procedural 32x32 pixel-art survivor face. Original design. */

export type Expression = 'neutral' | 'pain' | 'grin';

export interface PortraitPose {
  /** 0 (clean) .. 4 (nearly dead) */
  damage: number;
  /** -1 left, 0 center, 1 right */
  look: number;
  expr: Expression;
  dead: boolean;
}

export const PORTRAIT_SIZE = 32;

/** Damage state from health (0..100). */
export function damageState(health: number): number {
  if (health > 80) return 0;
  if (health > 60) return 1;
  if (health > 40) return 2;
  if (health > 20) return 3;
  return 4;
}

const SKIN = ['#d8a276', '#d29c71', '#c9946d', '#bf8c68', '#b0866a'];
const SKIN_SHADE = ['#b57d58', '#b07853', '#a8714f', '#9e6a4b', '#8f654c'];
const SKIN_DARK = ['#8c5a3c', '#88583a', '#80523a', '#794d37', '#6e4a38'];

export function drawPortrait(g: CanvasRenderingContext2D, pose: PortraitPose) {
  const { damage: d, look, expr, dead } = pose;
  const r = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const skin = SKIN[d];
  const shade = SKIN_SHADE[d];
  const dark = SKIN_DARK[d];
  const BLOOD = '#a3151a';
  const BLOOD_D = '#6a0c12';
  const BLOOD_L = '#d3262b';

  g.clearRect(0, 0, 32, 32);

  /* backdrop: cold gradient + faint vertical bars like a cell wall */
  for (let y = 0; y < 32; y++) r(0, y, 32, 1, y < 12 ? '#232a33' : y < 22 ? '#1d232b' : '#171c22');
  for (let x = 1; x < 32; x += 6) r(x, 0, 1, 32, '#1a2028');

  /* shoulders / jacket */
  r(2, 27, 28, 5, '#2f3b2f');
  r(1, 29, 30, 3, '#2f3b2f');
  r(3, 26, 8, 2, '#3f4f3b');
  r(21, 26, 8, 2, '#3f4f3b');
  r(4, 27, 6, 1, '#566b50');
  r(22, 27, 6, 1, '#566b50');
  r(10, 29, 1, 3, '#1c241c');
  r(21, 29, 1, 3, '#1c241c');
  r(12, 28, 8, 4, '#262626'); // tee
  r(14, 28, 4, 1, '#3a3a3a');
  // strap
  r(5, 28, 2, 4, '#1a1f1a');
  r(6, 30, 1, 1, '#9a8a3a');

  /* neck */
  r(12, 22, 8, 6, shade);
  r(12, 22, 3, 6, skin);
  r(13, 27, 6, 1, dark);

  /* ears */
  r(7, 13, 1, 4, shade);
  r(24, 13, 1, 4, shade);
  r(7, 14, 1, 2, dark);

  /* head silhouette (strong square jaw) */
  r(8, 8, 16, 12, skin);
  r(9, 20, 14, 2, skin);
  r(10, 22, 12, 1, skin);
  r(11, 23, 10, 1, shade);
  // shading (light from the left)
  r(21, 9, 3, 11, shade);
  r(20, 20, 3, 2, shade);
  r(9, 21, 1, 1, shade);
  r(8, 8, 1, 12, skin);
  // jaw edge
  r(9, 20, 1, 3, shade);
  r(22, 22, 1, 1, dark);

  /* cheekbone highlight */
  r(10, 16, 2, 1, '#e8b88e');
  r(20, 16, 1, 1, '#c78f68');

  /* hair: short, messy, dark brown */
  const H = d >= 3 ? '#3a2616' : '#4a3020';
  const HL = '#6c472a';
  r(10, 3, 12, 1, H);
  r(8, 4, 16, 1, H);
  r(7, 5, 18, 3, H);
  r(7, 8, 2, 3, H);
  r(23, 8, 2, 3, H);
  r(8, 8, 3, 1, H);
  r(21, 8, 3, 1, H);
  r(11, 8, 2, 1, H); // fringe tuft
  r(17, 8, 1, 1, H);
  r(10, 4, 3, 1, HL);
  r(15, 5, 4, 1, HL);
  r(9, 6, 2, 1, HL);
  r(19, 4, 2, 1, HL);
  r(6, 6, 1, 2, '#33200f');
  r(25, 6, 1, 2, '#33200f');

  /* brows: heavy, angry slant */
  const BR = '#33210f';
  r(10, 11, 2, 1, BR);
  r(12, 12, 3, 1, BR);
  r(21, 11, 2, 1, BR);
  r(17, 12, 3, 1, BR);
  r(11, 10, 1, 1, BR);
  r(21, 10, 1, 1, BR);
  if (expr === 'grin') {
    // relaxed brows
    r(12, 12, 3, 1, skin);
    r(17, 12, 3, 1, skin);
    r(12, 11, 3, 1, BR);
    r(17, 11, 3, 1, BR);
  }
  if (expr === 'pain') {
    // brows crushed together
    r(14, 12, 1, 1, BR);
    r(17, 12, 1, 1, BR);
    r(15, 12, 2, 1, BR);
    r(10, 11, 1, 1, skin);
    r(22, 11, 1, 1, skin);
  }

  /* eyes */
  const eye = (ex: number, closed: boolean, swollen: boolean) => {
    if (closed || swollen) {
      r(ex, 14, 4, 1, dark);
      r(ex, 15, 4, 1, shade);
      if (dead) {
        // X eyes
        r(ex, 13, 1, 1, '#2a1a12');
        r(ex + 3, 13, 1, 1, '#2a1a12');
        r(ex + 1, 14, 2, 1, '#2a1a12');
        r(ex, 15, 1, 1, '#2a1a12');
        r(ex + 3, 15, 1, 1, '#2a1a12');
      }
      return;
    }
    if (expr === 'pain') {
      // squeezed shut
      r(ex, 14, 4, 1, '#2a1a12');
      r(ex, 15, 4, 1, shade);
      return;
    }
    r(ex, 13, 4, 2, '#ece4d4');
    r(ex, 15, 4, 1, shade);
    r(ex, 13, 4, 1, dark); // upper lid shadow
    const px = ex + 1 + Math.max(-1, Math.min(1, look)) + (look > 0 ? 0 : 0);
    r(px, 13, 2, 2, '#1d3a5c');
    r(px, 14, 1, 1, '#0c1a2c');
    r(px + (look < 0 ? 0 : 1), 13, 1, 1, '#7aa6d6');
  };
  const leftSwollen = d >= 4;
  eye(10, dead, leftSwollen);
  eye(18, dead, false);

  /* nose */
  r(15, 14, 2, 5, skin);
  r(16, 14, 1, 5, shade);
  r(14, 18, 4, 1, dark);
  r(14, 17, 1, 1, shade);
  r(15, 14, 1, 2, '#e8b88e');

  /* mouth + stubble */
  const LIP = '#8a4338';
  const TEETH = '#f1ece0';
  if (expr === 'neutral') {
    r(13, 20, 6, 1, LIP);
    r(12, 21, 1, 1, dark);
    r(19, 21, 1, 1, dark);
    r(14, 21, 4, 1, shade);
  } else if (expr === 'pain') {
    r(12, 20, 8, 3, '#2a0c0c');
    r(13, 20, 6, 1, TEETH);
    r(14, 22, 4, 1, '#7a2a2a');
    r(11, 20, 1, 1, LIP);
    r(20, 20, 1, 1, LIP);
  } else {
    // grin
    r(11, 19, 1, 1, dark);
    r(20, 19, 1, 1, dark);
    r(12, 20, 8, 1, TEETH);
    r(13, 21, 6, 1, '#d9d2c2');
    r(12, 20, 1, 2, '#2a0c0c');
    r(19, 20, 1, 2, '#2a0c0c');
    r(13, 22, 6, 1, LIP);
    r(11, 20, 1, 1, shade);
    r(20, 20, 1, 1, shade);
  }
  if (dead) {
    r(13, 20, 6, 1, '#2a0c0c');
    r(14, 21, 4, 1, shade);
  }
  // stubble (checker dither along jaw and upper lip)
  for (let y = 19; y <= 23; y++)
    for (let x = 9; x <= 22; x++) {
      if ((x + y) % 2 !== 0) continue;
      if (y === 19 && (x < 12 || x > 19)) continue;
      if (y <= 21 && x >= 13 && x <= 18 && expr !== 'neutral') continue;
      if (y === 20 && x >= 13 && x <= 18) continue;
      if (y === 22 && (x < 10 || x > 21)) continue;
      if (y === 23 && (x < 12 || x > 19)) continue;
      r(x, y, 1, 1, '#7d5a42');
    }

  /* signature scar across the right brow/cheek */
  r(22, 11, 1, 2, '#e09a8c');
  r(22, 13, 1, 2, '#d98d80');
  r(21, 15, 1, 1, '#c8786c');
  r(21, 16, 1, 2, '#c8786c');
  r(20, 17, 1, 1, '#b8685c');

  /* ----- damage ----- */
  if (d >= 1) {
    // dirt smears + small cut over the left brow
    r(9, 17, 2, 1, '#79604c');
    r(21, 18, 2, 1, '#79604c');
    r(10, 11, 1, 1, BLOOD);
    r(11, 18, 1, 1, '#6e5444');
  }
  if (d >= 2) {
    // blood trickling from the hairline, over the left brow, down the cheek
    r(12, 8, 1, 1, BLOOD);
    r(12, 9, 1, 3, BLOOD);
    r(11, 12, 1, 2, BLOOD);
    r(11, 14, 1, 1, BLOOD_D);
    r(13, 9, 1, 1, BLOOD_D);
    r(10, 12, 1, 1, BLOOD_L);
    r(9, 17, 1, 3, BLOOD);
    r(9, 20, 1, 1, BLOOD_D);
  }
  if (d >= 3) {
    // bruising around the left eye, split lip, blood on the right side
    r(9, 14, 1, 2, '#6a4268');
    r(10, 16, 4, 1, '#7a4a72');
    r(14, 15, 1, 1, '#7a4a72');
    r(9, 13, 1, 1, '#6a4268');
    r(19, 18, 3, 1, BLOOD_D);
    r(23, 12, 1, 4, BLOOD);
    r(22, 15, 1, 3, BLOOD_D);
    r(16, 21, 1, 2, BLOOD);
    r(16, 23, 1, 1, BLOOD_D);
    r(17, 8, 1, 3, BLOOD);
    r(17, 10, 1, 1, BLOOD_D);
  }
  if (d >= 4) {
    // swollen eye + heavy blood mask, pallor, mouth bleeding
    r(10, 13, 4, 1, '#6a3a60');
    r(9, 12, 6, 1, BLOOD_D);
    r(11, 8, 3, 5, BLOOD);
    r(10, 9, 1, 4, BLOOD_D);
    r(14, 8, 1, 4, BLOOD);
    r(12, 13, 1, 3, BLOOD_L);
    r(12, 16, 1, 3, BLOOD);
    r(13, 19, 1, 1, BLOOD_D);
    r(21, 10, 2, 6, BLOOD);
    r(20, 16, 1, 2, BLOOD_D);
    r(18, 21, 1, 3, BLOOD);
    r(18, 24, 1, 2, BLOOD_D);
    r(15, 22, 3, 1, BLOOD_D);
    r(14, 23, 4, 1, BLOOD);
    r(15, 24, 2, 1, BLOOD_D);
    // hair clumped with blood
    r(9, 5, 3, 1, BLOOD_D);
    r(18, 6, 2, 1, BLOOD_D);
    // torn jacket collar splatter
    r(8, 27, 2, 2, BLOOD_D);
    r(22, 28, 3, 1, BLOOD);
  }
  if (d >= 2) {
    // jacket spatter
    r(13, 28, 2, 1, BLOOD_D);
  }

  /* vignette: darken the corners for depth */
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, 0, 32, 1);
  g.fillRect(0, 0, 1, 32);
  g.fillRect(31, 0, 1, 32);
}
