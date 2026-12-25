# Dead Grid

A Wolf3D-style 2.5D shooter with a modern feel, built as a linear run of levels. It is a custom software DDA raycaster in TypeScript. There is no 3D engine.

## Run

```sh
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # BASE_PATH=/<repo>/ npm run build for GitHub Pages
```

Vite 8 needs Node 20.19+ or 22.12+.

The game opens on [Episode 1: Blackout](http://localhost:5173/). The title screen lists the episodes: pick **Test levels** for Moonrise Market, Freight Loop and the other sandbox maps.

[Moonrise Market](http://localhost:5173/?level=mercado): climb the blue-lit stairs, turn left into the apartment and take the right-hand passage into the market. Collect the revolver near the start, the shotgun on the stairs and the SMG in the passage. Turn right at the coolers, then left into the plaza. Clear all five fights and enter the green garage on the far side. Use `/?level=mercado` for a direct link. `/?level=alley` is the original v1-format sandbox.

The five-map episode [Blackout](http://localhost:5173/?level=blackout1) is the default: start with the .38 in a rainy substation and finish with the full arsenal in Grid Control. Use **Next** on the victory screen to carry your health, armor and weapons into the following map. See [the gameplay reference](docs/GAMEPLAY.md#campaign) for the maps and campaign rules.

Play [Freight Loop](http://localhost:5173/?level=freight) for five encounters with 25 Possessed, two Sprinters, two Electricians and a Bruiser. Follow the amber lights through the loading yard and tiled passage. Climb the stairs between the burning barrels, turn left and clear the roof. Walk into the green bay to finish.

## Level editor

Run `npm run dev` and open [the editor](http://localhost:5173/tools/editor.html?level=testbed). Select a map, click cells or use arrow keys to inspect them, drag to pan and scroll to zoom. **Fit** recenters the grid. **Elevations** shows floor heights and **Entities** toggles markers. Thin walls sit on shared borders and can be inspected from either side.

**File** creates rooms (5-96 cells per side), opens a file by name, saves a copy or imports JSON. **Checks** lists border, start and navigation problems. The route check uses the game's grid flow field.

Use **File → Resize level** to change a draft to 5–96 cells per side. The anchors keep a side or the center fixed. For example, anchor **Right** to add columns on the left. New space gets a solid perimeter. Existing walls stay in place, so paint floor over the old border wherever you want a passage. The preview shows what a crop removes, including cells replaced by the new border. Move the player start first if it would be lost. Resize is one undo step. Run **Checks** before saving to catch disconnected spawns.

Select a brush or click **Paint** and drag across the grid. Choose Brush, Rectangle, Fill or Eyedropper. Shift-drag pans while painting. Press Escape to return to selection. A stroke skips cells containing embedded entities. **Keep heights** preserves per-cell height overrides. Uncheck it to use the new brush's defaults, for example when replacing a pit with a full wall.

To change one block, click **Select**, click the cell and open **Wall**, **Floor**, **Ceiling** or **Upper wall** under **Materials** in the Inspector. Search by texture name or choose a thumbnail. **Wall** covers the sides of raised floors. **Upper wall** covers the vertical faces of lowered ceilings and follows Wall unless you choose a separate texture. Choosing a ceiling over open sky adds a roof one unit above the floor. Choose **Open sky** to remove it. Use **Catalog** for changes to every cell sharing a brush.

To change the whole level's sky, search **Catalog** for `sky`. Choose `sky_night` for the daylight hills (the original name is preserved for compatibility) or `favela_sky` for moonlight. Lighting and weather are separate level settings.

Choose **Edge** for walls that sit between cells. Pick a material, hover over a border, then click or drag along a straight line. Green previews placement or replacement. **Erase** previews removal in red. Escape cancels an unfinished stroke. Undo restores the whole run.

For **Thin wall** or **Railing**, set **Height** before painting. Height is measured from the base of each segment. For example, a 0.50 wall on a 0.25 floor reaches 0.75. To resize a single segment, choose **Select**, click a cell on either side and change **Height** under the corresponding edge in the Inspector. Press Enter to apply. The base and any switch link stay in place. Other segments sharing the brush keep their height.

Solid edge walls and low railings default to 0.12 units thick, centered on the border. In **Catalog** select **Edges**, pick the level brush and adjust **Thickness** from 0 (flat) to 0.5. This affects all placements of that brush. Sheet materials such as fences, glass and sliding doors stay flat.

**Higher floor** seats each segment on the higher side, useful for railings around pits. **Lower floor** starts on the lower side. **World zero** fixes the base at 0. The exported heights are absolute, so repaint an edge to realign it after changing the terrain.

Use the inspector to change a floor or ceiling in quarter-unit steps. With the grid focused, use +/- or Alt+wheel. Hold Shift for the ceiling. **Cover** adds a ceiling and **Sky** opens it. Undo with Ctrl+Z and redo with Ctrl+Shift+Z (Cmd on macOS).

To create a switch, paint a sliding door and a solid edge wall. Inspect a cell beside the wall and choose the door under the corresponding edge. The selector lists doors by x, y and north or west side. Choose **No switch** to remove the link. In v2 JSON, add `"opens": "14,10n"` to a wall placement to control the north edge door at (14, 10). Use an unkeyed, unlocked edge door. The link locks it until activation and keeps it open until restart.

Choose **Objects → Enemy spawn** and place a marker or click an existing one. In the Inspector, choose **Enemy type** to preview a Possessed (default), Sprinter, Electrician or Bruiser. Set **Facing** and **Enemy spawn group** independently for each marker.

Enemies start idle and fight only what they see. Each one watches a cone in front of it. A player standing still behind it goes unnoticed. Sounds alert it: footsteps nearby (sprinting carries farther, crouching is nearly silent), gunfire from across the map, bullets hitting walls, breaking glass, doors, kicks, and other enemies shouting, getting hurt or dying. Walls muffle sound. An alert enemy turns toward the sound, walks there slowly, looks around and attacks once it sees the player. A hit or a bump also gives the player away. An enemy that loses sight follows for a moment, searches where the player was last seen, then calms down. A machete hit on an enemy that hasn't spotted the player deals 2.5 times damage, and any kick knocks it down (a Bruiser only staggers). A calm enemy that sees a fresh body comes to look.

To alert a group from a specific location, place an **Encounter trigger** and give it the same group as the enemy markers. Crossing it sends the group to look at the trigger. When any member becomes alert, the rest of its group follows its lead. Blank group fields share the default group.

Place an **Exit trigger** where the player should finish. Every encounter group must have fired and every enemy must be dead before an exit grants victory. The first nonempty **Exit hint** supplies the final HUD instruction for the route. In JSON, use entity types `encounter`, `zombie_spawn` and `exit`, with optional string fields `group` on encounters and spawns and `hint` on exits. Triggers cover their entire cell.

Tick **Ambush** on an enemy spawn to hide it until its group is roused; it then rises from the floor hunting the player. In JSON this is `"ambush": true`, and the group needs an encounter trigger. **Objects → Secret area** places a `secret` cell that counts toward the end stats. A level's optional `loadout` gives its starting kit when it is not entered from the previous campaign level, for example `"loadout": { "weapons": ["pistol", "shotgun"], "ammo": { "SHELLS": 16 }, "armor": 25 }`.

In JSON, `enemy` on a `zombie_spawn` accepts `possessed` (default), `sprinter`, `electrician` or `bruiser`. The four preview overrides still replace every enemy for that run.

**Catalog** edits shared cell and edge brushes. Select a surface and click a texture to change every use of the brush. Create a new brush for local variations. **Objects** places the player start, enemy spawns, props, pickups and lights. Click an empty spot to place, drag a marker to move, or select one to inspect or remove it. Clear Center for fine positioning. To place a firearm, choose `pickup / weapon_revolver`, `pickup / weapon_shotgun` or `pickup / weapon_smg` in Objects.

**3D** toggles the live renderer. In **Select** mode, a single click inspects a cell without moving the camera. Double-click a cell to jump there. Drag inside the viewport to look, use WASD to fly, Q/E to descend or rise, and Player start to reset. The preview displays geometry, props, pickups and lighting. Use **Playtest** to launch a copy of the current draft with gameplay in a new tab. **Play original** uses the last saved file.

**Save** (Ctrl/Cmd+S) writes v2 JSON into `src/content/levels/` through the local Vite server. Replacing an existing level requires confirmation and a matching disk version. Use File > Save as for a different name. **Export JSON** downloads an independent copy, including incomplete drafts. Save or export before closing or manually reloading. A Vite-triggered reload attempts to preserve drafts and undo history in session storage.

Run `npm run test:browser -- editor authoring` for the editor checks. Playwright file tests use `test-results/levels/` instead of project maps.

## Gameplay checks

Use `npm test` for the fast Vitest suite, or target a file with `npm test -- src/game/player.test.ts`. The deployment workflow runs the fast suite and the build.

For changes to input, menus, level loading or gameplay integration, run `npx playwright install chromium` once, then `npm run test:browser`. Playwright starts its own Vite server on 127.0.0.1 port 5188. It checks startup, movement, pause, restart and walking through a testbed door. This suite runs on demand.

## Rendering checks

Run `npm test` to verify fixed views of alley and testbed. If a pixel hash changes, run `npm run snap` and inspect the affected PNGs in `tools/snap-out/`. For intentional visual changes, run `npm test -- tools/scenes.test.ts -u` and commit the reviewed snapshot updates with the change.

Open `/?level=rooftops` for Rooftop Escape. Follow the alley, clear the courtyard, climb the stairs, press F at the striped switch and walk through the door. Restart resets the encounter and door.

Open `/?level=testbed` for the engine test room. The sliding door sits beside the breakable window. Use F to operate it. In the southeast corner, face the yellow striped panel and press F to open the adjacent door.

## Controls

| Action | Keys |
|---|---|
| Move | WASD |
| Look | Mouse |
| Fire or swing machete (one click per swing) | LMB |
| Charged machete chop | Hold LMB for one second, then release |
| Aim or block frontal melee with machete | Hold RMB |
| Reload | R |
| Inspect .38, shotgun or SMG | I |
| Sprint | Shift |
| Crouch | Ctrl or C |
| Jump | Space |
| Kick / sprint kick | Tap E / tap E while sprinting forward |
| Jump kick | Tap E in midair. Sprint into the jump for extra power. |
| Charged kick | Hold E for one second, then release |
| Use / open door | F |
| Switch weapon | 1–6 or mouse wheel |
| Draw machete | 1 (starting weapon) |
| Draw .38 revolver | 2 (six rounds; extra revolvers and enemy drops refill it) |
| Draw shotgun | 3 |
| Draw SMG | 4 |
| Pause | Esc |

Each run starts with only the machete. Walk over a firearm to pick it up and equip it. Shells and 9mm ammunition can be collected before you find the corresponding gun.

Hold the machete overhead to charge a chop from 46 to 80 damage. The gold meter fills in one second. Movement slows while charging. Sprinting swings deal the usual 46 damage with a higher chance of knocking enemies down. Jump attacks deal 54 damage and almost always drop lighter enemies.

The machete sweeps left, sweeps back to the right, then finishes with an overhead chop. Click once per swing. Click again during the swing to queue the next cut or within 0.32 seconds after it ends to continue. A longer pause resets the sequence to the left sweep. Hold RMB with the machete drawn to block melee attacks from the front.

Aim for the head for extra damage. The .38 deals 90 damage up close on a headshot and 36 on a body hit. Leg hits deal 60% damage but push enemies back harder and extend their stagger. Within 1.5 tiles, a leg hit knocks lighter enemies down. Brutes stay on their feet against a single leg shot.

## Art pipeline

1. Put sprite sheets in `assets/`.
2. Describe each sheet in `tools/sprites/manifests/<name>.json`.
3. Run `npm run sprites`. It chroma-keys the sheet, detects frames, aligns anchors, and writes `public/sprites/<name>.png/json`.
4. Check the result. Debug sheets are written to `tools/sprites/out/`, and you can play the animations at `/tools/sprites/preview.html`.

See **[docs/ART_SPEC.md](docs/ART_SPEC.md)** for how to generate sheets with ChatGPT so they extract cleanly.

To override any procedural texture, put `public/textures/<name>.png` in place and list the name in `public/textures/index.json`. Sounds work the same way through `public/sfx/`.

## Roadmap

Planned work, such as cell heights, thin walls and the level editor, is in **[docs/ROADMAP.md](docs/ROADMAP.md)**.

## Dev pages

- `/tools/sprites/preview.html`: extracted sprite animations
- `/tools/art-preview.html`: procedural textures, props and particles
- `/tools/ui-preview.html`: HUD and menus
- `/tools/weapon-preview.html`: viewmodels
- `/tools/sfx-preview.html`: sound effects

## Layout

| Path | Contents |
|---|---|
| `src/render/` | Raycaster, sprites, post-FX (WebGL2), rain |
| `src/game/` | Game hub, player, weapons, enemies (flow-field AI), encounters and exits, pickups, effects |
| `src/world/` | Map runtime, level formats and validation |
| `src/content/` | Pack registration, level JSON, texture generators, prop and weapon art, sound names |
| `src/ui/` | HUD and menus (DOM) |
| `src/audio/` | WebAudio SFX (procedural, with file overrides) |
