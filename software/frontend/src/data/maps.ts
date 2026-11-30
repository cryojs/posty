import type { Building } from '../robot/types';
import { engBuilding } from './engLg';
import { building as placeholderBuilding } from './floorplan';
import { isSignedIn } from '../auth';
import { demoSlamBuilding, slamBuilding } from './slamMap';

/** Visitors start on the TMU floor plan (rooms to deliver to); a signed-in team member
 * starts on the lidar map. ?map=floorplan or ?map=lidar picks one either way.
 * VITE_MAP=placeholder remains available for the isolated elevator demo/tests.
 * The old ?map=plan spelling is accepted for existing links.
 */
export type MapChoice = 'plan' | 'lidar' | 'placeholder';

export const MAP_COPY: Record<Exclude<MapChoice, 'placeholder'>, { label: string; hint: string }> = {
  plan: { label: 'TMU floor plan', hint: 'the architect’s drawing, with the rooms to deliver to' },
  lidar: { label: 'lidar map', hint: 'what the robot mapped with its lidar; no rooms on it yet' },
};

export function chooseMap(search: string, envMap: string | undefined, team = false): MapChoice {
  if (envMap === 'placeholder') return 'placeholder';
  const asked = new URLSearchParams(search).get('map');
  if (asked === 'floorplan' || asked === 'plan') return 'plan';
  if (asked === 'lidar') return 'lidar';
  return team ? 'lidar' : 'plan';
}

export function buildingFor(choice: MapChoice, demo = false): Building {
  return choice === 'lidar' ? (demo ? demoSlamBuilding : slamBuilding) : choice === 'placeholder' ? placeholderBuilding : engBuilding;
}

/** The map this page was opened with. */
export function currentMap(): MapChoice {
  return chooseMap(typeof location !== 'undefined' ? location.search : '', import.meta.env.VITE_MAP, isSignedIn());
}

/** Reopen the page on another map, keeping the rest of the address (?robot=, ?camera=, …). */
export function switchMap(choice: Exclude<MapChoice, 'placeholder'>) {
  const url = new URL(location.href);
  // Always write the public URL spelling for the selected map.
  url.searchParams.set('map', choice === 'plan' ? 'floorplan' : 'lidar');
  location.assign(url.toString());
}
