import { rgb } from '../core/math';

/** Power-of-two texture in framebuffer pixel layout (little-endian ABGR Uint32). */
export interface Texture {
  name: string;
  w: number;
  h: number;
  /** w-1 / h-1 for fast wrapping (w,h are powers of two). */
  wm: number;
  hm: number;
  data: Uint32Array;
}

export function createTexture(name: string, w: number, h: number): Texture {
  return { name, w, h, wm: w - 1, hm: h - 1, data: new Uint32Array(w * h) };
}

/** Texture registry: name -> numeric id used in map data. Id 0 is reserved for "none". */
export class TextureBank {
  private list: Texture[] = [createTexture('none', 1, 1)];
  private byName = new Map<string, number>();

  add(tex: Texture): number {
    const existing = this.byName.get(tex.name);
    if (existing !== undefined) {
      this.list[existing] = tex; // allows real art to replace a procedural placeholder
      return existing;
    }
    this.list.push(tex);
    this.byName.set(tex.name, this.list.length - 1);
    return this.list.length - 1;
  }
  id(name: string): number {
    const id = this.byName.get(name);
    if (id === undefined) throw new Error(`Unknown texture "${name}"`);
    return id;
  }
  has(name: string) {
    return this.byName.has(name);
  }
  get(id: number): Texture {
    return this.list[id];
  }
  get all(): readonly Texture[] {
    return this.list;
  }
}

/** Load an image file as a Texture (for drop-in replacement of procedural art). */
export async function loadImageTexture(name: string, url: string): Promise<Texture> {
  const img = await loadImage(url);
  const tex = createTexture(name, img.width, img.height);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, img.width, img.height);
  tex.data.set(new Uint32Array(id.data.buffer));
  return tex;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

/** Helper for procedural generators. */
export function paint(tex: Texture, fn: (x: number, y: number) => [number, number, number]) {
  for (let y = 0; y < tex.h; y++)
    for (let x = 0; x < tex.w; x++) {
      const [r, g, b] = fn(x, y);
      tex.data[y * tex.w + x] = rgb(r | 0, g | 0, b | 0);
    }
  return tex;
}
