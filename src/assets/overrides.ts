import { loadImageTexture, type TextureBank } from '../render/texture';

/**
 * Replace procedural textures with hand-made PNGs.
 *
 * Reads `${baseUrl}textures/index.json` (an array of texture names that have a PNG), then, for every
 * requested name that is listed there, loads `${baseUrl}textures/<name>.png` and swaps it into the
 * bank (same name => same texture id, so map data keeps working). Everything missing is skipped
 * silently; if index.json itself is missing nothing happens (and no per-file 404s are issued).
 */
export async function applyTextureOverrides(bank: TextureBank, baseUrl: string, names: string[]): Promise<void> {
  let present: Set<string>;
  try {
    const res = await fetch(`${baseUrl}textures/index.json`);
    if (!res.ok) return;
    const json: unknown = await res.json();
    if (!Array.isArray(json)) return;
    present = new Set(json.filter((n): n is string => typeof n === 'string'));
  } catch {
    return; // no index.json (or not valid JSON): nothing to override
  }

  await Promise.all(
    names
      .filter((n) => present.has(n))
      .map(async (name) => {
        try {
          const tex = await loadImageTexture(name, `${baseUrl}textures/${name}.png`);
          // Textures must be power-of-two for the raycaster's wrap-around masks.
          if ((tex.w & (tex.w - 1)) !== 0 || (tex.h & (tex.h - 1)) !== 0) {
            console.warn(`Texture override "${name}" is ${tex.w}x${tex.h}; sizes must be powers of two. Ignored.`);
            return;
          }
          bank.add(tex);
        } catch {
          /* listed but unreadable: keep the generated texture */
        }
      }),
  );
}
