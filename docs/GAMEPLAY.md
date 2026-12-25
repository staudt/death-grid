# Gameplay reference

Current behaviour of shipped systems. Update the relevant section when a change alters behaviour; history lives in git.

## Levels

Every level plays as Explore: placed enemies, one-shot encounter groups, switches and exits. Pick a level with `/?level=<name>`.

**Episodes.** The pack lists episodes in `pack.episodes`; the first is the default, so `/` opens its first map. The title screen's Episodes card shows a tab per episode and its maps. Picking a map loads it with that level's own loadout (any carried loadout is dropped). **Test levels** holds Moonrise Market, Freight Loop, Rooftop Escape, the two favela studies, Testbed and Alley in that order.

**Episode 1: Blackout.** Five campaign maps, starting at [blackout1](http://localhost:5173/?level=blackout1). Each adds one enemy type and the arsenal grows toward the finale:

| Map | Name | New threat | Weapons | Key ideas |
|---|---|---|---|---|
| 1 | Substation 9 | Possessed (20) | Start with the .38. Shotgun in a secret | Rainy lot, a yard seen through a fence, a control room with windows over it, a balcony drop, gate switch |
| 2 | Line 4 | Sprinter (21) | Shotgun in the ticket booth | Metro station, track pit, red keycard in the north tunnel springs an ambush, stairs up to a street exit |
| 3 | Morro | Electrician (34) | SMG in a secret | Favela hillside on four tiers, snipers on lajes, blue keycard ambush in a house, blue gate to the top |
| 4 | Reservoir | Bruiser (30) | SMG in the pump office | Drained pit with the Bruiser and the yellow keycard, filter maze, control room switch opens the floodgate |
| 5 | Grid Control | All four (59) | Full arsenal | Hub with three keycard wings, an airlock with red, blue and yellow doors, core arena finale |

Every map has one or two secrets (a door textured like the wall, or a crawl vent). The level files are ordinary v2 JSON and open in the editor.

**Moonrise Market.** Play [mercado](http://localhost:5173/?level=mercado) from the Test levels episode. Edit it in the [level editor](http://localhost:5173/tools/editor.html?level=mercado). Two enemies meet the player on the steps, two at the landing and three in the apartment. The SMG is in the passage before the market fight. The plaza has 16 Possessed, two Sprinters, one Electrician and one Bruiser. Clear all groups and reach the green garage.

**Freight Loop.** Play `/?level=freight` for 30 enemies across receiving (6), dispatch (5), the substation (8), gantry (4) and rooftop (7). Follow the amber lights to the green bay. The 25 Possessed, two Sprinters, two Electricians and one Bruiser replace the mixed legacy roster. Unnamed spawns on older maps use Possessed.

**Freight SMG.** Walk straight ahead from spawn in `/?level=freight`. Pick up the slot 4 SMG before the armor vest for the receiving fight.

**Rooftop Escape.** `/?level=rooftops`. See F2.2 in the [roadmap](ROADMAP.md). The Rooftops level is also the preview ground for enemy gaits and hit reactions (see Enemies).

**Favela interiors.** Open [Favela Courtyard](http://localhost:5173/tools/editor.html?level=courtyard) or play `/?level=courtyard`. Start in the living room, turn right for the kitchen and bath or turn around for the lane. Press F at the doors. The bedroom and market face the house. The garage is at the east end. The [brush guide](../assets/favela/README.md) lists room combinations and prop names.

**Favela building kit.** Open [Favela Steps](http://localhost:5173/tools/editor.html?level=favela) or play `/?level=favela`. Search the Catalog for `favela_`. Selecting a sky changes the entire level. The sample is a walkable material study without enemies or an exit. See the [brush guide](../assets/favela/README.md) for combinations and regeneration.

**Testbed.** `/?level=testbed` is the height and edge test level (stairs, pit, platform, crawl vent, railing, chain-link fence, breakable window, edge door and switch). It is an Explore level.

**Alley.** `/?level=alley` is a v1-format sandbox map ("Rainy Alley", objective "Clear the alley"). Its seven old spawn cells now hold idle Possessed.

## Campaign

The pack's `campaign` lists levels in order. The title screen shows the episode and map number. On victory, **Next** loads the following level and carries health, armor, weapons, loaded rounds, spare ammo and the drawn weapon (session storage, read only by that level). Restart and death replay the level with the loadout it was entered with. A level opened directly, or the first map, uses its own `loadout` field (weapon ids `pistol`, `shotgun`, `smg`; ammo by type `SHELLS`, `9MM`; `health`, `armor`), or the machete alone if it has none. The last map's victory reads EPISODE COMPLETE. End stats show kills out of placed enemies and secrets found.

**Ammo scarcity.** A newly found .38 comes with 24 rounds (six loaded, 18 spare, reserve capped at 48) and a shotgun with a full load plus six shells. Picking up a revolver you already own adds six rounds, so placed revolvers double as .38 ammo. Every kill can drop a revolver: 30% for Possessed, 50% for Sprinters and Electricians, always for Bruisers (`REVOLVER_DROP` in `src/game/game.ts`). The older random drops (shells, medkits, 9mm with the SMG) still apply. Blackout maps carry three to six placed revolvers and fewer shell and 9mm boxes.

**Ambushes.** A `zombie_spawn` with `"ambush": true` stays hidden until its group is roused, then rises from the floor already hunting the player. Validation requires an encounter trigger (or a placed member) in the group. In the editor, select the spawn and tick Ambush; hidden spawns draw faded.

**Secrets.** An entity of type `secret` marks a cell. Entering it shows SECRET FOUND and counts toward the end stats. Place one with Objects → Secret area.

**Silent clears.** A group whose placed members all die before it is roused counts as cleared, so stealth kills can no longer lock the exit.

## Player movement & melee

**Machete.** Press 1 and click once per attack for the [three-swing sequence](../assets/concept/machete.gif). The grip follows the reference GIF at 90 ms per pose, sweeping left, crossing back to the right and dropping from overhead before rising to idle. Click during a swing to queue one follow-up. After 0.32 seconds at rest, the next click starts with the left sweep. The chop hits the nearest target. Both sweeps can hit multiple enemies. Hold right mouse to block frontal melee within 45 degrees of center. The guard starts after any active swing finishes. Preview at `/tools/weapon-preview.html#weapon=machete` and rebuild with `npm run sprites -- machete`.

**Machete attacks.** Hold left mouse for a raised chop, release to strike or right-click to cancel into guard. The meter fills in one second and movement slows while charging. A body hit deals 46 damage with a 35% knockdown chance, 46 and 75% while sprinting, 54 and 95% in midair, or 80 and 100% at full charge. Bruisers resist these knockdown rolls. Leg hits still use the existing trip rules.

**Charged kick.** Tap E for a 20-damage kick or hold until the gold meter fills after one second. While the meter is visible, the first kick frame holds, the weapon stays down and movement is capped at 30% of walking speed. Release to strike for up to 45 damage with increased knockback. Half charge drops lighter enemies at normal reach. Full charge can drop a Bruiser.

**Sprint and jump kicks.** Tap E while sprinting forward or airborne for 35 damage. A forward sprint in midair deals 40. Both knock down lighter enemies and push them farther. A stronger charge takes priority.

**Testbed collision.** Player landings use the same circular footprint as horizontal movement. Regression tests cover jumping onto a railing, clearing a pit rim and grazing a wall end. A one-unit pit still requires a designed way out.

## Weapons

**Machete-only start.** New runs and restarts begin in slot 1. All seven shipped maps have visible .38, shotgun and SMG pickups. Use Objects in the editor to place them on custom maps. Existing custom levels that use `ammo_9mm` to unlock the SMG now need an explicit `weapon_smg` pickup. Ammo boxes only add reserves. Rebuild the pickup frames from the HUD sheet with `npm run sprites -- props`.

**.38 revolver.** Press 2 to draw it, I to [inspect the closed cylinder](../assets/concept/revolver-inspect.gif), right-click to aim and R to reload. The rear notch and red post align at screen center. Reloading raises the cylinder and brings the weapon 20% closer in the view. Six rounds, a 48-round reserve, 36 base damage and 0.34 seconds between shots. The 1.5-second [speedloader reload](../assets/concept/revolver-action.gif) seats all six together. Switching before that point preserves the old count. Switching after it keeps the refill. Preview in `/tools/weapon-preview.html#weapon=revolver` or step through the atlas in `/tools/sprites/preview.html`. Rebuild with `npx tsx tools/sprites/revolver.ts`.

**Shotgun.** Slot 3 has low iron sights and no side saddle. Fire twice and press R to see the [raised reload](../assets/concept/shotgun-action.gif). The support hand loads one red shell per cycle. Press I to [inspect the shotgun](../assets/concept/shotgun-inspect.gif). Aiming, shooting, reloading and switching interrupt the pose. Right-click aligns the brass bead between the rear sight ears at screen center. Preview at `/tools/weapon-preview.html#weapon=shotgun` and rebuild with `npm run sprites -- shotgun`.

**SMG handling.** A full magazine climbs about 31% of the screen from the hip or down sights. Hold fire to see the initial climb, right pull, left sweep and final right correction. The sight and shots recover together after release. Right-click tightens spread while keeping the same recoil pattern. Press I for the receiver and charging handle inspection. Aim, fire or reload to interrupt it.

**Reload prompts.** The reticle shows RELOAD with spare ammo, red LOW AMMO for the final seven SMG rounds or two shells without reserves, and NO AMMO when empty. RELOAD appears above the reticle with two rounds left in the revolver or shotgun and seven in the SMG, provided spare ammo is available. It clears when reloading begins. Empty guns automatically reload after the shot or pump finishes.

**Bullet tracers.** The streaks widen toward a bright tip with a warm glow. At 640 by 360 the tip spans about nine pixels for bullets and six for pellets, with each pixel checked against world depth. Gold streaks mark each .38 shot, two pellets per shell and the first and every third subsequent SMG round in a burst. Bruisers use the same cadence in orange. Shots still resolve immediately. Player tracers start near the barrel and converge on the original hit point, skipping impacts within 0.4 tiles. The 32-slot pool in `src/render/tracers.ts` draws against world depth before rain and the weapon.

**Hit zones.** Shots above 78% of standing height use the same headshot cutoff for damage, feedback and scoring. The .38 deals 2.5x head damage. Other guns retain their existing bonuses. Below 36%, leg hits deal 60% damage, add shove and extend a reel by 0.2 seconds. Leg hits accumulate until a knockdown. Each hit contributes its damage, tapering from full weight at two tiles to 70% at six. The threshold is 38 for most enemies and 56 for Bruisers. With the .38, expect two to three leg hits for an Electrician and three to four for a Bruiser at typical ranges. Light enemies other than the Electrician still trip on a single hit within 1.5 tiles. Fallen enemies take body damage until upright. The first head hit per shot produces a larger blood spray, with an extra burst on lethal hits.

## Enemies

**Roster.** The game uses only Possessed, Sprinter, Electrician and Bruiser art. Unnamed spawns use Possessed. Sprinters follow paths through closed doors before their first sighting. The shared eight-direction sheet and its manifest have been retired. Enemies can be spawned as hunters (`hunter` in `src/game/zombie.ts`): they rise from the ground and know where the player is. No shipped level uses them.

**Enemy type override.** Play the [new gaits](../assets/concept/sodium-steps-stride.gif) and [hit reactions](../assets/concept/sodium-steps-knockdown-death.gif) at `/?level=rooftops&enemy=bruiser`. Choose `possessed`, `sprinter`, `electrician` or `bruiser` to replace every spawn for that run. Enter the courtyard to rouse the two enemies standing there. J staggers them and K knocks them down without damage, except that the Bruiser only staggers on K. Normal shots also trigger reactions based on combined impact per tick. The grounded hold is 0.65 seconds. Omitting the parameter keeps the regular roster.

**Enemy facing.** Watch a Possessed retaliate in Freight Loop. The four named enemies show front, left, back and right views during movement, idle and attacks. The Sprinter keeps her takeoff direction and the Bruiser turns as he tracks his target. Damage and death poses stay front-facing. See [the art spec](ART_SPEC.md) for extraction and preview.

**Sprinter.** In the Sprinter preview, two well-placed close shotgun blasts kill her. Aim low on the follow-up if she is still down. Her slash locks at leap start and reaches 0.86 tiles to either side. Strafe early to clear it. If her opening slash misses, she closes in for one to three more attacks before jumping away. A hit on the opener gives her a 50% chance of one extra attack. She aims again before each leap. Staggering her or knocking her down ends the sequence. Press E while she is airborne or kick while sprinting forward to knock her down. A nearby enemy in her path reels without taking damage. The weapon drops during a kick and can fire again after 0.48 seconds.

**Enemy attacks.** The Possessed swipes with bare hands, with speed lines trailing on screen left and the Sprinter swings a facão. The Electrician has 105 HP. He fires two or three orbs per volley. Each shot charges for 0.54 seconds and aims at your position at release. If you stay within 0.05 tiles of your position at the previous release, follow-ups alternate 2.5 degrees to either side. Orbs fly straight at 7.03125 tiles per second and keep moving if the caster dies. Strafe after each release or break line of sight before he starts the next charge. A shotgun blast landing at least five pellets within two tiles can also knock the Bruiser down. He lands seated with his boots out in front and falls face-down in a blood pool on death. The Bruiser fires from his right hip. A 0.6-second motor whine warns of 56 shots over four seconds. He tracks moving targets and each shot checks cover. Closing to 1.05 tiles can interrupt the burst with a front kick. It deals 12 damage and sends you sliding into nearby enemies, making them reel. Movement and firing resume after 0.8 seconds, leaving about a tenth of a second before the new burst. Player shove and directional hit feedback also apply to the regular game.

**Ranged combat.** The Bruiser tries to close to four tiles for 0.7 seconds and the Electrician to six tiles for 1.25 seconds. With uninterrupted sight either can then shoot across the map. The Bruiser tracks at 2.88 tiles per second, 96% of full strafe speed. Two rounds in three stay within 0.8 degrees of aim and the third can spread up to 4.5 degrees either way. An interrupted burst no longer delays retaliation for the unused part of the burst. Break sight to leave him firing along his last aim. Only the enemy taking friendly fire switches targets. The shooter keeps aiming at the original target until hit back.

**Electrician contact.** Electricians start contact shocks in 0.15 seconds and repeat every 0.14 seconds. They can shock a nearby rival after reeling during orb cooldown. At release within 1.15 tiles the Electrician holds the casting pose, lighting the contact and shocking the victim for 4 damage every 0.2 seconds. The shock bypasses the machete guard and causes no shove. Back away, break contact or stagger him to stop it. The same attack works on rivals.

**Infighting and kicks.** Draw a Possessed into the path of an Electrician or a Bruiser. Shots stop at the first exposed body. Surviving enemies can stagger or fall, pursue the attacker and fight back with their normal attacks. They resume hunting the player if the attacker dies or becomes unreachable. Infighting deaths clear encounters without awarding player kills or score. E deals 20 damage, enough to kill a Possessed in three kicks. Sprint forward or get within 0.8 tiles to knock one down.

**Crowds.** Living enemies block each other through stagger, knockdown and recovery. Pursuers steer around them where space permits.

## Enemy perception & stealth (AI1)

**Perception.** Placed Explore enemies fight only what they see. A calm enemy watches ±60° out to 12 tiles. An alert one watches ±80° out to 16. A detection meter fills in about 0.15 seconds within four tiles and about a second at the edge of sight, slower off-centre. A crouched player beyond four tiles counts as farther away. At half the meter the enemy turns to look. When it fills, the enemy attacks and shouts, which alerts listeners toward the player's position. Sounds go through `ctx.noise` with radii in `src/game/noise.ts`: footsteps 0.8 crouched, 3 walking and 7 sprinting; .38 20, shotgun 24, SMG 16, wall impacts 4, glass 10, doors 4, minigun 22. With line of sight a sound carries its full radius. Through walls, player sounds use 60% along the walking path and other sounds 45% straight-line. An alert enemy turns, walks at 55% speed to the sound, scans, wanders within three tiles and calms down after 25 seconds without new evidence. In combat it follows for 2.5 seconds after losing sight, then hurries to the last known position and searches. A hit or bump from the player always gives them away. Crossing an encounter alerts the group toward the trigger. The first member to become alert passes its lead to the rest. Machete hits on enemies not in combat deal 2.5 times damage, and kicks knock them down (Bruiser staggers). A calm enemy that sees a body under 60 seconds old investigates it once. Each enemy looks along its marker's facing, or toward its group's nearest encounter when none is set. In the [editor](http://localhost:5173/tools/editor.html?level=mercado), select an enemy spawn in Objects mode to set Facing in degrees or with the compass (0 is east, 90 south). The center button restores the encounter default. A tick on the grid marker shows the direction, dashed while it uses the default. The Freight receiving group and the Mercado market group face east so the fights still begin after the 9mm pickup.

## HUD

**Bottom HUD.** The raised portrait shows the dark-haired survivor glancing, reacting to hits and kill streaks, and showing progressively deeper cuts, bruising and bleeding at 80, 60, 40 and 20 HP. Wounds persist through expressions. The six slots keep the gameplay bindings, with the four current weapons in slots 1 through 4. Rebuild with `npm run sprites -- hud`. See [the art spec](ART_SPEC.md) for sheet layouts.

## Level editor

Open `/tools/editor.html?level=testbed` on the local Vite server. The editor supports new rooms, brushes, cell heights, edges, objects, lights, navigation checks, a live 3D view, project saves and isolated draft playtests. See [README](../README.md) for controls and [AGENTS.md](../AGENTS.md) for shared instructions.

**Block textures.** Select a cell and click a surface under Materials in the Inspector to search the texture thumbnails. Each choice applies to one cell using a matching or new brush. Wall controls raised sides and Upper wall can override it for ceiling drops. Choosing a ceiling over open sky uses the same height as Cover. Catalog still edits shared brushes.

**Wall and fence heights.** Select a cell on either side of a thin wall, railing or chain-link fence. Under the edge in Inspector, use − or + to change its height by 0.25 or type an exact value. The bottom stays fixed. Edge mode also accepts a height before painting fences.

**Editor wall height and camera.** Set Height in Edge mode for solid thin walls and railings. In the Inspector, edit Height on either side of a wall to resize that segment alone. The editor reuses a matching brush or creates one, keeping the base and switch link. Catalog edits still apply to the whole brush. In Select mode, double-click the grid to jump the live camera. Single clicks and arrow keys only change selection.

**Enemy type picker.** Select an Explore spawn in Objects to choose Possessed, Sprinter, Electrician or Bruiser beside its idle sprite. The Inspector preserves facing and group. Possessed is the default when `enemy` is omitted.

**Fenced enemies.** Checks warns when an enemy has no walking route to the player start. You can save and playtest enclosed encounters. Spawns still need standing room.

**Resize existing levels.** File → Resize level previews a draft at 5–96 cells per side. Horizontal and vertical anchors control which sides grow or shrink. The editor keeps existing walls on expansion, seals cropped borders, shifts heights, objects, lights and switch links, and prevents cropping the player start. Undo restores the entire draft. Check navigation after cropping.

**Editor coverage.** Browser coverage in `tools/browser/authoring.spec.ts` exercises the create, edit, save, reload and play workflow and checks a testbed round trip. Live preview uses static frames and steady lighting. Check moving effects and gameplay in Playtest.

## Art & sprites

**Art direction chosen.** Use [Sodium Steps](../assets/concept/sodium-steps.png) with bright yellow eyes from Blue Hour. See the [art guide](ART_SPEC.md#sodium-steps-art-direction) and [animated roster](../assets/concept/sodium-steps-roster.gif).

**World and weapon sprites.** The game and editor share the props atlas with seven pickups and eight scenery objects, including a four-frame burning barrel. Slot 4 uses the new SMG sheet for hip fire, reload and iron sights. Run `npm run sprites -- props` and `npm run sprites -- smg` to rebuild. Check `/tools/art-preview.html` and `/tools/weapon-preview.html#weapon=smg`.

## Sky & textures

**Daylight hills.** The `sky_night` PNG override now shows a sunny hillside in Alley, Testbed, Freight, Rooftops and new rooms. `favela_sky` remains moonlit. Search Catalog for `sky` to choose either panorama. Rebuild both from `assets/favela/` with `npx tsx tools/favela.ts`. The procedural fallback still uses the original night sky when PNG overrides are unavailable.

## Performance

**Deferred performance work.** The [performance plan](PERFORMANCE.md) records the initial Mercado measurements and trade-offs. No implementation is scheduled. Resume with P1 if frame pacing becomes a priority.

## Known test issues

- The first browser spec after Playwright starts Vite can fail with `window.game` undefined while the page is still booting. Rerun it before investigating.
