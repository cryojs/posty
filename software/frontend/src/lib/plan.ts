import { planPath as astarPlan } from './astar';
import { cellToWorld, isBlocked, nearestFree, worldToCell } from './grid';
import type { OccupancyGrid, Point2D } from '../robot/types';

/**
 * A* route from `from` to `to` on `cost` (the grid with walls grown by the robot
 * radius). Points just inside the grown margin snap to the nearest free cell;
 * a goal on a real wall in `raw` is unreachable.
 */
export function planOnGrid(raw: OccupancyGrid, cost: OccupancyGrid, from: Point2D, to: Point2D): Point2D[] | null {
  const snap = Math.max(1, Math.ceil(0.6 / cost.resolution));
  const sc = worldToCell(cost, from);
  const tc = worldToCell(cost, to);
  if (isBlocked(raw, tc)) return null;
  const s = nearestFree(cost, sc, snap);
  const t = nearestFree(cost, tc, snap);
  if (!s || !t) return null;
  const start = s === sc ? from : cellToWorld(cost, s);
  const goal = t === tc ? to : cellToWorld(cost, t);
  const path = astarPlan(cost, start, goal);
  if (!path) return null;
  return start === from ? path : [{ ...from }, ...path];
}
