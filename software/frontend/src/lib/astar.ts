import type { OccupancyGrid, Point2D } from '../robot/types';
import { type Cell, cellToWorld, OCCUPIED, worldToCell } from './grid';

/** Extra cost for cells right next to an obstacle, so paths keep off walls (a tiny costmap inflation). */
const NEAR_WALL_PENALTY = 2.5;

const NEIGHBORS: Array<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Per-grid lookup tables, built once and reused for every plan on that grid:
 * `blocked` (occupied or unknown) and `near` (blocked, or touching a blocked cell or the edge).
 * Planning a route asks these questions millions of times, so a table lookup instead of
 * re-checking eight neighbours each time is most of the speed.
 */
interface Masks {
  blocked: Uint8Array;
  near: Uint8Array;
}
const masks = new WeakMap<OccupancyGrid['data'], Masks>();

function masksFor(grid: OccupancyGrid): Masks {
  let m = masks.get(grid.data);
  if (m && m.blocked.length === grid.width * grid.height) return m;
  const { width: w, height: h, data } = grid;
  const blocked = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const v = data[i];
    if (v === OCCUPIED || v < 0) blocked[i] = 1;
  }
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // the edge counts: off the map is blocked
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        near[y * w + x] = 1;
        continue;
      }
      const i = y * w + x;
      if (blocked[i - 1] || blocked[i + 1] || blocked[i - w] || blocked[i + w] || blocked[i - w - 1] || blocked[i - w + 1] || blocked[i + w - 1] || blocked[i + w + 1]) near[i] = 1;
    }
  m = { blocked, near };
  masks.set(grid.data, m);
  return m;
}

/** Scratch space for A*, kept between plans so each one doesn't allocate megabytes. */
let scratch: { n: number; g: Float64Array; came: Int32Array; closed: Uint8Array } | null = null;

/** Minimal binary heap keyed on f-score, in flat arrays. */
class MinHeap {
  private idx = new Int32Array(1024);
  private f = new Float64Array(1024);
  size = 0;
  push(i: number, f: number) {
    if (this.size === this.idx.length) {
      const idx = new Int32Array(this.size * 2);
      const ff = new Float64Array(this.size * 2);
      idx.set(this.idx);
      ff.set(this.f);
      this.idx = idx;
      this.f = ff;
    }
    const I = this.idx;
    const F = this.f;
    let k = this.size++;
    I[k] = i;
    F[k] = f;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (F[p] <= F[k]) break;
      const ti = I[p];
      I[p] = I[k];
      I[k] = ti;
      const tf = F[p];
      F[p] = F[k];
      F[k] = tf;
      k = p;
    }
  }
  pop(): number {
    const I = this.idx;
    const F = this.f;
    const top = I[0];
    const n = --this.size;
    if (n > 0) {
      I[0] = I[n];
      F[0] = F[n];
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < n && F[l] < F[m]) m = l;
        if (r < n && F[r] < F[m]) m = r;
        if (m === k) break;
        const ti = I[m];
        I[m] = I[k];
        I[k] = ti;
        const tf = F[m];
        F[m] = F[k];
        F[k] = tf;
        k = m;
      }
    }
    return top;
  }
}

/** 8-connected A* over grid cells. No corner cutting. Returns cells start..goal, or null. */
export function astarCells(grid: OccupancyGrid, start: Cell, goal: Cell): Cell[] | null {
  const w = grid.width;
  const hgt = grid.height;
  const out = (c: Cell) => c.cx < 0 || c.cy < 0 || c.cx >= w || c.cy >= hgt;
  if (out(start) || out(goal)) return null;
  const { blocked, near } = masksFor(grid);
  const startIdx = start.cy * w + start.cx;
  const goalIdx = goal.cy * w + goal.cx;
  if (blocked[startIdx] || blocked[goalIdx]) return null;

  const n = w * hgt;
  if (!scratch || scratch.n !== n) scratch = { n, g: new Float64Array(n), came: new Int32Array(n), closed: new Uint8Array(n) };
  const { g, came, closed } = scratch;
  g.fill(Infinity);
  came.fill(-1);
  closed.fill(0);
  const gx = goal.cx;
  const gy = goal.cy;
  const h = (x: number, y: number) => Math.hypot(x - gx, y - gy);

  g[startIdx] = 0;
  const open = new MinHeap();
  open.push(startIdx, h(start.cx, start.cy));

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goalIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur - cx) / w;

    for (let k = 0; k < 8; k++) {
      const [dx, dy, step] = NEIGHBORS[k];
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= hgt) continue;
      const ni = y * w + x;
      if (blocked[ni]) continue;
      // no squeezing diagonally between two blocked cells (both are on the map: cur and ni are)
      if (dx !== 0 && dy !== 0 && (blocked[cy * w + x] || blocked[y * w + cx])) continue;
      if (closed[ni]) continue;
      const cost = g[cur] + step + (near[ni] ? NEAR_WALL_PENALTY : 0);
      if (cost < g[ni]) {
        g[ni] = cost;
        came[ni] = cur;
        open.push(ni, cost + h(x, y));
      }
    }
  }

  if (startIdx !== goalIdx && came[goalIdx] === -1) return null;
  const cells: Cell[] = [];
  for (let i = goalIdx; i !== -1; i = came[i]) {
    const cx = i % w;
    cells.push({ cx, cy: (i - cx) / w });
    if (i === startIdx) break;
  }
  return cells.reverse();
}

/**
 * True if the straight segment a→b only crosses free cells (sampled at quarter-cell steps).
 * With `clearance`, cells touching an obstacle also count as blocked, so shortcuts keep
 * the robot's body off walls.
 */
export function lineOfSight(grid: OccupancyGrid, a: Point2D, b: Point2D, clearance = false): boolean {
  const { blocked, near } = masksFor(grid);
  const { width: w, height: h, resolution: res } = grid;
  const ox = grid.origin.x;
  const oy = grid.origin.y;
  const steps = Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / res) * 4);
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const cx = Math.floor((a.x + (b.x - a.x) * t - ox) / res);
    const cy = Math.floor((a.y + (b.y - a.y) * t - oy) / res);
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
    const ci = cy * w + cx;
    if (blocked[ci] || (clearance && near[ci])) return false;
  }
  return true;
}

/**
 * Greedy string-pulling: drop waypoints that have a clear line of sight past them.
 * Where no clear shortcut exists (doorways, tight spots) it keeps the A* cells as-is.
 */
export function smoothPath(grid: OccupancyGrid, pts: Point2D[]): Point2D[] {
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  let anchor = 0;
  while (anchor < pts.length - 1) {
    let next = anchor + 1;
    for (let j = pts.length - 1; j > anchor + 1; j--) {
      if (lineOfSight(grid, pts[anchor], pts[j], true)) {
        next = j;
        break;
      }
    }
    out.push(pts[next]);
    anchor = next;
  }
  return out;
}

/**
 * Plan in world coordinates: snaps endpoints to cells, runs A*, then smooths.
 * The returned path starts at `from` and ends exactly at `to`.
 */
export function planPath(grid: OccupancyGrid, from: Point2D, to: Point2D): Point2D[] | null {
  const cells = astarCells(grid, worldToCell(grid, from), worldToCell(grid, to));
  if (!cells) return null;
  const pts = cells.map((c) => cellToWorld(grid, c));
  pts[0] = { ...from };
  pts[pts.length - 1] = { ...to };
  return smoothPath(grid, pts);
}
