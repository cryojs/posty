import { describe, expect, it } from 'vitest';
import { building, floorPlan, floorPlan2 } from '../data/floorplan';
import { distance } from '../lib/grid';
import { SimRobotClient } from './SimRobotClient';

function makeSim() {
  const sim = new SimRobotClient(building, { tickMs: 0 });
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

/** Step until the status is no longer one of `while` (or time runs out). */
function runWhile(sim: SimRobotClient, statuses: string[], seconds = 200, dt = 0.05) {
  for (let t = 0; t < seconds && statuses.includes(sim.getSnapshot().status); t += dt) sim.step(dt);
}

describe('SimRobotClient: multiple floors', () => {
  const studio = floorPlan2.destinations.find((d) => d.id === 'studio')!;
  const elevatorDoor = building.elevators[0].doors;

  it('starts on floor 1 with no trip', () => {
    const s = makeSim().getSnapshot();
    expect(s.floor).toBe(1);
    expect(s.trip).toBeNull();
  });

  it('every destination is reachable from its own floor elevator door', () => {
    for (const f of building.floors) {
      const sim = makeSim();
      for (const d of f.destinations) {
        expect(sim.planPath(d.position, f.floor === 1 ? 1 : 2)).not.toBeNull();
      }
    }
  });

  it('delivers across floors: elevator, wait for a human, ride, then the room', async () => {
    const sim = makeSim();
    expect(await sim.sendGoal({ position: studio.position, floor: 2, label: 'Studio' })).toBe(true);
    expect(sim.getSnapshot().trip?.stage).toBe('to_elevator');

    // drives to the elevator and stops there
    runWhile(sim, ['navigating']);
    let s = sim.getSnapshot();
    expect(s.status).toBe('awaiting_elevator');
    expect(s.floor).toBe(1);
    expect(distance(s.pose, elevatorDoor[1])).toBeLessThan(0.1);

    // it does not move on its own until a human confirms
    sim.step(5);
    expect(sim.getSnapshot().status).toBe('awaiting_elevator');

    sim.confirmElevator();
    expect(sim.getSnapshot().status).toBe('riding');
    runWhile(sim, ['riding']);
    s = sim.getSnapshot();
    expect(s.floor).toBe(2);
    expect(s.status).toBe('navigating');
    expect(s.trip?.stage).toBe('to_destination');
    expect(distance(s.pose, elevatorDoor[2])).toBeLessThan(0.1);

    runWhile(sim, ['navigating']);
    s = sim.getSnapshot();
    expect(s.status).toBe('arrived');
    expect(s.floor).toBe(2);
    expect(s.trip).toBeNull();
    expect(distance(s.pose, studio.position)).toBeLessThan(0.1);
  });

  it('ignores confirmElevator when not waiting at one', () => {
    const sim = makeSim();
    sim.confirmElevator();
    expect(sim.getSnapshot().status).toBe('idle');
  });

  it('rejects floors that do not exist', async () => {
    const sim = makeSim();
    expect(await sim.sendGoal({ position: studio.position, floor: 9 })).toBe(false);
    expect(sim.getSnapshot().status).toBe('idle');
  });

  it('refuses a new goal while riding', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: studio.position, floor: 2 });
    runWhile(sim, ['navigating']);
    sim.confirmElevator();
    expect(await sim.sendGoal({ position: lab.position, floor: 1 })).toBe(false);
  });

  it('cancelling at the elevator clears the trip', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: studio.position, floor: 2 });
    runWhile(sim, ['navigating']);
    sim.cancel();
    expect(sim.getSnapshot().status).toBe('cancelled');
    expect(sim.getSnapshot().trip).toBeNull();
  });

  it('go home from floor 2 rides back down to the dock', async () => {
    const sim = makeSim();
    await sim.sendGoal({ position: studio.position, floor: 2 });
    runWhile(sim, ['navigating']);
    sim.confirmElevator();
    runWhile(sim, ['riding', 'navigating']);
    expect(sim.getSnapshot().floor).toBe(2);

    expect(await sim.returnHome()).toBe(true);
    runWhile(sim, ['navigating']);
    sim.confirmElevator();
    runWhile(sim, ['riding', 'navigating']);
    const s = sim.getSnapshot();
    expect(s.floor).toBe(1);
    expect(s.status).toBe('arrived');
    expect(distance(s.pose, floorPlan.dock)).toBeLessThan(0.1);
  });

  it('obstacles are per floor', async () => {
    const sim = makeSim();
    sim.addObstacle({ x: 10, y: 5.25 });
    await sim.sendGoal({ position: studio.position, floor: 2 });
    runWhile(sim, ['navigating']);
    sim.confirmElevator();
    runWhile(sim, ['riding']);
    // the box is on floor 1, so floor 2's route is unaffected and still works
    expect(sim.getSnapshot().status).toBe('navigating');
  });
});
