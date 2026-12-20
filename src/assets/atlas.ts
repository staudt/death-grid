/**
 * Sprite atlas format produced by tools/sprites/extract.ts and consumed by the engine.
 * Files: public/sprites/<name>.png + public/sprites/<name>.json
 */

export interface AtlasFrame {
  /** Rect inside the atlas PNG (pixels). */
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Anchor point (pixels, relative to frame top-left; may be outside the frame).
   * World sprites: the feet/ground contact point (bottom-center).
   * Viewmodels: a stable reference point (bottom-right of the weapon) so frames don't jitter.
   */
  ax: number;
  ay: number;
}

export interface AtlasAnim {
  /**
   * frames[direction][i] = index into SpriteAtlas.frames.
   * For 8-directional sprites: 0 = facing the viewer, 1 = front-3/4 facing screen-left,
   * 2 = profile facing screen-left, 3 = back-3/4, 4 = back, 5..7 mirror 3..1 (facing screen-right).
   * Anchors may lie outside the frame rect (viewmodel alignment); never clamp them.
   * Non-directional anims have exactly one direction array.
   */
  frames: number[][];
  fps: number;
  loop: boolean;
}

export interface SpriteAtlas {
  name: string;
  /** PNG file name relative to the json (e.g. "possessed-motion.png"). */
  image: string;
  /** 1 for non-directional (weapons), 8 for directional world sprites. */
  directions: number;
  /**
   * Reference height in source pixels of a "full size" frame (e.g. a standing zombie's height),
   * used by the engine to scale sprites to world units consistently.
   */
  refHeight: number;
  frames: AtlasFrame[];
  anims: Record<string, AtlasAnim>;
}
