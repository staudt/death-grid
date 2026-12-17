# Roadmap

Planned work for Dead Grid. Update the **Status** table when a phase starts or finishes.

## Status

| Phase | State | Goal |
|---|---|---|
| L1 Format & runtime map | **Next** | Level format v2 with cell heights and edges; v1 levels still load |
| L2 Renderer | Planned | Draw floor and ceiling heights, step faces and thin edges, with a per-pixel depth buffer |
| L3 Physics & AI | Planned | Player, bullets, zombies and pathing understand heights and edges |
| L4 Thin edges in full | Planned | Edge doors, railings, windows, chainlink, breakable glass |
| L5 Editor | Planned | `/tools/editor.html`: block painter with a live 3D view |
| F1 See-through walls+ | Backlog | Tinted glass, more breakables |
| F2 Triggers & lifts | Backlog | Tagged cells and edges driving events, lifts and secrets |
| F3 Decals & animated textures | Backlog | Blood and bullet holes, scrolling and animated textures |
| F4 Atmosphere | Backlog | Reflections, blob shadows, height-aware light, sound zones, water |
| A Art pipeline & polish | Backlog | Leftover TODOs from `ART_SPEC.md` |

L1–L5 run in order. The F phases come after L5, in any order. The A items can be done at any time.

## Level system: locked decisions

These were decided on purpose. Don't reopen them without a new reason.

- **One floor height and one ceiling height per cell.** No rooms over rooms, bridges or walk-under balconies. That is the complexity cliff for the renderer, collision and the editor.
- **Heights snap to 0.25 units.** A "wall" is just a cell with `floorZ >= ceilZ`. A tall exterior wall is a raised floor under open sky, so its roof is a real floor.
- **Thin walls live on cell edges.** Each cell owns its north edge and its west edge, so storage is two `(w+1)×(h+1)` arrays.
  - An edge brush has `tex` and a z range `z0..z1`.
  - Flags: `solid`, `blocksSight`, `cutout` (alpha holes), `breakable`, `door`.
- **Body sizes:** the player is about 0.8 tall standing and about 0.5 crouching. A cell with 0.5–0.75 headroom is a crawl-only vent.
- **Step-up limit is 0.3.** Bigger rises need a jump or can't be climbed. Dropping down is always allowed, so ledges are one-way.
- **Cell doors stay** (sliding, centered in the cell). Edge doors are added next to them.
- **The editor is a dev page,** `/tools/editor.html`: a 2D grid next to a live render from the real engine (`GameMap` + `View` + `renderWorld` + `renderSprites`).

### Level format v2

It stays hand-editable and readable in diffs:

```jsonc
{
  "version": 2,
  "rows":   ["####", "#..#"],            // brush chars per cell (as in v1)
  "floorZ": ["....", ".124"],            // optional: base-36 quarter units, '.' = brush default
  "ceilZ":  ["....", "...~"],            // optional: '~' = open sky
  "brushes": {                           // reusable materials: textures + default heights
    "#": { "floorZ": 2.6, "side": "brick_red" },
    ".": {},
    "s": { "floor": "sidewalk" }
  },
  "edgeBrushes": {
    "f": { "tex": "chainlink", "z0": 0, "z1": 1.3, "solid": true, "cutout": true }
  },
  "edges": [ { "x": 4, "y": 9, "side": "n", "brush": "f" } ],
  "tags": {}                             // F2: trigger groups
  // ...plus the v1 fields: ambient, fog, sky, weather, lights, entities, waves
}
```

- A brush is a **material**: floor, ceiling and side textures, plus default heights. Stairs and terrain come from the height layers, so each step doesn't need its own brush.
- A cell can have a *lower* side texture (step faces) and an *upper* side texture (soffits under a lower ceiling).
- An entity's `z` comes from the floor it stands on, unless the entity sets one.
- **v1 compatibility:**
  - v1 levels (`legend`, `wall`, `wallHeight`) load through a migration: `wall` + `wallHeight` → `floorZ = wallHeight`, `side = wall`
  - `alley.json` must look and play the same as before

## L1 Format & runtime map

**Goal:** the data model for heights and edges, without changing how the game looks yet.

- New `src/world/levelFormat.ts`: v2 types, the v1→v2 migration, and validation (a player start exists, the map is closed on all sides).
- `src/world/map.ts` (`GameMap`):
  - `floorZ` and `ceilZ` (Float32Array), lower and upper side texture ids, edge arrays (`edgeN` and `edgeW` holding a brush index)
  - `isSolid` becomes height-aware; `isWall` stays for callers that still need it
  - `raycast3d(x, y, z, dx, dy, dz, max)` checks cell floors and ceilings and edge z ranges. Bullets and line of sight will use it.
- Tests: migration (`alley.json` round-trips to the same walls), and `raycast3d` against floors, ceilings and edges.

**Done when:** `alley.json` loads through v2, the tests pass, and the game is unchanged.

## L2 Renderer

**Goal:** draw the new geometry.

- `src/render/view.ts`: a **per-pixel depth buffer** (`depth: Float32Array(W*H)`, about 230k floats at 640×360). `sprites.ts` and `weather.ts` test depth per pixel instead of the per-column `zbuf`, so a step in front of a zombie hides its legs.
- `src/render/raycaster.ts`: replace `renderWalls` and `renderFloorCeil` with one front-to-back column pass that keeps an open window `[yTop, yBot]`:
  1. At each cell boundary the ray crosses, draw the lower step face if the next floor is higher and the upper face if the next ceiling is lower. Shrink the window.
  2. Draw the floor and ceiling of the cell being left as vertical spans: `dist = (eyeZ - floorZ) * F / (y - horizon)`. Draw sky where the ceiling is open.
  3. Edges: draw opaque segments and shrink the window when they touch it. Cutout textures write only pixels that are still empty (texels with alpha < 128 are skipped), so whatever is farther fills the holes and nothing needs sorting.
  4. Stop when the window closes or at fog distance. This removes `MAX_HITS` and `maxWallH`.
- Keep the existing lighting, fog, `shade()` and sky code.

**Done when:** `alley.json` looks the same (compare screenshots), a test level with steps, pits and edges draws correctly, and frame time on alley is within about 10% of today.

## L3 Physics & AI

**Goal:** everything that moves or shoots respects heights and edges.

- `src/game/player.ts`:
  - `jumpZ` becomes a real `z` with gravity, landing on `floorZ`
  - auto step-up up to 0.3; falling off ledges; landing dip from fall speed (reuse `land`/`landV`)
  - headroom check, so you can't stand up inside a vent
  - edges collide as segments when their z range overlaps the player's body
- `src/game/game.ts`: camera `z` = feet z + eye height.
- `src/game/weapons.ts` `tracePellet`: replace the 2D raycast and the flat floor/ceiling slopes with `raycast3d`.
- `src/game/zombie.ts`: zombies follow `floorZ`; line of sight is checked at eye height.
- `src/game/pathing.ts`: add `canStep(ax, ay, bx, by)` to `PathMap`. A move is blocked by:
  - a solid edge between the cells
  - a rise above 0.3
  - too little headroom

  Drops are allowed. A diagonal move needs both orthogonal moves open.
- `src/game/effects.ts`: particles and shell casings land on the floor height.

**Done when:** tests pass for step-up, falling and headroom; for the flow field across one-way ledges and solid edges; and for bullets stopped by edges.

## L4 Thin edges in full

- Edge doors (slide or swing along the edge), railings, windows (frame + glass), chainlink with cutout.
- Bullets pass through cutout holes. Glass marked `breakable` shatters into particles and leaves an empty frame.
- Zombies see through fences. An edge flagged `reachThrough` lets them attack through it.

**Done when:** a test level has each type of edge, and each one behaves correctly in play.

## L5 Editor: `/tools/editor.html` + `tools/editor.ts`

- **2D grid (left):**
  - tools: paint brush, rect, flood fill, eyedropper
  - raise/lower floor with the wheel or +/- (Shift for the ceiling)
  - edge tool that snaps to the nearest cell edge
  - place and drag entities and lights
  - overlay that shades and numbers heights
  - undo/redo with a snapshot stack
- **Live 3D (right):** the real renderer with a free-fly camera; clicking the grid moves the camera. The map is rebuilt on each edit, and the light bake is debounced.
- **Brush palette:** edit the level's `brushes` and `edgeBrushes` in a side panel, with a texture picker that reads from the `TextureBank`.
- **Save/load:** dev-only Vite middleware in `vite.config.ts` that reads and writes `src/world/levels/*.json`.
- **Play-test:** `/?level=<name>`. This needs a small level-select hook in `main.ts`, which currently always loads `alley.json`.
- **Validation panel:** the map is closed, a player start exists, and every zombie spawn can reach the player (run `FlowField` from the start).
- Add `src/world/levels/testbed.json`, built in the editor, with:
  - stairs, a pit, a raised platform, a crawl vent
  - a railing, a chainlink fence, a window with glass, an edge door

**Done when:** a room built from scratch in the editor can be saved, reloaded and play-tested, and undo/redo works.

## Feature backlog (after L5)

### F1 See-through walls+

Tinted (translucent) glass, blended after sprites in a small depth-sorted list. More breakable edges: wooden boards and grates.

### F2 Triggers & lifts

- `tags` group cells and edges.
- **Events:** `onEnter`, `onUse`, `onKill`, `onWaveStart`.
- **Actions:**
  - move a tag's `floorZ`/`ceilZ` over time (lifts, crushers, rising barricades)
  - open, close or lock doors
  - switch lights on, off or to flicker
  - start waves
  - secret walls: edges that slide away
  - wall switches that change texture

### F3 Decals & animated textures

- A per-face decal ring buffer (blood, bullet holes, scorch marks), sampled in the wall and floor loops.
- Texture animation frames and UV scrolling (water, neon, conveyors), added to `TextureBank`.

### F4 Atmosphere

- Wet-floor reflections: a mirrored column sample with a roughness fade, flagged per floor texture. It suits the rainy alley.
- Blob shadows under sprites.
- A light bake that uses z, so raised floors and ledges are lit correctly.
- Ambient sound zones and reverb per tag.
- Water pools: lowered cells with an animated surface, slower movement and muffled audio.

## A Art pipeline & polish

Moved from [ART_SPEC.md](ART_SPEC.md):

- Mirror sprite directions 5–7 from 0–4 in the sprite extractor (`tools/sprites`). Today the 8-column sheet is built by hand.
- Recoil kick done by the engine, since sprite alignment cancels the shifts baked into fire frames.
- A separate muzzle-flash layer for viewmodels (today the flash is baked in).
- A texture atlas slicer (`tools/textures`) for 4×4 sheets.
