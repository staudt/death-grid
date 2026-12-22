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
| L4.5 Integration checks | Done | Height-aware wave spawning, missing spawn validation and snapshot regression checks |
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
| C2 Game data as content | Backlog | Weapons, enemies, waves and sfx as pack data. Once the new theme is decided |
| AI1 Enemy perception | Done | Placed enemies see in a cone, hear noise, search when alerted and attack only what they see. Crouching, sneak attacks and corpse sightings support stealth |
| [P1–P5 Performance](PERFORMANCE.md) | Backlog | Measure frame pacing on desktop and laptop before choosing renderer changes |
| A Art pipeline & polish | In progress | Machete-only start and three firearm pickups on all seven maps. Player and Bruiser tracers have wider, glowing tips. Matching SMG recoil from the hip and down sights, lower hip position, clear iron sights and inspection playable. Pickup, scenery and SMG sheets complete. Faster close-range shocks, faster tracking minigun bursts and four-way enemy sprites playable. Enemy infighting, charged kicks and stronger sprint and jump kicks playable. Compact bitmap HUD with four visible injury stages playable. Automatic reloads, last-magazine warnings and crowd collision playable. Slot 1 machete supports the three-swing combo, charged chops, sprint attacks and jump attacks. Electrician volleys, Sprinter follow-up attacks, Bruiser hip fire, kick recovery, seated knockdowns and distinct death poses playable in preview. Shotgun iron sights and raised reload, inspection for the shotgun and six-shot .38, collectible .38, stronger headshot blood spray and cumulative leg knockdowns playable |

L1–L5 run in order. C1 can happen any time before L5 (the editor needs its catalog). The F phases come after L5, in any order. C2 and the A items can be done at any time.

## Where we left off

**Wall and fence heights.** Select a cell on either side of a thin wall, railing or chain-link fence. Under the edge in Inspector, use − or + to change its height by 0.25 or type an exact value. The bottom stays fixed. Edge mode also accepts a height before painting fences.

**Fenced enemies.** Checks warns when an enemy has no walking route to the player start. You can save and playtest enclosed encounters. Spawns still need standing room.

**Daylight hills.** The `sky_night` PNG override now shows a sunny hillside in Alley, Testbed, Freight, Rooftops and new rooms. `favela_sky` remains moonlit. Search Catalog for `sky` to choose either panorama. Rebuild both from `assets/favela/` with `npx tsx tools/favela.ts`. The procedural fallback still uses the original night sky when PNG overrides are unavailable.

**Block textures.** Select a cell and click a surface under Materials in the Inspector to search the texture thumbnails. Each choice applies to one cell using a matching or new brush. Wall controls raised sides and Upper wall can override it for ceiling drops. Choosing a ceiling over open sky uses the same height as Cover. Catalog still edits shared brushes.

**Enemy type picker.** Select an Explore spawn in Objects to choose Possessed, Sprinter, Electrician or Bruiser beside its idle sprite. The Inspector preserves facing and group. Possessed is the default when `enemy` is omitted. Waves still choose their own roster.

**Machete-only start.** New runs and restarts begin in slot 1. All seven shipped maps have visible .38, shotgun and SMG pickups. Use Objects in the editor to place them on custom maps. Existing custom levels that use `ammo_9mm` to unlock the SMG now need an explicit `weapon_smg` pickup. Ammo boxes only add reserves. Rebuild the pickup frames from the HUD sheet with `npm run sprites -- props`.

**Resize existing levels.** File → Resize level previews a draft at 5–96 cells per side. Horizontal and vertical anchors control which sides grow or shrink. The editor keeps existing walls on expansion, seals cropped borders, shifts heights, objects, lights and switch links, and prevents cropping the player start. Undo restores the entire draft. Check navigation after cropping.

**Editor wall height and camera.** Set Height in Edge mode for solid thin walls and railings. In the Inspector, edit Height on either side of a wall to resize that segment alone. The editor reuses a matching brush or creates one, keeping the base and switch link. Catalog edits still apply to the whole brush. In Select mode, double-click the grid to jump the live camera. Single clicks and arrow keys only change selection.

**Bullet tracers.** The streaks widen toward a bright tip with a warm glow. At 640 by 360 the tip spans about nine pixels for bullets and six for pellets, with each pixel checked against world depth. Gold streaks mark each .38 shot, two pellets per shell and the first and every third subsequent SMG round in a burst. Bruisers use the same cadence in orange. Shots still resolve immediately. Player tracers start near the barrel and converge on the original hit point, skipping impacts within 0.4 tiles. The 32-slot pool in `src/render/tracers.ts` draws against world depth before rain and the weapon. Check hip fire and sights in Alley. The Rooftops knockdown browser test also times out on 3a9b648 because it stops walking when two enemies exist, while both are still idle.

**Deferred performance work.** The [performance plan](PERFORMANCE.md) records the initial Mercado measurements and trade-offs. No implementation is scheduled. Resume with P1 if frame pacing becomes a priority.

**Enemy perception (AI1).** Placed Explore enemies fight only what they see. A calm enemy watches ±60° out to 12 tiles. An alert one watches ±80° out to 16. A detection meter fills in about 0.15 seconds within four tiles and about a second at the edge of sight, slower off-centre. A crouched player beyond four tiles counts as farther away. At half the meter the enemy turns to look. When it fills, the enemy attacks and shouts, which alerts listeners toward the player's position. Sounds go through `ctx.noise` with radii in `src/game/noise.ts`: footsteps 0.8 crouched, 3 walking and 7 sprinting; .38 20, shotgun 24, SMG 16, wall impacts 4, glass 10, doors 4, minigun 22. With line of sight a sound carries its full radius. Through walls, player sounds use 60% along the walking path and other sounds 45% straight-line. An alert enemy turns, walks at 55% speed to the sound, scans, wanders within three tiles and calms down after 25 seconds without new evidence. In combat it follows for 2.5 seconds after losing sight, then hurries to the last known position and searches. A hit or bump from the player always gives them away. Crossing an encounter alerts the group toward the trigger. The first member to become alert passes its lead to the rest. Machete hits on enemies not in combat deal 2.5 times damage, and kicks knock them down (Bruiser staggers). A calm enemy that sees a body under 60 seconds old investigates it once. Survival waves keep `hunter` behaviour and still rise from the ground. Each enemy looks along its marker's facing, or toward its group's nearest encounter when none is set. In the [editor](http://localhost:5173/tools/editor.html?level=mercado), select an enemy spawn in Objects mode to set Facing in degrees or with the compass (0 is east, 90 south). The center button restores the encounter default. A tick on the grid marker shows the direction, dashed while it uses the default. The Freight receiving group and the Mercado market group face east so the fights still begin after the 9mm pickup. Four testbed browser specs (Bruiser kick hold, charged E kick, kick-blocked fire, low .38 trip) also fail on the previous commit and are unrelated.

**Enemy cleanup.** The game uses only Possessed, Sprinter, Electrician and Bruiser art. Unnamed spawns use Possessed. Survival waves mix in Sprinters and Bruisers. Sprinters follow paths through closed doors before their first sighting. The shared eight-direction sheet and its manifest have been retired.

**Moonrise Market.** The default is now [mercado](http://localhost:5173/?level=mercado). Edit it in the [level editor](http://localhost:5173/tools/editor.html?level=mercado). Two enemies meet the player on the steps, two at the landing and three in the apartment. The SMG is in the passage before the market fight. The plaza has 16 Possessed, two Sprinters, one Electrician and one Bruiser. Clear all groups and reach the green garage. The earlier survival map remains at `/?level=alley`.

**Favela interiors.** Open [Favela Courtyard](http://localhost:5173/tools/editor.html?level=courtyard) or play `/?level=courtyard`. Start in the living room, turn right for the kitchen and bath or turn around for the lane. Press F at the doors. The bedroom and market face the house. The garage is at the east end. The [brush guide](../assets/favela/README.md) lists room combinations and prop names.

**Favela building kit.** Open [Favela Steps](http://localhost:5173/tools/editor.html?level=favela) or play `/?level=favela`. Search the Catalog for `favela_`. Selecting a sky changes the entire level. The sample is a walkable material study without enemies or an exit. See the [brush guide](../assets/favela/README.md) for combinations and regeneration.

**Machete attacks.** Hold left mouse for a raised chop, release to strike or right-click to cancel into guard. The meter fills in one second and movement slows while charging. A body hit deals 46 damage with a 35% knockdown chance, 46 and 75% while sprinting, 54 and 95% in midair, or 80 and 100% at full charge. Bruisers resist these knockdown rolls. Leg hits still use the existing trip rules.

**Sprint and jump kicks.** Tap E while sprinting forward or airborne for 35 damage. A forward sprint in midair deals 40. Both knock down lighter enemies and push them farther. A stronger charge takes priority.

**Charged kick.** Tap E for a 20-damage kick or hold until the gold meter fills after one second. While the meter is visible, the first kick frame holds, the weapon stays down and movement is capped at 30% of walking speed. Release to strike for up to 45 damage with increased knockback. Half charge drops lighter enemies at normal reach. Full charge can drop a Bruiser.

**Combat tuning.** The reticle shows RELOAD with spare ammo, red LOW AMMO for the final seven SMG rounds or two shells without reserves, and NO AMMO when empty. Electricians start contact shocks in 0.15 seconds and repeat every 0.14 seconds. They can shock a nearby rival after reeling during orb cooldown.

**SMG handling.** A full magazine climbs about 31% of the screen from the hip or down sights. Hold fire to see the initial climb, right pull, left sweep and final right correction. The sight and shots recover together after release. Right-click tightens spread while keeping the same recoil pattern. Press I for the receiver and charging handle inspection. Aim, fire or reload to interrupt it.

**Freight SMG.** Walk straight ahead from spawn in `/?level=freight`. Pick up the slot 4 SMG before the armor vest for the receiving fight.

**World and weapon sprites.** The game and editor share the props atlas with seven pickups and eight scenery objects, including a four-frame burning barrel. Slot 4 uses the new SMG sheet for hip fire, reload and iron sights. Run `npm run sprites -- props` and `npm run sprites -- smg` to rebuild. Check `/tools/art-preview.html` and `/tools/weapon-preview.html#weapon=smg`.

**Electrician contact.** At release within 1.15 tiles the Electrician holds the casting pose, lighting the contact and shocking the victim for 4 damage every 0.2 seconds. The shock bypasses the machete guard and causes no shove. Back away, break contact or stagger him to stop it. The same attack works on rivals.

**Ranged combat.** The Bruiser tries to close to four tiles for 0.7 seconds and the Electrician to six tiles for 1.25 seconds. With uninterrupted sight either can then shoot across the map. The Bruiser tracks at 2.88 tiles per second, 96% of full strafe speed. Two rounds in three stay within 0.8 degrees of aim and the third can spread up to 4.5 degrees either way. An interrupted burst no longer delays retaliation for the unused part of the burst. Break sight to leave him firing along his last aim. Only the enemy taking friendly fire switches targets. The shooter keeps aiming at the original target until hit back.

**Enemy facing.** Watch a Possessed retaliate in Freight Loop. The four named enemies show front, left, back and right views during movement, idle and attacks. The Sprinter keeps her takeoff direction and the Bruiser turns as he tracks his target. Damage and death poses stay front-facing. See [the art spec](ART_SPEC.md) for extraction and preview.

**Infighting and kicks.** Draw a Possessed into the path of an Electrician or a Bruiser. Shots stop at the first exposed body. Surviving enemies can stagger or fall, pursue the attacker and fight back with their normal attacks. They resume hunting the player if the attacker dies or becomes unreachable. Infighting deaths clear encounters without awarding player kills or score. E deals 20 damage, enough to kill a Possessed in three kicks. Sprint forward or get within 0.8 tiles to knock one down.

**Bottom HUD.** The raised portrait shows the dark-haired survivor glancing, reacting to hits and kill streaks, and showing progressively deeper cuts, bruising and bleeding at 80, 60, 40 and 20 HP. Wounds persist through expressions. The six slots keep the gameplay bindings, with the four current weapons in slots 1 through 4. Rebuild with `npm run sprites -- hud`. See [the art spec](ART_SPEC.md) for sheet layouts.

**Freight Loop.** Play `/?level=freight` for 30 enemies across receiving (6), dispatch (5), the substation (8), gantry (4) and rooftop (7). Follow the amber lights to the green bay. The 25 Possessed, two Sprinters, two Electricians and one Bruiser replace the mixed legacy roster. Unnamed spawns on older maps use Possessed.

**Crowds and reloading.** Living enemies block each other through stagger, knockdown and recovery. Pursuers steer around them where space permits. Occupied wave spawn points wait for room. RELOAD appears above the reticle with two rounds left in the revolver or shotgun and seven in the SMG, provided spare ammo is available. It clears when reloading begins. Empty guns automatically reload after the shot or pump finishes.

**Machete.** Press 1 and click once per attack for the [three-swing sequence](../assets/concept/machete.gif). The grip follows the reference GIF at 90 ms per pose, sweeping left, crossing back to the right and dropping from overhead before rising to idle. Click during a swing to queue one follow-up. After 0.32 seconds at rest, the next click starts with the left sweep. The chop hits the nearest target. Both sweeps can hit multiple enemies. Hold right mouse to block frontal melee within 45 degrees of center. The guard starts after any active swing finishes. The .38 remains the default. Preview at `/tools/weapon-preview.html#weapon=machete` and rebuild with `npm run sprites -- machete`.

**Shotgun.** Slot 3 has low iron sights and no side saddle. Fire twice and press R to see the [raised reload](../assets/concept/shotgun-action.gif). The support hand loads one red shell per cycle. Press I to [inspect the shotgun](../assets/concept/shotgun-inspect.gif). Aiming, shooting, reloading and switching interrupt the pose. Right-click aligns the brass bead between the rear sight ears at screen center. Preview at `/tools/weapon-preview.html#weapon=shotgun` and rebuild with `npm run sprites -- shotgun`.

**Hit zones.** Shots above 78% of standing height use the same headshot cutoff for damage, feedback and scoring. The .38 deals 2.5x head damage. Other guns retain their existing bonuses. Below 36%, leg hits deal 60% damage, add shove and extend a reel by 0.2 seconds. Leg hits accumulate until a knockdown. Each hit contributes its damage, tapering from full weight at two tiles to 70% at six. The threshold is 38 for most enemies and 56 for Bruisers. With the .38, expect two to three leg hits for an Electrician and three to four for a Bruiser at typical ranges. Light enemies other than the Electrician still trip on a single hit within 1.5 tiles. Fallen enemies take body damage until upright. The first head hit per shot produces a larger blood spray, with an extra burst on lethal hits.

**New runs start with the .38 revolver drawn and the shotgun in slot 3.** Press 2 to draw it, I to [inspect the closed cylinder](../assets/concept/revolver-inspect.gif), right-click to aim and R to reload. The rear notch and red post align at screen center. Reloading raises the cylinder and brings the weapon 20% closer in the view. Six rounds, unlimited reserve, 36 base damage and 0.34 seconds between shots. The 1.5-second [speedloader reload](../assets/concept/revolver-action.gif) seats all six together. Switching before that point preserves the old count. Switching after it keeps the refill. Preview in `/tools/weapon-preview.html#weapon=revolver` or step through the atlas in `/tools/sprites/preview.html`. Rebuild with `npx tsx tools/sprites/revolver.ts`.

**Art direction chosen.** Use [Sodium Steps](../assets/concept/sodium-steps.png) with bright yellow eyes from Blue Hour. See the [art guide](ART_SPEC.md#sodium-steps-art-direction) and [animated roster](../assets/concept/sodium-steps-roster.gif).

Play the [new gaits](../assets/concept/sodium-steps-stride.gif) and [hit reactions](../assets/concept/sodium-steps-knockdown-death.gif) at `/?level=rooftops&enemy=bruiser`. Choose `possessed`, `sprinter`, `electrician` or `bruiser` to replace every spawn for that run. Enter the courtyard to rouse the two enemies standing there. J staggers them and K knocks them down without damage, except that the Bruiser only staggers on K. Normal shots also trigger reactions based on combined impact per tick. The grounded hold is 0.65 seconds. Omitting the parameter keeps the regular roster.

In the Sprinter preview, two well-placed close shotgun blasts kill her. Aim low on the follow-up if she is still down. Her slash locks at leap start and reaches 0.86 tiles to either side. Strafe early to clear it. If her opening slash misses, she closes in for one to three more attacks before jumping away. A hit on the opener gives her a 50% chance of one extra attack. She aims again before each leap. Staggering her or knocking her down ends the sequence. Press E while she is airborne or kick while sprinting forward to knock her down. A nearby enemy in her path reels without taking damage. The weapon drops during a kick and can fire again after 0.48 seconds.

The Possessed swipes with bare hands, with speed lines trailing on screen left and the Sprinter swings a facão. The Electrician has 105 HP. He fires two or three orbs per volley. Each shot charges for 0.54 seconds and aims at your position at release. If you stay within 0.05 tiles of your position at the previous release, follow-ups alternate 2.5 degrees to either side. Orbs fly straight at 7.03125 tiles per second and keep moving if the caster dies. Strafe after each release or break line of sight before he starts the next charge. A shotgun blast landing at least five pellets within two tiles can also knock the Bruiser down. He lands seated with his boots out in front and falls face-down in a blood pool on death. The Bruiser fires from his right hip. A 0.6-second motor whine warns of 56 shots over four seconds. He tracks moving targets and each shot checks cover. Closing to 1.05 tiles can interrupt the burst with a front kick. It deals 12 damage and sends you sliding into nearby enemies, making them reel. Movement and firing resume after 0.8 seconds, leaving about a tenth of a second before the new burst. Player shove and directional hit feedback also apply to the regular game.

1. Review front sprites before expanding viewing angles. Prototype alley, stair and rooftop traversal with placeholders. Each tile has one floor and ceiling pair, so avoid assuming a playable passage can run under a walkable roof.
2. Produce seamless environment textures, props, a possessed enemy sprite sheet and a possible weapon reskin. Aim for a 10-15 minute playable slice using encounters, switches and exits.

**Last verification** covered enemy perception (AI1). All 283 fast tests, 40 browser tests and the production build passed under the shell's Node 22.4.1. AGENTS.md still specifies 22.12+. Perception has not been playtested by hand yet. Tune the radii and timings in Mercado and Freight. The user prefers smaller models for delegated work when quality permits.

**Existing gameplay and tools**

L1 through L4.5, C1 and T1 are complete. Shared instructions live in [AGENTS.md](../AGENTS.md). L5 is complete. Open `/tools/editor.html?level=testbed` on the local Vite server. The editor supports new rooms, brushes, cell heights, edges, objects, lights, navigation checks, a live 3D view, project saves and isolated draft playtests. See [README](../README.md) for controls.

Browser coverage in `tools/browser/authoring.spec.ts` exercises the create, edit, save, reload and play workflow and checks a testbed round trip. Live preview uses static frames and steady lighting. Check moving effects and gameplay in Playtest.

Testbed collision follow-up: player landings now use the same circular footprint as horizontal movement. Regression tests cover jumping onto a railing, clearing a pit rim and grazing a wall end. A one-unit pit still requires a designed way out.

**F2.1 and F2.2 are complete.**

1. F2.1 added a one-shot switch in the southeast corner of testbed. Press E at the striped wall to open the adjacent door until restart. The editor inspector links solid edge walls to sliding doors using the optional v2 placement field `opens`. Browser tests cover editing from both sides, activation and restart.
2. F2.2 added Rooftop Escape at `/?level=rooftops`. Enter the courtyard, clear two Possessed, climb the stairs, use the striped switch and cross the exit. Explore levels support one-shot encounter groups and exits through Objects in the editor. See [README](../README.md) for JSON fields and rules. The alley and testbed remain separate. Fast checks cover grouped triggers and exit gating. Browser tests cover authoring, victory and restart.

Defer lifts, advanced lighting, transparent glass, decals, checkpoints and C2 until gameplay calls for them.

**Integration checks**

- Keep the default Vitest run fast. Run `npm run test:browser` on demand for full input and menu flows. Use the editor and authoring filters for level tools.

- Wave visibility traces from the player's eye to 90% of the selected zombie's height above its spawn floor. Waves require a placed zombie_spawn. Explore levels (including testbed) skip wave progression.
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
- The level picker is only the `?level=` URL parameter; menus always say the level is "alley".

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

**Not a goal:** a general-purpose engine with plugins or scripting. `src/game/` (a wave shooter where enemies chase you) is allowed to be game-specific. A very different genre would rewrite it and reuse the engine.

### C1 Split (before L5; mostly moving files)

- Two top-level areas:
  - **engine:** rendering, map, view, texture bank, post-FX, input, loop, path-finding
  - **content:** everything that defines this theme
- Move theme files out of `src/render/`:
  - `procedural.ts` (generated textures)
  - `props.ts` (prop drawing and `PROP_INFO`)
  - `placeholderGuns.ts` and `adsSight.ts` (weapon art)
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
  - `DEFAULT_WAVES` (`src/game/waves.ts`)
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
