# Dead Grid - Art Spec and ChatGPT Prompt Pack

How to prompt ChatGPT image generation for sheets that `npm run sprites` ingests with minimal fuss.
Pipeline: `assets/sheets/<name>.png` + `tools/sprites/manifests/<name>.json` -> `npm run sprites` -> `public/sprites/<name>.png|json` (format in `src/assets/atlas.ts`).

## 0. Pipeline status you must know first

Verified against `tools/sprites/lib.ts` (running `keyPixel` on each colour):

| Item | Status |
|---|---|
| Key #FF00FF magenta (flat or noisy) | Works. |
| Key #00FF00 green (or any flat saturated colour) | Works. The key colour is sampled from the sheet corners and keyed generically (high vs low channels of the sampled colour), with edge despill. |
| Mirror dirs 5-7 from 0-4 | Planned (pipeline TODO). Until then build an 8-column sheet by flipping columns 4,3,2 horizontally into columns 6,7,8 (see section 2). |
| Separate muzzle-flash layer | Planned. Today the flash must be baked into the fire frames, touching the barrel. |
| Texture loader | Drop `public/textures/<name>.png` and list the name in `public/textures/index.json` to override a procedural texture (see public/textures/README.md). No slicer for multi-texture atlases yet: save one texture per file. |

The prompts below use **green #00FF00**. Use magenta instead only for subjects that contain green (e.g. a hazmat suit, a grenade).
Either way, the key colour must not appear in the art (no green on hazmat suits, no green goo on green sheets).

## 1. What we learned from the first sheets

Both the zombie (8 dir x idle 1, walk 4, attack 2, death 5) and the shotgun (idle 4, fire 8, pump 8, reload start/insert/end 4 each, switch in/out 4 each) extracted cleanly. What to fix next time:

- **Zombie**
  - Background was noisy dark magenta and the sheet had white grid lines. Ask for flat colour and no lines.
  - Walk 1/7 and attack 1/7 were not mirror-consistent (IoU 0.6-0.85), so draw 5 directions and mirror the rest.
  - The feet-strip centre jumped up to 16 px between walk frames; the extractor now anchors on the torso centre (`anchorX: torso`). Centre the body in the cell anyway.
  - A faint ground shadow showed in one cell. No shadows.
  - Death frame sizes vary a lot: that is fine.
  - 4 walk frames is choppy; use 6-8.
- **Shotgun**
  - Bright noisy magenta collided with the pink sight lens, blood and the flash glow (needed the hue guard). Use a key colour absent from the art.
  - Text labels had to be stripped. No labels.
  - Uneven spacing. Use an even grid of slots.
  - The gun was not a rigid body: fire/pump frame heights were 86 vs 103-115 px and reload frames 73-83 vs 86-90 px, which causes visible "breathing" after alignment. The gun must keep identical scale in every frame.
  - Recoil baked as a position shift gets cancelled by alignment (the extractor aligns every frame to idle frame 0). Keep the grip pinned; the engine should add the kick.
  - Switch in/out have no stable reference (fine, `align: false`).

## 2. Golden rules

1. **Background:** one flat pure colour, `#00FF00` (target) or `#FF00FF` (works today, only if the art has no pink). The extractor samples the four corners, so it must be identical everywhere: no noise, gradient, vignette.
2. **No** grid lines, cell borders, labels, text, numbers, ground shadows, reflections, or floor.
3. **Fixed cell grid**, one frame per cell, no gutters, identical scale in every frame.
4. **Characters:** soles on the same baseline row in every cell, body centred horizontally, at least 12 px empty margin to the cell edge (the extractor trims `inset` px, default 5-8, from every cell edge, and keeps only the biggest blobs).
5. **Weapons:** grip and hands pinned to the same pixel position in every frame. Recoil is a small translation plus barrel lift. The gun never changes scale.
6. **Light:** top-left, warm, in every asset. Night/rain world, muted palette, red accents.
7. **True pixel art:** hard edges, limited palette (about 24-32 colours), 1 px dark outline, no anti-aliasing or glow into the background.
8. **Resolution:** state it in the prompt. Think "pixel art scale": a standing person about 100 px tall inside a 128 px cell. ChatGPT usually produces upscaled fake pixels; that is fine, the manifest `scale` shrinks (e.g. `0.5`) or enlarges by nearest-neighbour. Prefer integer ratios.
9. **Camera:** world sprites are straight-on, eye level, orthographic, no top-down tilt, no perspective. Viewmodels are first person, seen from behind the weapon, same framing in all frames.

## 3. Direction convention (8-dir characters)

```
dir 0  front            faces the viewer
dir 1  front 3/4        faces screen-LEFT, toward viewer
dir 2  profile          faces screen-LEFT
dir 3  back 3/4         faces screen-left, turned away
dir 4  back             faces away
dir 5  mirror of 3      faces screen-RIGHT
dir 6  mirror of 2
dir 7  mirror of 1
```

Generate only 0-4 (5 columns). Mirror support is a pipeline TODO. Until it lands, make the 8-column sheet yourself: copy column 4 -> col 6, column 3 -> col 7, column 2 -> col 8 (flip horizontally, same cell size) and use the 8-column manifest (`"cols": 8`, `"dirCols": [0,1,2,3,4,5,6,7]`). Column order of the 8-col sheet is dir 0..7 left to right, matching the existing zombie sheet.

## 4. Sheet templates

All sources go in `assets/sheets/`. Sizes are targets; any size works if the grid is uniform (see section 7).

### (a) 8-direction enemy: 5 cols x 12 rows, 1024x1536 portrait (cell about 205x128)

Columns = directions 0-4. Rows = frames.

| Row | Anim | fps | Loop |
|---|---|---|---|
| 0 | idle (1 frame) | 4 | yes |
| 1-6 | walk 1-6 | 8 | yes |
| 7-9 | attack 1-3 | 8 | no |
| 10 | pain (1) | 6 | no |
| 11 | death 1-5, **columns 0-4 = frames**, front only | 6 | no |

```json
{
  "source": "assets/sheets/zombie_runner.png",
  "name": "zombie_runner",
  "mode": "grid",
  "anchor": "feet",
  "anchorX": "torso",
  "directions": 8,
  "scale": 1,
  "grid": { "cols": 5, "rows": 12, "inset": 8, "minComponentArea": 12 },
  "anims": {
    "idle":   { "rows": [0], "dirCols": [0, 1, 2, 3, 4], "fps": 4, "loop": true },
    "walk":   { "rows": [1, 2, 3, 4, 5, 6], "dirCols": [0, 1, 2, 3, 4], "fps": 8, "loop": true },
    "attack": { "rows": [7, 8, 9], "dirCols": [0, 1, 2, 3, 4], "fps": 8, "loop": false },
    "pain":   { "rows": [10], "dirCols": [0, 1, 2, 3, 4], "fps": 6, "loop": false },
    "death":  { "cells": [[[0, 11], [1, 11], [2, 11], [3, 11], [4, 11]]], "fps": 6, "loop": false }
  }
}
```

Use `"anchorX": "torso"` for walkers (feet swing during the cycle) and `"body"` for dogs and lying poses. With the interim 8-column sheet change `cols` to 8 and every `dirCols` to `[0,1,2,3,4,5,6,7]`, and put death in columns 0-4 of the last row.
Run: `npm run sprites -- zombie_runner` (or `npm run sprites` for all manifests).

### (b) First-person weapon viewmodel: bands, 1536x1024 landscape

Rows ("bands") of frames, left to right. The extractor finds frames by connected blobs, so:
- frames in a row need more than 20 px of empty background between them (`mergeGap`), bands need more than 10 px between rows;
- the muzzle flash must touch the gun (otherwise it becomes its own frame and the count is off);
- one gun frame about 230x110 px inside a slot (6 slots of 256 px per row, band pitch 128 px for 8 bands);
- every frame ends with a flat cut at the bottom edge (as if cropped by the screen), same y in every frame of a row.

| Band | Anim | Frames | fps | Loop | Align |
|---|---|---|---|---|---|
| 1 | idle | 4 | 4 | yes | yes |
| 2 | fire | 4-6 (flash baked into frames 1-2) | 14 | no | yes |
| 3 | pump / cycle | 6 | 12 | no | yes |
| 4-6 | reload_start / insert / end | 4 each | 8 | insert loops | yes |
| 7 | switch_in | 4 | 12 | no | **no** |
| 8 | switch_out | 4 | 12 | no | **no** |

Alignment is by overlap with idle frame 0 (search radius 30 px, flash pixels ignored), so only the grip needs to match.

```json
{
  "source": "assets/sheets/shotgun_v2.png",
  "name": "shotgun",
  "mode": "bands",
  "anchor": "viewmodel",
  "directions": 1,
  "scale": 1,
  "mergeGap": 20,
  "alignRadius": 30,
  "bands": [
    [{ "anim": "idle", "count": 4, "fps": 4, "loop": true }],
    [{ "anim": "fire", "count": 6, "fps": 14, "loop": false }],
    [{ "anim": "pump", "count": 6, "fps": 12, "loop": false }],
    [{ "anim": "reload_start", "count": 4, "fps": 8, "loop": false }],
    [{ "anim": "reload_insert", "count": 4, "fps": 8, "loop": true }],
    [{ "anim": "reload_end", "count": 4, "fps": 8, "loop": false }],
    [{ "anim": "switch_in", "count": 4, "fps": 12, "loop": false, "align": false }],
    [{ "anim": "switch_out", "count": 4, "fps": 12, "loop": false, "align": false }]
  ]
}
```

Other weapons: same file, change `source`, `name` and `bands` (one entry per row, anims in order):
- pistol: idle 4, fire 5, reload 6, switch_in 4, switch_out 4
- smg: idle 4, fire 4 (loop), reload 6, switch_in 4, switch_out 4
- melee: idle 4, swing_1 6 (`align: false`), swing_2 6 (`align: false`), switch_in 4, switch_out 4
- grenade: idle 4, pull_pin 4, throw 6 (`align: false`), switch_in 4, switch_out 4

Recoil: because alignment cancels baked position shifts, treat the fire frames as pose and flash only. The engine should add the kick (TODO in the weapon code). A separate flash layer is planned; for now bake it in.

### (c) Wall / floor / ceiling textures

- 64x64 opaque, seamless on both axes (generate 256x256 and downscale, or 128x128 if the loader accepts it; sky is 512x128).
- Flat orthographic front view, no perspective, no baked cast shadows, subtle top-left bevel only, no key colour (opaque).
- Either one image per texture, or a 4x4 atlas at 1024x1024 (cell 256) with no gutters, in the order of the prompt. No slicer exists yet (pipeline TODO: `tools/textures`); until then crop in an image editor.
- Override naming: save `public/textures/<name>.png` and list the name in `public/textures/index.json` (`["brick_red", "tile_white"]`, shape to be confirmed against the loader). Current procedural names in `src/content/procedural.ts`: `brick_red`, `brick_dark`, `concrete`, `concrete_stripe`, `tile_white`, `floor_tile`, `asphalt`, `ceiling`, `door_metal`, `sky_night`. Check that file for newer names before generating.
- Seam check: offset the image by 50% in both axes in an editor; any visible cross is a seam.

### (d) Props and pickups: grid, 6 x 4, 1536x1024 (cell 256x256)

One prop per cell, bottom-centre anchored (the extractor uses the lowest opaque row). Short loops (burning barrel, blinking light) take consecutive cells. `anchorX: body` centres on the silhouette.

```json
{
  "source": "assets/sheets/props.png",
  "name": "props",
  "mode": "grid",
  "anchor": "feet",
  "anchorX": "body",
  "directions": 1,
  "scale": 0.5,
  "grid": { "cols": 6, "rows": 4, "inset": 8, "minComponentArea": 12 },
  "anims": {
    "medkit":    { "cells": [[[0, 0]]], "fps": 1, "loop": false },
    "barrel":    { "cells": [[[3, 1]]], "fps": 1, "loop": false },
    "barrel_burning": { "cells": [[[0, 2], [1, 2], [2, 2]]], "fps": 6, "loop": true }
  }
}
```

Add one `anims` entry per cell you want (unused cells are simply not referenced). Pickups should be about 60% of the cell, crates and barrels about 85%.

### (e) HUD portrait (optional): grid, 4 x 2, 1024x512 (cell 256x256)

Head and shoulders, cut out against the key colour (so the HUD can sit it on any panel). Healthy, hurt 1, hurt 2, hurt 3, dead, look left, look right, grin/pickup. Frame 0..7 in reading order.

```json
{
  "source": "assets/sheets/portrait.png", "name": "portrait", "mode": "grid", "anchor": "feet",
  "anchorX": "body", "directions": 1, "scale": 0.25,
  "grid": { "cols": 4, "rows": 2, "inset": 8, "minComponentArea": 12 },
  "anims": {
    "healthy": { "cells": [[[0, 0]]], "fps": 1, "loop": false },
    "hurt_1":  { "cells": [[[1, 0]]], "fps": 1, "loop": false },
    "hurt_2":  { "cells": [[[2, 0]]], "fps": 1, "loop": false },
    "hurt_3":  { "cells": [[[3, 0]]], "fps": 1, "loop": false },
    "dead":    { "cells": [[[0, 1]]], "fps": 1, "loop": false }
  }
}
```

## 5. Ready-to-paste prompts

Workflow: new chat per asset family, paste the prompt, attach the reference image(s) it names. If it drifts, see section 8.
The line "No green anywhere in the art" protects the key colour; for the magenta interim, replace the colour phrase and the sentence.
Common style (already inside each prompt): gritty 90s FPS pixel art, modern zombie outbreak, night and rain, muted palette with red accents.

### 5.1 Zombie walker (re-do with all fixes)

Attach `assets/concept/Pixel-Art Zombie Sprite Sheet.png` and the alley concept.

```
Create ONE pixel-art character sprite sheet for a retro 90s first-person shooter (Wolfenstein 3D / Doom era), gritty modern zombie outbreak, night and rain, muted desaturated palette with red blood accents. Use the attached sheet ONLY as the character reference: same man, same torn brown jacket, grey vest, dark jeans, same face, same blood spots.
SHEET: portrait 1024x1536 px, exactly 5 columns x 12 rows of equal cells (about 205x128 px), one frame per cell, no gutters.
COLUMNS (directions): 1 facing the viewer, 2 front three-quarter turned to screen-left, 3 left profile facing screen-left, 4 back three-quarter turned away, 5 straight back view.
ROWS top to bottom: 1 idle stand; 2-7 walk cycle frames 1-6 (shambling, arms hanging, contact/down/pass/contact/down/pass); 8-10 attack frames 1-3 (wind-up, lunge with claws, recover); 11 pain flinch; 12 death frames 1-5 in columns 1-5, front view only (hit, stagger, drop to knees, fall, lying flat).
BACKGROUND: perfectly flat pure #00FF00, a single colour, no noise, gradient or vignette. No grid lines, no borders, no labels, no text, no numbers, no ground shadow, no floor. No green anywhere in the character.
CAMERA: straight-on, eye level, orthographic, no top-down tilt, no perspective. Light from top-left, warm.
SCALE: the standing figure is about 100 px tall, identical scale in every cell (death poses excepted). The soles of the feet sit on the exact same baseline row in every cell (118 px from the cell top). The body is centred horizontally in the cell, with at least 12 px of empty margin to every cell edge. Nothing crosses a cell boundary.
STYLE: true hard-edged pixel art, about 24 colours, 1 px dark outline, no anti-aliasing against the background, no dithering on the background.
Every column must show the SAME character at the SAME size and proportions.
```

### 5.2 Runner zombie

```
Create ONE pixel-art character sprite sheet for a retro 90s first-person shooter, gritty modern zombie outbreak, night and rain, muted palette with red accents. Character: a lean, fast RUNNER zombie, young man, torn dark-grey hoodie hanging off one shoulder, ripped jeans, bare scuffed feet in worn sneakers, gaunt face, wild hair, hunched forward sprinting posture, long arms, blood on mouth and hands.
SHEET: portrait 1024x1536 px, exactly 5 columns x 12 rows of equal cells (about 205x128 px), one frame per cell, no gutters.
COLUMNS (directions): 1 facing the viewer, 2 front three-quarter turned to screen-left, 3 left profile facing screen-left, 4 back three-quarter turned away, 5 straight back.
ROWS top to bottom: 1 idle (twitching, crouched); 2-7 run cycle frames 1-6 (fast loping sprint); 8-10 attack 1-3 (leap, slash, recover); 11 pain; 12 death 1-5 in columns 1-5, front view only.
BACKGROUND: perfectly flat pure #00FF00, one colour, no noise or gradient. No grid lines, borders, labels, text, ground shadow or floor. No green in the character.
CAMERA: straight-on, eye level, orthographic, no tilt, no perspective. Light from top-left, warm.
SCALE: standing figure about 96 px tall in every cell, identical scale across cells (death excepted). Feet on the exact same baseline row (118 px from the cell top) in every cell, body centred horizontally, at least 12 px margin to cell edges, nothing crosses a cell boundary.
STYLE: hard-edged pixel art, about 24 colours, 1 px dark outline, no anti-aliasing against the background. Same character and proportions in every cell.
```

### 5.3 Brute zombie (butcher-apron giant)

Attach the alley concept (the big bald zombie in the bloody apron).

```
Create ONE pixel-art character sprite sheet for a retro 90s first-person shooter, gritty modern zombie outbreak, muted palette with red accents. Character: the huge BRUTE zombie from the attached image, bald, massively wide shoulders, belly, blood-soaked butcher apron, thick bare arms, dark trousers, heavy boots. Slow heavy stomping movement. Draw him about 25% taller and twice as wide as a normal man.
SHEET: portrait 1024x1536 px, exactly 5 columns x 12 rows of equal cells (about 205x128 px), one frame per cell, no gutters.
COLUMNS (directions): 1 facing the viewer, 2 front three-quarter turned to screen-left, 3 left profile facing screen-left, 4 back three-quarter turned away, 5 straight back.
ROWS top to bottom: 1 idle (breathing, arms hanging); 2-7 walk frames 1-6 (heavy stomp, shoulders sway); 8-10 attack 1-3 (raise both fists, slam down, recover); 11 pain; 12 death 1-5 in columns 1-5, front view only (stagger, drop to knees, topple forward, lying, lying settled).
BACKGROUND: perfectly flat pure #00FF00, one colour, no noise. No grid lines, borders, labels, text, ground shadow or floor. No green in the character.
CAMERA: straight-on, eye level, orthographic, no tilt, no perspective. Light from top-left, warm.
SCALE: standing figure about 118 px tall and at most 90 px wide, identical scale in every cell (death excepted). Boots on the exact same baseline row (124 px from the cell top) in every cell, body centred horizontally, at least 6 px margin to cell edges, nothing crosses a cell boundary.
STYLE: hard-edged pixel art, about 24 colours, 1 px dark outline, no anti-aliasing against the background. Same character in every cell.
```

### 5.4 Zombie dog

Attach the alley concept (the snarling dog at left).

```
Create ONE pixel-art creature sprite sheet for a retro 90s first-person shooter, gritty zombie outbreak, night and rain, muted palette with red accents. Creature: the infected zombie DOG from the attached image (grey-brown mangy fur, exposed ribs, red-yellow eyes, bloody jaws), low and wiry.
SHEET: portrait 1024x1536 px, exactly 5 columns x 12 rows of equal cells (about 205x128 px), one frame per cell, no gutters.
COLUMNS (directions): 1 facing the viewer, 2 front three-quarter turned to screen-left, 3 left profile facing screen-left, 4 rear three-quarter turned away, 5 straight from behind.
ROWS top to bottom: 1 idle (snarling, head low); 2-7 gallop/trot frames 1-6; 8-10 attack 1-3 (crouch, leaping bite, recover); 11 pain (yelp, recoil); 12 death 1-5 in columns 1-5, side-on to the viewer (stumble, fall, roll, lying, lying still).
BACKGROUND: perfectly flat pure #00FF00, one colour, no noise. No grid lines, borders, labels, text, ground shadow or floor. No green in the creature.
CAMERA: straight-on, eye level, orthographic, no tilt, no perspective. Light from top-left, warm.
SCALE: the dog stands about 60 px tall and up to 110 px long in profile, identical scale in every cell. Paws on the exact same baseline row (118 px from the cell top) in every cell, body centred horizontally, at least 12 px margin to cell edges, nothing crosses a cell boundary.
STYLE: hard-edged pixel art, about 24 colours, 1 px dark outline, no anti-aliasing against the background. Same dog in every cell.
```

### 5.5 Hazmat zombie

```
Create ONE pixel-art character sprite sheet for a retro 90s first-person shooter, gritty zombie outbreak, muted palette with red accents. Character: a HAZMAT zombie, torn YELLOW-ORANGE hazmat suit (never green), cracked gas-mask visor with a pale face behind it, rubber gloves and boots, a dangling hose and a rusty tank on the back, brown stains and blood on the suit. Stiff, slow shuffle.
SHEET: portrait 1024x1536 px, exactly 5 columns x 12 rows of equal cells (about 205x128 px), one frame per cell, no gutters.
COLUMNS (directions): 1 facing the viewer, 2 front three-quarter turned to screen-left, 3 left profile facing screen-left, 4 back three-quarter turned away, 5 straight back (tank visible).
ROWS top to bottom: 1 idle; 2-7 walk frames 1-6; 8-10 attack 1-3 (reach, grab, recover); 11 pain; 12 death 1-5 in columns 1-5, front view only (stagger, fall to knees, fall, lying, visor cracks and leaks).
BACKGROUND: perfectly flat pure #00FF00, one colour, no noise. No grid lines, borders, labels, text, ground shadow or floor. No green or lime anywhere in the character or its goo.
CAMERA: straight-on, eye level, orthographic, no tilt, no perspective. Light from top-left, warm.
SCALE: standing figure about 100 px tall in every cell, identical scale (death excepted). Boots on the exact same baseline row (118 px from the cell top) in every cell, body centred horizontally, at least 12 px margin to cell edges, nothing crosses a cell boundary.
STYLE: hard-edged pixel art, about 24 colours, 1 px dark outline, no anti-aliasing against the background. Same character in every cell.
```

### 5.6 Viewmodel prompt skeleton (all weapons)

Each weapon prompt below uses the same RULES; only the weapon and the row list change. Attach `assets/concept/Pixel Art Shotgun Animation Sprite Sheet.png` for hand and glove style.

```
RULES (shared): First-person weapon viewmodel as in a 90s FPS, seen from behind the weapon, right hand holding it, lower-right of frame, same camera framing in every frame. Gritty pixel art, muted palette, red accents, light from top-left. Sheet 1536x1024 px, flat pure #00FF00 background, one colour, no noise, no grid lines, no labels, no text, no shadows. Frames are in horizontal rows ("bands"), left to right, evenly spaced with at least 40 px of empty background between frames and at least 20 px between rows. Each frame about 230x110 px (forearm and gun body end with a flat horizontal cut at the same y in every frame of the row, as if cropped by the screen bottom). The weapon is a RIGID object: identical scale and proportions in every frame; the grip, the trigger hand and the receiver stay pinned to exactly the same pixel position in every frame of idle, fire, pump and reload. Only parts move that really move (pump slide, bolt, shell, magazine, off-hand, flash). Recoil: barrel lifts slightly, no scaling. Muzzle flash is drawn touching the barrel. No green in the art.
```

### 5.7 Shotgun re-do (scale-consistent)

Attach the old shotgun sheet as the design reference, plus the rules above.

```
Redraw the attached shotgun viewmodel sprite sheet as a clean production sheet. Keep the exact design (black pump shotgun, red-dot sight, red shells on the side saddle, fingerless black glove, bare forearm), but make it a RIGID object: identical scale and proportions in every frame (the old sheet changed size between rows: fix that). Sheet 1536x1024 px, flat pure #00FF00 background, one colour, no noise, no grid lines, no labels, no text, no shadows. 8 horizontal rows, band pitch 128 px, frames left to right with at least 40 px of empty background between them and at least 20 px between rows; each frame about 230x100 px; the gun and forearm end in a flat cut at the same y in every frame of a row.
ROWS top to bottom: 1 idle 4 frames (subtle breathing, 1 px sway only); 2 fire 6 frames (1 rest, 2 flash and barrel lift, 3 flash fading, 4-6 settle back; the muzzle flash touches the barrel); 3 pump 6 frames (slide goes back and forward, shell ejects); 4 reload start 4 frames (gun tilts slightly, off hand moves to shell loop); 5 reload insert shell 4 frames (a red shell is pushed into the port); 6 reload end 4 frames (return to ready); 7 switch in 4 frames (gun rises from below the frame to idle position); 8 switch out 4 frames (gun drops down out of frame).
In rows 1-6 the grip, trigger hand and receiver are pinned to the same pixel position as idle frame 1. Recoil is a small barrel lift only, never a change of size. Straight-on first-person view from behind the gun, no perspective tilt. Hard-edged pixel art, about 28 colours, 1 px dark outline, no anti-aliasing against the background. No green in the art.
```

### 5.8 Revolver (slot 2)

Run `npx tsx tools/sprites/revolver.ts` to rebuild the atlas and [animation preview](../assets/concept/revolver-action.gif). The three transparent sources are `revolver-idle-grit.png`, `revolver-reload.png` and `revolver-ads.png` in `assets/sheets/`. The script anchors the front sight, stages the loader hand and ejected cases, and derives the switch and recoil poses. Frame 12 of 18 seats the loader. Keep the insertion time in the weapon definition in sync.

#### Retired pistol concept

```
[paste RULES (shared) from 5.6, then:]
Weapon: a 9mm semi-auto pistol, matte black, held in one hand, as in the subway concept. Sheet 1536x1024 px, 5 rows of frames, band pitch about 200 px, frames about 230x150 px, 6 slots of 256 px per row.
ROWS top to bottom: 1 idle 4 frames (breathing); 2 fire 5 frames (1 rest, 2 flash and slide back, 3 flash fading and slide forward, 4-5 settle); 3 reload 6 frames (magazine drops, off hand brings new magazine, insert, slap, slide release, ready); 4 switch in 4 frames (rises from below); 5 switch out 4 frames (drops out of frame).
```

### 5.9 SMG

```
[paste RULES (shared) from 5.6, then:]
Weapon: a compact SMG with a short top rail, foregrip and extended magazine, matte black with worn metal edges, as in the corridor concept. Sheet 1536x1024 px, 5 rows of frames, band pitch about 200 px, frames about 235x150 px, 6 slots of 256 px per row.
ROWS top to bottom: 1 idle 4 frames; 2 fire 4 frames that loop (flash and bolt movement alternate, the gun never changes scale); 3 reload 6 frames (magazine out, new magazine in, bolt pull, ready); 4 switch in 4 frames; 5 switch out 4 frames.
```

### 5.10 Melee (knife / machete)

```
[paste RULES (shared) from 5.6, then:]
Weapon: a machete with a taped grip, nicked blade, a bit of dried blood. Sheet 1536x1024 px, 5 rows of frames, band pitch about 200 px, frames about 240x170 px, 6 slots of 256 px per row.
ROWS top to bottom: 1 idle 4 frames (blade held low-right, breathing); 2 swing 1 six frames (wind-up to the right, diagonal slash left, follow-through, recover); 3 swing 2 six frames (backhand slash from left to right, follow-through, recover); 4 switch in 4 frames; 5 switch out 4 frames.
Blade length and hand size stay identical in every frame (only angle and position change, no scaling). Rows 2-3 may move through the frame freely.
```

### 5.11 Grenade

```
[paste RULES (shared) from 5.6, then:]
Weapon: a frag grenade (olive green body, metal pin ring), NOT a bright green: use a dark olive with brown shading, held in the right hand. Because this is the only subject with green, switch the background to pure #FF00FF magenta for this sheet. Sheet 1536x1024 px, 5 rows of frames, band pitch about 200 px, frames about 200x170 px, 6 slots of 256 px per row.
ROWS top to bottom: 1 idle 4 frames (held, thumb on the lever); 2 pull pin 4 frames (off hand pulls the ring, pin leaves); 3 throw 6 frames (arm back, forward throw, release, follow-through with an empty hand, empty hand drops); 4 switch in 4 frames (hand with a new grenade rises); 5 switch out 4 frames.
```

### 5.12 Texture pack (4 x 4 atlas)

```
Create ONE texture atlas for a retro 90s first-person shooter wall/floor set (gritty modern zombie outbreak, muted palette with red accents): a 1024x1024 px image, exactly 4 columns x 4 rows of 256x256 px tiles, no gutters, no borders, no labels, no text between or on tiles (graffiti is allowed only where listed, and must not read as legible text).
Each tile is a flat, front-on, orthographic, fully opaque texture with NO perspective, NO lighting gradient across the tile, NO baked cast shadows, a very subtle top-left bevel only, and it must tile seamlessly: the left edge matches the right edge and the top matches the bottom exactly, and no feature touches only one edge. Hard-edged pixel art, about 24 colours per tile, no anti-aliasing blur.
TILES in reading order (row by row): 1 brick_red: red-brown brick with a painted graffiti tag; 2 brick_dark: dark soot-stained brick; 3 concrete: poured concrete with panel seams; 4 concrete_stripe: concrete with a red horizontal band; 5 tile_white: white subway tile, grimy grout; 6 tile_green: white subway tile with a dark-green stripe; 7 floor_tile: worn grey-beige floor tile 16 px squares, blood speckles; 8 asphalt: wet dark asphalt with faint puddle highlights; 9 lab_panel: grey lab wall panels with rivets; 10 lab_panel_hazard: lab panel with a yellow-black hazard stripe at the bottom; 11 lab_panel_red: lab panel with a red band; 12 door_metal: riveted steel door with a hazard stripe and a small window; 13 door_vault: heavy grey door with a red hand wheel (flat, front-on); 14 ceiling: dark ceiling panel with a light-grey grid; 15 grate: metal floor grating; 16 sewer_brick: damp green-grey (muted, not lime) brick.
```

### 5.13 Props and pickups sheet

```
Create ONE pixel-art props sheet for a retro 90s first-person shooter (gritty modern zombie outbreak, night, muted palette with red accents): 1536x1024 px, exactly 6 columns x 4 rows of 256x256 px cells, one object per cell, no gutters.
BACKGROUND: perfectly flat pure #00FF00, one colour, no noise, no grid lines, no borders, no labels, no text, no ground shadow, no floor. No green on the objects.
CAMERA: straight-on, eye level, orthographic, no top-down tilt, no perspective, light from top-left, warm. Each object stands on the same baseline row (232 px from the cell top), centred horizontally, at least 12 px margin to the cell edges; nothing crosses a cell boundary.
SCALE: pickups (small items) fill about 55% of the cell height, crates and barrels about 85%, relative size consistent between them.
CELLS in reading order: 1 medkit (white box, red cross); 2 pistol ammo box; 3 shotgun shells box; 4 SMG magazine box; 5 body armor vest; 6 grenade pickup; 7 red keycard; 8 blue keycard; 9 yellow keycard; 10 brass key; 11 wooden crate; 12 big wooden crate; 13 steel barrel; 14 red explosive barrel; 15-17 burning barrel animation (3 frames, flames change, barrel identical); 18 sandbag stack; 19 floor lamp (lit); 20 dead body on the ground (lying flat); 21 blood pool; 22 shell casing pile; 23 ammo crate (olive military); 24 toxic waste barrel (yellow with a black symbol).
STYLE: hard-edged pixel art, about 20 colours per object, 1 px dark outline, no anti-aliasing against the background.
```

### 5.14 HUD portrait (optional)

```
Create ONE pixel-art HUD portrait sheet for a retro 90s FPS: the hero (short brown hair, stubble, grim determined face) as in the attached concept art HUD. 1024x512 px, exactly 4 columns x 2 rows of 256x256 px cells. Head and shoulders, front view, same size and position in every cell, on a flat pure #00FF00 background, no frame, no text, no grid lines.
CELLS in reading order: 1 healthy; 2 slightly hurt (scratch); 3 hurt (blood on the face, bruise); 4 badly hurt (swollen eye, heavy blood); 5 dead (eyes closed, head slumped); 6 looking left; 7 looking right; 8 grin (item pickup). Hard-edged pixel art, about 24 colours, light from top-left. No green in the art.
```

## 6. Validation checklist

1. `npm run sprites -- <name>` (or all). Read the console for:
   - `FOUND n BANDS but manifest lists m`: rows merged or missing. Increase vertical gaps or fix the manifest.
   - `BAND i (...): found x frames, expected y`: frames touching (gap under 20 px) or the flash detached. Fix spacing.
   - `cell (c,r) is empty`: manifest points at an empty cell, or the art got keyed out.
   - `leftover pink pixels ... N on edges (halo)`: should be about 0. Tens are fine; hundreds mean the key colour is leaking.
   - Grid: `drift <anim>: worst baseline spread` should be 0-3 px for idle, walk, attack, and `centre spread` 0-4 px. Death is allowed to differ.
   - Viewmodel: each non-switch frame should print `iou 0.8+` and a small `(dx,dy)` (about under 12 px). `skip too small` is expected only for switch frames.
2. Open `tools/sprites/out/<name>-debug.png`: every frame in its yellow box with the red anchor cross at the soles (characters) or bottom-right (weapons). Good: crosses sit on the feet, sizes in a row look alike, no pink fringe, no stray label glyphs or grid pixels.
3. Open `tools/sprites/out/<name>-overlay-<anim>[-dN].png` (frames stacked at 30% on their anchors, yellow line = baseline). Good: one crisp silhouette, feet on the yellow line, torso nearly static, only limbs ghosting. Bad: doubled heads or gun outlines (breathing, scale drift).
4. `npm run dev`, then open `http://localhost:5173/tools/sprites/preview.html` and play every anim and direction. Good: walk does not bob or slide, directions rotate smoothly, gun does not jump between frames.
5. Remember the 5 -> 8 direction mirror step (section 3) before final extraction until mirror support exists.

## 7. What the pipeline tolerates (from `extract.ts` / `lib.ts`)

- **Any sheet size.** Grid mode splits the image evenly by `cols x rows` (cell edges `floor(i * W / cols)`), so a 1000x1500 or 1024x1536 sheet both work. The grid itself must be uniform and aligned with the manifest.
- **Frame size may vary inside cells.** Each cell is trimmed to its opaque bounding box, so frame sizes (death, attack lunges) may differ; the anchor is the lowest opaque row and the torso/body centre.
- **Edges.** `inset` px per cell edge are cropped (use 6-8 for thin white grid lines), and blobs smaller than `minComponentArea` (12 px) are removed as specks. A blob touching a neighbouring cell is not handled: keep margins.
- **Noisy backgrounds** are tolerated by the key (soft threshold at 30-80% of the key colour), but speckle bigger than 12 px survives. Flat is still much better.
- **Bands mode** also needs: same number of rows and frames as the manifest, gaps above 20 px between frames, labels removed (whitish blobs up to 700 px are discarded, but do not rely on it).
- **Not tolerated:** a key colour present in the art, grid lines touching the figure, frames bigger than their cell, a gun that changes scale (breathing), different baselines per frame (feet jump).

## 8. Working with ChatGPT image generation

- **Iterate one row at a time** when consistency breaks (especially walk cycles and reloads). Generate each row as a 5x1 or 6x1 image with the same prompt and stitch rows in an editor at identical cell sizes.
- Say: "use the previous image as the reference for the character; same character, same proportions, same colours". Re-attach it every turn; ChatGPT forgets.
- **Upload the existing sheet** (zombie or shotgun) as a style reference, and say what to change ("same design, but flat background, no grid, 6 walk frames").
- Ask for "a sprite sheet on a flat chroma-key #00FF00 background". It often paints a noisy background anyway: reply "the background must be exactly one flat colour, no texture".
- It often ignores exact pixel sizes. Do not fight it: accept any size with a uniform grid (section 7) and set `scale` in the manifest. Ask for a different grid before accepting a misaligned one.
- It likes to add labels and grid lines. Say it twice: "no text, no labels, no grid lines, no outlines around cells".
- It drifts in scale across rows. Fix by telling it the pixel heights (standing figure 100 px, soles at y 118), and re-generate only the bad row.
- Keep a prompt log next to the sheet (`assets/sheets/<name>.prompt.txt`) so any re-do starts from the exact words that worked.

## 8. Aim-down-sights (ADS) art

Side-view weapon sprites can't be aimed: their sight isn't on the line to screen center. So ADS switches to a **rear view looking down the sight**. Until you supply art, the engine draws a procedural one (`src/content/adsSight.ts`): a red dot for the shotgun and SMG, iron sights for the pistol.

To replace it, add one or two rows to the weapon's sheet and manifest:

- `ads` (1–2 frames): the gun seen from directly behind, eye on the sight. The **aim point** (red dot center, or the top of the front post) sits at the same pixel in every frame, and the manifest anchor must point at it. The engine puts the anchor at exact screen center.
- `ads_fire` (2–3 frames, optional): the same view with the muzzle flash and the gun kicked slightly up. The anchor stays on the aim point.

Composition: the receiver and hands fill the bottom ~40%, and the sight window sits in the middle. Leave the area around the aim point empty (glass), and keep the bottom ~15% non-critical because the HUD bar covers it.

```
Pixel art first-person "aim down sights" view of the [shotgun / SMG / pistol] from the earlier sheet,
seen from directly behind the gun with the eye aligned to the [holographic red-dot sight / iron sights].
Gloved hands (fingerless gloves, dark jacket sleeves) grip the gun from below. The gun is centered
horizontally; the sight window/aim point is exactly at the horizontal center, about 45% from the top.
2 cells side by side, each 512x384 px: cell 1 idle, cell 2 firing (muzzle flash beyond the sight,
gun nudged up 6 px). Same scale and position in both cells. Flat pure #00FF00 background, no text,
no grid lines, no shadows. Gritty 90s FPS pixel art, limited palette, hard edges, lit from top-left.
```
