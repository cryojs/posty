import { describe, expect, it } from 'vitest';
import { engBuilding, engLgFloor } from './engLg';
import { distance, isBlocked, worldToCell } from '../lib/grid';
import { castRay } from '../lib/raycast';
import { SimRobotClient } from '../robot/SimRobotClient';

describe('ENG lower ground floor map', () => {
  it('decodes to the 1111 x 280 grid at 0.121 m/cell', () => {
    const g = engLgFloor.grid;
    expect([g.width, g.height, g.resolution]).toEqual([1111, 280, 0.121]);
    let occ = 0;
    for (let i = 0; i < g.data.length; i++) if (g.data[i] === 100) occ++;
    expect(occ).toBe(60602); // same count as eng_lg.pgm
  });

  it('puts every destination on free floor', () => {
    for (const d of engLgFloor.destinations) expect(isBlocked(engLgFloor.grid, worldToCell(engLgFloor.grid, d.position))).toBe(false);
  });

  it('plans a route from the lobby to every destination with a 0.2 m robot', () => {
    const sim = new SimRobotClient(engBuilding, { tickMs: 0, robotRadius: 0.2 });
    for (const d of engLgFloor.destinations) {
      const t0 = performance.now();
      const path = sim.planPath(d.position);
      const ms = performance.now() - t0;
      expect(path, d.id).not.toBeNull();
      expect(distance(path!.at(-1)!, d.position)).toBeLessThan(0.7);
      expect(ms, `${d.id} took ${ms.toFixed(0)} ms`).toBeLessThan(1500);
    }
  });

  it('drives the whole length of the building to the south corridor', () => {
    const sim = new SimRobotClient(engBuilding, { tickMs: 0, robotRadius: 0.2 });
    const goal = engLgFloor.destinations.find((d) => d.id === 'south_corridor')!;
    void sim.sendGoal({ position: goal.position, label: goal.name });
    for (let i = 0; i < 20 * 60 * 6 && sim.getSnapshot().status === 'navigating'; i++) sim.step(0.05);
    expect(sim.getSnapshot().status).toBe('arrived');
  });

  it('lidar rays hit the lobby walls within range', () => {
    const { x, y } = engLgFloor.dock;
    const hits = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map((a) => castRay(engLgFloor.grid, x, y, a, 12));
    expect(hits.filter(Number.isFinite).length).toBeGreaterThanOrEqual(3);
    const sim = new SimRobotClient(engBuilding, { tickMs: 0 });
    const scan = sim.scan();
    expect(scan.ranges.length).toBe(720);
  });
});
