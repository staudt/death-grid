# Favela Steps

[Open the sample in the editor](http://localhost:5173/tools/editor.html?level=favela) or [walk the alley](http://localhost:5173/?level=favela). The sample is an Explore sandbox. Duplicate it under a new level name before building.

![View from the alley entrance](preview.png)

Open **Catalog**, filter by **favela_**, and choose the brush and surface before clicking a texture. The brush keys below are local to the sample. A brush edit affects all cells that share that key.

| Keys | Surface | Texture suffixes in order |
| --- | --- | --- |
| B L M | side | brick, window_lit, meter |
| S W D | side | plaster, window, door |
| H O T | side | concrete, ochre, tin |
| . w g p | floor | cement, wet, drain, patio |
| a b c d | side | riser at floor heights 0.25, 0.5, 0.75, 1 |

- Alternate B with L and M. Across the street, combine S with W and D to keep the green paint stripe continuous. Use one-unit walls for a single story. Windows and doors on these walls are decorative. Use a Sliding door edge for a passage.
- Place a warm point light just outside L. Use a cool light at the foot of the stairs. Wet patches are painted into the floor. The lit window needs a light to illuminate nearby surfaces.
- Click **favela_sky** to set the background for all open cells. Leave the ceiling open and keep distant parapets low to see the hillside. Facing east frames the moon at the default field of view.

## Rebuild

Run `npx tsx tools/favela.ts` from the repository root. The extractor reads the 1254 px square source sheets (three columns of walls and two of floors) and the 3:1 sky. It writes 128 px square tiles and a wrapping 2048 by 512 panorama to `public/textures/` and updates the manifest. The browser loads the PNGs. Offline procedural snapshots use fallback materials.
