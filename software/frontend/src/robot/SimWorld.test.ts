import { describe, expect, it } from 'vitest';
import { distance, parseAsciiGrid } from '../lib/grid';
import { SimRobotClient } from './SimRobotClient';
import type { Building, LogEntry } from './types';
import type { SimWorld } from './world';

/** A hallway 20 m long and 3 m wide at 0.1 m per cell, walls all round. */
function hallway(): Building {
  const W = 200;
  const H = 32;
  const rows = Array.from({ length: H }, (_, r) => (r === 0 || r === H - 1 ? '#'.repeat(W) : `#${' '.repeat(W - 2)}#`));
  const grid = parseAsciiGrid(rows, 0.1);
  return {
    name: 'hall',
    elevators: [],
    floors: [{ name: 'hall', floor: 0, grid, destinations: [], dock: { x: 1, y: 1.6, theta: 0 } }],
  };
}

function drive(world: SimWorld) {
  const sim = new SimRobotClient(hallway(), { tickMs: 0, robotRadius: 0.2, world });
  const log: LogEntry[] = [];
  sim.onLog((e) => log.push(e));
  void sim.connect();
  return { sim, log };
}

function run(sim: SimRobotClient, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds && sim.getSnapshot().status === 'navigating'; t += dt) sim.step(dt);
}

const goal = { x: 18, y: 1.6 };

describe('the world the map leaves out', () => {
  it('keeps furniture off the map until the lidar spots it, then drives around it', async () => {
    const world: SimWorld = {
      furniture: [{ kind: 'bench', floor: 0, center: { x: 9, y: 1.6 }, w: 1.2, h: 1.2, name: 'bench' }],
      people: [],
      seating: [],
    };
    const { sim, log } = drive(world);
    // the planner doesn't know about it yet: the first route runs straight through it
    expect(await sim.sendGoal({ position: goal })).toBe(true);
    expect(sim.getSnapshot().path.length).toBe(2);
    // but the lidar sees it from the start
    const scan = sim.scan();
    expect(scan.ranges[0]).toBeLessThan(8.5);
    // nothing about it shows on the map
    expect(sim.getSnapshot().obstacles).toEqual([]);

    run(sim, 60);
    expect(sim.getSnapshot().status).toBe('arrived');
    expect(log.some((e) => e.kind === 'reroute' && e.message.includes('bench'))).toBe(true);
    expect(distance(sim.getSnapshot().pose, goal)).toBeLessThan(0.1);
  });

  it('steers around someone standing in the way as soon as the lidar sees them', async () => {
    const { sim, log } = drive({ furniture: [], people: [{ floor: 0, route: [{ x: 6, y: 1.6 }] }], seating: [] });
    await sim.sendGoal({ position: goal });
    for (let t = 0; t < 60 && sim.getSnapshot().status === 'navigating'; t += 0.05) {
      sim.step(0.05);
      // never drives into them
      expect(distance(sim.getSnapshot().pose, { x: 6, y: 1.6 })).toBeGreaterThan(0.44);
    }
    expect(log.some((e) => e.kind === 'reroute' && e.message.includes('someone'))).toBe(true);
    expect(sim.getSnapshot().status).toBe('arrived');
  });

  it('straightens the route again once the way clears', async () => {
    const { sim } = drive({ furniture: [], people: [{ floor: 0, route: [{ x: 6, y: 1.6 }, { x: 6, y: 2.6 }], speed: 0.3 }], seating: [] });
    await sim.sendGoal({ position: goal });
    let longest = 0;
    for (let t = 0; t < 60 && sim.getSnapshot().status === 'navigating'; t += 0.05) {
      sim.step(0.05);
      longest = Math.max(longest, sim.getSnapshot().path.length);
    }
    expect(sim.getSnapshot().status).toBe('arrived');
    // it bent the route round them at some point
    expect(longest).toBeGreaterThan(2);
  });

  it('waits short of the block when there is no way round', async () => {
    // a table across most of the hallway and someone standing in the rest of it
    const { sim, log } = drive({
      furniture: [{ kind: 'table', floor: 0, center: { x: 9, y: 2.1 }, w: 0.6, h: 2.0, name: 'table' }],
      people: [{ floor: 0, route: [{ x: 9, y: 0.5 }] }],
      seating: [],
    });
    await sim.sendGoal({ position: goal });
    for (let t = 0; t < 20; t += 0.05) sim.step(0.05);
    expect(sim.getSnapshot().status).toBe('navigating');
    expect(sim.getSnapshot().pose.x).toBeLessThan(9);
    expect(log.some((e) => e.kind === 'blocked')).toBe(true);
  });

  it('walks people along their routes, and the lidar sees their legs', () => {
    const { sim } = drive({
      furniture: [],
      people: [{ floor: 0, route: [{ x: 5, y: 1.6 }, { x: 15, y: 1.6 }], speed: 1 }],
      seating: [],
    });
    const before = sim.getWorld()!.people()[0].x;
    for (let i = 0; i < 40; i++) sim.step(0.05);
    const p = sim.getWorld()!.people()[0];
    expect(p.x).toBeGreaterThan(before + 1.5);
    expect(p.moving).toBe(true);
    // just ahead of the robot, a few degrees either side: two legs, nothing else in range
    const scan = sim.scan();
    const near = [...scan.ranges.slice(0, 20), ...scan.ranges.slice(-20)];
    expect(Math.min(...near)).toBeLessThan(p.x - 1 + 0.25);
  });

  it('a robot without a world has nothing extra', () => {
    const sim = new SimRobotClient(hallway(), { tickMs: 0 });
    expect(sim.getWorld()).toBeNull();
  });

  it('can be driven by hand through a narrow doorway', () => {
    // a 3 m hallway with a wall across it at x = 5 and a 0.5 m gap (y 1.4 to 1.9); lined up with the gap
    const W = 100;
    const H = 32;
    const rows = Array.from({ length: H }, (_, r) => {
      if (r === 0 || r === H - 1) return '#'.repeat(W);
      const row = `#${' '.repeat(W - 2)}#`.split('');
      if (r < 13 || r > 17) row[50] = '#';
      return row.join('');
    });
    const grid = parseAsciiGrid(rows, 0.1);
    const sim = new SimRobotClient(
      { name: 'door', elevators: [], floors: [{ name: 'door', floor: 0, grid, destinations: [], dock: { x: 2, y: 1.65, theta: 0 } }] },
      { tickMs: 0, robotRadius: 0.2 },
    );
    void sim.connect();
    for (let t = 0; t < 30; t += 0.05) {
      sim.teleop(0.35, 0);
      sim.step(0.05);
    }
    expect(sim.getSnapshot().pose.x).toBeGreaterThan(6);
  });

  it('people step out of the way, and go back to their spot once it has passed', async () => {
    const spot = { x: 8, y: 1.6 };
    const { sim } = drive({ furniture: [], people: [{ floor: 0, route: [spot] }], seating: [] });
    await sim.sendGoal({ position: goal });
    let stepped = 0;
    for (let t = 0; t < 60 && sim.getSnapshot().status === 'navigating'; t += 0.05) {
      sim.step(0.05);
      const p = sim.getWorld()!.people()[0];
      stepped = Math.max(stepped, Math.hypot(p.x - spot.x, p.y - spot.y));
    }
    expect(sim.getSnapshot().status).toBe('arrived');
    // it barely had to bend its route: they made room
    expect(sim.getSnapshot().odometer).toBeLessThan(17 + 0.6);
    expect(stepped).toBeGreaterThan(0.2);
    for (let t = 0; t < 5; t += 0.05) sim.step(0.05);
    const p = sim.getWorld()!.people()[0];
    expect(Math.hypot(p.x - spot.x, p.y - spot.y)).toBeLessThan(0.1);
  });
});
