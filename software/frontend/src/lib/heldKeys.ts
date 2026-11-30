/**
 * Which movement keys are held right now, for smooth camera panning
 * (read every frame instead of reacting to key repeat).
 * Ignored while typing in a field; cleared when the window loses focus.
 */
const held = new Set<string>();
let installed = false;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((w) => w());

const MOVE: Record<string, [number, number]> = {
  w: [0, 1],
  arrowup: [0, 1],
  s: [0, -1],
  arrowdown: [0, -1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
};

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    const k = e.key.toLowerCase();
    if (k in MOVE || k === 'shift') {
      if (k.startsWith('arrow')) e.preventDefault(); // don't scroll the page
      if (held.has(k)) return; // key repeat
      held.add(k);
      changed();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (held.delete(e.key.toLowerCase())) changed();
  });
  window.addEventListener('blur', () => {
    held.clear();
    changed();
  });
}

/** Call `fn` whenever a movement key (or Shift) goes down or up. Returns the unsubscribe. */
export function watchKeys(fn: () => void): () => void {
  install();
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** While the robot is being driven by keyboard, WASD belongs to it, not the camera. */
let cameraKeys = true;
export function setCameraKeys(on: boolean) {
  cameraKeys = on;
}

/**
 * Current move direction from WASD / arrow keys: x = right, y = forward (up),
 * each -1..1, plus whether Shift (fast) is held. {0, 0} when nothing is pressed.
 * Camera panning reads this; it stays still while the keys drive the robot.
 */
export function moveInput(): { x: number; y: number; fast: boolean } {
  return cameraKeys ? keyInput() : { x: 0, y: 0, fast: false };
}

/** The raw WASD / arrow direction, for driving the robot. */
export function keyInput(): { x: number; y: number; fast: boolean } {
  install();
  let x = 0;
  let y = 0;
  for (const k of held) {
    const m = MOVE[k];
    if (m) {
      x += m[0];
      y += m[1];
    }
  }
  const n = Math.hypot(x, y);
  return n > 0 ? { x: x / n, y: y / n, fast: held.has('shift') } : { x: 0, y: 0, fast: false };
}
