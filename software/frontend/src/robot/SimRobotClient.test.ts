import { describe, expect, it } from 'vitest';
import { floorPlan } from '../data/floorplan';
import { distance } from '../lib/grid';
import { SimRobotClient } from './SimRobotClient';

function makeSim() {
  const sim = new SimRobotClient(floorPlan, { tickMs: 0 });
  sim.connect();
  return sim;
}

function run(sim: SimRobotClient, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds && sim.getSnapshot().status === 'navigating'; t += dt) sim.step(dt);
}

const lab = floorPlan.destinations.find((d) => d.id === 'lab')!;
const cafe = floorPlan.destinations.find((d) => d.id === 'cafe')!;

describe('SimRobotClient', () => {
  it('starts idle at the dock', () => {
    const s = makeSim().getSnapshot();
    expect(s.status).toBe('idle');
    expect(s.pose.x).toBeCloseTo(floorPlan.dock.x);
  });

  it('drives to a destination and reports arrival', async () => {
    const sim = makeSim();
    expect(await sim.sendGoal({ position: lab.position, label: 'Lab' })).toBe(true);
    const start = sim.getSnapshot();
    expect(start.status).toBe('navigating');
    expect(start.distanceRemaining).toBeGreaterThan(0);
    expect(start.eta).toBeGreaterThan(0);

    run(sim, 120);
    const end = sim.getSnapshot();
    expect(end.status).toBe('arrived');
    expect(distance(end.pose, lab.position)).toBeLessThan(0.1);
    expect(end.odometer).toBeGreaterThan(0);
    expect(end.battery).toBeLessThan(start.battery);
  });

  it('distance remaining shrinks while driving', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: cafe.position });
    const d0 = sim.getSnapshot().distanceRemaining;
    run(sim, 5);
    expect(sim.getSnapshot().distanceRemaining).toBeLessThan(d0);
  });

  it('cancel stops the robot', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: cafe.position });
    run(sim, 2);
    sim.cancel();
    const pose = sim.getSnapshot().pose;
    sim.step(1);
    expect(sim.getSnapshot().status).toBe('cancelled');
    expect(sim.getSnapshot().pose).toEqual(pose);
  });

  it('rejects goals inside walls', async () => {
    const sim = makeSim();
    expect(await sim.sendGoal({ position: { x: 0.1, y: 0.1 } })).toBe(false);
    expect(sim.getSnapshot().status).toBe('idle');
  });

  it('becomes blocked when an obstacle covers the goal, and recovers when cleared', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: cafe.position });
    sim.addObstacle(cafe.position);
    expect(sim.getSnapshot().status).toBe('blocked');
    sim.clearObstacles();
    expect(sim.getSnapshot().status).toBe('navigating');
  });
});
