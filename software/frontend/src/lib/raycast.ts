import { isBlocked } from './grid';
import type { OccupancyGrid } from '../robot/types';

/**
 * Distance from (x, y) along `angle` to the first blocked cell, or Infinity if
 * nothing is hit within maxRange. Exact grid traversal (Amanatides & Woo DDA).
 */
export function castRay(grid: OccupancyGrid, x: number, y: number, angle: number, maxRange: number): number {
  const r = grid.resolution;
  const gx = (x - grid.origin.x) / r;
  const gy = (y - grid.origin.y) / r;
  let cx = Math.floor(gx);
  let cy = Math.floor(gy);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? cx + 1 - gx : gx - cx) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? cy + 1 - gy : gy - cy) * tDeltaY : Infinity;
  const maxT = maxRange / r;
  let t = 0;
  while (t <= maxT) {
    if (tMaxX < tMaxY) {
      t = tMaxX;
      tMaxX += tDeltaX;
      cx += stepX;
    } else {
      t = tMaxY;
      tMaxY += tDeltaY;
      cy += stepY;
    }
    if (t > maxT) break;
    if (isBlocked(grid, { cx, cy })) return t * r;
  }
  return Infinity;
}

/**
 * Visit every cell index a ray passes through from (x, y) for `dist` meters,
 * not including the cell it ends in. Cells outside the grid stop the walk.
 */
export function walkRay(
  grid: Pick<OccupancyGrid, 'width' | 'height' | 'resolution' | 'origin'>,
  x: number,
  y: number,
  angle: number,
  dist: number,
  visit: (index: number) => void,
): void {
  const r = grid.resolution;
  const gx = (x - grid.origin.x) / r;
  const gy = (y - grid.origin.y) / r;
  let cx = Math.floor(gx);
  let cy = Math.floor(gy);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? cx + 1 - gx : gx - cx) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? cy + 1 - gy : gy - cy) * tDeltaY : Infinity;
  const maxT = dist / r;
  let t = 0;
  while (t < maxT) {
    if (cx < 0 || cy < 0 || cx >= grid.width || cy >= grid.height) return;
    visit(cy * grid.width + cx);
    if (tMaxX < tMaxY) {
      t = tMaxX;
      tMaxX += tDeltaX;
      cx += stepX;
    } else {
      t = tMaxY;
      tMaxY += tDeltaY;
      cy += stepY;
    }
  }
}
