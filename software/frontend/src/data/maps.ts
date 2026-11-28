import type { Building } from '../robot/types';
import { engBuilding } from './engLg';
import { building as placeholderBuilding } from './floorplan';
import { slamBuilding } from './slamMap';

/**
 * Which map the control room drives on.
 *
 *   plan         the TMU floor plan: the architect's drawing of ENG LG, with the named rooms (default)
 *   lidar        Olive's lidar map of ENG LG (software/map/hotelbot_slam.pgm), in the robot's own frame, no rooms yet
 *   placeholder  the pretend two-floor building with an elevator (VITE_MAP=placeholder, and the tests)
 *
 * `?map=lidar` or `?map=plan` in the address picks one at runtime (the layers menu sets it),
 * like `?robot=` does for the robot. Otherwise VITE_MAP decides: slam → lidar, eng → plan.
 */
export type MapChoice = 'plan' | 'lidar' | 'placeholder';

export const MAP_COPY: Record<Exclude<MapChoice, 'placeholder'>, { label: string; hint: string }> = {
  plan: { label: 'TMU floor plan', hint: 'the architect’s drawing, with the rooms to deliver to' },
  lidar: { label: 'Olive’s lidar map', hint: 'what the robot mapped with its lidar; no rooms on it yet' },
};

export function chooseMap(search: string, envMap: string | undefined): MapChoice {
  if (envMap === 'placeholder') return 'placeholder';
  const asked = new URLSearchParams(search).get('map');
  if (asked === 'lidar' || asked === 'plan') return asked;
  return envMap === 'slam' ? 'lidar' : 'plan';
}

export function buildingFor(choice: MapChoice): Building {
  return choice === 'lidar' ? slamBuilding : choice === 'placeholder' ? placeholderBuilding : engBuilding;
}

/** The map this page was opened with. */
export function currentMap(): MapChoice {
  return chooseMap(typeof location !== 'undefined' ? location.search : '', import.meta.env.VITE_MAP);
}

/** Reopen the page on another map, keeping the rest of the address (?robot=, ?camera=, …). */
export function switchMap(choice: Exclude<MapChoice, 'placeholder'>) {
  const url = new URL(location.href);
  if (choice === 'plan') url.searchParams.delete('map');
  else url.searchParams.set('map', choice);
  location.assign(url.toString());
}
