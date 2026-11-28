import { OCCUPIED, cellToWorld } from '../lib/grid';
import type { Building, FloorPlan, OccupancyGrid } from '../robot/types';

/**
 * Placeholder building until the real maps from issue #2 exist.
 * Each real floor will be its own Nav2 map (PGM + YAML), loaded into the same
 * OccupancyGrid shape, so nothing downstream changes.
 *
 * Both floors share the same walls: 40 × 24 cells at 0.5 m = a 20 m × 12 m floor.
 * Furniture and room names differ. The elevator door is at the east end of the
 * corridor on every floor (cell 38, 12).
 *
 *   ┌───────────┬────────────┬──────────────┐  y=23
 *   │   Lab     │   Office   │    Lounge    │
 *   │           │            │              │
 *   ├──  ───────┴───  ───────┴─────  ───────┤  y=14  (corridor wall, doors)
 *   │ dock        corridor / open hall    [E]│        [E] = elevator door
 *   │                         ▢▢     ▢▢     │        (tables)
 *   ├─────  ──────────┐                     │  y=6
 *   │   Mailroom      │          Café       │
 *   └─────────────────┴─────────────────────┘  y=0
 */

const W = 40;
const H = 24;
const RES = 0.5;

type Rect = [x0: number, y0: number, x1: number, y1: number];

/** Furniture per floor, as filled rectangles in cell coordinates. */
const FURNITURE: Record<number, Rect[]> = {
  1: [
    [2, 19, 4, 21], // lab bench
    [7, 17, 9, 18], // lab bench
    [15, 20, 18, 21], // desks
    [21, 17, 23, 18],
    [29, 19, 31, 21], // sofa
    [35, 16, 37, 17],
    [27, 9, 29, 10], // café tables
    [34, 9, 36, 10],
    [3, 2, 6, 3], // mail shelves
    [13, 2, 16, 3],
  ],
  2: [
    [2, 17, 4, 18], // conference table
    [8, 20, 10, 21],
    [15, 17, 17, 18], // studio desks
    [21, 20, 23, 21],
    [28, 17, 30, 18], // server racks
    [35, 19, 37, 20],
    [27, 2, 29, 3], // deck planters
    [34, 2, 36, 3],
    [3, 2, 5, 3], // library shelves
    [13, 3, 16, 4],
  ],
};

function buildGrid(floor: number): OccupancyGrid {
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

  for (const r of FURNITURE[floor] ?? []) fill(...r);

  return { width: W, height: H, resolution: RES, origin: { x: 0, y: 0 }, data };
}

function buildFloor(
  floor: number,
  name: string,
  rooms: Array<{ id: string; name: string; cell: [number, number] }>,
): FloorPlan {
  const grid = buildGrid(floor);
  const at = (cx: number, cy: number) => cellToWorld(grid, { cx, cy });
  return {
    name,
    floor,
    grid,
    destinations: rooms.map((r) => ({ id: r.id, name: r.name, position: at(...r.cell), floor })),
    dock: { ...at(3, 10), theta: 0 },
  };
}

/** Floor 1. Also exported on its own because the single-floor tests and A* tests use it. */
export const floorPlan: FloorPlan = buildFloor(1, 'the pretend ground floor (placeholder map)', [
  { id: 'lab', name: 'Lab', cell: [6, 20] },
  { id: 'office', name: 'Office', cell: [19, 17] },
  { id: 'lounge', name: 'Lounge', cell: [33, 20] },
  { id: 'mailroom', name: 'Mailroom', cell: [10, 3] },
  { id: 'cafe', name: 'Café', cell: [31, 4] },
]);

export const floorPlan2: FloorPlan = buildFloor(2, 'the pretend second floor (placeholder map)', [
  { id: 'conference', name: 'Conference', cell: [6, 20] },
  { id: 'studio', name: 'Studio', cell: [19, 17] },
  { id: 'servers', name: 'Server Room', cell: [33, 20] },
  { id: 'library', name: 'Library', cell: [10, 3] },
  { id: 'deck', name: 'Roof Deck', cell: [31, 4] },
]);

const door = cellToWorld(floorPlan.grid, { cx: 38, cy: 12 });

export const building: Building = {
  name: 'the pretend building',
  floors: [floorPlan, floorPlan2],
  elevators: [{ id: 'elevator-a', name: 'Elevator A', doors: { 1: door, 2: door } }],
};
