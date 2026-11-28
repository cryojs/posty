/*
 * The rules of the paper city's crossroads, kept free of React/three so they
 * can be tested: a traffic-light cycle, cars that stop at the line and queue,
 * and people (and Posty Bot) who walk the pavements and only start across a
 * zebra crossing during the walk phase.
 *
 * Layout (metres, y up): one road along x and one along z, crossing at the
 * origin. Each road is 2 * ROAD_HALF wide; pavements run from ROAD_HALF to
 * BLOCK_EDGE; buildings stand behind that. Traffic keeps to the right.
 */

export const ROAD_HALF = 3.5;
export const BLOCK_EDGE = 6.2;
export const LANE = 1.75;
/** Where people walk: the middle of the pavement. */
export const WALK = 4.8;
/** Cars' fronts stop here (distance from the centre), just before the zebra crossing. */
export const STOP_LINE = 6.0;
/** Cars leave at one end and come back at the other. */
export const ROAD_END = 34;

export type Phase = 'ew' | 'ew-amber' | 'ns' | 'ns-amber' | 'walk';
export const CYCLE: Array<[Phase, number]> = [
  ['ew', 7],
  ['ew-amber', 1.6],
  ['ns', 7],
  ['ns-amber', 1.6],
  ['walk', 7.5],
];
const CYCLE_LENGTH = CYCLE.reduce((a, [, d]) => a + d, 0);

export function signalAt(t: number): { phase: Phase; elapsed: number; left: number } {
  let x = ((t % CYCLE_LENGTH) + CYCLE_LENGTH) % CYCLE_LENGTH;
  for (const [phase, d] of CYCLE) {
    if (x < d) return { phase, elapsed: x, left: d - x };
    x -= d;
  }
  return { phase: 'ew', elapsed: 0, left: CYCLE[0][1] };
}

export type Axis = 'x' | 'z';

/** Cars on this road may cross the stop line. Amber counts as stop for anyone not already past it. */
export function greenFor(axis: Axis, phase: Phase): boolean {
  return axis === 'x' ? phase === 'ew' : phase === 'ns';
}

/** People may step off the kerb only early in the walk phase, so they're across before it ends. */
export function mayStartCrossing(t: number): boolean {
  const s = signalAt(t);
  return s.phase === 'walk' && s.elapsed < 2.2;
}

// ---------------------------------------------------------------- vehicles

export type Vehicle = {
  axis: Axis;
  /** +1 or -1 along the axis */
  dir: 1 | -1;
  /** progress along the road in the direction of travel (centre of the vehicle) */
  p: number;
  speed: number;
  cruise: number;
  length: number;
};

/** World position (x, z) and heading (radians about y; 0 faces +x) of a vehicle. */
export function vehiclePose(v: Vehicle): { x: number; z: number; heading: number } {
  const s = v.p * v.dir;
  // keep right: travelling +x the right-hand side is +z; travelling +z it's -x
  if (v.axis === 'x') return { x: s, z: v.dir * LANE, heading: v.dir === 1 ? 0 : Math.PI };
  return { x: -v.dir * LANE, z: s, heading: v.dir === 1 ? -Math.PI / 2 : Math.PI / 2 };
}

/** Advance every vehicle by dt seconds. Mutates and returns the array. */
export function stepVehicles(vs: Vehicle[], t: number, dt: number): Vehicle[] {
  const { phase } = signalAt(t);
  for (const v of vs) {
    let target = v.cruise;
    const front = v.p + v.length / 2;
    const stopAt = -STOP_LINE;
    // red (or amber): stop at the line if we haven't crossed it yet
    if (!greenFor(v.axis, phase) && front <= stopAt + 0.05 && front > stopAt - 16) {
      target = Math.min(target, Math.max(0, (stopAt - front) * 1.1));
      if (stopAt - front < 0.15) target = 0;
    }
    // queue behind whoever is ahead in the same lane
    let gap = Infinity;
    for (const o of vs) {
      if (o === v || o.axis !== v.axis || o.dir !== v.dir || o.p <= v.p) continue;
      gap = Math.min(gap, o.p - v.p - (o.length + v.length) / 2);
    }
    if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - 1.4) * 1.2));
    const accel = target > v.speed ? 3 : 9;
    v.speed += Math.max(-accel * dt, Math.min(accel * dt, target - v.speed));
    if (v.speed < 0.02 && target === 0) v.speed = 0;
    v.p += v.speed * dt;
    if (v.p > ROAD_END) v.p -= 2 * ROAD_END;
  }
  return vs;
}

// ---------------------------------------------------------------- walkers

export type Point = [number, number];
/** A leg of a walk; `cross` legs go over a zebra crossing and wait for the walk signal. */
export type Leg = { to: Point; cross: boolean };

export type Walker = {
  legs: Leg[];
  leg: number;
  x: number;
  z: number;
  speed: number;
  /** radians about y, three.js style (0 faces +x), same as vehiclePose */
  heading: number;
  /** metres walked, for swinging legs */
  stride: number;
  waiting: boolean;
};

const CORNERS: Point[] = [
  [WALK, WALK],
  [WALK, -WALK],
  [-WALK, -WALK],
  [-WALK, WALK],
];

/**
 * A walking loop round the crossroads: from each corner, maybe a stroll out along
 * the pavement and back, then over the next zebra crossing to the next corner.
 * `rand` picks the strolls; `clockwise` the way round.
 */
export function makeRoute(rand: () => number, clockwise: boolean, startCorner: number): Leg[] {
  const order = clockwise ? [0, 1, 2, 3] : [0, 3, 2, 1];
  const legs: Leg[] = [];
  for (let k = 0; k < 4; k++) {
    const here = CORNERS[order[(startCorner + k) % 4]];
    const next = CORNERS[order[(startCorner + k + 1) % 4]];
    if (rand() < 0.7) {
      // stroll out along one of this corner's two pavements, and back
      const far = 9 + rand() * 18;
      const alongX = rand() < 0.5;
      const out: Point = alongX ? [Math.sign(here[0]) * far, here[1]] : [here[0], Math.sign(here[1]) * far];
      legs.push({ to: out, cross: false }, { to: here, cross: false });
    }
    legs.push({ to: next, cross: true });
  }
  return legs;
}

export function makeWalker(legs: Leg[], speed: number, start: Point = legs[legs.length - 1].to): Walker {
  return { legs, leg: 0, x: start[0], z: start[1], speed, heading: 0, stride: 0, waiting: false };
}

/** Advance a walker by dt seconds. Mutates and returns it. */
export function stepWalker(w: Walker, t: number, dt: number): Walker {
  const leg = w.legs[w.leg];
  const dx = leg.to[0] - w.x;
  const dz = leg.to[1] - w.z;
  const d = Math.hypot(dx, dz);
  // At the kerb of a crossing: wait for the walk signal (only before stepping off).
  const atKerb = leg.cross && Math.abs(w.x) > ROAD_HALF && Math.abs(w.z) > ROAD_HALF;
  if (atKerb && d > 2 * WALK - 0.2 && !mayStartCrossing(t)) {
    w.waiting = true;
    w.heading = Math.atan2(-dz, dx);
    return w;
  }
  w.waiting = false;
  const step = Math.min(d, w.speed * dt);
  if (d > 1e-6) {
    w.x += (dx / d) * step;
    w.z += (dz / d) * step;
    w.heading = Math.atan2(-dz, dx);
  }
  w.stride += step;
  if (d - step < 1e-3) w.leg = (w.leg + 1) % w.legs.length;
  return w;
}
