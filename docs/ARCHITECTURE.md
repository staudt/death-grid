# Dead Grid architecture

## Conventions

- **World axes:** x grows east and y grows **south**. Angle 0 = +x, and `dir = (cos, sin)`.
- **Units:** 1 cell = 1 world unit. Standard walls are one unit tall. Eye height is 0.6 standing and 0.38 crouching (`player.ts`).
- **Pitch** is y-shearing (it moves the `horizon` row), not real camera pitch.
- **Framebuffer:**
  - low-res software buffer in `View` (`src/render/view.ts`); height comes from `settings.renderHeight` (default 360) and width follows the window aspect
  - pixels are a `Uint32Array` in ABGR (`0xff000000 | b<<16 | g<<8 | r`)
  - every lit pixel goes through `shade()`
- **Lighting:** baked per-vertex light (`GameMap.light`), plus dynamic point lights (`View.lightAt`), plus distance fog.
- **Textures** must be power-of-two; the raycaster wraps them with bit masks.
- **Render order:** world → sprites → rain → viewmodel → post-FX (`Game.render`).
- **Hot loops:** the inner loops in `raycaster.ts`, `sprites.ts` and `weather.ts` run once per pixel. No allocations, closures or destructuring inside them; reuse module-level temporaries such as `tmpL`.

## Content

The Dead Grid pack in `src/content/index.ts` supplies the game and preview tools. Use `pack.levels` for available level names, `selectLevel(name)` for URL fallback, and `pack.validateLevel(toV2(level))` before play. The pack supplies the spawn entity name to the generic validator.

Texture entries pair a category (wall, floor, ceiling, edge or sky) with a generator. Keep registration order stable to preserve numeric IDs. Use `createBank(pack.textures)` for generated textures or `loadAssets(pack, base)` for browser overrides and atlases. The headless snapshot tool reads JSON directly because Vite's glob loader runs only under Vite.

- **Levels:** JSON in `src/content/levels/`. Files are discovered automatically. Formats (v2 with heights and edges, legacy v1) are in `src/world/levelFormat.ts`; `GameMap` (`src/world/map.ts`) loads either. `main.ts` selects a level using `?level=<name>` and defaults to `mercado`.
- **Textures:** procedural, in `src/content/procedural.ts`. Override one with `public/textures/<name>.png` and list the name in `public/textures/index.json`.
- **Sound:** registered in `src/content/sounds.ts` and synthesized in `src/audio/sfx.ts`. Override through `public/sfx/` in the same way.
- **Sprites:** sheets in `assets/` go through the `tools/sprites` pipeline and land in `public/sprites/`.
- **Props and pickups** share `public/sprites/props.png` and its JSON atlas. World sizes, collision and lighting live in `src/content/props.ts`.
- **Dev pages** (`/tools/*.html`) preview sprites, textures and props, UI, weapons and sfx. Use them to check visual changes.

## System boundaries

- `Game` (`src/game/game.ts`) is the hub: it owns the map, the player and every system, and runs the render pipeline.
- Systems talk through `GameContext` (`src/game/types.ts`), so each one can be developed and tested on its own.
- Zombies navigate a flow field (`src/game/pathing.ts`). Its `PathMap` interface lets tests pass plain objects instead of a `GameMap`.
- UI is DOM (`src/ui/`), drawn over the canvas.
- **Keep the engine theme-free.** The theme may change. `src/render/` and `src/world/` never import `src/game/`, `src/ui/` or `src/audio/`. New theme content (textures, props, enemies, weapons) goes in content code, not engine code (roadmap phase C1).
