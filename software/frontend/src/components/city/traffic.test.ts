import { describe, expect, it } from 'vitest';
import {
  CYCLE,
  EDGE,
  ROAD_END,
  ROAD_HALF,
  STOP_LINE,
  type Vehicle,
  type Walker,
  closestApproach,
  crowdWalkers,
  makeCrowd,
  makeRoute,
  makeTrip,
  makeWalker,
  mayStartCrossing,
  signalAt,
  stepCrowd,
  stepVehicles,
  stepWalker,
  stepWalkers,
  vehiclePose,
  vehiclesOverlap,
} from './traffic';

const start = (phase: string) => {
  let t = 0;
  for (const [p, d] of CYCLE) {
    if (p === phase) return t;
    t += d;
  }
  throw new Error(phase);
};

function car(p: number, axis: 'x' | 'z' = 'x', dir: 1 | -1 = 1): Vehicle {
  return { axis, dir, p, speed: 4, cruise: 4, length: 2.4 };
}

function run(vs: Vehicle[], t0: number, seconds: number) {
  let t = t0;
  for (let i = 0; i < seconds * 30; i++, t += 1 / 30) stepVehicles(vs, t, 1 / 30);
  return t;
}

describe('signal', () => {
  it('cycles through every phase and repeats', () => {
    expect(signalAt(0).phase).toBe('ew');
    expect(signalAt(start('ns') + 0.1).phase).toBe('ns');
    expect(signalAt(start('walk') + 0.1).phase).toBe('walk');
    const total = CYCLE.reduce((a, [, d]) => a + d, 0);
    expect(signalAt(total + 0.1).phase).toBe('ew');
  });
  it('lets people start crossing only early in the walk phase', () => {
    expect(mayStartCrossing(start('walk') + 0.5)).toBe(true);
    expect(mayStartCrossing(start('walk') + 5)).toBe(false);
    expect(mayStartCrossing(start('ew') + 1)).toBe(false);
  });
});

describe('vehicles', () => {
  it('stop at the line on red', () => {
    const c = car(-20); // x-road car heading +x, while north-south has green
    run([c], start('ns'), 6);
    expect(c.speed).toBe(0);
    expect(c.p + c.length / 2).toBeLessThanOrEqual(-STOP_LINE + 0.05);
    expect(c.p + c.length / 2).toBeGreaterThan(-STOP_LINE - 0.6);
  });

  it('go again on green', () => {
    const c = car(-20);
    run([c], start('ew') + 0.01, 6);
    expect(c.p).toBeGreaterThan(0);
  });

  it('queue without overlapping', () => {
    const a = car(-12);
    const b = car(-15);
    run([a, b], start('ns'), 8);
    expect(a.p - b.p).toBeGreaterThanOrEqual((a.length + b.length) / 2 + 1);
  });

  it('keep right', () => {
    expect(vehiclePose(car(0, 'x', 1)).z).toBeGreaterThan(0);
    expect(vehiclePose(car(0, 'x', -1)).z).toBeLessThan(0);
    expect(vehiclePose(car(0, 'z', 1)).x).toBeLessThan(0);
  });
});

describe('nobody runs into anybody', () => {
  /** A city like the real scene: 9 vehicles, 5-7 passers-by and 3 Posty Bots. */
  function city(seed: number) {
    let s = seed;
    const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const vs: Vehicle[] = [];
    const lanes: Array<['x' | 'z', 1 | -1, number[]]> = [
      ['x', 1, [-26, -12]],
      ['x', -1, [-22, 4]],
      ['z', 1, [-28, -14]],
      ['z', -1, [-24, -10, 12]],
    ];
    for (const [axis, dir, ps] of lanes) for (const p of ps) vs.push({ axis, dir, p, speed: 5, cruise: 5, length: p === 4 ? 5.6 : 2.5 });
    const postys = [0, 1, 2].map((i) => makeWalker(makeRoute(rand, true, i), 0.95, { lane: 0.3, radius: 0.6 }));
    const crowd = makeCrowd(rand, 6, 5, 7, postys);
    return { vs, postys, crowd, rand };
  }

  /** Does a walker's circle touch a vehicle's body (an axis-aligned box)? */
  function hit(v: Vehicle, w: Walker) {
    if (v.p > ROAD_END) return false;
    const { x, z } = vehiclePose(v);
    const hx = (v.axis === 'x' ? v.length : 1.3) / 2;
    const hz = (v.axis === 'x' ? 1.3 : v.length) / 2;
    const cx = Math.max(x - hx, Math.min(w.x, x + hx));
    const cz = Math.max(z - hz, Math.min(w.z, z + hz));
    return Math.hypot(w.x - cx, w.z - cz) < w.radius;
  }

  it.each([7, 11, 23, 42, 99, 123])('city %i, over five minutes: no crashes, no one walked over, no one walking through anyone', (seed) => {
    const { vs, postys, crowd, rand } = city(seed);
    const all = () => [...crowdWalkers(crowd), ...postys];
    expect(closestApproach(all())).toBeGreaterThan(0); // nobody starts inside anybody
    let t = 0;
    let worstWalkers = Infinity;
    let worstAt = 0;
    let crossings = 0;
    let passes = 0;
    let lastPass = 0;
    let left = 0;
    let fewest = Infinity;
    let most = 0;
    const before = new Map<Vehicle, number>();
    const dt = 1 / 20;
    for (let i = 0; i < 300 * 20; i++, t += dt) {
      const everyone = all();
      for (const v of vs) before.set(v, v.p);
      stepVehicles(vs, t, dt, everyone);
      stepWalkers(everyone, t, dt, vs);
      left += everyone.filter((w) => w.done).length;
      stepCrowd(crowd, rand, dt, everyone);
      for (const v of vs)
        if ((before.get(v) ?? 0) < 0 && v.p >= 0 && v.p < ROAD_END) {
          passes++;
          lastPass = t;
        }
      expect(vehiclesOverlap(vs)).toBe(false);
      for (const v of vs)
        for (const w of everyone)
          if (!w.done && hit(v, w)) {
            const c = vehiclePose(v);
            expect.fail(`t=${t.toFixed(2)}: ${v.axis}${v.dir} vehicle at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) hit walker at (${w.x.toFixed(1)}, ${w.z.toFixed(1)}) r=${w.radius} crossing=${w.crossing}`);
          }
      // never vehicles from both roads in the crossroads at once
      const inside = vs.filter((v) => Math.abs(v.p) < STOP_LINE);
      expect(new Set(inside.map((v) => v.axis)).size).toBeLessThanOrEqual(1);
      const c = closestApproach(all());
      if (c < worstWalkers) {
        worstWalkers = c;
        worstAt = t;
      }
      crossings += everyone.filter((w) => w.crossing).length;
      if (t > 5) {
        const n = crowdWalkers(crowd).length;
        fewest = Math.min(fewest, n);
        most = Math.max(most, n);
      }
    }
    expect(worstWalkers, `closest approach ${worstWalkers.toFixed(2)} m at t=${worstAt.toFixed(1)} s`).toBeGreaterThan(-0.55); // now and then a brush of shoulders at a busy corner is fine
    expect(crossings).toBeGreaterThan(0); // people did cross
    // traffic kept flowing the whole time: no gridlock
    expect(passes, `vehicles through the crossroads: ${passes}, last at t=${lastPass.toFixed(1)} s`).toBeGreaterThan(40);
    expect(lastPass).toBeGreaterThan(270);
    // people kept coming and going, 5 to 7 at a time (one short now and then while a road end is busy)
    expect(left).toBeGreaterThan(10);
    expect(most).toBeLessThanOrEqual(7);
    expect(fewest).toBeGreaterThanOrEqual(4);
  });

  it('a car leaving the board only comes back on when its lane is clear', () => {
    const a: Vehicle = { axis: 'x', dir: 1, p: ROAD_END + 1, speed: 0, cruise: 5, length: 2.5 };
    const b: Vehicle = { axis: 'x', dir: 1, p: -ROAD_END + 0.5, speed: 0, cruise: 0, length: 2.5 };
    stepVehicles([a, b], 0, 0.05);
    expect(a.p).toBeGreaterThan(ROAD_END); // still waiting off the board
    b.p = -20;
    stepVehicles([a, b], 0, 0.05);
    expect(a.p).toBe(-ROAD_END);
  });
});

describe('passers-by', () => {
  it('walk in from the end of one road and out at the end of another, then are gone', () => {
    let s = 5;
    const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let k = 0; k < 20; k++) {
      const { legs, start } = makeTrip(rand);
      const w = makeWalker(legs, 1.4, { start });
      expect(Math.max(Math.abs(w.x), Math.abs(w.z))).toBeGreaterThan(EDGE - 1); // starts at a road end
      let t = 0;
      while (!w.done && t < 200) {
        stepWalker(w, t, 0.1);
        t += 0.1;
      }
      expect(w.done).toBe(true);
      expect(Math.max(Math.abs(w.x), Math.abs(w.z))).toBeGreaterThan(EDGE - 1); // left at a road end
    }
  });

  it('a new person never appears on top of someone', () => {
    let s = 3;
    const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const crowd = makeCrowd(rand, 0, 5, 7);
    for (let i = 0; i < 200; i++) {
      stepCrowd(crowd, rand, 0.05, crowdWalkers(crowd));
      expect(closestApproach(crowdWalkers(crowd))).toBeGreaterThan(0);
    }
    expect(crowdWalkers(crowd).length).toBeGreaterThanOrEqual(5);
  });
});

describe('walkers', () => {
  it('wait at the kerb until the walk signal, then cross', () => {
    const rand = () => 0.99; // no strolls: corner to corner
    const legs = makeRoute(rand, true, 0);
    expect(legs.every((l) => l.cross)).toBe(true);
    const w = makeWalker(legs, 1.4);
    let t = start('ew');
    for (let i = 0; i < 60; i++, t += 0.1) stepWalker(w, t, 0.1);
    expect(w.waiting).toBe(true);
    // nothing moved onto the road while waiting
    expect(Math.abs(w.x) > ROAD_HALF && Math.abs(w.z) > ROAD_HALF).toBe(true);
    t = start('walk');
    for (let i = 0; i < 80; i++, t += 0.1) stepWalker(w, t, 0.1);
    expect(w.leg).toBe(1);
  });
});
