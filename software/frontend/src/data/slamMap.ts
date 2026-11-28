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
