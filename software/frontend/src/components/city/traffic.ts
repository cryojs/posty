/*
 * The rules of the paper city's crossroads, kept free of React/three so they
 * can be tested: a traffic-light cycle, cars that stop at the line and queue,
 * passers-by who walk in from the end of one road and out at the end of another
 * (5 to 7 at a time), and Posty Bots on their rounds. Everyone on foot only
 * starts across a zebra crossing during the walk phase.
 *
 * Nobody runs into anybody: cars only enter the crossroads when it's empty of
 * cross traffic and nobody is on a zebra; a car coming back on at the far end
 * waits for room; people keep right, queue behind whoever is in front, and only
 * step off the kerb when no car is in the crossroads.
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
/** The zebra crossings run from the kerb out to here (distance from the centre). */
export const ZEBRA_OUT = 6.6;
/** Cars' fronts stop here (distance from the centre), just before the zebra crossing. */
export const STOP_LINE = 7.2;
/** Cars leave at one end and come back at the other. */
export const ROAD_END = 34;

export type Phase = 'ew' | 'ew-amber' | 'ns' | 'ns-amber' | 'walk';
export const CYCLE: Array<[Phase, number]> = [
  ['ew', 7],
  ['ew-amber', 1.6],
  ['ns', 7],
  ['ns-amber', 1.6],
  ['walk', 9],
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
  /** progress along the road in the direction of travel (centre of the vehicle); > ROAD_END = off the board */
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

/** Is any part of this vehicle between the stop lines (in the crossroads or on a zebra)? */
function inJunction(v: Vehicle): boolean {
  if (v.p > ROAD_END) return false;
  const front = v.p + v.length / 2;
  const back = v.p - v.length / 2;
  return front > -STOP_LINE - 0.06 && back < STOP_LINE;
}

const BRAKE = 9; // m/s^2

/** Too close to its stop line, and too fast, to stop before it? */
function committed(v: Vehicle): boolean {
  const toLine = -STOP_LINE - (v.p + v.length / 2);
  return toLine > -0.05 && toLine < (v.speed * v.speed) / (2 * BRAKE) + 0.6 && v.speed > 0.3;
}

/** No vehicle between the stop lines, and none about to roll over one: safe to step off the kerb. */
export function junctionClear(vs: Vehicle[]): boolean {
  return !vs.some((v) => inJunction(v) || committed(v));
}

/** Anyone standing in this vehicle's lane just in front of it? */
function personAhead(v: Vehicle, ws: Walker[]): boolean {
  const { x, z } = vehiclePose(v);
  const reach = v.length / 2 + 1.2 + (v.speed * v.speed) / (2 * BRAKE);
  for (const w of ws) {
    if (w.done) continue;
    const along = (v.axis === 'x' ? w.x - x : w.z - z) * v.dir;
    const across = v.axis === 'x' ? w.z - z : w.x - x;
    if (along > 0 && along < reach && Math.abs(across) < 0.75 + w.radius) return true;
  }
  return false;
}

/** Anyone who has stepped off the kerb and not yet reached the far side? Cars wait for them. */
export function someoneOnCrossing(ws: Walker[]): boolean {
  return ws.some((w) => w.crossing && !w.done);
}

const sameLane = (a: Vehicle, b: Vehicle) => a !== b && a.axis === b.axis && a.dir === b.dir;

/**
 * Advance every vehicle by dt seconds. Mutates and returns the array.
 * A vehicle crosses its stop line only on green, with no cross traffic still in
 * the crossroads and nobody on a zebra crossing. Vehicles queue in their lane,
 * and one that drives off the end comes back at the start only when there's room.
 */
export function stepVehicles(vs: Vehicle[], t: number, dt: number, walkers: Walker[] = []): Vehicle[] {
  const { phase } = signalAt(t);
  const peopleCrossing = someoneOnCrossing(walkers);
  for (const v of vs) {
    if (v.p > ROAD_END) {
      // off the board: come back on at the start of the lane once nobody's there
      const entry = -ROAD_END;
      const blocked = vs.some((o) => sameLane(o, v) && o.p <= ROAD_END && o.p - o.length / 2 < entry + v.length / 2 + 2.5);
      if (!blocked) {
        v.p = entry;
        v.speed = v.cruise * 0.6;
      }
      continue;
    }
    let target = v.cruise;
    const front = v.p + v.length / 2;
    const stopAt = -STOP_LINE;
    const crossTraffic = vs.some((o) => o.axis !== v.axis && inJunction(o));
    // stop at the line unless we may go (only if we haven't crossed it yet)
    if ((!greenFor(v.axis, phase) || crossTraffic || peopleCrossing) && front <= stopAt + 0.05 && front > stopAt - 16) {
      target = Math.min(target, Math.max(0, (stopAt - front) * 1.1));
      if (stopAt - front < 0.15) target = 0;
    }
    // queue behind whoever is ahead in the same lane
    let gap = Infinity;
    for (const o of vs) {
      if (!sameLane(o, v) || o.p <= v.p || o.p > ROAD_END) continue;
      gap = Math.min(gap, o.p - v.p - (o.length + v.length) / 2);
    }
    if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - 1.4) * 1.2));
    // last line of defence: never drive into a person
    if (personAhead(v, walkers)) target = 0;
    const accel = target > v.speed ? 3 : BRAKE;
    v.speed += Math.max(-accel * dt, Math.min(accel * dt, target - v.speed));
    if (v.speed < 0.02 && target === 0) v.speed = 0;
    v.p += v.speed * dt;
    if (v.p > ROAD_END) v.speed = 0;
  }
  return vs;
}

/** Do any two vehicles in the same lane overlap? For tests and spawning. */
export function vehiclesOverlap(vs: Vehicle[]): boolean {
  return vs.some((a) => vs.some((b) => sameLane(a, b) && a.p <= ROAD_END && b.p <= ROAD_END && Math.abs(a.p - b.p) < (a.length + b.length) / 2));
}

// ---------------------------------------------------------------- walkers

export type Point = [number, number];
/** A leg of a walk; `cross` legs go over a zebra crossing and wait for the walk signal. */
export type Leg = { to: Point; cross: boolean };

export type Walker = {
  legs: Leg[];
  leg: number;
  /** where the first leg starts (trips); loops start from their last leg's end */
  start: Point;
  /** loops forever (Posty Bots on their rounds) or walks once and is `done` (people) */
  loop: boolean;
  done: boolean;
  x: number;
  z: number;
  speed: number;
  /** radians about y, three.js style (0 faces +x), same as vehiclePose */
  heading: number;
  /** metres walked, for swinging legs */
  stride: number;
  waiting: boolean;
  /** has stepped off the kerb on the current crossing leg */
  crossing: boolean;
  /** seconds spent held up behind someone (not counting waiting at the kerb) */
  stuck: number;
  /** seconds since stepping off the kerb on the current crossing */
  crossTime: number;
  /** personal space radius (bigger for Posty Bot) */
  radius: number;
};

/** The four pavement corners at the crossroads, going round: (+,+), (+,-), (-,-), (-,+). */
const CORNERS: Point[] = [
  [WALK, WALK],
  [WALK, -WALK],
  [-WALK, -WALK],
  [-WALK, WALK],
];

/** Where the pavements run off the edge of the board, and the corner each one leads to. */
export const EDGE = ROAD_END - 1;
const ENDS: Array<{ at: Point; corner: number }> = [
  { at: [EDGE, WALK], corner: 0 },
  { at: [EDGE, -WALK], corner: 1 },
  { at: [-EDGE, -WALK], corner: 2 },
  { at: [-EDGE, WALK], corner: 3 },
  { at: [WALK, EDGE], corner: 0 },
  { at: [WALK, -EDGE], corner: 1 },
  { at: [-WALK, -EDGE], corner: 2 },
  { at: [-WALK, EDGE], corner: 3 },
];

/**
 * A walking loop round the crossroads (Posty Bot's rounds): from each corner, maybe
 * a stroll out along the pavement and back, then over the next zebra to the next corner.
 */
export function makeRoute(rand: () => number, clockwise: boolean, startCorner: number): Leg[] {
  const order = clockwise ? [0, 1, 2, 3] : [0, 3, 2, 1];
  const legs: Leg[] = [];
  for (let k = 0; k < 4; k++) {
    const here = CORNERS[order[(startCorner + k) % 4]];
    const next = CORNERS[order[(startCorner + k + 1) % 4]];
    if (rand() < 0.7) {
      const far = 9 + rand() * 18;
      const alongX = rand() < 0.5;
      const out: Point = alongX ? [Math.sign(here[0]) * far, here[1]] : [here[0], Math.sign(here[1]) * far];
      legs.push({ to: out, cross: false }, { to: here, cross: false });
    }
    legs.push({ to: next, cross: true });
  }
  return legs;
}

/**
 * A one-way trip for a passer-by: in from the end of one pavement, over whichever
 * zebra crossings the way needs, and out to the end of a different pavement.
 */
export function makeTrip(rand: () => number): { legs: Leg[]; start: Point } {
  const from = ENDS[Math.floor(rand() * ENDS.length)];
  let to = from;
  while (to === from) to = ENDS[Math.floor(rand() * ENDS.length)];
  const legs: Leg[] = [{ to: CORNERS[from.corner], cross: false }];
  const diff = (to.corner - from.corner + 4) % 4;
  const step = diff === 1 ? 1 : diff === 3 ? -1 : rand() < 0.5 ? 1 : -1;
  for (let c = from.corner; c !== to.corner; ) {
    c = (c + step + 4) % 4;
    legs.push({ to: CORNERS[c], cross: true });
  }
  legs.push({ to: to.at, cross: false });
  return { legs, start: from.at };
}

/**
 * Shift every leg's end point `lane` metres to the right of that leg's direction,
 * so people walking opposite ways pass on different sides of the pavement.
 */
function keepRight(legs: Leg[], lane: number, start: Point | null): Leg[] {
  return legs.map((leg, i) => {
    const from = i === 0 && start ? start : legs[(i + legs.length - 1) % legs.length].to;
    const dx = leg.to[0] - from[0];
    const dz = leg.to[1] - from[1];
    const d = Math.hypot(dx, dz) || 1;
    // right of the travel direction (dx, dz), with y up, is (-dz, dx)
    return { to: [leg.to[0] + (-dz / d) * lane, leg.to[1] + (dx / d) * lane] as Point, cross: leg.cross };
  });
}

export function makeWalker(legs: Leg[], speed: number, opts: { lane?: number; radius?: number; start?: Point } = {}): Walker {
  const lane = opts.lane ?? 0;
  const shifted = keepRight(legs, lane, opts.start ?? null);
  let start: Point;
  if (opts.start) {
    // shift the start to the same side as the first leg
    const [sx, sz] = opts.start;
    const dx = legs[0].to[0] - sx;
    const dz = legs[0].to[1] - sz;
    const d = Math.hypot(dx, dz) || 1;
    start = [sx + (-dz / d) * lane, sz + (dx / d) * lane];
  } else start = shifted[shifted.length - 1].to;
  return {
    legs: shifted,
    leg: 0,
    start,
    loop: !opts.start,
    done: false,
    x: start[0],
    z: start[1],
    speed,
    heading: Math.atan2(-(shifted[0].to[1] - start[1]), shifted[0].to[0] - start[0]),
    stride: 0,
    waiting: false,
    crossing: false,
    stuck: 0,
    crossTime: 0,
    radius: opts.radius ?? 0.32,
  };
}

/** Where leg `i` of a walk starts. */
function legFrom(w: Walker, i: number): Point {
  return i === 0 && !w.loop ? w.start : w.legs[(i + w.legs.length - 1) % w.legs.length].to;
}

/** Move on to the next leg; a trip that's finished its last leg is done. */
function nextLeg(w: Walker): void {
  w.crossing = false;
  if (!w.loop && w.leg === w.legs.length - 1) w.done = true;
  else w.leg = (w.leg + 1) % w.legs.length;
}

/**
 * The first person within personal space in front of `w`'s direction of travel.
 * Someone on a crossing isn't held up by people standing on the pavement (they make room).
 */
function blocker(w: Walker, dirX: number, dirZ: number, others: Walker[]): Walker | null {
  for (const o of others) {
    if (o === w || o.done) continue;
    // out on the road, people crossing don't wait for people on the pavement (they make room)
    if (w.crossing && !o.crossing && !onPavement(w.x, w.z)) continue;
    const ox = o.x - w.x;
    const oz = o.z - w.z;
    const d = Math.hypot(ox, oz);
    if (d > w.radius + o.radius + 0.3 || d < 1e-6) continue;
    if ((ox * dirX + oz * dirZ) / d > 0.3) return o;
  }
  return null;
}

/**
 * Keep someone who's crossing on the zebra, whichever road they're crossing: never
 * nearer the middle than the kerb posts, and never out where cars wait at the stop
 * line (allowing for how wide they are).
 */
function keepOnZebra(w: Walker): void {
  if (onPavement(w.x, w.z)) return; // only matters out on the road
  const to = w.legs[w.leg].to;
  const from = legFrom(w, w.leg);
  const inner = ROAD_HALF + 0.3 + w.radius;
  const outer = Math.min(ZEBRA_OUT, STOP_LINE - 0.2 - w.radius);
  const clamp = (v: number) => Math.sign(v || 1) * Math.min(outer, Math.max(inner, Math.abs(v)));
  if (Math.abs(to[1] - from[1]) > Math.abs(to[0] - from[0])) w.x = clamp(w.x);
  else w.z = clamp(w.z);
}

/** On the pavement (not the road)? */
const onPavement = (x: number, z: number) => Math.abs(x) > ROAD_HALF + 0.25 && Math.abs(z) > ROAD_HALF + 0.25;

/**
 * Advance a walker by dt seconds. Mutates and returns it.
 * `others`: everyone else on foot, so nobody walks into anybody.
 * `junctionIsClear`: no car in (or about to enter) the crossroads; needed to step off the kerb.
 */
export function stepWalker(w: Walker, t: number, dt: number, others: Walker[] = [], junctionIsClear = true): Walker {
  if (w.done) return w;
  const leg = w.legs[w.leg];
  const dx = leg.to[0] - w.x;
  const dz = leg.to[1] - w.z;
  const d = Math.hypot(dx, dz);
  if (leg.cross && !w.crossing) {
    // at the kerb: wait for the walk signal, an empty crossroads, and room to step
    // off (single file: not shoulder to shoulder with someone already crossing)
    const crowded = others.some(
      (o) => o !== w && o.crossing && !o.done && !onPavement(o.x, o.z) && Math.hypot(o.x - w.x, o.z - w.z) < w.radius + o.radius + 1.1,
    );
    if (!mayStartCrossing(t) || !junctionIsClear || crowded) {
      w.waiting = true;
      if (d > 1e-6) w.heading = Math.atan2(-dz, dx);
      return w;
    }
    w.crossing = true;
    w.crossTime = 0;
  }
  if (w.crossing) w.crossTime += dt;
  const step = Math.min(d, w.speed * dt);
  if (d > 1e-6) {
    const fx = dx / d;
    const fz = dz / d;
    // Out on a zebra for over 12 s? Stop giving way and finish crossing, so the traffic can never be stuck waiting.
    const b = w.crossing && w.crossTime > 12 ? null : blocker(w, fx, fz, others);
    if (b) {
      // Oncoming? Step to the right and carry on past. Otherwise wait behind them
      // for up to 2 s, then step round them; after 4 s give up on this spot and
      // carry on with the walk. Never walk through anyone.
      const oncoming = Math.cos(b.heading) * fx + -Math.sin(b.heading) * fz < -0.3;
      // (on a crossing, `blocker` only reports other people crossing, so this is a queue on the zebra)
      if (!oncoming) {
        w.stuck += dt;
        // can't get off the kerb? give up this crossing and wait for the next green man
        if (w.crossing && onPavement(w.x, w.z) && w.stuck > 1.5) {
          w.crossing = false;
          w.stuck = 0;
          w.waiting = true;
          return w;
        }
        if (w.stuck < 2) {
          w.waiting = true;
          return w;
        }
        const lastLeg = !w.loop && w.leg === w.legs.length - 1;
        if (w.stuck > 4 && !leg.cross && !lastLeg) {
          nextLeg(w);
          w.stuck = 0;
          w.waiting = true;
          return w;
        }
      }
      const nx = w.x + -fz * step * 0.8 + fx * step * 0.3;
      const nz = w.z + fx * step * 0.8 + fz * step * 0.3;
      if (w.crossing || onPavement(nx, nz)) {
        w.x = nx;
        w.z = nz;
        if (w.crossing) keepOnZebra(w);
      }
      w.waiting = false;
      w.stride += step;
      return w;
    }
  }
  w.waiting = false;
  w.stuck = Math.max(0, w.stuck - dt * 0.5);
  if (d > 1e-6) {
    w.x += (dx / d) * step;
    w.z += (dz / d) * step;
    w.heading = Math.atan2(-dz, dx);
  }
  // on a crossing, always stay on the zebra (well clear of the stop lines)
  if (w.crossing) keepOnZebra(w);
  w.stride += step;
  // Arrived? Close enough counts (a crowd can't all stand on the same spot), and a
  // crossing is over as soon as you're back on the pavement near the far corner.
  const left = d - step;
  if (left < 0.45 || (w.crossing && left < 1.3 && onPavement(w.x, w.z))) nextLeg(w);
  return w;
}

/**
 * Step everyone on foot together: they keep out of each other's way, stay off the
 * road while cars are in the crossroads, and anyone who ends up too close to
 * someone is gently eased apart (never pushed off the pavement into the road).
 */
export function stepWalkers(ws: Walker[], t: number, dt: number, vehicles: Vehicle[] = []): void {
  const clear = junctionClear(vehicles);
  for (const w of ws) stepWalker(w, t, dt, ws, clear);
  for (let pass = 0; pass < 2; pass++) separate(ws, dt);
}

/** Ease apart anyone closer than their personal space (never off the pavement into the road). */
function separate(ws: Walker[], dt: number): void {
  for (let i = 0; i < ws.length; i++) {
    for (let j = i + 1; j < ws.length; j++) {
      const a = ws[i];
      const b = ws[j];
      if (a.done || b.done) continue;
      const ox = b.x - a.x;
      const oz = b.z - a.z;
      const d = Math.hypot(ox, oz);
      const need = a.radius + b.radius;
      if (d >= need) continue;
      const ux = d > 1e-6 ? ox / d : 1;
      const uz = d > 1e-6 ? oz / d : 0;
      const push = Math.min(need - d, 2.5 * dt + (need - d) * 0.9) / 2;
      // move someone along the push; false if that would put them in the road
      const tryMove = (w: Walker, amount: number) => {
        const nx = w.x + ux * amount;
        const nz = w.z + uz * amount;
        if (!w.crossing && !onPavement(nx, nz)) return false;
        w.x = nx;
        w.z = nz;
        if (w.crossing) keepOnZebra(w);
        return true;
      };
      // share the push; if one of them is up against the kerb, the other moves the whole way
      const movedA = tryMove(a, -push);
      const movedB = tryMove(b, push);
      if (!movedA) tryMove(b, push);
      if (!movedB) tryMove(a, -push);
    }
  }
}

/** Closest distance between any two walkers, minus their personal space (negative = overlapping). */
export function closestApproach(ws: Walker[]): number {
  const live = ws.filter((w) => !w.done);
  let m = Infinity;
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) m = Math.min(m, Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z) - (live[i].radius + live[j].radius));
  return m;
}

/**
 * Put everyone somewhere along their own walk, on the pavement, clear of everyone
 * already placed, so nobody starts inside anybody else.
 */
export function scatter(ws: Walker[], rand: () => number): void {
  const placed: Walker[] = [];
  for (const w of ws) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const i = Math.floor(rand() * w.legs.length);
      if (w.legs[i].cross) continue;
      const from = legFrom(w, i);
      const to = w.legs[i].to;
      const f = rand() * 0.9;
      const x = from[0] + (to[0] - from[0]) * f;
      const z = from[1] + (to[1] - from[1]) * f;
      if (!onPavement(x, z)) continue;
      if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + w.radius + 0.3)) continue;
      w.x = x;
      w.z = z;
      w.leg = i;
      w.crossing = false;
      w.heading = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
      break;
    }
    placed.push(w);
  }
}

// ---------------------------------------------------------------- passers-by

/**
 * The passers-by: 5 to 7 people at a time, each on a one-way trip from the end of
 * one pavement to the end of another. When someone walks off the edge of the board
 * they're gone; a new person sets off from a road end once there's room there.
 */
export type Crowd = {
  /** fixed slots so the scene can keep one figure per slot; null = empty */
  slots: Array<Walker | null>;
  /** seconds until the next optional arrival */
  timer: number;
  min: number;
  max: number;
};

function newPerson(rand: () => number): Walker {
  const { legs, start } = makeTrip(rand);
  return makeWalker(legs, 1.1 + rand() * 0.4, { lane: 0.4 + rand() * 0.2, start });
}

/** `count` people already part-way through their trips (scattered, clear of `others`). */
export function makeCrowd(rand: () => number, count = 6, min = 5, max = 7, others: Walker[] = []): Crowd {
  const slots: Array<Walker | null> = Array.from({ length: max }, () => null);
  const people = Array.from({ length: Math.min(count, max) }, () => newPerson(rand));
  scatter([...others, ...people], rand);
  people.forEach((p, i) => (slots[i] = p));
  return { slots, timer: 1 + rand() * 3, min, max };
}

export function crowdWalkers(c: Crowd): Walker[] {
  return c.slots.filter((w): w is Walker => w !== null);
}

/** Remove people who've walked off the board; send new ones in, never on top of anyone. */
export function stepCrowd(c: Crowd, rand: () => number, dt: number, everyone: Walker[]): void {
  for (let i = 0; i < c.slots.length; i++) if (c.slots[i]?.done) c.slots[i] = null;
  const count = c.slots.filter(Boolean).length;
  c.timer -= dt;
  if (count >= c.max || (count >= c.min && c.timer > 0)) return;
  const free = c.slots.indexOf(null);
  if (free < 0) return;
  const p = newPerson(rand);
  if (everyone.some((o) => !o.done && Math.hypot(o.x - p.x, o.z - p.z) < o.radius + p.radius + 1.2)) return; // try again next frame
  c.slots[free] = p;
  c.timer = 2 + rand() * 5;
}
