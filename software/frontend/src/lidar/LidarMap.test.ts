import { describe, expect, it } from 'vitest';
import { engBuilding } from '../data/engLg';
import { SimRobotClient } from '../robot/SimRobotClient';
import { LidarMap } from './LidarMap';

describe('LidarMap', () => {
  it('maps walls around the robot from sim scans', () => {
    const sim = new SimRobotClient(engBuilding, { tickMs: 0, robotRadius: 0.2 });
    const grid = sim.getFloorPlan().grid;
    const map = new LidarMap(grid);
    map.integrate(sim.scan());
    expect(map.occupiedCount).toBeGreaterThan(50);
    expect(map.seenCount).toBeGreaterThan(map.occupiedCount);
    // most cells marked occupied are walls on the real map (allow for edge cells)
    let agree = 0;
    for (const idx of map.changed) if (grid.data[idx] === 100) agree++;
    expect(agree / map.changed.length).toBeGreaterThan(0.9);
  });
});
