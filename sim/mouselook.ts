// Mouse look for a simulator view: click the element to capture the mouse (Pointer Lock),
// move the mouse to turn the head, press Esc to release. Without Pointer Lock (or on touch),
// a drag on the element does the same.
// Pose convention: pitch + = look up, yaw + = look right, in degrees.

export type MouseLookOpts = {
  /** Degrees of head turn per pixel of mouse movement. */
  sensitivity?: number;
  pitchLimit?: number;
  /** Yaw limit in degrees; 180 = wrap around freely. */
  yawLimit?: number;
  /** Called when the capture starts or stops. */
  onLockChange?: (locked: boolean) => void;
};

export function attachMouseLook(
  el: HTMLElement,
  get: () => { p: number; y: number },
  set: (p: number, y: number) => void,
  opts: MouseLookOpts = {},
) {
  const sens = opts.sensitivity ?? 0.15;
  const pl = opts.pitchLimit ?? 60, yl = opts.yawLimit ?? 180;
  const turn = (dx: number, dy: number) => {
    const c = get();
    let y = c.y + dx * sens;
    y = yl >= 180 ? ((y + 540) % 360) - 180 : Math.max(-yl, Math.min(yl, y));
    const p = Math.max(-pl, Math.min(pl, c.p - dy * sens));
    set(p, y);
  };
  const locked = () => document.pointerLockElement === el;

  el.addEventListener('click', () => {
    if (!locked() && el.requestPointerLock) {
      // Chrome returns a promise (rejected when the page has no focus); others return void.
      const r = el.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    }
  });
  document.addEventListener('pointerlockchange', () => opts.onLockChange?.(locked()));
  document.addEventListener('mousemove', (e) => { if (locked()) turn(e.movementX, e.movementY); });
  // The browser releases on Esc by itself; this also covers embedded views and test drivers.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && locked()) document.exitPointerLock(); });

  // Drag fallback (no Pointer Lock, touch screens).
  let drag: { x: number; y: number } | null = null;
  el.addEventListener('pointerdown', (e) => { if (!locked()) drag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('pointerup', () => { drag = null; });
  el.addEventListener('pointermove', (e) => {
    if (!drag || locked()) return;
    turn(e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
  });
  el.style.cursor = 'crosshair';
  el.style.touchAction = 'none';
  return { release: () => { if (locked()) document.exitPointerLock(); }, isLocked: locked };
}
