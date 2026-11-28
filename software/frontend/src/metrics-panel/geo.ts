/**
 * Floor plan ⇄ the real world, for measuring how far the robot is from the device
 * that ordered it.
 *
 * Local meters (x east, y north) are centered on the ENG building. The floor plan's
 * frame (origin at the north end, Church St side; +x along the building) was fitted
 * to the building's OpenStreetMap footprint. These are the same numbers as
 * tools/bake_tmu_map.py and ENG_FRAME in the order-zoom work (PR #38). Keep them in step.
 */
export const LAT0 = 43.6577;
export const LON0 = -79.3773;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 111320; // meters per degree of longitude here
const KY = 110540; // meters per degree of latitude
const ENG_ORIGIN: [number, number] = [-29.5, 46.2];
/** compass bearing (degrees clockwise from north) of the floor plan's +x axis */
const ENG_BEARING = 163.1;

export interface LatLon {
  lat: number;
  lon: number;
}

/** lat/lon → local meters (x east, y north). Fine for anything within a few km. */
export function latLonToLocal({ lat, lon }: LatLon): [number, number] {
  return [(lon - LON0) * KX, (lat - LAT0) * KY];
}

/** A floor-plan point (meters, the frame the robot's pose is in) → local meters. */
export function planToLocal(x: number, y: number): [number, number] {
  const b = (ENG_BEARING * Math.PI) / 180;
  const [ux, uy] = [Math.sin(b), Math.cos(b)]; // plan +x
  const [vx, vy] = [-Math.cos(b), Math.sin(b)]; // plan +y, 90° counter-clockwise from +x
  return [ENG_ORIGIN[0] + x * ux + y * vx, ENG_ORIGIN[1] + x * uy + y * vy];
}

/** Straight-line meters from the robot (floor-plan position) to the device. */
export function robotToDevice(robot: { x: number; y: number }, device: LatLon): number {
  const [rx, ry] = planToLocal(robot.x, robot.y);
  const [dx, dy] = latLonToLocal(device);
  return Math.hypot(dx - rx, dy - ry);
}

/** 12 m, 340 m, 4.2 km */
export function fmtDistance(m: number): { value: string; unit: string } {
  if (m < 1000) return { value: m < 10 ? m.toFixed(1) : Math.round(m).toString(), unit: 'm' };
  return { value: (m / 1000).toFixed(m < 10000 ? 1 : 0), unit: 'km' };
}
