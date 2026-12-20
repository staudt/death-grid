# Favela building kit

[Edit Favela Courtyard](http://localhost:5173/tools/editor.html?level=courtyard) or [walk through the rooms](http://localhost:5173/?level=courtyard). Both samples are open-ended Explore maps without enemies or exits.

![Living room with a shuttered window, plant and seating](interior.png)

## Furnish a room

Filter **Catalog** by **favela_**. Select a wall brush and assign **side**. For walkable cells select **floor** and **ceil** on the same brush. Use **Cover** for an open cell and keep one unit of headroom. Choose **Objects** for freestanding props. All names below omit the `favela_` prefix.

| Space | Walls | Floor | Props |
| --- | --- | --- | --- |
| Living room | cream, curtains, pictures, turquoise, books, fan | boards | sofa, plant, armchair, tv |
| Bedroom | cream, pictures | ceramic | bed, wardrobe, nightstand, pedestal_fan |
| Kitchen | kitchen, sink, stove | star_tile | cylinder |
| Bathroom | bath, basin, shower | mosaic | basket |
| Market | groceries, cooler, crates | terrazzo | bottles |
| Garage | block, tools, breakers | red_cement | sacks |
| Yard | coral, flowers, laundry, blue, lamp, ac | patio, cement | chair, table, tank, washer |

Use **ceiling** as a plain plaster ceiling. Place **ceiling_lamp** over a point light or use **rafters** for a sheet-metal roof. The nightstand adds warm light automatically. Wall details and appliances painted into textures are decorative. Freestanding props face the camera and block movement. Leave space around furniture and keep doorways clear.

![Courtyard lane at night](lane.png)

In **Edge** mode choose **Favela wood door**, **Favela shop shutter** or **Favela garage gate**. Draw across the border between two walkable cells. All three slide sideways when you press **F** in play. A solid cell uses the same side texture in all directions. Use two adjacent wall cells for different finishes in neighboring rooms.

## Favela Steps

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

Run `npm run sprites -- props` for the two prop sheets in `assets/sheets/`. Run `npx tsx tools/favela.ts` from the repository root. The extractor reads the 1254 px square source sheets (three columns except for the original two-column floors sheet) and the 3:1 sky. It writes 128 px square tiles and a wrapping 2048 by 512 panorama to `public/textures/` and updates the manifest. The browser loads the PNGs. Offline procedural snapshots use fallback materials.
