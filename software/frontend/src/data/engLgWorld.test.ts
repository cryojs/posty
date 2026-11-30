import { describe, expect, it } from 'vitest';
import { isBlocked, worldToCell, withBlockedCells } from '../lib/grid';
import { SimRobotClient } from '../robot/SimRobotClient';
import { furnitureCells, PERSON_RADIUS, solid } from '../robot/world';
import { engBuilding } from './engLg';
import { engLgWorld } from './engLgWorld';

const grid = engBuilding.floors[0].grid;
const furnished = withBlockedCells(grid, engLgWorld.furniture.filter(solid).flatMap((f) => furnitureCells(grid, f)));

/** true if a disc of radius r at (x, y) touches no blocked cell */
function clear(g: typeof grid, x: number, y: number, r: number): boolean {
  const n = Math.ceil(r / g.resolution) + 1;
  const c = worldToCell(g, { x, y });
  for (let dy = -n; dy <= n; dy++)
    for (let dx = -n; dx <= n; dx++) {
      const px = (c.cx + dx + 0.5) * g.resolution + g.origin.x;
      const py = (c.cy + dy + 0.5) * g.resolution + g.origin.y;
      if ((px - x) ** 2 + (py - y) ** 2 <= r * r && isBlocked(g, { cx: c.cx + dx, cy: c.cy + dy })) return false;
    }
  return true;
}

describe('the ENG hackathon-day world', () => {
  it('puts every piece of furniture on open floor', () => {
    // rigs bolted to the strong floor stand over the drawing's anchor dots; wall-mounted things are on walls
    const onWalls = engLgWorld.furniture.filter((f) => solid(f) && !f.fixed && furnitureCells(grid, f).some((c) => isBlocked(grid, c)));
    expect(onWalls.map((f) => `${f.kind} at ${f.center.x},${f.center.y}`)).toEqual([]);
  });

  it('gives everyone standing about room to stand', () => {
    const strongFloor = (x: number, y: number) => x > 107 && x < 128 && y > 3.5 && y < 13;
    const cramped = engLgWorld.people
      .filter((p) => p.route.length === 1 && !p.sitting && !strongFloor(p.route[0].x, p.route[0].y))
      .filter((p) => !clear(furnished, p.route[0].x, p.route[0].y, 0.2))
      .map((p) => `${p.route[0].x},${p.route[0].y}`);
    expect(cramped).toEqual([]);
  });

  it('gives everyone on the move a clear walk', () => {
    const stuck: string[] = [];
    for (const p of engLgWorld.people) {
      if (p.route.length < 2) continue;
      p.route.forEach((a, i) => {
        const b = p.route[(i + 1) % p.route.length];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
        for (let s = 0; s <= steps; s++) {
          const x = a.x + ((b.x - a.x) * s) / steps;
          const y = a.y + ((b.y - a.y) * s) / steps;
          if (!clear(furnished, x, y, PERSON_RADIUS)) {
            stuck.push(`${x.toFixed(2)},${y.toFixed(2)}`);
            return;
          }
        }
      });
    }
    expect(stuck).toEqual([]);
  });

  it('still lets the robot reach every room with all of it in the way', () => {
    const robot = new SimRobotClient({ ...engBuilding, floors: [{ ...engBuilding.floors[0], grid: furnished }] }, { tickMs: 0, robotRadius: 0.2 });
    const unreachable = engBuilding.floors[0].destinations.filter((d) => !robot.planPath(d.position));
    expect(unreachable.map((d) => d.id)).toEqual([]);
  });

  it('the demo robot delivers to every room with everyone moving about, without dithering', async () => {
    const failed: string[] = [];
    for (const d of engBuilding.floors[0].destinations) {
      const robot = new SimRobotClient(engBuilding, { tickMs: 0, robotRadius: 0.2, world: engLgWorld });
      await robot.connect();
      await robot.sendGoal({ position: d.position, label: d.name });
      const route = robot.getSnapshot().distanceRemaining;
      let t = 0;
      for (; t < 600 && robot.getSnapshot().status === 'navigating'; t += 0.05) robot.step(0.05);
      const end = robot.getSnapshot();
      if (end.status !== 'arrived') failed.push(`${d.id}: ${end.status}`);
      // no dithering between routes: it drives about the route it planned, at about cruising speed
      else if (end.odometer > route * 1.25 + 2) failed.push(`${d.id}: drove ${end.odometer.toFixed(1)} m of a ${route.toFixed(1)} m route`);
      else if (t > (route / 0.6) * 1.5 + 20) failed.push(`${d.id}: took ${t.toFixed(0)} s for ${route.toFixed(1)} m`);
    }
    expect(failed).toEqual([]);
  }, 60_000);
});
