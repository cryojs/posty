import { FREE, OCCUPIED } from '../lib/grid';
import type { Building, FloorPlan, OccupancyGrid } from '../robot/types';
import { SLAM_HEIGHT, SLAM_KNOWN, SLAM_OCCUPIED, SLAM_ORIGIN, SLAM_RESOLUTION, SLAM_WIDTH } from './slamMapGrid';

/**
 * The robot's own lidar map of the ENG lower ground floor (Olivier's slam_toolbox run, 2026-11-28).
 * Built from software/map/hotelbot_slam.pgm by software/map/pack_slam_map.py.
 * Same map frame as the robot: (0, 0) is where mapping started.
 */
function decode(): OccupancyGrid {
  const occ = atob(SLAM_OCCUPIED);
  const known = atob(SLAM_KNOWN);
  const bit = (s: string, i: number) => (s.charCodeAt(i >> 3) >> (i & 7)) & 1;
  const data = new Int8Array(SLAM_WIDTH * SLAM_HEIGHT);
  for (let i = 0; i < data.length; i++) data[i] = bit(occ, i) ? OCCUPIED : bit(known, i) ? FREE : -1;
  return { width: SLAM_WIDTH, height: SLAM_HEIGHT, resolution: SLAM_RESOLUTION, origin: SLAM_ORIGIN, data };
}

export const slamFloor: FloorPlan = {
  name: "the robot's lidar map",
  floor: 0,
  grid: decode(),
  // no named rooms on this map yet; landmarks saved on the robot show up once it's connected
  destinations: [],
  dock: { x: 0, y: 0, theta: 0 },
};

export const slamBuilding: Building = {
  name: 'George Vari Engineering & Computing Centre',
  floors: [slamFloor],
  elevators: [],
};

/** A tidied copy of the scan for the pretend robot. The live map stays untouched. */
function demoGrid(): OccupancyGrid {
  const grid = slamFloor.grid;
  const { width, height } = grid;
  const data = Int8Array.from(grid.data);
  const seen = new Uint8Array(data.length);

  // Small isolated returns are chairs and scan noise in this demo, not walls.
  for (let i = 0; i < data.length; i++) {
    if (data[i] !== OCCUPIED || seen[i]) continue;
    const island = [i];
    seen[i] = 1;
    for (let head = 0; head < island.length; head++) {
      const cell = island[head];
      const x = cell % width;
      const y = Math.floor(cell / width);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (data[next] === OCCUPIED && !seen[next]) {
          seen[next] = 1;
          island.push(next);
        }
      }
    }
    if (island.length <= 20) for (const cell of island) data[cell] = FREE;
  }

  // Widen the existing doorway at the room's top-left in the 3D view: the gap
  // between the far end of the long wall and the short wall on its right in the scan.
  // Coordinates are in the packed 0.1 m map.
  for (let cy = 294; cy <= 311; cy++)
    for (let cx = 485; cx <= 500; cx++) data[cy * width + cx] = FREE;

  return { ...grid, data };
}

export const demoSlamBuilding: Building = {
  ...slamBuilding,
  floors: [{ ...slamFloor, grid: demoGrid() }],
};
