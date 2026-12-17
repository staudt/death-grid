# Dead Grid

A Wolf3D-style zombie survival shooter. It is a custom software DDA raycaster in TypeScript + Vite, with no 3D engine. WebGL2 is used only to present the frame and run post-FX (`src/render/postfx.ts`).

## Commands

- `npm run dev`: dev server at http://localhost:5173
- `npm test`: vitest (`src/**/*.test.ts`, `tools/**/*.test.ts`)
- `npm run typecheck`, `npm run build`
- `npm run sprites`: extract sprite sheets (see `docs/ART_SPEC.md`)
- `npm run snap`: render fixed views of the levels to PNG in `tools/snap-out/` without a browser (prints ms per frame). Cheap way to check rendering changes; add views in `tools/snap.ts`.
- `/?level=<name>` loads `src/world/levels/<name>.json` (default `alley`; `testbed` shows heights and edges).
- Needs Node 20.19+ or 22.12+.
- CI (`.github/workflows/pages.yml`) runs test and build on push to `main` and deploys to GitHub Pages with `BASE_PATH=/<repo>/`.

## Conventions

- **World axes:** x grows east and y grows **south**. Angle 0 = +x, and `dir = (cos, sin)`.
- **Units:** 1 cell = 1 world unit. Walls are 1 tall. Eye height is 0.6 standing and 0.38 crouching (`player.ts`).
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

- **Levels:** JSON in `src/world/levels/`. Formats (v2 with heights and edges, legacy v1) are in `src/world/levelFormat.ts`; `GameMap` (`src/world/map.ts`) loads either. `main.ts` currently always loads `alley.json`.
- **Textures:** procedural, in `src/render/procedural.ts`. Override one with `public/textures/<name>.png` and list the name in `public/textures/index.json`.
- **Sound:** procedural, in `src/audio/sfx.ts`. Override through `public/sfx/` in the same way.
- **Sprites:** sheets in `assets/` go through the `tools/sprites` pipeline and land in `public/sprites/`.
- **Props:** procedural, in `src/render/props.ts`.
- **Dev pages** (`/tools/*.html`) preview sprites, textures and props, UI, weapons and sfx. Use them to check visual changes.

## Architecture

- `Game` (`src/game/game.ts`) is the hub: it owns the map, the player and every system, and runs the render pipeline.
- Systems talk through `GameContext` (`src/game/types.ts`), so each one can be developed and tested on its own.
- Zombies navigate a flow field (`src/game/pathing.ts`). Its `PathMap` interface lets tests pass plain objects instead of a `GameMap`.
- UI is DOM (`src/ui/`), drawn over the canvas.
- **Keep the engine theme-free.** The theme may change. `src/render/` and `src/world/` never import `src/game/`, `src/ui/` or `src/audio/`. New theme content (textures, props, enemies, weapons) goes in content code, not engine code (roadmap phase C).

## Roadmap

Planned work and its status are in [docs/ROADMAP.md](docs/ROADMAP.md). Update its Status table when a phase starts or finishes.

The level-system decisions are **locked**; don't reopen them without a new reason:
- One floor height and one ceiling height per cell. No rooms over rooms.
- Heights snap to 0.25. A wall is a cell with `floorZ >= ceilZ`.
- Thin walls sit on cell edges (each cell owns its N and W edge), with a z range and flags.
- Step-up is 0.3, and drops are always allowed. Player height is about 0.8 standing and 0.5 crouching.
- Level format v2 stays hand-editable. v1 levels must keep loading, and `alley.json` must look the same.
- The editor is a dev page, `/tools/editor.html`, with a live view drawn by the real renderer.

## Working style

- For rendering or gameplay changes, check the result in the game or on a dev page, not only with tests. Without a browser, use `npm run snap` and look at the PNGs.
- Keep existing levels working; level format changes must stay backward compatible.
- **Credits are limited:** work in small roadmap steps, and commit and push to `main` after each one (that also deploys Pages). Start a session by reading "Where we left off" in `docs/ROADMAP.md`, and update it before finishing.
- Gameplay rules get headless tests with the real `GameMap` and the testbed level (see `src/game/player.test.ts`, `src/world/levelFormat.test.ts`).
- Vitest sometimes fails every file at once with `Cannot read properties of undefined (reading 'config')`. From Git Bash it can keep failing; run `npx vitest run` from PowerShell instead, where it passes.
- No Python on this machine. For scripted edits, use Node (`node file.mjs`) or sed.
