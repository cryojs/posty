import { OCCUPIED, cellToWorld } from '../lib/grid';
import type { FloorPlan, OccupancyGrid } from '../robot/types';

/**
 * Placeholder floor plan until the real map from issue #2 exists.
 * The real one will be a Nav2 map (PGM + YAML), loaded into the same
 * OccupancyGrid shape, so nothing downstream changes.
 *
 * 40 × 24 cells at 0.5 m = a 20 m × 12 m floor.
 *
 *   ┌───────────┬────────────┬──────────────┐  y=23
 *   │   Lab     │   Office   │    Lounge    │
 *   │           │            │              │
 *   ├──  ───────┴───  ───────┴─────  ───────┤  y=14  (corridor wall, doors)
 *   │ dock        corridor / open hall      │
 *   │                         ▢▢     ▢▢     │        (tables)
 *   ├─────  ──────────┐                     │  y=6
 *   │   Mailroom      │          Café       │
 *   └─────────────────┴─────────────────────┘  y=0
 */

const W = 40;
const H = 24;
const RES = 0.5;

function buildGrid(): OccupancyGrid {
  const data = new Int8Array(W * H);
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * W + x] = OCCUPIED;
  };
  const clear = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * W + x] = 0;
  };

  // outer walls
  fill(0, 0, W - 1, 0);
  fill(0, H - 1, W - 1, H - 1);
  fill(0, 0, 0, H - 1);
  fill(W - 1, 0, W - 1, H - 1);

  // corridor wall with three 2-cell (1 m) doors
  fill(0, 14, W - 1, 14);
  clear(5, 14, 6, 14);
  clear(17, 14, 18, 14);
  clear(31, 14, 32, 14);

  // room dividers above the corridor
  fill(12, 14, 12, H - 1);
  fill(25, 14, 25, H - 1);

  // mailroom walls with a door
  fill(0, 6, 20, 6);
  fill(20, 0, 20, 6);
  clear(8, 6, 9, 6);

  // furniture
  fill(2, 19, 4, 21); // lab bench
  fill(7, 17, 9, 18); // lab bench
  fill(15, 20, 18, 21); // desks
  fill(21, 17, 23, 18);
  fill(29, 19, 31, 21); // sofa
  fill(35, 16, 37, 17);
  fill(27, 9, 29, 10); // café tables
  fill(34, 9, 36, 10);
  fill(3, 2, 6, 3); // mail shelves
  fill(13, 2, 16, 3);

  return { width: W, height: H, resolution: RES, origin: { x: 0, y: 0 }, data };
}

const grid = buildGrid();
const at = (cx: number, cy: number) => cellToWorld(grid, { cx, cy });

export const floorPlan: FloorPlan = {
  name: 'the pretend floor (placeholder map)',
  grid,
  destinations: [
    { id: 'lab', name: 'Lab', position: at(6, 20) },
    { id: 'office', name: 'Office', position: at(19, 17) },
    { id: 'lounge', name: 'Lounge', position: at(33, 20) },
    { id: 'mailroom', name: 'Mailroom', position: at(10, 3) },
    { id: 'cafe', name: 'Café', position: at(31, 4) },
  ],
  dock: { ...at(3, 10), theta: 0 },
};
