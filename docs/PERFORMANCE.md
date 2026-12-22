# Frame pacing and rendering performance

Deferred as of 2026-12-20. Keep the software raycaster and fixed 60 Hz simulation with interpolated rendering. Current performance is acceptable. Revisit if larger levels, more lights or busier encounters cause noticeable slowdowns.

Reported performance was 80–120 FPS on desktop and 30–40 FPS on a laptop with integrated graphics. Explore whether stable 60 FPS on the laptop (16.7 ms per frame) and 90–120 FPS on desktop (11.1–8.3 ms) are feasible without compromising the art. These are provisional goals.

## P1 — Establish a baseline

Start with the existing settings. Test 360p and 300p with bloom both on and off on each machine. Hold the display resolution, browser, camera path and encounter state constant. Record the actual canvas size, device pixel ratio and refresh rate. Warm up first and repeat each run.

Build a repeatable browser benchmark and optional developer overlay for Mercado's start, its plaza fight and the Freight Loop rooftop fight. Track average, p95 and p99 frame intervals, missed frame budgets, visible sprites and dynamic light counts. Time simulation, world rendering, sprites and presentation separately. Use GPU timing where supported, since the CPU time to submit WebGL commands can miss GPU work.

If lowering internal resolution helps most, investigate P2 first. If disabling bloom helps most, prioritize P3. Leave the renderer alone if the results show acceptable pacing. Recheck the same scenes after each experiment.

## P2 — Reduce CPU work while preserving pixels

Mercado has 17 flickering level lights. In [flatSpan](../src/render/raycaster.ts), every shaded floor and ceiling pixel checks every dynamic light. Try indexing lights by the cells their radii overlap. Preserve light order, account for moving and transient lights, and measure the cost of maintaining the index. Compare deterministic frames pixel for pixel, including cell boundaries, muzzle flashes and Alley.

Profile repeated floor and ceiling calculations and investigate allocations if garbage collection coincides with spikes.

### Initial desktop measurements

Median milliseconds for the world pass alone in a warmed Node run using procedural textures, a 90° field of view, fixed lighting and east-facing cameras. The last column used a light subset selected offline for each view that produced identical framebuffer pixels.

| Mercado camera (x, y) | 360p | 300p | 240p | 360p with fewer lights |
|---|---:|---:|---:|---:|
| Start (1.65, 18.5) | 6.30 | 4.74 | 3.04 | 5.03 |
| Market (16.5, 8.5) | 7.14 | 5.12 | 3.21 | 5.92 |
| Plaza (30.5, 14.5) | 7.27 | 5.46 | 3.54 | 6.84 |

Runs varied under system load. These timings exclude simulation, sprites, weapons, presentation and the cost of selecting lights at runtime. The experiment shows potential savings only. Browser frame pacing and laptop performance remain unmeasured.

## P3 — Test lower-resolution bloom

The [post-processing shader](../src/render/postfx.ts) takes 24 extra bloom samples per output pixel, even at low internal resolutions. Compare the current shader with a separate bloom pass at internal or half output resolution. Measure the overhead of the extra pass and compare glow around lights, signs and weapon sights before choosing a default.

## P4 — Consider optional settings

If the hardware gap persists, evaluate Quality (480p, full bloom), Balanced (360p, optimized bloom) and Performance (300p, optimized bloom or off). Retain manual controls. Test frame caps for pacing and input latency. Keep adaptive resolution opt-in because resolution changes can cause shimmering in pixel art.

## P5 — Reassess architecture only if needed

If measured bottlenecks remain, compare workers, WebAssembly and GPU world rendering against the maintenance cost of supporting heights, thin edges, transparency and sprite depth. Require a measurable improvement in slow frames and visual regression checks before adopting a replacement.
