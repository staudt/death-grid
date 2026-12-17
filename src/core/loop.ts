export const SIM_DT = 1 / 60;

/**
 * Fixed-timestep simulation with variable-rate rendering.
 * `render(alpha)` receives the interpolation factor between the last two sim states.
 */
export function startLoop(update: (dt: number) => void, render: (alpha: number, frameDt: number) => void) {
  let last = performance.now();
  let acc = 0;
  let running = true;
  const frame = (now: number) => {
    if (!running) return;
    const frameDt = Math.min(0.25, (now - last) / 1000);
    last = now;
    acc += frameDt;
    let steps = 0;
    while (acc >= SIM_DT && steps < 8) {
      update(SIM_DT);
      acc -= SIM_DT;
      steps++;
    }
    if (steps === 8) acc = 0;
    render(acc / SIM_DT, frameDt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
