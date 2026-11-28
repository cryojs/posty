import type { OccupancyGrid, Point2D } from '../robot/types';

export interface Cell {
  cx: number;
  cy: number;
}

export const OCCUPIED = 100;
export const FREE = 0;

export function worldToCell(grid: OccupancyGrid, p: Point2D): Cell {
  return {
    cx: Math.floor((p.x - grid.origin.x) / grid.resolution),
    cy: Math.floor((p.y - grid.origin.y) / grid.resolution),
  };
}

/** Center of the cell in world coordinates. */
export function cellToWorld(grid: OccupancyGrid, c: Cell): Point2D {
  return {
    x: grid.origin.x + (c.cx + 0.5) * grid.resolution,
    y: grid.origin.y + (c.cy + 0.5) * grid.resolution,
  };
}

export function inBounds(grid: OccupancyGrid, c: Cell): boolean {
  return c.cx >= 0 && c.cy >= 0 && c.cx < grid.width && c.cy < grid.height;
}

export function cellIndex(grid: OccupancyGrid, c: Cell): number {
  return c.cy * grid.width + c.cx;
}

/** Unknown cells count as blocked. Out of bounds is blocked. */
export function isBlocked(grid: OccupancyGrid, c: Cell): boolean {
  if (!inBounds(grid, c)) return true;
  const v = grid.data[cellIndex(grid, c)];
  return v === OCCUPIED || v < 0;
}

export function worldSize(grid: OccupancyGrid): { w: number; h: number } {
  return { w: grid.width * grid.resolution, h: grid.height * grid.resolution };
}

export function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pathLength(path: Point2D[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distance(path[i - 1], path[i]);
  return total;
}

/** Copy of the grid with extra occupied cells stamped in. */
export function withBlockedCells(grid: OccupancyGrid, cells: Cell[]): OccupancyGrid {
  const data = Int8Array.from(grid.data);
  for (const c of cells) if (inBounds(grid, c)) data[cellIndex(grid, c)] = OCCUPIED;
  return { ...grid, data };
}

/**
 * Grow every blocked cell (occupied or unknown) by `radius` cells, like a Nav2
 * inflation layer with no falloff. Planning on this keeps the robot's body off walls.
 */
export function inflate(grid: OccupancyGrid, radius: number): OccupancyGrid {
  if (radius <= 0) return grid;
  const { width: w, height: h } = grid;
  const src = grid.data;
  const data = Int8Array.from(src);
  const offsets: [number, number][] = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) if ((dx || dy) && dx * dx + dy * dy <= radius * radius) offsets.push([dx, dy]);
  for (let cy = 0; cy < h; cy++)
    for (let cx = 0; cx < w; cx++) {
      const v = src[cy * w + cx];
      if (v !== OCCUPIED && v >= 0) continue;
      for (const [dx, dy] of offsets) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) data[y * w + x] = OCCUPIED;
      }
    }
  return { ...grid, data };
}

/** Nearest free cell to `c` within `maxRadius` cells (BFS ring search), or null. */
export function nearestFree(grid: OccupancyGrid, c: Cell, maxRadius: number): Cell | null {
  if (!isBlocked(grid, c)) return c;
  let best: Cell | null = null;
  let bestD = Infinity;
  for (let r = 1; r <= maxRadius && !best; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const n = { cx: c.cx + dx, cy: c.cy + dy };
        const d = dx * dx + dy * dy;
        if (d < bestD && !isBlocked(grid, n)) {
          best = n;
          bestD = d;
        }
      }
  return best;
}

/**
 * Parse an ASCII floor plan: '#' occupied, '?' unknown, anything else free.
 * The first string is the TOP row of the map (how it reads on screen); rows are
 * flipped so row 0 of the result is the bottom, matching nav_msgs/OccupancyGrid.
 */
export function parseAsciiGrid(
  rows: string[],
  resolution: number,
  origin: Point2D = { x: 0, y: 0 },
): OccupancyGrid {
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const data = new Int8Array(width * height);
  for (let r = 0; r < height; r++) {
    const cy = height - 1 - r;
    for (let cx = 0; cx < width; cx++) {
      const ch = rows[r][cx] ?? ' ';
      data[cy * width + cx] = ch === '#' ? OCCUPIED : ch === '?' ? -1 : FREE;
    }
  }
  return { width, height, resolution, origin, data };
}
