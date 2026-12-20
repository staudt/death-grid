/** Survivor expressions and injury states from the three-by-four HUD sheet. */

export type Expression = 'neutral' | 'pain' | 'grin';

export interface PortraitPose {
  /** 0 (clean) .. 4 (nearly dead) */
  damage: number;
  /** -1 left, 0 center, 1 right */
  look: number;
  expr: Expression;
  dead: boolean;
}

export const PORTRAIT_SIZE = 64;

/** Damage state from health (0..100). */
export function damageState(health: number): number {
  if (health > 80) return 0;
  if (health > 60) return 1;
  if (health > 40) return 2;
  if (health > 20) return 3;
  return 4;
}

let sheet: HTMLImageElement | undefined;

export function drawPortrait(g: CanvasRenderingContext2D, pose: PortraitPose) {
  if (!sheet) {
    sheet = new Image();
    sheet.src = import.meta.env.BASE_URL + 'sprites/hud/portrait.png';
  }
  if (!sheet.complete) {
    sheet.addEventListener('load', () => drawPortrait(g, pose), { once: true });
    return;
  }
  if (!sheet.naturalWidth) return;
  const { damage, look, expr, dead } = pose;
  const size = PORTRAIT_SIZE;
  const frame = dead ? 10 : damage ? 5 + damage : expr === 'pain' ? 4 : expr === 'grin' ? 3 :
    look < 0 ? 1 : look > 0 ? 2 : 0;
  g.imageSmoothingEnabled = false;
  g.drawImage(sheet, frame % 3 * size, Math.floor(frame / 3) * size, size, size, 0, 0, size, size);
  if (!damage || dead) return;

  // Change the expression locally so wounds persist and the swollen eye stays shut.
  const patch = (cell: number, x: number, y: number, w: number, h: number) => {
    g.drawImage(sheet!, cell % 3 * size + x, Math.floor(cell / 3) * size + y, w, h, x, y, w, h);
  };
  if (expr === 'pain') {
    patch(11, 18, 26, 12, 5);
    if (damage < 4) patch(damage === 1 ? 4 : 11, 35, 26, 12, 5);
    patch(11, 26, 42, 14, 8);
  } else if (expr === 'grin') {
    patch(3, 25, 42, 17, 7);
  } else if (look) {
    const glance = look < 0 ? 1 : 2;
    patch(glance, 21, 27, 7, 4);
    if (damage < 4) patch(glance, 39, 27, 7, 4);
  }
}
