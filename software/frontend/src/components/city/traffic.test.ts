import { describe, expect, it } from 'vitest';
import {
  CYCLE,
  ROAD_HALF,
  STOP_LINE,
  type Vehicle,
  makeRoute,
  makeWalker,
  mayStartCrossing,
  signalAt,
  stepVehicles,
  stepWalker,
  vehiclePose,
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
