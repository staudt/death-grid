# Texture overrides

Every wall/floor/ceiling/door/sky texture in Dead Grid is generated in code
(`src/content/procedural.ts`). To replace one with hand-made art:

1. Save an **opaque** PNG named `<name>.png` in this folder, where `<name>` is the procedural
   texture name (e.g. `brick_red.png`, `door_safe.png`, `sky_night.png`).
2. Size must be a **power of two** in both dimensions (64x64 is the standard; 128x128, 32x32 or
   non-square like 512x128 for the sky also work). Textures that are not power-of-two are ignored.
3. Add the name (without `.png`) to `index.json`, which is a plain JSON array of the names that
   have a PNG:

   ```json
   ["brick_red", "door_safe"]
   ```

Only names listed in `index.json` are requested, so missing files never cause 404 noise. If
`index.json` is empty or missing, the generated textures are used.

Overrides are applied by `applyTextureOverrides()` in `src/assets/overrides.ts`; the texture keeps
the same id, so level JSON does not need to change.

Texture names: brick_red, brick_dark, brick_graffiti, concrete, concrete_stripe, tile_white,
tile_subway, tile_subway_floor, floor_tile, lab_panel, metal_shutter, hazard_stripe, wood_crate,
chainlink_wall, asphalt, wet_asphalt, sidewalk, ceiling, ceiling_light_panel, door_metal,
door_safe, door_key_red, door_key_blue, door_key_yellow, sky_night.
