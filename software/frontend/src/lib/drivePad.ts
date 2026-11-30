/** The drive pad's buttons, and how WASD / arrow keys map onto them. */

/** pad layout: [forward, turn] in -1..1 (turn + is left) */
export const PAD: { key: string; label: string; aria: string; dir: [number, number] }[] = [
  { key: 'fl', label: '↖', aria: 'forward left', dir: [1, 1] },
  { key: 'f', label: '↑', aria: 'forward', dir: [1, 0] },
  { key: 'fr', label: '↗', aria: 'forward right', dir: [1, -1] },
  { key: 'l', label: '↺', aria: 'spin left', dir: [0, 1] },
  { key: 'stop', label: '■', aria: 'stop', dir: [0, 0] },
  { key: 'r', label: '↻', aria: 'spin right', dir: [0, -1] },
  { key: 'bl', label: '↙', aria: 'back left', dir: [-1, -1] },
  { key: 'b', label: '↓', aria: 'back', dir: [-1, 0] },
  { key: 'br', label: '↘', aria: 'back right', dir: [-1, 1] },
];

/**
 * WASD / arrows as a pad direction. Backing up steers like the pad (and a car):
 * down + left backs away to the left, the ↙ button.
 */
export function keysToDir(x: number, y: number): [number, number] | null {
  if (!x && !y) return null;
  return [y, y < 0 ? x : -x];
}

/** The pad button that drives the same way as `dir`, to light it up. */
export function padKeyFor(dir: [number, number] | null): string | null {
  if (!dir) return null;
  const f = Math.sign(dir[0]);
  const t = Math.sign(dir[1]);
  return PAD.find((b) => b.dir[0] === f && b.dir[1] === t && b.key !== 'stop')?.key ?? null;
}
