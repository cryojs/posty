import type { OccupancyGrid, Point2D } from '../robot/types';
import {
  type Cell,
  cellIndex,
  cellToWorld,
  inBounds,
  isBlocked,
  worldToCell,
} from './grid';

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

function nearWall(grid: OccupancyGrid, c: Cell): boolean {
  for (const [dx, dy] of NEIGHBORS) {
    if (isBlocked(grid, { cx: c.cx + dx, cy: c.cy + dy })) return true;
  }
  return false;
}

/** Minimal binary heap keyed on f-score. */
class MinHeap {
  private items: Array<{ idx: number; f: number }> = [];
  get size() {
    return this.items.length;
  }
  push(idx: number, f: number) {
    const a = this.items;
    a.push({ idx, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.idx;
  }
}

/** 8-connected A* over grid cells. No corner cutting. Returns cells start..goal, or null. */
export function astarCells(grid: OccupancyGrid, start: Cell, goal: Cell): Cell[] | null {
  if (isBlocked(grid, start) || isBlocked(grid, goal)) return null;
  const n = grid.width * grid.height;
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const h = (c: Cell) => Math.hypot(c.cx - goal.cx, c.cy - goal.cy);

  const startIdx = cellIndex(grid, start);
  const goalIdx = cellIndex(grid, goal);
  g[startIdx] = 0;
  const open = new MinHeap();
  open.push(startIdx, h(start));

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goalIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const c: Cell = { cx: cur % grid.width, cy: Math.floor(cur / grid.width) };

    for (const [dx, dy, step] of NEIGHBORS) {
      const nb: Cell = { cx: c.cx + dx, cy: c.cy + dy };
      if (!inBounds(grid, nb) || isBlocked(grid, nb)) continue;
      // no squeezing diagonally between two blocked cells
      if (dx !== 0 && dy !== 0) {
        if (
          isBlocked(grid, { cx: c.cx + dx, cy: c.cy }) ||
          isBlocked(grid, { cx: c.cx, cy: c.cy + dy })
        )
          continue;
      }
      const ni = cellIndex(grid, nb);
      if (closed[ni]) continue;
      const cost = g[cur] + step + (nearWall(grid, nb) ? NEAR_WALL_PENALTY : 0);
      if (cost < g[ni]) {
        g[ni] = cost;
        came[ni] = cur;
        open.push(ni, cost + h(nb));
      }
    }
  }

  if (startIdx !== goalIdx && came[goalIdx] === -1) return null;
  const out: Cell[] = [];
  for (let i = goalIdx; i !== -1; i = came[i]) {
    out.push({ cx: i % grid.width, cy: Math.floor(i / grid.width) });
    if (i === startIdx) break;
  }
  return out.reverse();
}

/**
 * True if the straight segment a→b only crosses free cells (sampled at quarter-cell steps).
 * With `clearance`, cells touching an obstacle also count as blocked, so shortcuts keep
 * the robot's body off walls.
 */
export function lineOfSight(
  grid: OccupancyGrid,
  a: Point2D,
  b: Point2D,
  clearance = false,
): boolean {
  const steps = Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / grid.resolution) * 4);
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const c = worldToCell(grid, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (isBlocked(grid, c) || (clearance && nearWall(grid, c))) return false;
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
