# Roadmap

Planned work for Dead Grid. Update the **Status** table when a phase starts or finishes.

## Status

| Phase | State | Goal |
|---|---|---|
| L1 Format & runtime map | Done | Level format v2 with cell heights and edges; v1 levels still load |
| L2a Depth buffer | Done | Per-pixel depth buffer; sprites and rain test it. Looks the same |
| L2b Height renderer | Done | Draw floor and ceiling heights, step faces and thin edges |
| L3 Physics & AI | Done | Height and edge handling, including player support across the full footprint |
| L4 Thin edges in full | Done | Edge doors, railings, windows, chainlink, breakable glass |
| L4.5 Integration checks | Done | Height-aware spawning, missing spawn validation and snapshot regression checks |
| C1 Engine / content split | Done | Theme content out of the engine; one content pack registers it. Before L5 |
| T1 Gameplay test foundation | Done | Fast simulation checks and separate Playwright browser tests |
| L5 Editor | Done | `/tools/editor.html`: resizable levels, block texture pickers, wall and fence height controls, enemy type previews, spawn route warnings and a live 3D view |
| F1 See-through walls+ | Backlog | Tinted glass, more breakables |
| F2 Triggers & lifts | In progress | F2.1 switches and F2.2 encounters and exits complete. Lifts deferred |
| Freight Loop | Done | Early SMG pickup and five Explore encounters with 25 Possessed and five specialists at `/?level=freight` |
| F3 Decals & animated textures | Backlog | Blood and bullet holes, scrolling and animated textures |
| F4 Atmosphere | Backlog | Reflections, blob shadows, height-aware light, sound zones, water |
| Moonrise Market | Done | Default Explore level with all four enemy types, four weapons and a 20-enemy plaza finale |
| Favela building kit | Done | Daylight and moonlit panoramas, 16 props, three sliding door presets and two walkable examples |
| C2 Game data as content | Backlog | Weapons, enemies and sfx as pack data. Once the new theme is decided |
| AI1 Enemy perception | Done | Placed enemies see in a cone, hear noise, search when alerted and attack only what they see. Crouching, sneak attacks and corpse sightings support stealth |
| Linear campaign cleanup | Done | Survival waves, unused enemy atlases and placeholder weapon art retired; feature notes moved to [GAMEPLAY.md](GAMEPLAY.md) |
| G1 Campaign progression | Done | Episodes with a title-screen picker, Next level, carried loadout, kills out of total and secrets on the end screen |
| Episode 1: Blackout | Done | Five maps (`blackout1`–`blackout5`) from a .38 start to the full arsenal, one new enemy type per map, keycards, ambushes and secrets |
| [P1–P5 Performance](PERFORMANCE.md) | Backlog | Measure frame pacing on desktop and laptop before choosing renderer changes |
| A Art pipeline & polish | In progress | Machete-only start and three firearm pickups on all seven maps. Player and Bruiser tracers have wider, glowing tips. Matching SMG recoil from the hip and down sights, lower hip position, clear iron sights and inspection playable. Pickup, scenery and SMG sheets complete. Faster close-range shocks, faster tracking minigun bursts and four-way enemy sprites playable. Enemy infighting, charged kicks and stronger sprint and jump kicks playable. Compact bitmap HUD with four visible injury stages playable. Automatic reloads, last-magazine warnings and crowd collision playable. Slot 1 machete supports the three-swing combo, charged chops, sprint attacks and jump attacks. Electrician volleys, Sprinter follow-up attacks, Bruiser hip fire, kick recovery, seated knockdowns and distinct death poses playable in preview. Shotgun iron sights and raised reload, inspection for the shotgun and six-shot .38, collectible .38, stronger headshot blood spray and cumulative leg knockdowns playable |

L1–L5 run in order. C1 can happen any time before L5 (the editor needs its catalog). The F phases come after L5, in any order. C2 and the A items can be done at any time.

## Where we left off

**Episode 1: Blackout (2026-12-25).** Five campaign maps in `src/content/levels/blackout1.json`–`blackout5.json`, listed in `pack.campaign` (`src/content/index.ts`). New modules and fields:

- `src/game/campaign.ts`: `Loadout`, `campaignStep`, `saveCarry` and `readCarry`. `Weapons.snapshot()` and `restore()` move the inventory; `Game.carry()` adds health and armor. `main.ts` saves the carry on **Next** and the next page reads it.
- Level fields: optional `loadout`. Entity fields: `"ambush": true` on `zombie_spawn` (held back by `Route` until the group is roused, then spawned as hunters) and a new `secret` entity type. The editor has an Ambush checkbox and a Secret area object.
- `Route` now counts a group as cleared when all its placed members die unroused (stealth kills used to lock the exit).
- `src/content/campaign.test.ts` walks every campaign map without jumping, collecting keys and pressing switches, and checks that the exit, each encounter and every pickup and secret are reachable.
- The maps were laid out with a throwaway Python script; the JSON is the source of truth now. Edit them in the editor.

**Ammo and episodes (same day).** The .38 is finite (24 on pickup, drops from every enemy type, placed revolvers as ammo) and the shotgun comes with a full load plus six. `pack.campaign` became `pack.episodes`: Blackout first (the default, so `/` opens `blackout1`) and Test levels with every older map. The title screen's Episodes card picks any map and clears the carry.

Not yet done: none of the five maps has been played by hand start to finish, so balance (ammo, health, Bruiser fights in maps 4 and 5) is a first pass. A dedicated .38 ammo box sprite would read better than reusing the revolver pickup (Astra). Open owner question: keep score?

**Known test issues:** `a low .38 hit trips a nearby Possessed…` fails about three runs in four on a clean checkout of 5af0df2 too (the follow-up headshot misses). In the browser suite, the two kick specs (`the Bruiser kick holds fire…`, `a kick blocks held fire…`) also fail on a clean checkout of 5af0df2. `Moonrise Market connects every fight` is flaky on both: the first Mercado group can spot the player during the real-time wait before the scripted walk, which merges the first two groups.

**Phase change: linear campaign (2026-12-22).** The game is becoming a linear, Doom-like run of levels. The cleanup for it is done:

- Survival wave mode is gone (`waves.ts`, supply drops, wave sounds, the wave stats row, the editor's mode selector). Every level plays as Explore. The level `mode` field is optional and ignored, so old files still load. Rainy Alley (`/?level=alley`) stays as the v1-format sandbox and snapshot fixture, and its seven old spawn cells now hold idle Possessed.
- Enemies keep the `hunter` spawn (rises from the ground and knows where the player is) for scripted ambushes. No shipped level uses it.
- Retired art: the `*-walk`, `bruiser-motion` and `bruiser-combat` atlases with their manifests and source sheets, two unreferenced concept images, and the procedural placeholder guns and ADS sights (`placeholderGuns.ts`, `adsSight.ts`). A weapon whose atlas is missing now draws no viewmodel.
- Feature notes moved out of this handoff into [the gameplay reference](GAMEPLAY.md). Keep this section to what the next session needs.
- [AGENTS.md](../AGENTS.md) now covers working alongside Astra, which produces the image assets. Untracked sheets in `assets/sheets/` and `assets/concept/` (bruiser-center, bruiser-march, possessed-rake, revolver-idle and others) are older drafts that nothing references. They are left untouched for their owner to keep or delete.

**G1 Campaign progression** (steps 1–2 done with Episode 1, above). Original plan:

1. An ordered campaign list in the content pack (Mercado → Freight Loop → Rooftops to start) and a "Next level" action on the victory screen.
2. Carry health, armor, weapons and ammo between levels, with a fresh loadout on a new game or restart from the first level.
3. Per-level end stats (kills out of total, time) in place of the run score, then a level-select or continue entry on the title screen.

Open questions for the owner: whether score stays at all, whether the courtyard and favela material studies should join the campaign, and whether death restarts the level or the campaign.

**Still open from before:** perception (AI1) has not been playtested by hand. Tune the radii and timings in Mercado and Freight. Art next steps: seamless environment textures, props and a possible weapon reskin, aimed at a 10–15 minute playable slice.

**Last verification** (this cleanup): typecheck, 279 fast tests and 39 browser specs passed. The Electrician contact spec failed once on a cold Vite start and passed four reruns.

## Engine notes

**F2.1 and F2.2 are complete.**

1. F2.1 added a one-shot switch in the southeast corner of testbed. Press E at the striped wall to open the adjacent door until restart. The editor inspector links solid edge walls to sliding doors using the optional v2 placement field `opens`. Browser tests cover editing from both sides, activation and restart.
2. F2.2 added Rooftop Escape at `/?level=rooftops`. Enter the courtyard, clear two Possessed, climb the stairs, use the striped switch and cross the exit. Explore levels support one-shot encounter groups and exits through Objects in the editor. See [README](../README.md) for JSON fields and rules. The alley and testbed remain separate. Fast checks cover grouped triggers and exit gating. Browser tests cover authoring, victory and restart.

Defer lifts, advanced lighting, transparent glass, decals, checkpoints and C2 until gameplay calls for them.

**Integration checks**

- Keep the default Vitest run fast. Run `npm run test:browser` on demand for full input and menu flows. Use the editor and authoring filters for level tools.

- Vitest checks the raw pixel hashes for 13 fixed views. See README.md for reviewing intentional changes. Headless Chrome loaded both modes and opened the testbed door with E from each side.

**State of edges:**
- Solid opaque edge walls and low railings default to a thickness of 0.12 centered on the border. The optional brush field `thickness` sets 0 to 0.5 units. End faces, horizontal caps, 3D shots, reach and body collision use the resulting volume. Cutouts, breakables and sliding doors stay planar.
- Rendering: edges draw from `z0` to `z1`; `cutout` edges skip texels with alpha < 128. Edge textures hang from `z1` (`face()`'s `anchor`), so a texture's top row sits at the edge top; walls still anchor at whole units.
  - `chainlink_fence` (procedural) has alpha-0 holes; the testbed fence uses it. `chainlink_wall` stays opaque (wire painted on a wall, used by alley's v1 cells). Snapshot view `tb-fence` looks through it.
- Breakable glass: edge brush flags `breakable` + `breaksTo` (another edge brush, e.g. the empty frame; omitted = the edge is removed). The testbed window (west edge of (7,9)) is `window_glass` → `window_broken`, both cutout. The intact pane sets `blocksSight: true` so bullets stop on it.
  - `raycast3d` reports the edge slot in `map.hit.edge` (`GameMap.edgeSlot/edgeAtSlot/edgeEnds/breakEdge`); `tracePellet` returns it as `edge`, and `Weapons.shoot` breaks the edge, calls `effects.shatter` and plays `glass_break` (procedural sfx).
  - Edge textures are 1 unit tall and hang from `z1`, so the window art assumes `z0..z1` = 0..1 (frame on top, sill at 0.4, wall below).
  - Limits: the whole edge is one target (a shot at the wall under the sill breaks the glass too), and the broken frame lets shots through everywhere (`blocksSight` is per edge, not per texel). Sight is blocked by intact glass.
  - `npm run snap` views can break edges first: `tb-window` and `tb-window-broken`.
- Reach: zombies attack only with line of sight **and** `!GameMap.reachBlocked(...)` at 0.6 of their height (`Zombie.canReach`). Solid edges block reach unless `reachThrough`; edges whose z range misses the reach height don't. So zombies see through the fence but can't claw through it, and reach over the low railing. The testbed's broken window frame is `reachThrough`.
- Collision: solid edges block the player and zombies (`GameMap.collidesCircle`). Edges no higher than `STEP_UP` above the feet are stepped over.
- Path-finding: `GameMap.canStep` routes zombies around solid edges.
- Sight and bullets (`raycast3d`): an edge stops them only if `blocksSight`, which defaults to `!cutout`. So shots and sight already pass straight through cutout edges; the holes aren't checked per texel.
- Edge doors use a brush such as `{ "tex": "door_safe", "door": {} }`. Optional `key` and `locked` go inside `door`. Each placement slides independently toward +x on north edges or +y on west edges. Do not combine doors with breakable brushes.
- Testbed west edge (7,10) is beside the window. See `tb-door` and `tb-door-half`. E operates the doorway even when fully open. Unlocked doors allow zombie routing. Occupants keep edge doors open.

**Known gaps outside L4:**
- Particles still test cells only via `GameMap.blocksPoint`.
- `GameMap.isWall`, `blocksSight` and the 2D `raycast` are ground-level only. They are used by light baking and door axis detection. Light baking ignores heights and edges until F4.
- Props stay drawn and collided as circles at the floor height.
- The level picker is only the `?level=` URL parameter.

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
  // ...plus the v1 fields: ambient, fog, sky, weather, lights, entities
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

**Goal:** draw the new geometry. Split in two so each part is a small, safe change.

### L2a Per-pixel depth buffer

- `src/render/view.ts`: add `depth: Float32Array(W*H)` (about 230k floats at 640×360). The current wall and floor passes write it.
- `sprites.ts` and `weather.ts` test depth per pixel instead of the per-column `zbuf`. Once L2b lands, a step in front of a zombie hides its legs.
- Remove `zbuf` once nothing reads it.

**Done when:** the game looks the same, and frame time doesn't get worse in a way you can notice.

### L2b Height renderer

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
- Cutout edges pass bullets across the entire span unless `blocksSight` is set. Glass marked `breakable` shatters into particles and leaves an empty frame.
- Zombies see through fences. An edge flagged `reachThrough` lets them attack through it.

**Done when:** a test level has each type of edge, and each one behaves correctly in play.

## C Engine / content split

**Why:** the theme of the game (setting, enemies, weapons, assets) may change. The engine core already never imports game code: `src/render/` and `src/world/` don't import `src/game/`, `src/ui/` or `src/audio/`. The pack now owns level JSON, art and asset registration. Gameplay values remain in code until C2. The goal is that a new theme is mostly a new content pack, not engine edits.

**Not a goal:** a general-purpose engine with plugins or scripting. `src/game/` (a level-based shooter) is allowed to be game-specific. A very different genre would rewrite it and reuse the engine.

### C1 Split (before L5; mostly moving files)

- Two top-level areas:
  - **engine:** rendering, map, view, texture bank, post-FX, input, loop, path-finding
  - **content:** everything that defines this theme
- Move theme files out of `src/render/`:
  - `procedural.ts` (generated textures)
  - `props.ts` (prop drawing and `PROP_INFO`)
  - `placeholderGuns.ts` and `adsSight.ts` (procedural weapon art, since retired for the real sheets)
- One **content pack** entry point registers:
  - textures, each with a category for the editor (wall, floor, ceiling, edge)
  - props with their settings
  - sprite sheets
  - sounds
  - levels
- `main.ts` loads the pack instead of hard-coding sprite sheet names and `alley.json`.
- The editor (L5) builds its texture, prop and entity pickers from the pack's catalog.
- The engine may use only generic names; nothing in it refers to a theme name.

**Done when:**
- `src/render/` and `src/world/` contain no theme names (a grep finds none).
- `main.ts` names no specific asset or level.
- The game looks and plays the same.

### C2 Game data as content (backlog; when the new theme is decided)

- These definitions move from code into pack data:
  - `WEAPON_DEFS` (`src/game/weapons.ts`)
  - `ZOMBIE_KINDS` (`src/game/zombie.ts`)
  - the sfx recipes (`src/audio/sfx.ts`)
- Entity types in levels (`zombie_spawn`, `pickup`, `prop`, …) map to handlers the game registers, not to fixed branches in `Game.start`.
- The player's movement constants (speeds, jump, eye height) become pack settings.

**Done when:** a second, minimal content pack (other textures, one enemy, one weapon, one level) runs without engine changes.

## L5 Editor: `/tools/editor.html` + `tools/editor.ts`

- **2D grid (left):**
  - tools: paint brush, rect, flood fill, eyedropper
  - raise/lower floor with Alt+wheel or +/- (Shift for the ceiling)
  - edge tool that snaps to the nearest cell edge
  - place and drag entities and lights
  - overlay that shades and numbers heights
  - undo/redo with a snapshot stack
- **Live 3D (right):** the real renderer with a free-fly camera; clicking the grid moves the camera. The map is rebuilt on each edit, and the light bake is debounced.
- **Brush palette:** edit the level's `brushes` and `edgeBrushes` in a side panel, with a texture picker that reads from the `TextureBank`.
- **Save/load:** dev-only Vite middleware in `vite.config.ts` that reads and writes `src/content/levels/*.json`.
- **Play-test:** `/?level=<name>`. Play original loads the on-disk level. Playtest transfers the unsaved draft to a separate tab.
- **Validation panel:** require a closed map, one player start and standing room for spawns. Use `FlowField` to warn about enemies without a walking route to the start.
- Round-trip the existing `src/content/levels/testbed.json` through the editor with:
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
