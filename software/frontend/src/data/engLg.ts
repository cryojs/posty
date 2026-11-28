import floorImage from '../assets/eng_lg_floor.png';
import { OCCUPIED } from '../lib/grid';
import type { Building, FloorPlan, OccupancyGrid } from '../robot/types';
import {
  ENG_LG_BITS,
  ENG_LG_DESTINATIONS,
  ENG_LG_HEIGHT,
  ENG_LG_RESOLUTION,
  ENG_LG_WIDTH,
} from './engLgGrid';

/**
 * The real hackathon venue: ENG lower ground floor, 245 Church St (issue #2).
 * Built from software/map/eng_lg.pgm by software/map/render_plan.py.
 *
 * Map frame (same as the PGM/YAML Nav2 loads):
 *   origin (0, 0) = north-end corner on the Church St side
 *   +x = south along the building (~134 m), +y = east toward Mutual St (~34 m)
 */
function decode(): OccupancyGrid {
  const bin = atob(ENG_LG_BITS);
  const data = new Int8Array(ENG_LG_WIDTH * ENG_LG_HEIGHT);
  for (let i = 0; i < data.length; i++) {
    if ((bin.charCodeAt(i >> 3) >> (i & 7)) & 1) data[i] = OCCUPIED;
  }
  return {
    width: ENG_LG_WIDTH,
    height: ENG_LG_HEIGHT,
    resolution: ENG_LG_RESOLUTION,
    origin: { x: 0, y: 0 },
    data,
  };
}

const grid = decode();
const lobby = ENG_LG_DESTINATIONS.find((d) => d.id === 'north_lobby')!;

export const engLgFloor: FloorPlan = {
  name: 'ENG lower ground floor',
  floor: 0,
  grid,
  destinations: ENG_LG_DESTINATIONS.map((d) => ({
    id: d.id,
    name: d.name,
    position: { x: d.x, y: d.y },
    floor: 0,
  })),
  // park in the north lobby facing down the corridor (+x = south)
  dock: { x: lobby.x, y: lobby.y, theta: 0 },
  planImage: floorImage,
};

export const engBuilding: Building = {
  name: 'George Vari Engineering & Computing Centre',
  floors: [engLgFloor],
  elevators: [],
};
