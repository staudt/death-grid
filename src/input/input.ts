export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'sprint'
  | 'crouch'
  | 'jump'
  | 'fire'
  | 'aim'
  | 'reload'
  | 'inspect'
  | 'use'
  | 'kick'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5'
  | 'slot6'
  | 'nextWeapon'
  | 'prevWeapon'
  | 'pause'
  | 'map';

const DEFAULT_KEYS: Record<string, Action> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ShiftLeft: 'sprint',
  ControlLeft: 'crouch',
  KeyC: 'crouch',
  Space: 'jump',
  KeyR: 'reload',
  KeyI: 'inspect',
  KeyE: 'kick',
  KeyF: 'use',
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
  Digit4: 'slot4',
  Digit5: 'slot5',
  Digit6: 'slot6',
  KeyQ: 'prevWeapon',
  Escape: 'pause',
  KeyP: 'pause',
  Tab: 'map',
};

/**
 * Keyboard/mouse input. Mouse deltas accumulate between `consumeMouse()` calls so
 * look is applied at render rate (no sim-step quantization = smooth modern mouselook).
 * Edge-triggered "pressed" state is cleared by `endTick()` after each sim step.
 */
export class Input {
  private down = new Set<Action>();
  private pressedSet = new Set<Action>();
  private releasedSet = new Set<Action>();
  private mdx = 0;
  private mdy = 0;
  locked = false;
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const a = DEFAULT_KEYS[e.code];
      if (!a) return;
      if (a !== 'pause') e.preventDefault();
      if (!this.down.has(a)) this.pressedSet.add(a);
      this.down.add(a);
    });
    window.addEventListener('keyup', (e) => {
      const a = DEFAULT_KEYS[e.code];
      if (a && this.down.delete(a)) this.releasedSet.add(a);
    });
    window.addEventListener('blur', () => this.down.clear());
    target.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      const a: Action | null = e.button === 0 ? 'fire' : e.button === 2 ? 'aim' : null;
      if (a) {
        if (!this.down.has(a)) this.pressedSet.add(a);
        this.down.add(a);
      }
    });
    window.addEventListener('mouseup', (e) => {
      const a = e.button === 0 ? 'fire' : e.button === 2 ? 'aim' : null;
      if (a && this.down.delete(a)) this.releasedSet.add(a);
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.locked) return;
        this.pressedSet.add(e.deltaY > 0 ? 'nextWeapon' : 'prevWeapon');
      },
      { passive: true },
    );
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mdx += e.movementX;
      this.mdy += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.target;
      if (!this.locked) this.down.clear();
      this.onLockChange(this.locked);
    });
  }

  requestLock() {
    const p = this.target.requestPointerLock({ unadjustedMovement: true } as PointerLockOptions) as unknown;
    // unadjustedMovement isn't supported everywhere; fall back to a plain lock.
    if (p instanceof Promise) p.catch(() => this.target.requestPointerLock());
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(a: Action) {
    return this.down.has(a);
  }
  pressed(a: Action) {
    return this.pressedSet.has(a);
  }
  released(a: Action) {
    return this.releasedSet.has(a);
  }
  /** Call after each simulation step. */
  endTick() {
    this.pressedSet.clear();
    this.releasedSet.clear();
  }
  consumeMouse(): [number, number] {
    const r: [number, number] = [this.mdx, this.mdy];
    this.mdx = 0;
    this.mdy = 0;
    return r;
  }
}
