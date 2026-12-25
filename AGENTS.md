# Repository Guidelines

Read "Where we left off" in [the roadmap](docs/ROADMAP.md) before starting. Update the handoff and status table as work advances. [The gameplay reference](docs/GAMEPLAY.md) describes how shipped systems behave now: update the relevant section when a change alters behaviour, and keep the handoff to what the next session needs.

## Working alongside other agents

The owner, Claude Code and OpenAI's Astra all commit to this repository, usually under the owner's name, so git authorship does not show who wrote what.

- Astra produces all image assets: source sheets and concept art in `assets/` and the textures built from them. Code may wire up or retire art, but don't redraw, regenerate or replace sheets without the owner's approval.
- Treat untracked files, especially in `assets/`, as someone else's work in progress. Don't commit, move or delete them.
- Check `git status`, `git log` and the handoff before starting, and don't pick up a step another agent has in progress.
- Keep refactors of shared code small and in their own commits, and record renamed or removed modules in the handoff so the other agent isn't working from a stale picture.

## Project Structure

Dead Grid is a TypeScript first-person shooter built with Vite: a linear, Doom-like run of levels. Every level plays as Explore (placed enemies, encounters and exits); other modes may return later. Start at `src/main.ts` for asset loading and level selection. Gameplay lives in `src/game/`, map logic in `src/world/`, the pack and level JSON in `src/content/`, and the software raycaster in `src/render/`. WebGL2 handles presentation and post-processing.

Keep source sprite sheets in `assets/`. The extractor in `tools/sprites/` writes runtime sprites to `public/sprites/`. See `docs/ART_SPEC.md` for sheet layouts. Texture and sound overrides live in `public/textures/` and `public/sfx/`.

## Local Development

Use Node.js 22.12 or newer in the 22.x series to match CI. Run `npm ci` from the repository root.

- `npm run dev` starts Vite at `http://localhost:5173`. Open `/?level=testbed` to inspect heights and edges.
- `npm run typecheck` checks TypeScript without emitting files.
- `npm run build` type-checks and bundles into `dist/`. Use `npm run preview` to serve that build.
- `npm run sprites` regenerates sprites after sheet changes.

## Coding Style

Use strict TypeScript, two-space indentation, single quotes, and semicolons. Use camelCase for functions, variables, and module names such as `levelFormat.ts`, PascalCase for types and classes, and uppercase underscores for shared constants. No formatter or linter is configured.

Avoid allocations, closures, and destructuring in per-pixel loops. Keep texture dimensions powers of two because the renderer wraps coordinates with bit masks.

Follow [engine conventions](docs/ARCHITECTURE.md) and the roadmap's locked level decisions. Keep rendering and world modules independent of gameplay, UI and audio. Use `/?level=<name>` to load maps and `tools/*.html` to preview assets.

## Testing

Use `npm test` for fast checks. Run `npm run test:browser` separately for input, UI or gameplay integration changes. See README.md for setup. Place `*.test.ts` beside the code under `src/` or `tools/`. For gameplay rules, follow `src/game/player.test.ts` and exercise the real `GameMap` with the testbed level. Preserve v1 level compatibility.

If Vitest fails across all suites reading `config` in Git Bash, retry `npx vitest run` in PowerShell. Prefer Node for scripted edits on Windows.

Check visual changes in-game or run `npm run snap` and inspect the PNGs in `tools/snap-out/`. The fixed views cover alley and testbed. Also play the default episode (Blackout) and Mercado for regressions.

## Commits and Pull Requests

Use short, sentence-case commit subjects describing one change. Include the roadmap step when relevant, as in `Breakable glass edges (roadmap L4 step 2)`.

In pull requests, summarize the behavior change, link relevant issues, list checks run, and include screenshots for visible changes. Run `npm test` and `npm run build` before merging. Commit and push each completed roadmap step separately. Pushing to `main` runs CI and deploys GitHub Pages.
